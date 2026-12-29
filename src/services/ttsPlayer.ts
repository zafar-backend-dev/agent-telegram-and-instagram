import type { AgentPersonaId } from '../types';
import {
  type TtsPlanChunk,
  planAgentSpeech,
  synthesizeAgentSpeechChunk,
} from './api';

export type TtsPlaybackRate = 1 | 1.25 | 1.5 | 2;
export type TtsPlayerStage =
  | 'idle'
  | 'analyzing'
  | 'chunking'
  | 'generating'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'completed'
  | 'error';

export type TtsVoiceOverride = 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr' | undefined;

export interface TtsPlayerSnapshot {
  stage: TtsPlayerStage;
  sessionId: string | null;
  agentId: AgentPersonaId | null;
  voice: string | null;
  totalChunks: number;
  readyChunks: number;
  cachedChunks: number;
  currentChunkIndex: number;
  currentChunkOffsetSec: number;
  currentChunkDurationSec: number;
  totalKnownDurationSec: number;
  playbackRate: TtsPlaybackRate;
  lastLatencyMs: number | null;
  failedChunkIndex: number | null;
  errorMessage: string | null;
  canRetry: boolean;
  /** Per-chunk readiness bitmask for accurate segmented progress bar */
  chunkStates: Array<'pending' | 'loading' | 'ready' | 'playing' | 'done' | 'error'>;
}

const INITIAL_SNAPSHOT: TtsPlayerSnapshot = {
  stage: 'idle',
  sessionId: null,
  agentId: null,
  voice: null,
  totalChunks: 0,
  readyChunks: 0,
  cachedChunks: 0,
  currentChunkIndex: 0,
  currentChunkOffsetSec: 0,
  currentChunkDurationSec: 0,
  totalKnownDurationSec: 0,
  playbackRate: 1,
  lastLatencyMs: null,
  failedChunkIndex: null,
  errorMessage: null,
  canRetry: false,
  chunkStates: [],
};

const MAX_IN_FLIGHT = 2;
const PREFETCH_AHEAD = 3;
const MAX_CLIENT_RETRY = 2;
const MAX_LRU_CLIENT_BUFFERS = 48;

interface CachedChunkBuffer {
  audioBuffer: AudioBuffer;
  rmsGain: number;
  latencyMs: number;
  wavBase64?: string;
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function estimateRmsGain(buffer: AudioBuffer, targetRms = 0.16): number {
  const channel = buffer.getChannelData(0);
  const len = channel.length;
  if (len < 128) return 1;
  // Sample stride keeps CPU cost negligible even on long buffers
  const stride = Math.max(1, Math.floor(len / 8000));
  let sumSq = 0;
  let peak = 0;
  let count = 0;
  for (let i = 0; i < len; i += stride) {
    const s = channel[i];
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
    sumSq += s * s;
    count += 1;
  }
  const rms = Math.sqrt(sumSq / Math.max(count, 1));
  if (rms < 0.008 || peak === 0) return 1;
  const rawGain = targetRms / rms;
  const safePeakCap = 0.94 / peak;
  return Math.max(0.65, Math.min(rawGain, safePeakCap, 1.45));
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export class ContinuousTtsPlayer {
  private ctx: AudioContext | null = null;
  private listeners = new Set<(snap: TtsPlayerSnapshot) => void>();
  private snapshot: TtsPlayerSnapshot = { ...INITIAL_SNAPSHOT };

  // Active session state
  private runToken = 0;
  private planAbort: AbortController | null = null;
  private chunks: TtsPlanChunk[] = [];
  private activeAgentId: AgentPersonaId = 'commander';
  private activeVoice: TtsVoiceOverride = undefined;
  private activeSessionId: string | null = null;
  private resolvedVoiceLabel: string | null = null;

  // Per-session decoded chunk buffers & fetch controllers
  private chunkBuffers = new Map<number, CachedChunkBuffer>();
  private chunkStatuses = new Map<number, 'pending' | 'loading' | 'ready' | 'done' | 'error'>();
  private inFlight = new Map<number, AbortController>();
  private cachedChunkIndices = new Set<number>();

  // Cross-session client LRU cache (scoped to current authenticated user via cacheKey prefix)
  private clientLruCache = new Map<string, CachedChunkBuffer>();
  private userScopeKey = 'anon';

  // Playback timing
  private activeSource: AudioBufferSourceNode | null = null;
  private activeGain: GainNode | null = null;
  private activeChunkStartCtxTime = 0;
  private activeChunkOffsetAtStart = 0;
  private pausedOffsetSec = 0;
  private playingChunkIndex = 0;
  private isPaused = false;
  private isStopped = true;
  private hasFatalError = false;
  private fatalErrorMessage: string | null = null;
  private failedChunkIndex: number | null = null;
  private progressTimer: number | null = null;

  subscribe(listener: (snap: TtsPlayerSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setUserScope(userId: string | number | null | undefined): void {
    const next = userId ? String(userId) : 'anon';
    if (next !== this.userScopeKey) {
      this.stop();
      this.clientLruCache.clear();
      this.userScopeKey = next;
    }
  }

  getSnapshot(): TtsPlayerSnapshot {
    return this.snapshot;
  }

  private emit(patch: Partial<TtsPlayerSnapshot> = {}): void {
    const readyChunks = this.chunkBuffers.size;
    let totalKnownDurationSec = 0;
    this.chunkBuffers.forEach((entry) => {
      totalKnownDurationSec += entry.audioBuffer.duration;
    });

    const chunkStates: TtsPlayerSnapshot['chunkStates'] = this.chunks.map((_, idx) => {
      if (idx === this.playingChunkIndex && this.snapshot.stage === 'playing' && !this.isPaused && !this.isStopped) {
        return 'playing';
      }
      return this.chunkStatuses.get(idx) ?? 'pending';
    });

    this.snapshot = {
      ...this.snapshot,
      ...patch,
      readyChunks,
      cachedChunks: this.cachedChunkIndices.size,
      currentChunkIndex: this.playingChunkIndex,
      totalKnownDurationSec: Math.round(totalKnownDurationSec * 100) / 100,
      chunkStates,
    };
    this.listeners.forEach((fn) => fn(this.snapshot));
  }

  private ensureAudioContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getClientCacheKey(text: string, voice: string): string {
    return `${this.userScopeKey}::${voice}::${text}`;
  }

  private storeClientCache(key: string, entry: CachedChunkBuffer): void {
    if (this.clientLruCache.has(key)) {
      this.clientLruCache.delete(key);
    }
    this.clientLruCache.set(key, entry);
    while (this.clientLruCache.size > MAX_LRU_CLIENT_BUFFERS) {
      const oldest = this.clientLruCache.keys().next().value;
      if (!oldest) break;
      this.clientLruCache.delete(oldest);
    }
  }

  private readClientCache(key: string): CachedChunkBuffer | null {
    const found = this.clientLruCache.get(key);
    if (!found) return null;
    // Refresh LRU order
    this.clientLruCache.delete(key);
    this.clientLruCache.set(key, found);
    return found;
  }

  private stopActiveSourceNode(): void {
    if (this.activeSource) {
      this.activeSource.onended = null;
      try {
        this.activeSource.stop();
      } catch {
        // node may already have ended
      }
      try {
        this.activeSource.disconnect();
      } catch {
        // ignore disconnect errors
      }
      this.activeSource = null;
    }
    if (this.activeGain) {
      try {
        this.activeGain.disconnect();
      } catch {
        // ignore
      }
      this.activeGain = null;
    }
    this.stopProgressLoop();
  }

  private abortAllFetches(): void {
    if (this.planAbort) {
      this.planAbort.abort();
      this.planAbort = null;
    }
    this.inFlight.forEach((ctrl) => ctrl.abort());
    this.inFlight.clear();
    // Reset loading statuses back to pending so retry/resume picks them up cleanly
    this.chunkStatuses.forEach((st, idx) => {
      if (st === 'loading') {
        this.chunkStatuses.set(idx, 'pending');
      }
    });
  }

  private startProgressLoop(): void {
    this.stopProgressLoop();
    this.progressTimer = window.setInterval(() => {
      if (!this.activeSource || !this.ctx || this.isPaused || this.isStopped) return;
      const entry = this.chunkBuffers.get(this.playingChunkIndex);
      if (!entry) return;
      const elapsedInNode =
        (this.ctx.currentTime - this.activeChunkStartCtxTime) * this.snapshot.playbackRate;
      const currentOffset = Math.min(
        entry.audioBuffer.duration,
        Math.max(0, this.activeChunkOffsetAtStart + elapsedInNode)
      );
      this.emit({
        currentChunkOffsetSec: currentOffset,
        currentChunkDurationSec: entry.audioBuffer.duration,
      });
    }, 150);
  }

  private stopProgressLoop(): void {
    if (this.progressTimer !== null) {
      window.clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
  }

  async playText(options: {
    sessionId: string;
    text: string;
    agentId: AgentPersonaId;
    voice?: TtsVoiceOverride;
  }): Promise<void> {
    // Prepare AudioContext immediately inside user gesture so browsers never block playback
    this.ensureAudioContext();

    this.stopActiveSourceNode();
    this.abortAllFetches();

    this.runToken += 1;
    const myRun = this.runToken;

    this.activeSessionId = options.sessionId;
    this.activeAgentId = options.agentId;
    this.activeVoice = options.voice;
    this.resolvedVoiceLabel = options.voice || null;
    this.chunks = [];
    this.chunkBuffers.clear();
    this.chunkStatuses.clear();
    this.cachedChunkIndices.clear();
    this.playingChunkIndex = 0;
    this.pausedOffsetSec = 0;
    this.isPaused = false;
    this.isStopped = false;
    this.hasFatalError = false;
    this.fatalErrorMessage = null;
    this.failedChunkIndex = null;

    this.emit({
      stage: 'analyzing',
      sessionId: options.sessionId,
      agentId: options.agentId,
      voice: options.voice || null,
      totalChunks: 0,
      currentChunkOffsetSec: 0,
      currentChunkDurationSec: 0,
      errorMessage: null,
      failedChunkIndex: null,
      canRetry: false,
      lastLatencyMs: null,
    });

    const controller = new AbortController();
    this.planAbort = controller;

    const planRes = await planAgentSpeech(
      {
        text: options.text,
        agentId: options.agentId,
        voice: options.voice,
      },
      controller.signal
    );

    if (this.runToken !== myRun || controller.signal.aborted) return;
    this.planAbort = null;

    if (!planRes.ok || !planRes.data || planRes.data.totalChunks === 0) {
      this.isStopped = true;
      this.emit({
        stage: 'error',
        errorMessage: planRes.message || 'Matnni ovozga tayyorlab bo‘lmadi.',
        canRetry: false,
      });
      return;
    }

    this.chunks = planRes.data.chunks;
    this.resolvedVoiceLabel = planRes.data.voice;
    this.chunks.forEach((c) => {
      this.chunkStatuses.set(c.index, 'pending');
      if (c.cached) this.cachedChunkIndices.add(c.index);
      // Hydrate immediately from client LRU cache if available
      const cacheKey = this.getClientCacheKey(c.text, planRes.data!.voice);
      const cachedBuf = this.readClientCache(cacheKey);
      if (cachedBuf) {
        this.chunkBuffers.set(c.index, cachedBuf);
        this.chunkStatuses.set(c.index, 'ready');
        this.cachedChunkIndices.add(c.index);
      }
    });

    this.emit({
      stage: 'chunking',
      voice: planRes.data.voice,
      totalChunks: this.chunks.length,
    });

    this.pumpQueue(myRun);
    this.tryPlayCurrentChunk(myRun);
  }

  private pumpQueue(myRun: number): void {
    if (this.runToken !== myRun || this.isStopped || this.isPaused || this.hasFatalError) {
      return;
    }

    const total = this.chunks.length;
    if (total === 0) return;

    // Priority order: current chunk first, then next PREFETCH_AHEAD chunks
    const priorityIndices: number[] = [];
    const windowEnd = Math.min(total - 1, this.playingChunkIndex + PREFETCH_AHEAD);
    for (let i = this.playingChunkIndex; i <= windowEnd; i++) {
      priorityIndices.push(i);
    }

    for (const idx of priorityIndices) {
      if (this.inFlight.size >= MAX_IN_FLIGHT) break;
      if (this.chunkBuffers.has(idx)) continue;
      if (this.inFlight.has(idx)) continue;
      if (this.chunkStatuses.get(idx) === 'error') continue;
      void this.fetchChunkWithRetry(idx, myRun);
    }
  }

  private async fetchChunkWithRetry(index: number, myRun: number): Promise<void> {
    const chunk = this.chunks[index];
    if (!chunk) return;

    const voiceKey = this.resolvedVoiceLabel || this.activeVoice || 'default';
    const clientKey = this.getClientCacheKey(chunk.text, voiceKey);
    const cached = this.readClientCache(clientKey);
    if (cached) {
      this.chunkBuffers.set(index, cached);
      this.chunkStatuses.set(index, 'ready');
      this.cachedChunkIndices.add(index);
      this.emit();
      if (index === this.playingChunkIndex) this.tryPlayCurrentChunk(myRun);
      this.pumpQueue(myRun);
      return;
    }

    const controller = new AbortController();
    this.inFlight.set(index, controller);
    this.chunkStatuses.set(index, 'loading');

    if (
      this.snapshot.stage === 'chunking' ||
      (this.snapshot.stage === 'buffering' && index === this.playingChunkIndex)
    ) {
      this.emit({
        stage: this.chunkBuffers.size === 0 ? 'generating' : 'buffering',
      });
    } else {
      this.emit();
    }

    let attempt = 0;
    try {
      while (attempt <= MAX_CLIENT_RETRY) {
        if (this.runToken !== myRun || controller.signal.aborted) return;

        const res = await synthesizeAgentSpeechChunk(
          {
            text: chunk.text,
            agentId: this.activeAgentId,
            voice: this.resolvedVoiceLabel as TtsVoiceOverride,
            alreadyNormalized: true,
          },
          controller.signal
        );

        if (this.runToken !== myRun || res.aborted || controller.signal.aborted) {
          return;
        }

        if (res.ok && res.data?.audioBase64) {
          const ctx = this.ensureAudioContext();
          const rawBuf = base64ToArrayBuffer(res.data.audioBase64);
          const decoded = await ctx.decodeAudioData(rawBuf.slice(0));
          if (this.runToken !== myRun || controller.signal.aborted) return;

          const entry: CachedChunkBuffer = {
            audioBuffer: decoded,
            rmsGain: estimateRmsGain(decoded),
            latencyMs: res.data.latencyMs,
          };
          this.chunkBuffers.set(index, entry);
          this.chunkStatuses.set(index, 'ready');
          if (res.data.cacheHit) this.cachedChunkIndices.add(index);
          this.storeClientCache(clientKey, entry);

          this.emit({
            lastLatencyMs: res.data.latencyMs,
            errorMessage: this.failedChunkIndex === index ? null : this.snapshot.errorMessage,
            failedChunkIndex: this.failedChunkIndex === index ? null : this.failedChunkIndex,
          });

          if (index === this.playingChunkIndex && !this.activeSource && !this.isPaused && !this.isStopped) {
            this.tryPlayCurrentChunk(myRun);
          }
          return;
        }

        const isFatal =
          res.code === 'quota' ||
          res.code === 'invalid_key' ||
          res.code === 'no_key' ||
          res.code === 'too_long' ||
          res.retryable === false;

        if (isFatal || attempt >= MAX_CLIENT_RETRY) {
          this.chunkStatuses.set(index, 'error');
          this.failedChunkIndex = index;
          const errMsg = res.message || 'Audio qismini yaratib bo‘lmadi.';
          if (isFatal) {
            this.hasFatalError = true;
            this.fatalErrorMessage = errMsg;
          }
          // If this is the currently awaited chunk, surface error right away while preserving ready chunks
          if (index === this.playingChunkIndex || isFatal) {
            this.emit({
              stage: 'error',
              failedChunkIndex: index,
              errorMessage: errMsg,
              canRetry: res.code !== 'too_long',
            });
          } else {
            this.emit({
              failedChunkIndex: index,
              errorMessage: errMsg,
              canRetry: true,
            });
          }
          return;
        }

        // Exponential backoff before retrying transient / network error
        const waitMs = 600 * Math.pow(2.2, attempt);
        try {
          await sleepAbortable(waitMs, controller.signal);
        } catch {
          return;
        }
        attempt += 1;
      }
    } catch {
      if (this.runToken !== myRun || controller.signal.aborted) return;
      this.chunkStatuses.set(index, 'error');
      this.failedChunkIndex = index;
      this.emit({
        stage: index === this.playingChunkIndex ? 'error' : this.snapshot.stage,
        failedChunkIndex: index,
        errorMessage: 'Audio dekodlashda xatolik yuz berdi.',
        canRetry: true,
      });
    } finally {
      if (this.inFlight.get(index) === controller) {
        this.inFlight.delete(index);
      }
      if (this.runToken === myRun && !this.isStopped && !this.isPaused && !this.hasFatalError) {
        this.pumpQueue(myRun);
      }
    }
  }

  private tryPlayCurrentChunk(myRun: number): void {
    if (this.runToken !== myRun || this.isStopped || this.isPaused) return;
    if (this.activeSource) return;

    if (this.playingChunkIndex >= this.chunks.length) {
      this.stopActiveSourceNode();
      this.isStopped = true;
      this.emit({
        stage: 'completed',
        currentChunkOffsetSec: this.snapshot.currentChunkDurationSec,
        errorMessage: null,
        failedChunkIndex: null,
        canRetry: false,
      });
      return;
    }

    const entry = this.chunkBuffers.get(this.playingChunkIndex);
    if (!entry) {
      if (this.hasFatalError) {
        this.emit({
          stage: 'error',
          errorMessage: this.fatalErrorMessage || 'Audio yaratishda xatolik yuz berdi.',
          failedChunkIndex: this.playingChunkIndex,
          canRetry: true,
        });
        return;
      }
      this.emit({
        stage: this.chunkBuffers.size === 0 ? 'generating' : 'buffering',
      });
      this.pumpQueue(myRun);
      return;
    }

    const ctx = this.ensureAudioContext();
    const duration = entry.audioBuffer.duration;
    const offset = Math.max(0, Math.min(this.pausedOffsetSec, Math.max(duration - 0.02, 0)));

    const source = ctx.createBufferSource();
    source.buffer = entry.audioBuffer;
    source.playbackRate.value = this.snapshot.playbackRate;

    const gainNode = ctx.createGain();
    const targetGain = entry.rmsGain;
    // Soft 6ms fade-in/out avoids clicks between seamless chunks
    const now = ctx.currentTime;
    const remainingRealSec = Math.max(0.02, (duration - offset) / this.snapshot.playbackRate);
    gainNode.gain.setValueAtTime(Math.max(0.001, targetGain * 0.15), now);
    gainNode.gain.linearRampToValueAtTime(targetGain, now + Math.min(0.008, remainingRealSec * 0.2));
    if (remainingRealSec > 0.04) {
      gainNode.gain.setValueAtTime(targetGain, now + remainingRealSec - 0.008);
      gainNode.gain.linearRampToValueAtTime(Math.max(0.001, targetGain * 0.15), now + remainingRealSec);
    }

    source.connect(gainNode);
    gainNode.connect(ctx.destination);

    this.activeSource = source;
    this.activeGain = gainNode;
    this.activeChunkStartCtxTime = now;
    this.activeChunkOffsetAtStart = offset;
    this.pausedOffsetSec = 0;

    source.onended = () => {
      if (this.runToken !== myRun || this.activeSource !== source) return;
      this.activeSource = null;
      this.activeGain = null;
      this.stopProgressLoop();

      if (this.isPaused || this.isStopped) return;

      this.chunkStatuses.set(this.playingChunkIndex, 'done');
      this.playingChunkIndex += 1;

      if (this.playingChunkIndex >= this.chunks.length) {
        this.isStopped = true;
        this.emit({
          stage: 'completed',
          currentChunkOffsetSec: duration,
          currentChunkDurationSec: duration,
          errorMessage: null,
          failedChunkIndex: null,
          canRetry: false,
        });
        return;
      }

      this.tryPlayCurrentChunk(myRun);
      this.pumpQueue(myRun);
    };

    source.start(now, offset);
    this.emit({
      stage: 'playing',
      currentChunkOffsetSec: offset,
      currentChunkDurationSec: duration,
      errorMessage: null,
      failedChunkIndex: null,
      canRetry: false,
    });
    this.startProgressLoop();
    this.pumpQueue(myRun);
  }

  pause(): void {
    if (this.isStopped || this.isPaused) return;
    if (this.activeSource && this.ctx) {
      const elapsed =
        (this.ctx.currentTime - this.activeChunkStartCtxTime) * this.snapshot.playbackRate;
      const entry = this.chunkBuffers.get(this.playingChunkIndex);
      const maxDur = entry?.audioBuffer.duration ?? this.snapshot.currentChunkDurationSec;
      this.pausedOffsetSec = Math.min(maxDur, Math.max(0, this.activeChunkOffsetAtStart + elapsed));
    }
    this.isPaused = true;
    this.stopActiveSourceNode();
    // Smart pause policy: abort queued background requests to save API quota while paused
    this.abortAllFetches();
    this.emit({
      stage: 'paused',
      currentChunkOffsetSec: this.pausedOffsetSec,
    });
  }

  resume(): void {
    if (this.chunks.length === 0) return;
    this.ensureAudioContext();

    if (this.snapshot.stage === 'completed') {
      this.restart();
      return;
    }

    this.isPaused = false;
    this.isStopped = false;
    this.hasFatalError = false;
    this.fatalErrorMessage = null;
    this.failedChunkIndex = null;
    this.runToken += 1;
    const myRun = this.runToken;
    this.pumpQueue(myRun);
    this.tryPlayCurrentChunk(myRun);
  }

  retryFailed(): void {
    if (this.chunks.length === 0) return;
    this.ensureAudioContext();
    const target = this.failedChunkIndex ?? this.playingChunkIndex;
    this.chunkStatuses.set(target, 'pending');
    this.hasFatalError = false;
    this.fatalErrorMessage = null;
    this.failedChunkIndex = null;
    this.isPaused = false;
    this.isStopped = false;
    this.playingChunkIndex = target;
    this.pausedOffsetSec = 0;
    this.runToken += 1;
    const myRun = this.runToken;
    this.emit({
      stage: 'generating',
      errorMessage: null,
      failedChunkIndex: null,
      canRetry: false,
    });
    this.pumpQueue(myRun);
    this.tryPlayCurrentChunk(myRun);
  }

  restart(): void {
    if (this.chunks.length === 0) return;
    this.ensureAudioContext();
    this.stopActiveSourceNode();
    this.abortAllFetches();
    this.chunks.forEach((c) => {
      this.chunkStatuses.set(c.index, this.chunkBuffers.has(c.index) ? 'ready' : 'pending');
    });
    this.playingChunkIndex = 0;
    this.pausedOffsetSec = 0;
    this.isPaused = false;
    this.isStopped = false;
    this.hasFatalError = false;
    this.fatalErrorMessage = null;
    this.failedChunkIndex = null;
    this.runToken += 1;
    const myRun = this.runToken;
    this.pumpQueue(myRun);
    this.tryPlayCurrentChunk(myRun);
  }

  skipToChunk(index: number): void {
    if (this.chunks.length === 0) return;
    const clamped = Math.max(0, Math.min(this.chunks.length - 1, index));
    this.ensureAudioContext();
    this.stopActiveSourceNode();
    this.abortAllFetches();

    // Update done/ready status accurately relative to the new playhead
    this.chunks.forEach((c) => {
      if (this.chunkBuffers.has(c.index)) {
        this.chunkStatuses.set(c.index, c.index < clamped ? 'done' : 'ready');
      } else {
        this.chunkStatuses.set(c.index, 'pending');
      }
    });

    this.playingChunkIndex = clamped;
    this.pausedOffsetSec = 0;
    this.isPaused = false;
    this.isStopped = false;
    this.hasFatalError = false;
    this.fatalErrorMessage = null;
    this.failedChunkIndex = null;
    this.runToken += 1;
    const myRun = this.runToken;
    this.emit({ currentChunkOffsetSec: 0, errorMessage: null, failedChunkIndex: null });
    this.pumpQueue(myRun);
    this.tryPlayCurrentChunk(myRun);
  }

  prevChunk(): void {
    this.skipToChunk(this.playingChunkIndex - 1);
  }

  nextChunk(): void {
    this.skipToChunk(this.playingChunkIndex + 1);
  }

  setPlaybackRate(rate: TtsPlaybackRate): void {
    if (this.snapshot.playbackRate === rate) return;
    // Adjust anchor so live offset calculation remains smooth & accurate
    if (this.activeSource && this.ctx && !this.isPaused && !this.isStopped) {
      const elapsed =
        (this.ctx.currentTime - this.activeChunkStartCtxTime) * this.snapshot.playbackRate;
      this.activeChunkOffsetAtStart += elapsed;
      this.activeChunkStartCtxTime = this.ctx.currentTime;
      this.activeSource.playbackRate.value = rate;
    }
    this.emit({ playbackRate: rate });
  }

  stop(): void {
    this.runToken += 1;
    this.isStopped = true;
    this.isPaused = false;
    this.pausedOffsetSec = 0;
    this.stopActiveSourceNode();
    this.abortAllFetches();
    this.activeSessionId = null;
    this.emit({
      ...INITIAL_SNAPSHOT,
      playbackRate: this.snapshot.playbackRate,
    });
  }

  dispose(): void {
    this.stop();
    this.clientLruCache.clear();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export const sharedTtsPlayer = new ContinuousTtsPlayer();
