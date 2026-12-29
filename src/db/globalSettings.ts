import { desc, eq } from 'drizzle-orm';
import { getServerConfig } from '../../const.js';
import { decryptSecretDetailed, maskSecret } from '../server/crypto.ts';
import { normalizeOmniRouteModel } from '../server/urlSafety.ts';
import { db, isDatabaseConfigured } from './index.ts';
import { aiSettings } from './schema.ts';
import type { AiProviderMode, LogLevel } from '../types.ts';

type DiagLogFn = (
  userId: number | null | undefined,
  level: LogLevel,
  moduleName: string,
  message: string
) => Promise<void>;

let globalDiagLogger: DiagLogFn | null = null;
export function registerGlobalSettingsLogger(fn: DiagLogFn): void {
  globalDiagLogger = fn;
}

function logAiSettings(level: LogLevel, message: string, userId?: number | null): void {
  const line = `[ai_settings] [${level}] ${message}`;
  if (level === 'ERROR') console.error(line);
  else if (level === 'WARNING') console.warn(line);
  else console.log(line);
  if (globalDiagLogger) {
    void globalDiagLogger(userId, level, 'ai_settings', message);
  }
}

export interface GlobalTtsConfig {
  enabled: boolean;
  model: string;
  language: string;
  voices: {
    commander: string;
    analyst: string;
    scout: string;
    sentinel: string;
  };
}

export interface GlobalGeminiKeyEntry {
  id?: string;
  label: string;
  apiKey: string;
  keyMask: string;
  enabled: boolean;
  status: 'active' | 'cooldown' | 'invalid' | 'disabled';
  sortOrder: number;
}

export interface GlobalTelegramConfig {
  appId: number | null;
  appHash: string;
  session: string;
}

export interface GlobalAiSettingsResolved {
  source: 'database' | 'env_default';
  userId: string;
  providerMode: AiProviderMode;
  omniRouteUrl: string;
  omniRouteApiKey: string;
  omniRouteApiKeyMask: string;
  omniRouteModel: string;
  geminiModel: string;
  geminiApiKeys: GlobalGeminiKeyEntry[];
  ttsConfig: GlobalTtsConfig;
  telegram: GlobalTelegramConfig;
  updatedAt: string | null;
}

export interface GlobalAiSettingsAdminPublic {
  source: 'database' | 'env_default';
  readOnly: true;
  providerMode: AiProviderMode;
  omniRouteUrl: string;
  omniRouteApiKeyConfigured: boolean;
  omniRouteApiKeyMask: string;
  omniRouteModel: string;
  geminiModel: string;
  geminiApiKeysCount: number;
  geminiApiKeys: Array<{
    label: string;
    keyMask: string;
    enabled: boolean;
    status: string;
  }>;
  ttsConfig: GlobalTtsConfig;
  telegram: {
    appIdConfigured: boolean;
    appHashConfigured: boolean;
    sessionConfigured: boolean;
  };
  updatedAt: string | null;
}

const DEFAULT_TTS_CONFIG: GlobalTtsConfig = {
  enabled: true,
  model: 'gemini-3.8-flash-tts',
  language: 'uz-UZ',
  voices: {
    commander: 'Charon',
    analyst: 'Zephyr',
    scout: 'Puck',
    sentinel: 'Fenrir',
  },
};

function decodeMaybeEncrypted(raw: unknown, contextLabel: string): { value: string; error?: string; encoding?: string; keyMode?: string } {
  if (typeof raw !== 'string') return { value: '', error: 'Qiymat satr emas' };
  const trimmed = raw.trim();
  if (!trimmed) return { value: '', error: 'Qiymat bo‘sh' };
  if (trimmed.startsWith('v1:')) {
    const res = decryptSecretDetailed(trimmed);
    if (!res.ok) {
      logAiSettings('ERROR', `Deshifrlash xatosi (${contextLabel}): ${res.reason || 'noma’lum xatolik'}`);
      return { value: '', error: res.reason || 'Deshifrlash xatosi', encoding: res.encoding };
    }
    return { value: res.value.trim(), encoding: res.encoding, keyMode: res.keyMode };
  }
  return { value: trimmed, encoding: 'plain', keyMode: 'plain' };
}

function parseProviderMode(raw: unknown): AiProviderMode {
  if (raw === 'omniroute' || raw === 'gemini_pool' || raw === 'auto') return raw;
  return 'gemini_pool';
}

interface ParsedGeminiKeysSummary {
  keys: GlobalGeminiKeyEntry[];
  totalRaw: number;
  skippedDisabled: number;
  skippedCooldown: number;
  skippedInvalid: number;
  decryptFailed: number;
  details: string[];
}

function parseGeminiApiKeys(raw: unknown): ParsedGeminiKeysSummary {
  if (!Array.isArray(raw)) {
    return {
      keys: [],
      totalRaw: 0,
      skippedDisabled: 0,
      skippedCooldown: 0,
      skippedInvalid: 0,
      decryptFailed: 0,
      details: ['gemini_api_keys massiv emas'],
    };
  }
  const out: GlobalGeminiKeyEntry[] = [];
  let skippedDisabled = 0;
  let skippedCooldown = 0;
  let skippedInvalid = 0;
  let decryptFailed = 0;
  const details: string[] = [];

  raw.forEach((entry, idx) => {
    if (typeof entry === 'string') {
      const dec = decodeMaybeEncrypted(entry, `gemini_api_keys[${idx}]`);
      if (!dec.value) {
        decryptFailed += 1;
        details.push(`#${idx}:decrypt_fail`);
        return;
      }
      const mask = maskSecret(dec.value);
      out.push({
        id: `global-${idx}`,
        label: `Global #${idx + 1}`,
        apiKey: dec.value,
        keyMask: mask,
        enabled: true,
        status: 'active',
        sortOrder: idx,
      });
      details.push(`Global #${idx + 1}(${mask}):ok/${dec.encoding}/${dec.keyMode}`);
      return;
    }
    if (!entry || typeof entry !== 'object') {
      skippedInvalid += 1;
      return;
    }
    const obj = entry as Record<string, unknown>;
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : typeof obj.id === 'number'
        ? String(obj.id)
        : `global-${idx}`;
    const label =
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim().slice(0, 60)
        : `Global #${idx + 1}`;
    const providedMask =
      typeof obj.keyMask === 'string' && obj.keyMask.trim()
        ? obj.keyMask.trim()
        : typeof obj.key_mask === 'string' && obj.key_mask.trim()
        ? obj.key_mask.trim()
        : '';
    const enabled = obj.enabled === true;
    const statusRaw = typeof obj.status === 'string' ? obj.status.trim().toLowerCase() : 'active';
    const status: GlobalGeminiKeyEntry['status'] =
      statusRaw === 'active' ||
      statusRaw === 'cooldown' ||
      statusRaw === 'invalid' ||
      statusRaw === 'disabled'
        ? statusRaw
        : 'disabled';
    const sortOrder =
      typeof obj.sortOrder === 'number' && Number.isFinite(obj.sortOrder)
        ? obj.sortOrder
        : typeof obj.sort_order === 'number' && Number.isFinite(obj.sort_order)
        ? obj.sort_order
        : idx;

    if (!enabled) {
      skippedDisabled += 1;
      details.push(`${label}(${providedMask || '—'}):disabled`);
      return;
    }
    if (status === 'cooldown') {
      skippedCooldown += 1;
      details.push(`${label}(${providedMask || '—'}):cooldown`);
      return;
    }
    if (status !== 'active') {
      skippedInvalid += 1;
      details.push(`${label}(${providedMask || '—'}):status=${status}`);
      return;
    }

    const rawCandidate =
      obj.apiKey ?? obj.apiKeyEnc ?? obj.api_key_enc ?? obj.api_key ?? obj.key ?? '';
    const dec = decodeMaybeEncrypted(
      rawCandidate,
      `gemini_api_keys label="${label}" mask="${providedMask || '—'}"`
    );
    if (!dec.value) {
      decryptFailed += 1;
      details.push(`${label}(${providedMask || '—'}):decrypt_fail(${dec.error || 'err'})`);
      return;
    }

    const keyMask = providedMask || maskSecret(dec.value);
    out.push({ id, label, apiKey: dec.value, keyMask, enabled, status, sortOrder });
    details.push(`${label}(${keyMask}):ok/${dec.encoding}/${dec.keyMode}/ord=${sortOrder}`);
  });

  out.sort((a, b) => a.sortOrder - b.sortOrder);
  return {
    keys: out,
    totalRaw: raw.length,
    skippedDisabled,
    skippedCooldown,
    skippedInvalid,
    decryptFailed,
    details,
  };
}

function parseTtsConfig(raw: unknown): GlobalTtsConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_TTS_CONFIG;
  const obj = raw as Record<string, unknown>;
  const voicesObj =
    obj.voices && typeof obj.voices === 'object'
      ? (obj.voices as Record<string, unknown>)
      : {};
  const str = (v: unknown, fb: string) =>
    typeof v === 'string' && v.trim() ? v.trim() : fb;
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_TTS_CONFIG.enabled,
    model: str(obj.model, DEFAULT_TTS_CONFIG.model),
    language: str(obj.language, DEFAULT_TTS_CONFIG.language),
    voices: {
      commander: str(voicesObj.commander, DEFAULT_TTS_CONFIG.voices.commander),
      analyst: str(voicesObj.analyst, DEFAULT_TTS_CONFIG.voices.analyst),
      scout: str(voicesObj.scout, DEFAULT_TTS_CONFIG.voices.scout),
      sentinel: str(voicesObj.sentinel, DEFAULT_TTS_CONFIG.voices.sentinel),
    },
  };
}

function parseTelegramConfig(
  raw: unknown,
  envFallback: {
    telegramApiId: string;
    telegramApiHash: string;
    telegramSession: string;
  }
): GlobalTelegramConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawAppIdCandidate =
    obj.appId ?? obj.app_id ?? obj.apiId ?? obj.api_id ?? '';
  const decodedAppId =
    typeof rawAppIdCandidate === 'number' && Number.isFinite(rawAppIdCandidate)
      ? String(Math.trunc(rawAppIdCandidate))
      : decodeMaybeEncrypted(rawAppIdCandidate, 'telegram.appId').value;
  const finalAppIdStr = (/^\d{4,12}$/.test(decodedAppId) ? decodedAppId : '') ||
    (/^\d{4,12}$/.test(envFallback.telegramApiId) ? envFallback.telegramApiId : '');
  const appId = finalAppIdStr ? Number(finalAppIdStr) : null;

  const appHash =
    decodeMaybeEncrypted(obj.appHash ?? obj.app_hash ?? obj.apiHash ?? obj.api_hash, 'telegram.appHash').value ||
    envFallback.telegramApiHash;
  const session =
    decodeMaybeEncrypted(
      obj.session ?? obj.sessionString ?? obj.session_string,
      'telegram.session'
    ).value || envFallback.telegramSession;

  return {
    appId,
    appHash,
    session,
  };
}

// Very short in-memory TTL so DB updates from the external admin panel apply almost instantaneously
// without hammering Supabase on concurrent requests within the same second.
const CACHE_TTL_MS = 2000;
let cachedValue: GlobalAiSettingsResolved | null = null;
let cachedAt = 0;

export function invalidateGlobalAiSettingsCache(): void {
  cachedValue = null;
  cachedAt = 0;
}

/**
 * STRICTLY READ-ONLY access to public.ai_settings.
 * The external admin panel is the sole writer for ai_settings.
 * Virtual Office NEVER inserts, updates, or deletes rows in ai_settings.
 */
export async function readGlobalAiSettings(options?: {
  bypassCache?: boolean;
}): Promise<GlobalAiSettingsResolved> {
  const now = Date.now();
  if (!options?.bypassCache && cachedValue && now - cachedAt < CACHE_TTL_MS) {
    return cachedValue;
  }

  const cfg = getServerConfig();
  const envTelegramFallback = {
    telegramApiId: (cfg.keys.telegramApiId || '').trim(),
    telegramApiHash: (cfg.keys.telegramApiHash || '').trim(),
    telegramSession: (cfg.keys.telegramSession || '').trim(),
  };

  const fallback: GlobalAiSettingsResolved = {
    source: 'env_default',
    userId: 'global',
    providerMode: 'gemini_pool',
    omniRouteUrl: (cfg.omniRoute.url || '').trim(),
    omniRouteApiKey: (cfg.keys.omniRouteApiKey || '').trim(),
    omniRouteApiKeyMask: cfg.keys.omniRouteApiKey ? maskSecret(cfg.keys.omniRouteApiKey) : '',
    omniRouteModel: normalizeOmniRouteModel(cfg.omniRoute.model),
    geminiModel: 'gemini-helium',
    geminiApiKeys: cfg.keys.geminiApiKey
      ? [
          {
            label: 'Server ENV',
            apiKey: cfg.keys.geminiApiKey,
            keyMask: maskSecret(cfg.keys.geminiApiKey),
            enabled: true,
            status: 'active',
            sortOrder: 0,
          },
        ]
      : [],
    ttsConfig: DEFAULT_TTS_CONFIG,
    telegram: parseTelegramConfig(null, envTelegramFallback),
    updatedAt: null,
  };

  if (!isDatabaseConfigured) {
    logAiSettings(
      'WARNING',
      `PostgreSQL sozlanmagan — env_default ishlatildi (hasEnvGeminiKey=${Boolean(cfg.keys.geminiApiKey)}, hasSecretsKey=${Boolean(cfg.keys.secretsEncryptionKey)})`
    );
    cachedValue = fallback;
    cachedAt = now;
    return fallback;
  }

  try {
    // 1. Prefer explicit 'global' row written by the admin panel
    let rows = await db
      .select()
      .from(aiSettings)
      .where(eq(aiSettings.userId, 'global'))
      .limit(1);

    // 2. Fallback to the most recently updated ai_settings row if admin uses another key
    if (rows.length === 0) {
      logAiSettings('WARNING', "ai_settings da user_id='global' topilmadi — eng oxirgi qator tekshirilmoqda.");
      rows = await db
        .select()
        .from(aiSettings)
        .orderBy(desc(aiSettings.updatedAt))
        .limit(1);
    }

    const row = rows[0];
    if (!row) {
      logAiSettings(
        'WARNING',
        `public.ai_settings bo‘sh! env_default ishlatildi (hasEnvGeminiKey=${Boolean(cfg.keys.geminiApiKey)})`
      );
      cachedValue = fallback;
      cachedAt = now;
      return fallback;
    }

    const decryptedOmniKey =
      decodeMaybeEncrypted(row.omniRouteApiKey, 'omni_route_api_key').value ||
      (cfg.keys.omniRouteApiKey || '').trim();
    const keySummary = parseGeminiApiKeys(row.geminiApiKeys);
    const parsedTts = parseTtsConfig(row.ttsConfig);
    const encKeyLen = (cfg.keys.secretsEncryptionKey || '').trim().length;

    const summaryMsg =
      `user_id="${row.userId}" provider=${row.providerMode} model=${row.geminiModel} ` +
      `ttsEnabled=${parsedTts.enabled} ttsModel=${parsedTts.model} ` +
      `keysRaw=${keySummary.totalRaw} activeDecrypted=${keySummary.keys.length} ` +
      `skipDisabled=${keySummary.skippedDisabled} skipCooldown=${keySummary.skippedCooldown} ` +
      `skipInvalid=${keySummary.skippedInvalid} decryptFail=${keySummary.decryptFailed} ` +
      `secretsKeyLen=${encKeyLen} hasEnvKey=${Boolean(cfg.keys.geminiApiKey)} ` +
      `details=[${keySummary.details.join(', ').slice(0, 420)}]`;

    if (keySummary.totalRaw > 0 && keySummary.keys.length === 0) {
      logAiSettings('ERROR', `Faol/deshifrlangan Gemini kalit topilmadi! ${summaryMsg}`);
    } else if (keySummary.decryptFailed > 0) {
      logAiSettings('WARNING', `Ba’zi kalitlar deshifrlanmadi! ${summaryMsg}`);
    } else {
      logAiSettings('INFO', `O‘qildi: ${summaryMsg}`);
    }

    const resolvedKeys =
      keySummary.keys.length > 0 ? keySummary.keys : fallback.geminiApiKeys;

    const resolved: GlobalAiSettingsResolved = {
      source: 'database',
      userId: row.userId,
      providerMode: parseProviderMode(row.providerMode),
      omniRouteUrl: (row.omniRouteUrl || cfg.omniRoute.url || '').trim(),
      omniRouteApiKey: decryptedOmniKey,
      omniRouteApiKeyMask:
        row.omniRouteApiKeyMask || (decryptedOmniKey ? maskSecret(decryptedOmniKey) : ''),
      omniRouteModel: normalizeOmniRouteModel(row.omniRouteModel || cfg.omniRoute.model),
      geminiModel: (row.geminiModel || 'gemini-helium').trim(),
      geminiApiKeys: resolvedKeys,
      ttsConfig: parsedTts,
      telegram: parseTelegramConfig(row.telegramSession, envTelegramFallback),
      updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    };

    cachedValue = resolved;
    cachedAt = now;
    return resolved;
  } catch (err) {
    logAiSettings(
      'ERROR',
      `DB o‘qish xatosi: ${err instanceof Error ? err.message : String(err)}`
    );
    cachedValue = fallback;
    cachedAt = now;
    return fallback;
  }
}

/**
 * Masked-only payload for the read-only admin integration endpoint GET /api/settings.
 * Never returns raw API keys.
 */
export async function getGlobalSettingsForAdminApi(): Promise<GlobalAiSettingsAdminPublic> {
  const s = await readGlobalAiSettings({ bypassCache: true });
  return {
    source: s.source,
    readOnly: true,
    providerMode: s.providerMode,
    omniRouteUrl: s.omniRouteUrl,
    omniRouteApiKeyConfigured: Boolean(s.omniRouteApiKey),
    omniRouteApiKeyMask: s.omniRouteApiKeyMask,
    omniRouteModel: s.omniRouteModel,
    geminiModel: s.geminiModel,
    geminiApiKeysCount: s.geminiApiKeys.length,
    geminiApiKeys: s.geminiApiKeys.map((k) => ({
      label: k.label,
      keyMask: k.keyMask,
      enabled: k.enabled,
      status: k.status,
    })),
    ttsConfig: s.ttsConfig,
    telegram: {
      appIdConfigured: Boolean(s.telegram.appId),
      appHashConfigured: Boolean(s.telegram.appHash),
      sessionConfigured: Boolean(s.telegram.session),
    },
    updatedAt: s.updatedAt,
  };
}
