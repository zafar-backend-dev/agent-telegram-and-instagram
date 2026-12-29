import { streamAgentSpeechPcm, synthesizeAgentSpeech } from '../../services/api';
import type { EmployeePosture, SupportedLang, VirtualEmployee } from './types';

export type EmployeePhysicalCommand = 'stand' | 'walk' | 'return';

export interface TtsErrorInfo {
  status?: number;
  code: 'auth' | 'busy' | 'quota' | 'network' | 'empty' | 'autoplay' | 'upstream';
  title: string;
  apiMessage?: string;
  timestamp: string;
}

/** Detect natural Uzbek (Latin & Cyrillic) physical office commands immediately on client */
export function parseEmployeeCommand(transcript: string): EmployeePhysicalCommand | null {
  const s = transcript
    .toLowerCase()
    .replace(/[‘’ʻʼ`]/g, "'")
    .replace(/[!?,.;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return null;

  if (
    /(bor ishingga|ishingga qayt|ishga qayt|stolingga qayt|joyingga qayt|joyingga bor|o'tir|otir|qaytib o'tir|бор ишингга|ишингга қайт|ишга қайт|жойингга қайт|ўтир|утир)/.test(
      s
    )
  ) {
    return 'return';
  }

  if (
    /(oldimga kel|bu yoqqa kel|mening oldimga|yaqinroq kel|yaqinlash|kel bu yoqqa|yur oldimga|олдимга кел|бу ёққа кел|яқинлаш|юр олдимга)/.test(
      s
    )
  ) {
    return 'walk';
  }

  if (
    /(o'rningdan tur|orningdan tur|tur o'rningdan|tik tur|tikka tur|o'rnidan tur|\btur\b|ўрнингдан тур|урнингдан тур|тик тур|\bтур\b)/.test(
      s
    )
  ) {
    return 'stand';
  }

  return null;
}

/** Instant natural Uzbek reply when executing a physical command */
export function getCommandAckReply(
  emp: VirtualEmployee,
  cmd: EmployeePhysicalCommand
): string {
  if (cmd === 'stand') {
    return `Labbay, xo‘jayin! Mana, o‘rnimdan turdim. Nima topshiriq berasiz?`;
  }
  if (cmd === 'walk') {
    return `Hozir, xo‘jayin, yoningizga boryapman.`;
  }
  return emp.telegramActive
    ? `Xo‘p bo‘ladi, xo‘jayin! Joyimga qaytib, Telegram xabarlarini kuzatishda davom etaman.`
    : `Xo‘p bo‘ladi, xo‘jayin! Stolimga qaytib ishimni davom ettiraman.`;
}

/** Helper to map posture -> readable Uzbek status label */
export function postureLabel(posture?: EmployeePosture): string | null {
  if (posture === 'standing') return 'Tik turibdi';
  if (posture === 'walking_to_boss') return 'Kelyapti';
  if (posture === 'returning') return 'Stolga qaytyapti';
  return null;
}

const ALLOWED_GEMINI_VOICES = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);

// Agent voice profile mapping (matches server AGENT_VOICE_MAP exactly):
// Javlon (commander) -> Charon (male leader)
// Madina (analyst)   -> Zephyr (20 y.o. female)
// Aziz (scout)       -> Puck (male)
// Sardor (sentinel)  -> Fenrir (male)
function resolveGeminiVoice(
  employee: VirtualEmployee
): 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr' {
  if (employee.id === 'madina' || employee.personaId === 'analyst' || employee.gender === 'female') {
    return 'Zephyr';
  }
  if (ALLOWED_GEMINI_VOICES.has(employee.voiceName)) {
    return employee.voiceName as 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  }
  if (employee.id === 'aziz' || employee.personaId === 'scout') return 'Puck';
  if (employee.id === 'sardor' || employee.personaId === 'sentinel') return 'Fenrir';
  return 'Charon';
}

let userHasInteracted = false;
let sharedAudioCtx: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function markUserInteracted(): void {
  userHasInteracted = true;
  const ctx = getSharedAudioContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

export function unlockAudioPlayback(): void {
  markUserInteracted();
}

export function hasUserInteracted(): boolean {
  return userHasInteracted;
}

// Client-side LRU cache for successful Gemini TTS responses (PCM chunks or WAV base64)
interface CachedClientAudio {
  kind: 'pcm' | 'wav';
  chunks?: string[];
  sampleRate?: number;
  audioBase64?: string;
  mimeType?: string;
}

const CLIENT_TTS_CACHE_MAX = 32;
const clientTtsCache = new Map<string, CachedClientAudio>();

function buildClientCacheKey(
  agentId: string,
  voice: string,
  text: string
): string {
  return `${agentId}|${voice}|${text}`;
}

function getClientCache(key: string): CachedClientAudio | null {
  const hit = clientTtsCache.get(key);
  if (!hit) return null;
  // Refresh LRU position
  clientTtsCache.delete(key);
  clientTtsCache.set(key, hit);
  return hit;
}

function setClientCache(key: string, entry: CachedClientAudio): void {
  if (clientTtsCache.has(key)) clientTtsCache.delete(key);
  clientTtsCache.set(key, entry);
  while (clientTtsCache.size > CLIENT_TTS_CACHE_MAX) {
    const oldest = clientTtsCache.keys().next().value;
    if (!oldest) break;
    clientTtsCache.delete(oldest);
  }
}

function nowTimeStr(): string {
  try {
    return new Date().toLocaleTimeString('uz-UZ', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatTtsError(
  status: number | undefined,
  apiMessage?: string,
  overrideKind?: 'autoplay' | 'network' | 'empty'
): TtsErrorInfo {
  const cleanMsg = apiMessage?.trim() || undefined;
  const msgLower = (cleanMsg || '').toLowerCase();

  if (overrideKind === 'autoplay' || msgLower.includes('notallowed')) {
    return {
      status,
      code: 'autoplay',
      title: 'Brauzer audio ijrosini blokladi — sahifaga bir marta bosing',
      apiMessage: cleanMsg,
      timestamp: nowTimeStr(),
    };
  }
  if (status === 503 && (msgLower.includes('sozlanmagan') || msgLower.includes('o‘chirilgan'))) {
    return {
      status: 503,
      code: 'busy',
      title: 'TTS xizmati vaqtincha sozlanmagan (503)',
      apiMessage: cleanMsg,
      timestamp: nowTimeStr(),
    };
  }
  if (status === 401 || status === 403 || (status !== 503 && (msgLower.includes('api kalit') || msgLower.includes('api_key_invalid')))) {
    return {
      status: status || 401,
      code: 'auth',
      title:
        status === 403
          ? "TTS API kaliti yo'q yoki ruxsat berilmagan (403)"
          : "TTS API kaliti yo'q yoki noto'g'ri (401)",
      apiMessage: cleanMsg,
      timestamp: nowTimeStr(),
    };
  }
  if (status === 429 || msgLower.includes('429') || msgLower.includes('limit') || msgLower.includes('quota')) {
    return {
      status: 429,
      code: 'quota',
      title: 'TTS limiti tugadi (429)',
      apiMessage: cleanMsg,
      timestamp: nowTimeStr(),
    };
  }
  if (status === 503 || msgLower.includes('503') || msgLower.includes('overloaded') || msgLower.includes('unavailable')) {
    return {
      status: 503,
      code: 'busy',
      title: "TTS serveri band (503) — birozdan keyin qayta urinib ko'ring",
      apiMessage: cleanMsg,
      timestamp: nowTimeStr(),
    };
  }
  if (
    overrideKind === 'network' ||
    status === 0 ||
    msgLower.includes('tarmoq xatosi') ||
    msgLower.includes('failed to fetch')
  ) {
    return {
      status: status ?? 0,
      code: 'network',
      title: 'Tarmoq xatosi — internet aloqasini tekshiring',
      apiMessage: cleanMsg,
      timestamp: nowTimeStr(),
    };
  }
  if (
    overrideKind === 'empty' ||
    msgLower.includes('javob qaytarmadi') ||
    msgLower.includes('audio yaratilmadi')
  ) {
    return {
      status,
      code: 'empty',
      title: 'Audio yaratilmadi — model javob qaytarmadi',
      apiMessage: cleanMsg,
      timestamp: nowTimeStr(),
    };
  }
  return {
    status,
    code: 'upstream',
    title: status
      ? `TTS xatoligi (${status}) — ovoz yaratilmadi`
      : 'Audio yaratilmadi — TTS xatoligi yuz berdi',
    apiMessage: cleanMsg,
    timestamp: nowTimeStr(),
  };
}

function isRetryableTtsStatus(status?: number, message?: string): boolean {
  if (status === 503 || status === 429 || status === 502 || status === 504) return true;
  const m = (message || '').toLowerCase();
  return m.includes('503') || m.includes('429') || m.includes('unavailable') || m.includes('quota');
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodePcm16ToFloat32(bytes: Uint8Array): Float32Array {
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const out = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

const RETRY_DELAYS_MS = [1000, 2000, 4000];

/**
 * STRICT Gemini TTS (native Uzbek uz-UZ, gemini-3.8-flash-tts) ONLY.
 *
 * - Browser speechSynthesis and any non-Uzbek voice fallback are completely forbidden.
 * - Streams raw PCM from /api/agent-chat/tts/live with automatic retries (1s, 2s, 4s) on 503/429.
 * - Caches successful audio results in memory for instant repeat playback.
 * - Reports explicit structured errors (with HTTP status + API message) via onError & console.error.
 */
export async function speakEmployeeText(options: {
  text: string;
  employee: VirtualEmployee;
  lang: SupportedLang;
  engine?: 'gemini' | 'off';
  onStart?: () => void;
  onEnd?: () => void;
  onAudioLevel?: (level: number) => void;
  onError?: (error: TtsErrorInfo) => void;
  signal?: AbortSignal;
}): Promise<{ stop: () => void }> {
  let ended = false;
  let started = false;
  let activeAudio: HTMLAudioElement | null = null;
  let activeObjectUrl: string | null = null;
  let pulseTimer: number | null = null;
  let finishTimer: number | null = null;
  const activeSources = new Set<AudioBufferSourceNode>();

  const stopAll = () => {
    if (ended) return;
    ended = true;
    if (pulseTimer !== null) {
      window.clearInterval(pulseTimer);
      pulseTimer = null;
    }
    if (finishTimer !== null) {
      window.clearTimeout(finishTimer);
      finishTimer = null;
    }
    activeSources.forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore
      }
    });
    activeSources.clear();
    if (activeAudio) {
      try {
        activeAudio.pause();
        activeAudio.src = '';
      } catch {
        // Ignore
      }
      activeAudio = null;
    }
    if (activeObjectUrl) {
      try {
        URL.revokeObjectURL(activeObjectUrl);
      } catch {
        // Ignore
      }
      activeObjectUrl = null;
    }
    options.onAudioLevel?.(0);
    options.onEnd?.();
  };

  const reportError = (errInfo: TtsErrorInfo) => {
    console.error('[Gemini TTS Error]', errInfo);
    options.onError?.(errInfo);
  };

  if (
    typeof window === 'undefined' ||
    options.engine === 'off' ||
    options.signal?.aborted
  ) {
    options.onAudioLevel?.(0);
    options.onEnd?.();
    return { stop: stopAll };
  }

  const cleanText = options.text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_#`~>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanText) {
    options.onAudioLevel?.(0);
    options.onEnd?.();
    return { stop: stopAll };
  }

  options.signal?.addEventListener('abort', stopAll, { once: true });

  const startSpeakingUi = () => {
    if (started || ended) return;
    started = true;
    options.onStart?.();
    let phase = 0;
    pulseTimer = window.setInterval(() => {
      if (ended) return;
      phase += 0.45;
      const lvl = 0.25 + Math.abs(Math.sin(phase) * 0.5 + Math.cos(phase * 1.6) * 0.22);
      options.onAudioLevel?.(Math.min(1, lvl));
    }, 90);
  };

  const voice = resolveGeminiVoice(options.employee);
  const cacheKey = buildClientCacheKey(options.employee.personaId, voice, cleanText);
  const ctx = getSharedAudioContext();

  const playPcmChunksOnCtx = (
    audioCtx: AudioContext,
    chunks: string[],
    sampleRate = 24000
  ): { scheduled: boolean; endTime: number } => {
    let nextStartTime = audioCtx.currentTime + 0.03;
    let scheduled = false;
    for (const chunk of chunks) {
      const bytes = base64ToUint8Array(chunk);
      const samples = decodePcm16ToFloat32(bytes);
      if (samples.length === 0) continue;
      const buf = audioCtx.createBuffer(1, samples.length, sampleRate);
      buf.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(audioCtx.destination);
      const startAt = Math.max(audioCtx.currentTime + 0.015, nextStartTime);
      nextStartTime = startAt + buf.duration;
      activeSources.add(src);
      src.onended = () => activeSources.delete(src);
      src.start(startAt);
      scheduled = true;
    }
    return { scheduled, endTime: nextStartTime };
  };

  const playWavBase64 = async (audioBase64: string, mimeType = 'audio/wav') => {
    const bytes = base64ToUint8Array(audioBase64);
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeType });
    activeObjectUrl = URL.createObjectURL(blob);
    const audio = new Audio(activeObjectUrl);
    activeAudio = audio;
    audio.onplay = () => startSpeakingUi();
    audio.onended = () => stopAll();
    audio.onerror = () => {
      reportError(formatTtsError(undefined, 'Audio formatini ijro etib bo‘lmadi.', 'empty'));
      stopAll();
    };
    await audio.play();
    finishTimer = window.setTimeout(
      stopAll,
      Math.min(60_000, Math.max(5_000, cleanText.length * 160))
    );
  };

  // Ensure AudioContext can play (detect autoplay block cleanly)
  if (ctx && ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      // Check state below
    }
  }

  // 1) Serve from client-side cache immediately when available
  const cached = getClientCache(cacheKey);
  if (cached) {
    try {
      if (cached.kind === 'pcm' && cached.chunks?.length && ctx) {
        if (ctx.state === 'suspended') {
          reportError(formatTtsError(undefined, 'AudioContext suspended', 'autoplay'));
          stopAll();
          return { stop: stopAll };
        }
        const { scheduled, endTime } = playPcmChunksOnCtx(
          ctx,
          cached.chunks,
          cached.sampleRate || 24000
        );
        if (scheduled) {
          startSpeakingUi();
          const remainingMs = Math.max(150, (endTime - ctx.currentTime) * 1000 + 180);
          finishTimer = window.setTimeout(stopAll, Math.min(60_000, remainingMs));
          return { stop: stopAll };
        }
      } else if (cached.kind === 'wav' && cached.audioBase64) {
        await playWavBase64(cached.audioBase64, cached.mimeType);
        return { stop: stopAll };
      }
    } catch (err) {
      const name = (err as { name?: string })?.name;
      if (name === 'NotAllowedError') {
        reportError(formatTtsError(undefined, (err as Error)?.message, 'autoplay'));
        stopAll();
        return { stop: stopAll };
      }
    }
  }

  // 2) Streaming Gemini TTS (gemini-3.8-flash-tts, uz-UZ) with 1s / 2s / 4s retry on 503/429
  let lastStatus: number | undefined;
  let lastApiMsg: string | undefined;

  if (ctx) {
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      if (ended || options.signal?.aborted) {
        stopAll();
        return { stop: stopAll };
      }

      if (attempt > 0) {
        try {
          await sleepAbortable(RETRY_DELAYS_MS[attempt - 1], options.signal);
        } catch {
          stopAll();
          return { stop: stopAll };
        }
      }

      let nextStartTime = ctx.currentTime + 0.04;
      let scheduledAny = false;
      const recordedChunks: string[] = [];
      let recordedSampleRate = 24000;

      const streamRes = await streamAgentSpeechPcm(
        {
          text: cleanText,
          agentId: options.employee.personaId,
          voice,
        },
        {
          onPcmChunk: (base64Pcm, sampleRate) => {
            if (ended || options.signal?.aborted) return;
            try {
              const bytes = base64ToUint8Array(base64Pcm);
              const samples = decodePcm16ToFloat32(bytes);
              if (samples.length === 0) return;

              recordedSampleRate = sampleRate || 24000;
              recordedChunks.push(base64Pcm);

              const audioBuffer = ctx.createBuffer(1, samples.length, recordedSampleRate);
              audioBuffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);

              const src = ctx.createBufferSource();
              src.buffer = audioBuffer;
              src.connect(ctx.destination);

              const startAt = Math.max(ctx.currentTime + 0.015, nextStartTime);
              nextStartTime = startAt + audioBuffer.duration;
              activeSources.add(src);
              src.onended = () => {
                activeSources.delete(src);
              };
              src.start(startAt);
              scheduledAny = true;

              if (ctx.state === 'suspended') {
                void ctx.resume().catch(() => {});
              }
              startSpeakingUi();
            } catch (chunkErr) {
              console.error('[Gemini TTS Chunk Decode Error]', chunkErr);
            }
          },
        },
        options.signal
      );

      if (ended || options.signal?.aborted) {
        stopAll();
        return { stop: stopAll };
      }

      if (scheduledAny && streamRes.chunksReceived > 0) {
        setClientCache(cacheKey, {
          kind: 'pcm',
          chunks: recordedChunks,
          sampleRate: recordedSampleRate,
        });
        if (ctx.state === 'suspended') {
          reportError(formatTtsError(undefined, 'Brauzer audio konteksti bloklangan.', 'autoplay'));
          stopAll();
          return { stop: stopAll };
        }
        const remainingMs = Math.max(150, (nextStartTime - ctx.currentTime) * 1000 + 180);
        finishTimer = window.setTimeout(stopAll, Math.min(60_000, remainingMs));
        return { stop: stopAll };
      }

      lastStatus = streamRes.status;
      lastApiMsg = streamRes.message;

      // Stop retrying immediately on non-retryable errors (401/403/400/cancel)
      if (lastStatus === 499) {
        stopAll();
        return { stop: stopAll };
      }
      if (!isRetryableTtsStatus(lastStatus, lastApiMsg)) {
        break;
      }
    }
  }

  // 3) One unary Gemini TTS call (still strictly gemini-3.8-flash-tts, uz-UZ — NO browser fallback)
  try {
    const res = await synthesizeAgentSpeech(
      {
        text: cleanText,
        agentId: options.employee.personaId,
        voice,
      },
      options.signal
    );

    if (ended || options.signal?.aborted) {
      stopAll();
      return { stop: stopAll };
    }

    if (!res.ok || !res.data?.audioBase64) {
      const finalStatus = res.status ?? lastStatus;
      const finalMsg = res.message || lastApiMsg;
      const kind =
        finalStatus === 0 ? 'network' : !res.data?.audioBase64 && res.ok ? 'empty' : undefined;
      reportError(formatTtsError(finalStatus, finalMsg, kind));
      stopAll();
      return { stop: stopAll };
    }

    setClientCache(cacheKey, {
      kind: 'wav',
      audioBase64: res.data.audioBase64,
      mimeType: res.data.mimeType || 'audio/wav',
    });
    await playWavBase64(res.data.audioBase64, res.data.mimeType || 'audio/wav');
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      stopAll();
      return { stop: stopAll };
    }
    const name = (err as { name?: string })?.name;
    if (name === 'NotAllowedError') {
      reportError(formatTtsError(undefined, (err as Error)?.message, 'autoplay'));
    } else {
      reportError(
        formatTtsError(lastStatus ?? 0, (err as Error)?.message || lastApiMsg, lastStatus === 0 ? 'network' : undefined)
      );
    }
    stopAll();
  }

  return { stop: stopAll };
}
