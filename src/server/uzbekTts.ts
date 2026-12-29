import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { getServerConfig } from '../../const.js';
import {
  appendAgentLog,
  listGeminiKeysDecrypted,
  markGeminiKeyFailure,
  markGeminiKeySuccess,
} from '../db/agentSecrets.ts';
import {
  type UzbekAgentId,
  buildUzbekSpeechStyle,
  normalizeUzbekForTts,
} from './uzbekTtsNormalizer.ts';
import {
  TTS_LIMITS,
  type TtsTextChunk,
  chunkTextForTts,
  splitChunkInHalf,
} from './uzbekTtsChunker.ts';

export const ALLOWED_TTS_VOICES = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'] as const;
export type TtsVoiceName = (typeof ALLOWED_TTS_VOICES)[number];

export const AGENT_VOICE_MAP: Record<UzbekAgentId, TtsVoiceName> = {
  commander: 'Charon',
  analyst: 'Kore',
  scout: 'Puck',
  sentinel: 'Zephyr',
};

export const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const TTS_LANG_VERSION = 'uz-UZ-native-elite-v3';

const UPSTREAM_TIMEOUT_MS = 25_000;
const MAX_TRANSIENT_RETRIES = 2;
const BASE_BACKOFF_MS = 450;
const MAX_SPLIT_DEPTH = 3;

// Per-user upstream concurrency limiter so one long job cannot starve other users.
const MAX_CONCURRENT_PER_USER = 2;
const userActiveCount = new Map<number, number>();
const userWaiters = new Map<number, Array<() => void>>();

async function acquireUserSlot(userId: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new Error('ABORTED');
  const active = userActiveCount.get(userId) ?? 0;
  if (active < MAX_CONCURRENT_PER_USER) {
    userActiveCount.set(userId, active + 1);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const queue = userWaiters.get(userId) ?? [];
    const onAbort = () => {
      const idx = queue.indexOf(grant);
      if (idx >= 0) queue.splice(idx, 1);
      reject(new Error('ABORTED'));
    };
    const grant = () => {
      signal?.removeEventListener('abort', onAbort);
      userActiveCount.set(userId, (userActiveCount.get(userId) ?? 0) + 1);
      resolve();
    };
    queue.push(grant);
    userWaiters.set(userId, queue);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function releaseUserSlot(userId: number): void {
  const current = userActiveCount.get(userId) ?? 1;
  if (current <= 1) {
    userActiveCount.delete(userId);
  } else {
    userActiveCount.set(userId, current - 1);
  }
  const queue = userWaiters.get(userId);
  if (queue && queue.length > 0) {
    const next = queue.shift();
    if (queue.length === 0) userWaiters.delete(userId);
    next?.();
  }
}

// Cache module-scope audioAi clients (apiVersion: "v1beta" required for Gemini 3.8 TTS)
const audioClientCache = new Map<string, GoogleGenAI>();
function getAudioAiClient(apiKey: string): GoogleGenAI {
  const key = apiKey.trim();
  const existing = audioClientCache.get(key);
  if (existing) return existing;
  if (audioClientCache.size > 16) {
    const firstKey = audioClientCache.keys().next().value;
    if (firstKey) audioClientCache.delete(firstKey);
  }
  const client = new GoogleGenAI({
    apiKey: key,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  audioClientCache.set(key, client);
  return client;
}

// ---------------------------------------------------------------------------
// User-scoped bounded LRU/TTL audio cache (prevents cross-user leakage & OOM)
// ---------------------------------------------------------------------------
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const CACHE_MAX_ENTRIES = 120;
const CACHE_MAX_BYTES = 48 * 1024 * 1024; // 48 MB decoded/base64 cap

interface CachedAudioEntry {
  key: string;
  userId: number;
  createdAt: number;
  lastUsedAt: number;
  byteSize: number;
  audioBase64: string;
  mimeType: string;
  model: string;
  voice: TtsVoiceName;
  normalizedText: string;
  style: string;
  keyLabel: string;
  wavMeta: WavMetadata;
}

const audioResultCache = new Map<string, CachedAudioEntry>();
let audioCacheTotalBytes = 0;

export function buildTtsCacheKey(params: {
  userId: number;
  normalizedText: string;
  voice: TtsVoiceName;
  model?: string;
  style: string;
}): string {
  const hash = crypto.createHash('sha256');
  hash.update(`u:${params.userId}\0`);
  hash.update(`m:${params.model ?? TTS_MODEL}\0`);
  hash.update(`l:${TTS_LANG_VERSION}\0`);
  hash.update(`v:${params.voice}\0`);
  hash.update(`s:${params.style}\0`);
  hash.update(`t:${params.normalizedText}`);
  return hash.digest('hex');
}

function pruneAudioCache(now = Date.now()): void {
  // 1. Remove expired entries
  for (const [k, entry] of audioResultCache) {
    if (now - entry.createdAt > CACHE_TTL_MS) {
      audioCacheTotalBytes -= entry.byteSize;
      audioResultCache.delete(k);
    }
  }
  // 2. Evict least-recently-used entries if over count or byte ceiling
  while (
    audioResultCache.size > CACHE_MAX_ENTRIES ||
    audioCacheTotalBytes > CACHE_MAX_BYTES
  ) {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [k, entry] of audioResultCache) {
      if (entry.lastUsedAt < oldestTime) {
        oldestTime = entry.lastUsedAt;
        oldestKey = k;
      }
    }
    if (!oldestKey) break;
    const victim = audioResultCache.get(oldestKey);
    if (victim) audioCacheTotalBytes -= victim.byteSize;
    audioResultCache.delete(oldestKey);
  }
  if (audioCacheTotalBytes < 0) audioCacheTotalBytes = 0;
}

// Periodic background sweep so idle stale audio buffers are released automatically
const sweepTimer = setInterval(() => pruneAudioCache(), 5 * 60 * 1000);
if (typeof sweepTimer.unref === 'function') sweepTimer.unref();

export function getCachedTtsAudio(key: string, userId: number): CachedAudioEntry | null {
  pruneAudioCache();
  const entry = audioResultCache.get(key);
  if (!entry) return null;
  // Double-check strict user isolation
  if (entry.userId !== userId) return null;
  entry.lastUsedAt = Date.now();
  return entry;
}

function setCachedTtsAudio(entry: Omit<CachedAudioEntry, 'createdAt' | 'lastUsedAt' | 'byteSize'>): void {
  const byteSize = entry.audioBase64.length;
  // Never store a single gigantic merged response that would dominate cache
  if (byteSize > 10 * 1024 * 1024) return;
  const now = Date.now();
  const existing = audioResultCache.get(entry.key);
  if (existing) {
    audioCacheTotalBytes -= existing.byteSize;
  }
  audioResultCache.set(entry.key, {
    ...entry,
    createdAt: now,
    lastUsedAt: now,
    byteSize,
  });
  audioCacheTotalBytes += byteSize;
  pruneAudioCache(now);
}

export function getTtsCacheStats(): { entries: number; bytes: number } {
  pruneAudioCache();
  return { entries: audioResultCache.size, bytes: audioCacheTotalBytes };
}

export function clearTtsCacheForTest(): void {
  audioResultCache.clear();
  audioCacheTotalBytes = 0;
}

// ---------------------------------------------------------------------------
// WAV / 24kHz mono 16-bit PCM parsing, normalization & seamless concatenation
// ---------------------------------------------------------------------------

export interface WavMetadata {
  validWav: boolean;
  byteLength: number;
  sampleRate: number | null;
  channels: number | null;
  bitsPerSample: number | null;
  durationSec: number | null;
}

export interface ParsedWav {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  pcmData: Buffer;
}

export function parseWavPcm(buf: Buffer): ParsedWav | null {
  if (buf.length < 44) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataStart = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const payloadStart = offset + 8;
    if (chunkId === 'fmt ' && payloadStart + 16 <= buf.length) {
      channels = buf.readUInt16LE(payloadStart + 2);
      sampleRate = buf.readUInt32LE(payloadStart + 4);
      bitsPerSample = buf.readUInt16LE(payloadStart + 14);
    } else if (chunkId === 'data') {
      dataStart = payloadStart;
      dataSize = Math.min(chunkSize, Math.max(buf.length - payloadStart, 0));
      break;
    }
    // WAV subchunks are word-aligned (padded to even byte boundary)
    offset = payloadStart + chunkSize + (chunkSize % 2);
  }

  if (dataStart < 0 || !sampleRate || !channels || !bitsPerSample) return null;
  return {
    sampleRate,
    channels,
    bitsPerSample,
    pcmData: buf.subarray(dataStart, dataStart + dataSize),
  };
}

export function buildWavFromPcm(
  pcmData: Buffer,
  sampleRate = 24000,
  channels = 1,
  bitsPerSample = 16
): Buffer {
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM subchunk size
  header.writeUInt16LE(1, 20); // Linear PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcmData.length, 40);
  return Buffer.concat([header, pcmData]);
}

/**
 * Gently normalize 16-bit LE PCM loudness toward a consistent speech RMS target
 * so concatenated chunks maintain steady volume without clipping.
 */
export function normalizePcmLoudness(pcmData: Buffer, targetRms = 0.14): Buffer {
  const sampleCount = Math.floor(pcmData.length / 2);
  if (sampleCount < 64) return pcmData;

  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < sampleCount; i++) {
    const s = pcmData.readInt16LE(i * 2) / 32768;
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / sampleCount);
  if (rms < 0.008 || peak === 0) return pcmData;

  const rawGain = targetRms / rms;
  const maxSafeGain = 0.94 / peak;
  const gain = Math.max(0.65, Math.min(rawGain, maxSafeGain, 1.65));
  if (Math.abs(gain - 1) < 0.06) return pcmData;

  const out = Buffer.from(pcmData);
  for (let i = 0; i < sampleCount; i++) {
    const scaled = Math.round(out.readInt16LE(i * 2) * gain);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, scaled)), i * 2);
  }
  return out;
}

/**
 * Concatenate multiple compatible WAV buffers seamlessly (no artificial silence gap).
 */
export function concatWavBuffers(wavBuffers: Buffer[]): Buffer | null {
  if (wavBuffers.length === 0) return null;
  if (wavBuffers.length === 1) return wavBuffers[0];

  const parsedParts: ParsedWav[] = [];
  for (const buf of wavBuffers) {
    const parsed = parseWavPcm(buf);
    if (!parsed) return null;
    parsedParts.push(parsed);
  }
  const ref = parsedParts[0];
  for (const p of parsedParts) {
    if (
      p.sampleRate !== ref.sampleRate ||
      p.channels !== ref.channels ||
      p.bitsPerSample !== ref.bitsPerSample
    ) {
      return null;
    }
  }
  const pcmChunks =
    ref.bitsPerSample === 16
      ? parsedParts.map((p) => normalizePcmLoudness(p.pcmData))
      : parsedParts.map((p) => p.pcmData);
  return buildWavFromPcm(
    Buffer.concat(pcmChunks),
    ref.sampleRate,
    ref.channels,
    ref.bitsPerSample
  );
}

export function inspectWavMetadata(base64Data: string): WavMetadata {
  try {
    const buf = Buffer.from(base64Data, 'base64');
    const parsed = parseWavPcm(buf);
    if (!parsed) {
      return {
        validWav: false,
        byteLength: buf.length,
        sampleRate: null,
        channels: null,
        bitsPerSample: null,
        durationSec: null,
      };
    }
    const byteRate = parsed.sampleRate * parsed.channels * (parsed.bitsPerSample / 8);
    const durationSec =
      byteRate > 0 ? Math.round((parsed.pcmData.length / byteRate) * 100) / 100 : null;
    return {
      validWav: true,
      byteLength: buf.length,
      sampleRate: parsed.sampleRate,
      channels: parsed.channels,
      bitsPerSample: parsed.bitsPerSample,
      durationSec,
    };
  } catch {
    return {
      validWav: false,
      byteLength: 0,
      sampleRate: null,
      channels: null,
      bitsPerSample: null,
      durationSec: null,
    };
  }
}

// ---------------------------------------------------------------------------
// Error classification (distinguish fatal quota/key errors vs retryable transient)
// ---------------------------------------------------------------------------

export function isQuotaError(status: number, message: string): boolean {
  const m = message.toLowerCase();
  return (
    status === 429 ||
    m.includes('429') ||
    m.includes('resource_exhausted') ||
    m.includes('quota') ||
    m.includes('rate limit')
  );
}

export function isInvalidKeyError(status: number, message: string): boolean {
  const m = message.toLowerCase();
  return (
    status === 401 ||
    status === 403 ||
    m.includes('api_key_invalid') ||
    m.includes('api key not valid') ||
    m.includes('permission_denied') ||
    m.includes('unauthorized')
  );
}

export function isTooLongError(status: number, message: string): boolean {
  const m = message.toLowerCase();
  if (status !== 400 && status !== 413 && status !== 0) return false;
  return (
    m.includes('too long') ||
    m.includes('too large') ||
    m.includes('exceeds') ||
    m.includes('maximum') ||
    m.includes('byte') ||
    m.includes('token limit') ||
    m.includes('payload') ||
    m.includes('input length') ||
    m.includes('juda uzun')
  );
}

export function isTransientError(status: number, message: string): boolean {
  if (isInvalidKeyError(status, message) || isTooLongError(status, message)) return false;
  if (status === 408 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const m = message.toLowerCase();
  return (
    m.includes('timeout') ||
    m.includes('timed out') ||
    m.includes('econnreset') ||
    m.includes('etimedout') ||
    m.includes('enotfound') ||
    m.includes('socket hang up') ||
    m.includes('fetch failed') ||
    m.includes('unavailable') ||
    m.includes('internal error') ||
    m.includes('deadline exceeded')
  );
}

function extractErrorDetails(err: unknown): { status: number; message: string } {
  const obj = err as {
    status?: number;
    code?: number;
    message?: string;
    name?: string;
    error?: { code?: number; message?: string };
  };
  if (obj?.name === 'AbortError' || String(obj?.message || '').toUpperCase() === 'ABORTED') {
    return { status: 499, message: 'So‘rov bekor qilindi.' };
  }
  const status = Number(obj?.status || obj?.code || obj?.error?.code || 0);
  const message = String(obj?.message || obj?.error?.message || err || 'Noma’lum xatolik');
  return { status, message };
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new Error('ABORTED'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('ABORTED'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// ---------------------------------------------------------------------------
// Planning & Response types
// ---------------------------------------------------------------------------

export interface UzbekTtsSuccess {
  ok: true;
  audioBase64: string;
  mimeType: string;
  model: string;
  voice: TtsVoiceName;
  normalizedText: string;
  style: string;
  keyLabel: string;
  latencyMs: number;
  cacheHit: boolean;
  splitParts: number;
  wavMeta: WavMetadata;
}

export interface UzbekTtsFailure {
  ok: false;
  status: number;
  code: 'empty' | 'no_key' | 'quota' | 'invalid_key' | 'timeout' | 'too_long' | 'cancelled' | 'upstream';
  retryable: boolean;
  message: string;
  normalizedText: string;
  model: string;
}

export interface TtsChunkPlanItem extends TtsTextChunk {
  cached: boolean;
}

export interface TtsPlanResult {
  model: string;
  voice: TtsVoiceName;
  langVersion: string;
  totalChars: number;
  totalBytes: number;
  totalChunks: number;
  cachedCount: number;
  chunks: TtsChunkPlanItem[];
}

export function resolveVoice(agentId: UzbekAgentId, voiceOverride?: string): TtsVoiceName {
  return ALLOWED_TTS_VOICES.includes(voiceOverride as TtsVoiceName)
    ? (voiceOverride as TtsVoiceName)
    : AGENT_VOICE_MAP[agentId];
}

/**
 * Normalize full text (without truncation), split into optimal Uzbek chunks,
 * and report per-chunk cache hits strictly scoped to the requesting user.
 */
export function planUzbekSpeech(options: {
  userId: number;
  text: string;
  agentId: UzbekAgentId;
  voiceOverride?: string;
}): TtsPlanResult {
  const voice = resolveVoice(options.agentId, options.voiceOverride);
  const normalizedFull = normalizeUzbekForTts(options.text, { preserveParagraphs: true });
  const chunks = chunkTextForTts(normalizedFull);

  let cachedCount = 0;
  let totalChars = 0;
  let totalBytes = 0;

  const items: TtsChunkPlanItem[] = chunks.map((chunk) => {
    totalChars += chunk.charLength;
    totalBytes += chunk.byteLength;
    const style = buildUzbekSpeechStyle(chunk.text, options.agentId);
    const cacheKey = buildTtsCacheKey({
      userId: options.userId,
      normalizedText: chunk.text,
      voice,
      style,
    });
    const cached = Boolean(getCachedTtsAudio(cacheKey, options.userId));
    if (cached) cachedCount += 1;
    return { ...chunk, cached };
  });

  return {
    model: TTS_MODEL,
    voice,
    langVersion: TTS_LANG_VERSION,
    totalChars,
    totalBytes,
    totalChunks: items.length,
    cachedCount,
    chunks: items,
  };
}

// ---------------------------------------------------------------------------
// Upstream Gemini 3.8 TTS single call (with timeout & abort support)
// ---------------------------------------------------------------------------

async function callSingleGeminiTts(options: {
  apiKey: string;
  normalizedText: string;
  style: string;
  voice: TtsVoiceName;
  includeLanguageTag: boolean;
  signal?: AbortSignal;
}): Promise<
  | { ok: true; audioBase64: string; mimeType: string; latencyMs: number }
  | { ok: false; status: number; message: string; timedOut?: boolean; aborted?: boolean }
> {
  if (options.signal?.aborted) {
    return { ok: false, status: 499, message: 'So‘rov bekor qilindi.', aborted: true };
  }
  const start = performance.now();
  const timeoutController = new AbortController();
  let timedOut = false;

  const onParentAbort = () => timeoutController.abort();
  options.signal?.addEventListener('abort', onParentAbort, { once: true });

  const timer = setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, UPSTREAM_TIMEOUT_MS);

  try {
    const audioAi = getAudioAiClient(options.apiKey);
    const speechEntry = options.includeLanguageTag
      ? { language: 'uz-UZ', voice: options.voice }
      : { voice: options.voice };

    const callPromise = audioAi.interactions.create({
      model: TTS_MODEL,
      input: [
        {
          type: 'text',
          text: options.normalizedText,
          annotations: [
            {
              type: 'speech_metadata',
              style: options.style,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [speechEntry],
      },
      store: false,
    } as unknown as Parameters<typeof audioAi.interactions.create>[0]);

    const abortPromise = new Promise<never>((_resolve, reject) => {
      timeoutController.signal.addEventListener(
        'abort',
        () => reject(new Error(timedOut ? 'UPSTREAM_TIMEOUT' : 'ABORTED')),
        { once: true }
      );
    });

    const interaction = await Promise.race([callPromise, abortPromise]);

    const latencyMs = Math.round(performance.now() - start);
    const audio = (
      interaction as { output_audio?: { data?: string; mime_type?: string } }
    ).output_audio;

    if (!audio?.data) {
      return {
        ok: false,
        status: 502,
        message: 'Gemini TTS bo‘sh audio qaytardi.',
      };
    }

    return {
      ok: true,
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      latencyMs,
    };
  } catch (err) {
    if (options.signal?.aborted) {
      return { ok: false, status: 499, message: 'So‘rov bekor qilindi.', aborted: true };
    }
    if (timedOut || String((err as Error)?.message) === 'UPSTREAM_TIMEOUT') {
      return {
        ok: false,
        status: 504,
        message: 'Gemini TTS javobi juda uzoq cho‘zildi (timeout).',
        timedOut: true,
      };
    }
    const { status, message } = extractErrorDetails(err);
    return { ok: false, status, message: message.slice(0, 260) };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onParentAbort);
  }
}

async function callSingleKeyWithBackoff(options: {
  apiKey: string;
  normalizedText: string;
  style: string;
  voice: TtsVoiceName;
  signal?: AbortSignal;
}): Promise<
  | { ok: true; audioBase64: string; mimeType: string; latencyMs: number }
  | { ok: false; status: number; message: string; timedOut?: boolean; aborted?: boolean }
> {
  let attempt = 0;
  let lastRes:
    | { ok: false; status: number; message: string; timedOut?: boolean; aborted?: boolean }
    | null = null;

  while (attempt <= MAX_TRANSIENT_RETRIES) {
    if (options.signal?.aborted) {
      return { ok: false, status: 499, message: 'So‘rov bekor qilindi.', aborted: true };
    }

    let res = await callSingleGeminiTts({
      apiKey: options.apiKey,
      normalizedText: options.normalizedText,
      style: options.style,
      voice: options.voice,
      includeLanguageTag: true,
      signal: options.signal,
    });

    // Some v1beta voice configs reject explicit uz-UZ language tag; retry once relying on style prompt
    if (!res.ok && res.status === 400 && /language/i.test(res.message)) {
      res = await callSingleGeminiTts({
        apiKey: options.apiKey,
        normalizedText: options.normalizedText,
        style: options.style,
        voice: options.voice,
        includeLanguageTag: false,
        signal: options.signal,
      });
    }

    if (res.ok) return res;
    lastRes = res;

    if (res.aborted) return res;
    // Never retry quota / invalid-key / too-long errors on the same key
    if (
      isQuotaError(res.status, res.message) ||
      isInvalidKeyError(res.status, res.message) ||
      isTooLongError(res.status, res.message) ||
      !isTransientError(res.status, res.message)
    ) {
      return res;
    }

    if (attempt < MAX_TRANSIENT_RETRIES) {
      const jitter = Math.floor(Math.random() * 180);
      const waitMs = BASE_BACKOFF_MS * Math.pow(2, attempt) + jitter;
      try {
        await sleepAbortable(waitMs, options.signal);
      } catch {
        return { ok: false, status: 499, message: 'So‘rov bekor qilindi.', aborted: true };
      }
    }
    attempt += 1;
  }

  return lastRes ?? { ok: false, status: 502, message: 'TTS so‘rovi amalga oshmadi.' };
}

/**
 * Core single-chunk synthesis with user cache, per-user concurrency limit,
 * Gemini key pool rotation, backoff, and adaptive half-splitting if upstream
 * rejects the chunk as too large.
 */
async function synthesizeChunkInternal(options: {
  userId: number;
  normalizedText: string;
  agentId: UzbekAgentId;
  voice: TtsVoiceName;
  signal?: AbortSignal;
  splitDepth: number;
  skipNormalize?: boolean;
}): Promise<UzbekTtsSuccess | UzbekTtsFailure> {
  const normalizedText = options.skipNormalize
    ? options.normalizedText.trim()
    : normalizeUzbekForTts(options.normalizedText);

  if (!normalizedText) {
    return {
      ok: false,
      status: 400,
      code: 'empty',
      retryable: false,
      message: 'Ovozga aylantirish uchun matn bo‘sh.',
      normalizedText: '',
      model: TTS_MODEL,
    };
  }

  // If chunk exceeds our safe hard ceiling proactively, split & merge before calling API.
  if (
    options.splitDepth < MAX_SPLIT_DEPTH &&
    (normalizedText.length > TTS_LIMITS.hardMaxChunkChars ||
      Buffer.byteLength(normalizedText, 'utf8') > TTS_LIMITS.hardMaxChunkBytes)
  ) {
    const halves = splitChunkInHalf(normalizedText);
    if (halves) {
      return synthesizeSplitPair({ ...options, normalizedText, halves });
    }
  }

  const style = buildUzbekSpeechStyle(normalizedText, options.agentId);
  const cacheKey = buildTtsCacheKey({
    userId: options.userId,
    normalizedText,
    voice: options.voice,
    style,
  });

  const cached = getCachedTtsAudio(cacheKey, options.userId);
  if (cached) {
    return {
      ok: true,
      audioBase64: cached.audioBase64,
      mimeType: cached.mimeType,
      model: cached.model,
      voice: cached.voice,
      normalizedText: cached.normalizedText,
      style: cached.style,
      keyLabel: cached.keyLabel,
      latencyMs: 0,
      cacheHit: true,
      splitParts: 1,
      wavMeta: cached.wavMeta,
    };
  }

  try {
    await acquireUserSlot(options.userId, options.signal);
  } catch {
    return {
      ok: false,
      status: 499,
      code: 'cancelled',
      retryable: false,
      message: 'So‘rov bekor qilindi.',
      normalizedText,
      model: TTS_MODEL,
    };
  }

  try {
    const keys = await listGeminiKeysDecrypted(options.userId);
    const now = Date.now();
    const enabledKeys = keys.filter((k) => k.enabled && k.status !== 'invalid');
    const readyKeys = enabledKeys.filter(
      (k) => k.status !== 'cooldown' || !k.cooldownUntil || k.cooldownUntil.getTime() <= now
    );
    const coolingKeys = enabledKeys
      .filter((k) => k.status === 'cooldown' && k.cooldownUntil && k.cooldownUntil.getTime() > now)
      .sort((a, b) => (a.cooldownUntil?.getTime() ?? 0) - (b.cooldownUntil?.getTime() ?? 0));

    const candidates = [...readyKeys, ...coolingKeys];

    // Fallback to server GEMINI_API_KEY env var when user has no saved Gemini keys
    if (candidates.length === 0) {
      const envKey = getServerConfig().keys.geminiApiKey;
      if (!envKey) {
        return {
          ok: false,
          status: 503,
          code: 'no_key',
          retryable: false,
          message:
            'Faol Gemini API kaliti topilmadi. Sozlamalar → AI va Kalitlar bo‘limida kamida 1 ta kalit qo‘shing.',
          normalizedText,
          model: TTS_MODEL,
        };
      }
      const envRes = await callSingleKeyWithBackoff({
        apiKey: envKey,
        normalizedText,
        style,
        voice: options.voice,
        signal: options.signal,
      });

      if (envRes.ok) {
        const wavMeta = inspectWavMetadata(envRes.audioBase64);
        setCachedTtsAudio({
          key: cacheKey,
          userId: options.userId,
          audioBase64: envRes.audioBase64,
          mimeType: envRes.mimeType,
          model: TTS_MODEL,
          voice: options.voice,
          normalizedText,
          style,
          keyLabel: 'Server GEMINI_API_KEY',
          wavMeta,
        });
        return {
          ok: true,
          audioBase64: envRes.audioBase64,
          mimeType: envRes.mimeType,
          model: TTS_MODEL,
          voice: options.voice,
          normalizedText,
          style,
          keyLabel: 'Server GEMINI_API_KEY',
          latencyMs: envRes.latencyMs,
          cacheHit: false,
          splitParts: 1,
          wavMeta,
        };
      }

      if (envRes.aborted) {
        return {
          ok: false,
          status: 499,
          code: 'cancelled',
          retryable: false,
          message: 'So‘rov bekor qilindi.',
          normalizedText,
          model: TTS_MODEL,
        };
      }

      if (isTooLongError(envRes.status, envRes.message) && options.splitDepth < MAX_SPLIT_DEPTH) {
        const halves = splitChunkInHalf(normalizedText);
        if (halves) {
          return synthesizeSplitPair({ ...options, normalizedText, halves });
        }
      }

      await appendAgentLog(
        options.userId,
        'ERROR',
        'ai',
        `TTS (${TTS_MODEL}) xatoligi: ${envRes.message}`
      ).catch(() => {});

      const quota = isQuotaError(envRes.status, envRes.message);
      const invalid = isInvalidKeyError(envRes.status, envRes.message);
      return {
        ok: false,
        status: envRes.status || 502,
        code: quota
          ? 'quota'
          : invalid
            ? 'invalid_key'
            : envRes.timedOut
              ? 'timeout'
              : isTooLongError(envRes.status, envRes.message)
                ? 'too_long'
                : 'upstream',
        retryable: !quota && !invalid && isTransientError(envRes.status, envRes.message),
        message: quota
          ? 'Gemini TTS limiti (quota) tugadi. Biroz kutib qayta urinib ko‘ring yoki pullik kalit tanlang.'
          : invalid
            ? 'Gemini API kaliti noto‘g‘ri yoki ruxsat yo‘q.'
            : `O‘zbekcha TTS xatoligi: ${envRes.message}`,
        normalizedText,
        model: TTS_MODEL,
      };
    }

    let sawQuota = false;
    let sawInvalid = false;
    let sawTimeout = false;
    let sawTooLong = false;
    let lastErrorMessage = '';

    for (const keyItem of candidates) {
      if (options.signal?.aborted) {
        return {
          ok: false,
          status: 499,
          code: 'cancelled',
          retryable: false,
          message: 'So‘rov bekor qilindi.',
          normalizedText,
          model: TTS_MODEL,
        };
      }

      const res = await callSingleKeyWithBackoff({
        apiKey: keyItem.apiKey,
        normalizedText,
        style,
        voice: options.voice,
        signal: options.signal,
      });

      if (res.ok) {
        await markGeminiKeySuccess(keyItem.id).catch(() => {});
        const wavMeta = inspectWavMetadata(res.audioBase64);
        const keyLabel = `${keyItem.label} (${keyItem.keyMask})`;
        setCachedTtsAudio({
          key: cacheKey,
          userId: options.userId,
          audioBase64: res.audioBase64,
          mimeType: res.mimeType,
          model: TTS_MODEL,
          voice: options.voice,
          normalizedText,
          style,
          keyLabel,
          wavMeta,
        });
        return {
          ok: true,
          audioBase64: res.audioBase64,
          mimeType: res.mimeType,
          model: TTS_MODEL,
          voice: options.voice,
          normalizedText,
          style,
          keyLabel,
          latencyMs: res.latencyMs,
          cacheHit: false,
          splitParts: 1,
          wavMeta,
        };
      }

      if (res.aborted) {
        return {
          ok: false,
          status: 499,
          code: 'cancelled',
          retryable: false,
          message: 'So‘rov bekor qilindi.',
          normalizedText,
          model: TTS_MODEL,
        };
      }

      lastErrorMessage = res.message;

      // Adaptive split immediately on payload-size error (no point burning other keys!)
      if (isTooLongError(res.status, res.message)) {
        sawTooLong = true;
        if (options.splitDepth < MAX_SPLIT_DEPTH) {
          const halves = splitChunkInHalf(normalizedText);
          if (halves) {
            return synthesizeSplitPair({ ...options, normalizedText, halves });
          }
        }
        break;
      }

      const quotaHit = isQuotaError(res.status, res.message);
      const invalidHit = isInvalidKeyError(res.status, res.message);
      if (quotaHit) sawQuota = true;
      if (invalidHit) sawInvalid = true;
      if (res.timedOut) sawTimeout = true;

      if (quotaHit) {
        await markGeminiKeyFailure(
          keyItem.id,
          'cooldown',
          'TTS limiti tugadi — 60s kutishda',
          60
        ).catch(() => {});
        await appendAgentLog(
          options.userId,
          'WARNING',
          'ai',
          `${keyItem.label} (${keyItem.keyMask}) TTS limiti tugadi — keyingi kalitga o‘tilmoqda.`
        ).catch(() => {});
      } else if (invalidHit) {
        await markGeminiKeyFailure(
          keyItem.id,
          'invalid',
          'API kalit noto‘g‘ri yoki ruxsat yo‘q'
        ).catch(() => {});
        await appendAgentLog(
          options.userId,
          'ERROR',
          'ai',
          `${keyItem.label} (${keyItem.keyMask}) TTS uchun yaroqsiz deb belgilandi.`
        ).catch(() => {});
      } else {
        await appendAgentLog(
          options.userId,
          'ERROR',
          'ai',
          `TTS (${TTS_MODEL}) xatoligi (${keyItem.label}): ${res.message}`
        ).catch(() => {});
      }
    }

    if (sawTooLong) {
      return {
        ok: false,
        status: 400,
        code: 'too_long',
        retryable: false,
        message: 'Ushbu matn qismini qisqartirib bo‘lmadi.',
        normalizedText,
        model: TTS_MODEL,
      };
    }

    if (sawQuota && !sawTimeout) {
      return {
        ok: false,
        status: 429,
        code: 'quota',
        retryable: false,
        message:
          'Barcha faol Gemini API kalitlarining TTS limiti (quota) tugadi. Biroz kuting yoki yangi kalit qo‘shing.',
        normalizedText,
        model: TTS_MODEL,
      };
    }

    if (sawInvalid && !sawQuota && !sawTimeout) {
      return {
        ok: false,
        status: 403,
        code: 'invalid_key',
        retryable: false,
        message: 'Gemini API kalitlari yaroqsiz yoki ruxsat berilmagan.',
        normalizedText,
        model: TTS_MODEL,
      };
    }

    return {
      ok: false,
      status: sawTimeout ? 504 : 502,
      code: sawTimeout ? 'timeout' : 'upstream',
      retryable: true,
      message: sawTimeout
        ? 'Gemini TTS serveri vaqtida javob bermadi (timeout). Qayta urinib ko‘ring.'
        : `TTS so‘rovida xatolik yuz berdi: ${lastErrorMessage || 'Noma’lum xatolik'}`,
      normalizedText,
      model: TTS_MODEL,
    };
  } finally {
    releaseUserSlot(options.userId);
  }
}

async function synthesizeSplitPair(options: {
  userId: number;
  normalizedText: string;
  agentId: UzbekAgentId;
  voice: TtsVoiceName;
  signal?: AbortSignal;
  splitDepth: number;
  halves: [string, string];
}): Promise<UzbekTtsSuccess | UzbekTtsFailure> {
  const [leftText, rightText] = options.halves;
  const left = await synthesizeChunkInternal({
    userId: options.userId,
    normalizedText: leftText,
    agentId: options.agentId,
    voice: options.voice,
    signal: options.signal,
    splitDepth: options.splitDepth + 1,
    skipNormalize: true,
  });
  if (!left.ok) return left;

  const right = await synthesizeChunkInternal({
    userId: options.userId,
    normalizedText: rightText,
    agentId: options.agentId,
    voice: options.voice,
    signal: options.signal,
    splitDepth: options.splitDepth + 1,
    skipNormalize: true,
  });
  if (!right.ok) return right;

  const merged = concatWavBuffers([
    Buffer.from(left.audioBase64, 'base64'),
    Buffer.from(right.audioBase64, 'base64'),
  ]);
  if (!merged) {
    // Graceful fallback: return left chunk metadata error if PCM formats mismatched
    return {
      ok: false,
      status: 502,
      code: 'upstream',
      retryable: true,
      message: 'Ajratilgan audio qismlarini birlashtirib bo‘lmadi.',
      normalizedText: options.normalizedText,
      model: TTS_MODEL,
    };
  }

  const audioBase64 = merged.toString('base64');
  const wavMeta = inspectWavMetadata(audioBase64);
  const style = buildUzbekSpeechStyle(options.normalizedText, options.agentId);
  const cacheKey = buildTtsCacheKey({
    userId: options.userId,
    normalizedText: options.normalizedText,
    voice: options.voice,
    style,
  });
  setCachedTtsAudio({
    key: cacheKey,
    userId: options.userId,
    audioBase64,
    mimeType: 'audio/wav',
    model: TTS_MODEL,
    voice: options.voice,
    normalizedText: options.normalizedText,
    style,
    keyLabel: right.keyLabel || left.keyLabel,
    wavMeta,
  });

  return {
    ok: true,
    audioBase64,
    mimeType: 'audio/wav',
    model: TTS_MODEL,
    voice: options.voice,
    normalizedText: options.normalizedText,
    style,
    keyLabel: right.keyLabel || left.keyLabel,
    latencyMs: left.latencyMs + right.latencyMs,
    cacheHit: left.cacheHit && right.cacheHit,
    splitParts: left.splitParts + right.splitParts,
    wavMeta,
  };
}

/**
 * Synthesize a single text chunk (with cache, backoff, failover, and adaptive split).
 */
export async function synthesizeUzbekSpeechChunk(options: {
  userId: number;
  text: string;
  agentId: UzbekAgentId;
  voiceOverride?: string;
  alreadyNormalized?: boolean;
  signal?: AbortSignal;
}): Promise<UzbekTtsSuccess | UzbekTtsFailure> {
  const voice = resolveVoice(options.agentId, options.voiceOverride);
  return synthesizeChunkInternal({
    userId: options.userId,
    normalizedText: options.text,
    agentId: options.agentId,
    voice,
    signal: options.signal,
    splitDepth: 0,
    skipNormalize: options.alreadyNormalized,
  });
}

/**
 * Backward-compatible endpoint helper: automatically chunks arbitrarily long text
 * and merges all compatible 24 kHz mono 16-bit WAV segments into a single WAV file
 * so callers never hit a hard "Matn juda uzun" rejection.
 */
export async function synthesizeUzbekSpeechWithFailover(options: {
  userId: number;
  text: string;
  agentId: UzbekAgentId;
  voiceOverride?: string;
  signal?: AbortSignal;
}): Promise<UzbekTtsSuccess | UzbekTtsFailure> {
  const plan = planUzbekSpeech({
    userId: options.userId,
    text: options.text,
    agentId: options.agentId,
    voiceOverride: options.voiceOverride,
  });

  if (plan.totalChunks === 0) {
    return {
      ok: false,
      status: 400,
      code: 'empty',
      retryable: false,
      message: 'Ovozga aylantirish uchun matn bo‘sh.',
      normalizedText: '',
      model: TTS_MODEL,
    };
  }

  if (plan.totalChunks === 1) {
    return synthesizeChunkInternal({
      userId: options.userId,
      normalizedText: plan.chunks[0].text,
      agentId: options.agentId,
      voice: plan.voice,
      signal: options.signal,
      splitDepth: 0,
      skipNormalize: true,
    });
  }

  const buffers: Buffer[] = [];
  let totalLatency = 0;
  let totalSplitParts = 0;
  let allCacheHit = true;
  let lastKeyLabel = '';

  for (const chunk of plan.chunks) {
    const res = await synthesizeChunkInternal({
      userId: options.userId,
      normalizedText: chunk.text,
      agentId: options.agentId,
      voice: plan.voice,
      signal: options.signal,
      splitDepth: 0,
      skipNormalize: true,
    });
    if (!res.ok) return res;
    buffers.push(Buffer.from(res.audioBase64, 'base64'));
    totalLatency += res.latencyMs;
    totalSplitParts += res.splitParts;
    if (!res.cacheHit) allCacheHit = false;
    lastKeyLabel = res.keyLabel;
  }

  const merged = concatWavBuffers(buffers);
  if (!merged) {
    return {
      ok: false,
      status: 502,
      code: 'upstream',
      retryable: false,
      message: 'Uzun matn audio qismlarini birlashtirib bo‘lmadi.',
      normalizedText: plan.chunks.map((c) => c.text).join(' '),
      model: TTS_MODEL,
    };
  }

  const audioBase64 = merged.toString('base64');
  return {
    ok: true,
    audioBase64,
    mimeType: 'audio/wav',
    model: TTS_MODEL,
    voice: plan.voice,
    normalizedText: plan.chunks.map((c) => c.text).join(' '),
    style: buildUzbekSpeechStyle(plan.chunks[0].text, options.agentId),
    keyLabel: lastKeyLabel,
    latencyMs: totalLatency,
    cacheHit: allCacheHit,
    splitParts: totalSplitParts,
    wavMeta: inspectWavMetadata(audioBase64),
  };
}

/**
 * Low-latency live PCM streaming for Uzbek Neural TTS (`audio/l16`, 24kHz, mono, 16-bit LE).
 * Emits raw PCM base64 chunks as soon as Gemini produces them; hits cache instantaneously when warm.
 */
export async function streamUzbekSpeechPcm(options: {
  userId: number;
  text: string;
  agentId: UzbekAgentId;
  voiceOverride?: string;
  signal?: AbortSignal;
  onPcmChunk: (base64Pcm: string) => void;
}): Promise<
  | { ok: true; voice: TtsVoiceName; model: string; cacheHit: boolean; latencyMs: number }
  | { ok: false; status: number; message: string }
> {
  const start = performance.now();
  const normalizedText = normalizeUzbekForTts(options.text);
  if (!normalizedText) {
    return { ok: false, status: 400, message: 'Ovozga aylantirish uchun matn bo‘sh.' };
  }

  const voice = resolveVoice(options.agentId, options.voiceOverride);
  const style = buildUzbekSpeechStyle(normalizedText, options.agentId);
  const cacheKey = buildTtsCacheKey({
    userId: options.userId,
    normalizedText,
    voice,
    style,
  });

  // 1) Serve cached audio immediately as raw PCM (strip 44-byte RIFF header)
  const cached = getCachedTtsAudio(cacheKey, options.userId);
  if (cached) {
    const wavBuf = Buffer.from(cached.audioBase64, 'base64');
    const parsed = parseWavPcm(wavBuf);
    const pcmBuf = parsed ? parsed.pcmData : wavBuf.subarray(Math.min(44, wavBuf.length));
    if (pcmBuf.length > 0 && !options.signal?.aborted) {
      // Slice into manageable SSE chunks (~48KB ≈ 1s @ 24kHz 16-bit mono)
      const sliceSize = 48_000;
      for (let off = 0; off < pcmBuf.length; off += sliceSize) {
        if (options.signal?.aborted) break;
        options.onPcmChunk(pcmBuf.subarray(off, off + sliceSize).toString('base64'));
      }
      return {
        ok: true,
        voice: cached.voice,
        model: cached.model,
        cacheHit: true,
        latencyMs: 0,
      };
    }
  }

  // 2) Gather rotating keys + env fallback
  const keys = await listGeminiKeysDecrypted(options.userId);
  const now = Date.now();
  const enabledKeys = keys.filter((k) => k.enabled && k.status !== 'invalid');
  const readyKeys = enabledKeys.filter(
    (k) => k.status !== 'cooldown' || !k.cooldownUntil || k.cooldownUntil.getTime() <= now
  );
  const envKey = getServerConfig().keys.geminiApiKey;
  const candidates: Array<{ id?: number; label: string; apiKey: string }> = [
    ...readyKeys.map((k) => ({ id: k.id, label: `${k.label} (${k.keyMask})`, apiKey: k.apiKey })),
  ];
  if (candidates.length === 0 && envKey) {
    candidates.push({ label: 'Server GEMINI_API_KEY', apiKey: envKey });
  }
  if (candidates.length === 0) {
    return { ok: false, status: 400, message: 'Faol Gemini API kaliti topilmadi.' };
  }

  try {
    await acquireUserSlot(options.userId, options.signal);
  } catch {
    return { ok: false, status: 499, message: 'So‘rov bekor qilindi.' };
  }

  try {
    for (const candidate of candidates) {
      if (options.signal?.aborted) return { ok: false, status: 499, message: 'Bekor qilindi.' };
      const pcmBuffers: Buffer[] = [];
      let emitted = false;
      try {
        const audioAi = getAudioAiClient(candidate.apiKey);
        const stream = await audioAi.interactions.create({
          model: TTS_MODEL,
          input: [
            {
              type: 'text',
              text: normalizedText,
              annotations: [
                {
                  type: 'speech_metadata',
                  style,
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [{ language: 'uz-UZ', voice }],
          },
          stream: true,
          store: false,
        } as unknown as Parameters<typeof audioAi.interactions.create>[0]);

        for await (const event of stream as AsyncIterable<{
          event_type?: string;
          delta?: { type?: string; data?: string };
        }>) {
          if (options.signal?.aborted) break;
          if (event?.event_type === 'step.delta' && event?.delta?.type === 'audio' && event.delta.data) {
            emitted = true;
            pcmBuffers.push(Buffer.from(event.delta.data, 'base64'));
            options.onPcmChunk(event.delta.data);
          }
        }

        if (pcmBuffers.length > 0) {
          const fullPcm = Buffer.concat(pcmBuffers);
          const wav = buildWavFromPcm(fullPcm, 24000, 1, 16);
          const audioBase64 = wav.toString('base64');
          setCachedTtsAudio({
            key: cacheKey,
            userId: options.userId,
            audioBase64,
            mimeType: 'audio/wav',
            model: TTS_MODEL,
            voice,
            normalizedText,
            style,
            keyLabel: candidate.label,
            wavMeta: inspectWavMetadata(audioBase64),
          });
          if (candidate.id) await markGeminiKeySuccess(candidate.id).catch(() => {});
          return {
            ok: true,
            voice,
            model: TTS_MODEL,
            cacheHit: false,
            latencyMs: Math.round(performance.now() - start),
          };
        }
      } catch (err) {
        const msg = String((err as { message?: string })?.message || err || 'TTS error');
        const status = Number((err as { status?: number })?.status || 0);
        if (emitted) {
          return { ok: false, status: 502, message: msg.slice(0, 180) };
        }
        if (candidate.id && isQuotaError(status, msg)) {
          await markGeminiKeyFailure(candidate.id, 'cooldown', 'TTS limiti tugadi', 60).catch(() => {});
        } else if (candidate.id && isInvalidKeyError(status, msg)) {
          await markGeminiKeyFailure(candidate.id, 'invalid', 'API kalit yaroqsiz').catch(() => {});
        }
      }
    }
    return { ok: false, status: 502, message: 'Live Uzbek TTS oqimini ochib bo‘lmadi.' };
  } finally {
    releaseUserSlot(options.userId);
  }
}

