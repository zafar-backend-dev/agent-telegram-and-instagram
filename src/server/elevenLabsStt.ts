import {
  getGlobalEnvValueSync,
  listEnvVariablesPublic,
  loadEnvVariablesFromDb,
  upsertEnvVariable,
} from '../db/envVariablesStore.ts';
import { appendDiagnosticLog } from '../db/agentSecrets.ts';
import { transcribeUzbekAudio } from './uzbekTts.ts';

export const DEFAULT_ELEVENLABS_STT_MODEL = 'scribe_v1';
export const ALLOWED_ELEVENLABS_STT_MODELS = new Set([
  'scribe_v1',
  'scribe_v1_experimental',
  'scribe_v2',
]);

const ELEVENLABS_STT_ENDPOINT = 'https://api.elevenlabs.io/v1/speech-to-text';
const ELEVENLABS_USER_ENDPOINT = 'https://api.elevenlabs.io/v1/user';
const CONFIG_CACHE_TTL_MS = 30_000;

interface CachedElevenLabsConfig {
  fetchedAt: number;
  apiKey: string;
  sttModel: string;
  updatedAt: string | null;
}

let configCache: CachedElevenLabsConfig | null = null;

export function invalidateElevenLabsConfigCache(): void {
  configCache = null;
}

export function maskElevenLabsKey(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

function normalizeSttModel(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (clean && ALLOWED_ELEVENLABS_STT_MODELS.has(clean)) {
    return clean;
  }
  return DEFAULT_ELEVENLABS_STT_MODEL;
}

function extensionForMime(mimeType: string): string {
  const base = mimeType.split(';')[0].trim().toLowerCase();
  if (base.includes('wav')) return 'wav';
  if (base.includes('ogg')) return 'ogg';
  if (base.includes('mp4') || base.includes('m4a')) return 'm4a';
  if (base.includes('mpeg') || base.includes('mp3')) return 'mp3';
  if (base.includes('flac')) return 'flac';
  return 'webm';
}

/**
 * Loads ElevenLabs API key & STT model strictly from DB (`enviroment_variables`),
 * using a short 30s TTL cache so Admin Panel updates apply immediately without restart.
 */
export async function getElevenLabsConfigFromDb(forceRefresh = false): Promise<{
  apiKey: string;
  sttModel: string;
  updatedAt: string | null;
}> {
  const now = Date.now();
  if (!forceRefresh && configCache && now - configCache.fetchedAt < CONFIG_CACHE_TTL_MS) {
    return {
      apiKey: configCache.apiKey,
      sttModel: configCache.sttModel,
      updatedAt: configCache.updatedAt,
    };
  }

  await loadEnvVariablesFromDb(forceRefresh).catch(() => {});
  const apiKey = (getGlobalEnvValueSync('ELEVENLABS_API_KEY') || '').trim();
  const sttModel = normalizeSttModel(getGlobalEnvValueSync('ELEVENLABS_STT_MODEL'));

  let updatedAt: string | null = null;
  try {
    const pub = await listEnvVariablesPublic();
    const row = pub.items.find((i) => i.key === 'ELEVENLABS_API_KEY');
    updatedAt = row?.updatedAt ?? null;
  } catch {
    updatedAt = null;
  }

  configCache = {
    fetchedAt: now,
    apiKey,
    sttModel,
    updatedAt,
  };

  return { apiKey, sttModel, updatedAt };
}

export async function getElevenLabsSttStatus(): Promise<{
  isConfigured: boolean;
  maskedKey: string;
  sttModel: string;
  updatedAt: string | null;
}> {
  const cfg = await getElevenLabsConfigFromDb(true);
  return {
    isConfigured: Boolean(cfg.apiKey),
    maskedKey: maskElevenLabsKey(cfg.apiKey),
    sttModel: cfg.sttModel,
    updatedAt: cfg.updatedAt,
  };
}

export async function saveElevenLabsSttSettings(params: {
  apiKey?: string;
  sttModel?: string;
  updatedBy: string;
}): Promise<{
  isConfigured: boolean;
  maskedKey: string;
  sttModel: string;
  updatedAt: string | null;
}> {
  if (typeof params.apiKey === 'string') {
    const trimmedKey = params.apiKey.trim();
    if (trimmedKey.length > 0 && trimmedKey.length < 12) {
      throw new Error('ElevenLabs API kaliti juda qisqa (kamida 12 belgi bo‘lishi kerak).');
    }
    await upsertEnvVariable({
      key: 'ELEVENLABS_API_KEY',
      value: trimmedKey,
      isSecret: true,
      category: 'ai',
      description: 'ElevenLabs Speech-to-Text (scribe_v1) API kaliti',
      updatedBy: params.updatedBy,
    });
  }

  if (typeof params.sttModel === 'string' && params.sttModel.trim()) {
    const model = params.sttModel.trim();
    if (!ALLOWED_ELEVENLABS_STT_MODELS.has(model)) {
      throw new Error(
        `Noto‘g‘ri ElevenLabs STT modeli: "${model}". Ruxsat etilgan: ${Array.from(ALLOWED_ELEVENLABS_STT_MODELS).join(', ')}`
      );
    }
    await upsertEnvVariable({
      key: 'ELEVENLABS_STT_MODEL',
      value: model,
      isSecret: false,
      category: 'ai',
      description: 'ElevenLabs STT modeli (standart: scribe_v1)',
      updatedBy: params.updatedBy,
    });
  }

  invalidateElevenLabsConfigCache();
  return getElevenLabsSttStatus();
}

export async function testElevenLabsApiKey(rawApiKey?: string): Promise<{
  ok: boolean;
  status: number;
  tier?: string;
  message: string;
}> {
  let keyToTest = (rawApiKey || '').trim();
  if (!keyToTest) {
    const cfg = await getElevenLabsConfigFromDb(true);
    keyToTest = cfg.apiKey;
  }

  if (!keyToTest) {
    return {
      ok: false,
      status: 400,
      message: 'Tekshirish uchun ElevenLabs API kaliti kiritilmagan.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(ELEVENLABS_USER_ENDPOINT, {
      method: 'GET',
      headers: {
        'xi-api-key': keyToTest,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (res.ok) {
      let tier = '';
      try {
        const json = (await res.json()) as {
          subscription?: { tier?: string; character_count?: number; character_limit?: number };
        };
        tier = json?.subscription?.tier ? String(json.subscription.tier) : '';
      } catch {
        // Ignore optional body parsing errors
      }
      return {
        ok: true,
        status: res.status,
        tier: tier || undefined,
        message: tier
          ? `ElevenLabs API kaliti muvaffaqiyatli tasdiqlandi (tarif: ${tier}).`
          : 'ElevenLabs API kaliti muvaffaqiyatli tasdiqlandi.',
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status: res.status,
        message: 'ElevenLabs API kaliti noto‘g‘ri yoki ruxsati yo‘q (401/403).',
      };
    }
    if (res.status === 429) {
      return {
        ok: false,
        status: 429,
        message: 'ElevenLabs so‘rov limiti to‘lgan (429). Birozdan keyin qayta tekshiring.',
      };
    }
    return {
      ok: false,
      status: res.status,
      message: `ElevenLabs API xatosi (${res.status}).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Tarmoq xatosi';
    return {
      ok: false,
      status: 503,
      message: `ElevenLabs serveriga ulanib bo‘lmadi: ${msg}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function transcribeWithElevenLabs(options: {
  audioBuffer: Buffer;
  mimeType: string;
  fileName?: string;
  languageCode?: string;
  signal?: AbortSignal;
}): Promise<
  | { ok: true; text: string; model: string; latencyMs: number }
  | { ok: false; status: number; unconfigured?: boolean; message: string }
> {
  const start = performance.now();
  const cfg = await getElevenLabsConfigFromDb(false);
  if (!cfg.apiKey) {
    return {
      ok: false,
      status: 503,
      unconfigured: true,
      message: 'ElevenLabs API kaliti DB da sozlanmagan.',
    };
  }

  const cleanMime = (options.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
  const ext = extensionForMime(cleanMime);
  const safeFileName = (options.fileName || `voice.${ext}`).trim() || `voice.${ext}`;
  const langCode = (options.languageCode || 'uz').trim().slice(0, 8) || 'uz';

  const form = new FormData();
  const blob = new Blob([new Uint8Array(options.audioBuffer)], { type: cleanMime });
  form.append('file', blob, safeFileName);
  form.append('model_id', cfg.sttModel);
  form.append('language_code', langCode);

  const timeoutCtrl = new AbortController();
  const timer = setTimeout(() => timeoutCtrl.abort(), 18_000);
  const onExternalAbort = () => timeoutCtrl.abort();
  options.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const res = await fetch(ELEVENLABS_STT_ENDPOINT, {
      method: 'POST',
      headers: {
        'xi-api-key': cfg.apiKey,
      },
      body: form,
      signal: timeoutCtrl.signal,
    });

    const latencyMs = Math.round(performance.now() - start);
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status,
        message: errText.slice(0, 220) || `ElevenLabs STT xatosi (${res.status})`,
      };
    }

    const data = (await res.json()) as { text?: string };
    const text = typeof data?.text === 'string' ? data.text.trim() : '';
    return {
      ok: true,
      text,
      model: cfg.sttModel,
      latencyMs,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ElevenLabs STT tarmoq xatosi';
    return {
      ok: false,
      status: options.signal?.aborted ? 499 : 503,
      message: msg.slice(0, 220),
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Unified Speech-to-Text router for ALL 4 agents (Javlon, Madina, Sardor, Aziz):
 *  1) Primary: ElevenLabs STT (`scribe_v1`, key loaded dynamically from DB)
 *  2) Automatic silent fallback: Gemini STT (`transcribeUzbekAudio`, `stt` scope)
 */
export async function transcribeSpeechWithFallback(options: {
  userId: number;
  audioBuffer: Buffer;
  mimeType: string;
  fileName?: string;
  language?: string;
  signal?: AbortSignal;
}): Promise<
  | {
      ok: true;
      text: string;
      provider: 'elevenlabs' | 'gemini';
      model: string;
      latencyMs: number;
    }
  | { ok: false; status: number; message: string }
> {
  if (!options.audioBuffer || options.audioBuffer.length < 100) {
    return {
      ok: true,
      text: '',
      provider: 'elevenlabs',
      model: DEFAULT_ELEVENLABS_STT_MODEL,
      latencyMs: 0,
    };
  }

  const languageCode =
    options.language === 'en'
      ? 'en'
      : options.language === 'ru'
        ? 'ru'
        : options.language === 'tr'
          ? 'tr'
          : 'uz';

  // 1. Primary: ElevenLabs Speech-to-Text
  const elRes = await transcribeWithElevenLabs({
    audioBuffer: options.audioBuffer,
    mimeType: options.mimeType,
    fileName: options.fileName,
    languageCode,
    signal: options.signal,
  });

  if (elRes.ok) {
    void appendDiagnosticLog(
      options.userId,
      'SUCCESS',
      'stt',
      `ElevenLabs STT OK: model=${elRes.model} lang=${languageCode} len=${elRes.text.length} latencyMs=${elRes.latencyMs}`
    );
    return {
      ok: true,
      text: elRes.text,
      provider: 'elevenlabs',
      model: elRes.model,
      latencyMs: elRes.latencyMs,
    };
  }

  if (elRes.status === 499 || options.signal?.aborted) {
    return { ok: false, status: 499, message: 'So‘rov bekor qilindi.' };
  }

  // 2. Automatic fallback to Gemini STT (`stt` scope) on unconfigured, 401/403, 429, 503, or network failure
  if (!elRes.unconfigured) {
    void appendDiagnosticLog(
      options.userId,
      'WARNING',
      'stt',
      `ElevenLabs STT xatosi (status=${elRes.status}) — Gemini STT zaxirasiga o‘tildi: ${elRes.message}`
    );
  }

  const geminiRes = await transcribeUzbekAudio({
    userId: options.userId,
    audioBase64: options.audioBuffer.toString('base64'),
    mimeType: options.mimeType,
    language: options.language,
    signal: options.signal,
  });

  if (geminiRes.ok) {
    return {
      ok: true,
      text: geminiRes.text,
      provider: 'gemini',
      model: geminiRes.model,
      latencyMs: geminiRes.latencyMs,
    };
  }

  return geminiRes;
}
