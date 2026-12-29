import { desc, eq } from 'drizzle-orm';
import { getServerConfig } from '../../const.js';
import { decryptSecret, maskSecret } from '../server/crypto.ts';
import { normalizeOmniRouteModel } from '../server/urlSafety.ts';
import { db, isDatabaseConfigured } from './index.ts';
import { aiSettings } from './schema.ts';
import type { AiProviderMode } from '../types.ts';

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
  label: string;
  apiKey: string;
  keyMask: string;
  enabled: boolean;
  status: 'active' | 'cooldown' | 'invalid';
  sortOrder: number;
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

function decodeMaybeEncrypted(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('v1:')) {
    return decryptSecret(trimmed).trim();
  }
  return trimmed;
}

function parseProviderMode(raw: unknown): AiProviderMode {
  if (raw === 'omniroute' || raw === 'gemini_pool' || raw === 'auto') return raw;
  return 'gemini_pool';
}

function parseGeminiApiKeys(raw: unknown): GlobalGeminiKeyEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: GlobalGeminiKeyEntry[] = [];
  raw.forEach((entry, idx) => {
    if (typeof entry === 'string') {
      const apiKey = decodeMaybeEncrypted(entry);
      if (!apiKey) return;
      out.push({
        label: `Global #${idx + 1}`,
        apiKey,
        keyMask: maskSecret(apiKey),
        enabled: true,
        status: 'active',
        sortOrder: idx,
      });
      return;
    }
    if (!entry || typeof entry !== 'object') return;
    const obj = entry as Record<string, unknown>;
    const rawCandidate =
      obj.apiKeyEnc ?? obj.api_key_enc ?? obj.api_key ?? obj.apiKey ?? obj.key ?? '';
    const apiKey = decodeMaybeEncrypted(rawCandidate);
    if (!apiKey) return;
    const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : true;
    const statusRaw = obj.status;
    const status: 'active' | 'cooldown' | 'invalid' =
      statusRaw === 'cooldown' || statusRaw === 'invalid' ? statusRaw : 'active';
    const label =
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim().slice(0, 60)
        : `Global #${idx + 1}`;
    const keyMask =
      typeof obj.keyMask === 'string' && obj.keyMask.trim()
        ? obj.keyMask.trim()
        : typeof obj.key_mask === 'string' && obj.key_mask.trim()
        ? obj.key_mask.trim()
        : maskSecret(apiKey);
    const sortOrder =
      typeof obj.sortOrder === 'number' && Number.isFinite(obj.sortOrder)
        ? obj.sortOrder
        : idx;
    out.push({ label, apiKey, keyMask, enabled, status, sortOrder });
  });
  return out.sort((a, b) => a.sortOrder - b.sortOrder);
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
    updatedAt: null,
  };

  if (!isDatabaseConfigured) {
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
      rows = await db
        .select()
        .from(aiSettings)
        .orderBy(desc(aiSettings.updatedAt))
        .limit(1);
    }

    const row = rows[0];
    if (!row) {
      cachedValue = fallback;
      cachedAt = now;
      return fallback;
    }

    const decryptedOmniKey =
      decodeMaybeEncrypted(row.omniRouteApiKey) || (cfg.keys.omniRouteApiKey || '').trim();
    const parsedGeminiKeys = parseGeminiApiKeys(row.geminiApiKeys);
    const resolvedKeys =
      parsedGeminiKeys.length > 0 ? parsedGeminiKeys : fallback.geminiApiKeys;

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
      ttsConfig: parseTtsConfig(row.ttsConfig),
      updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    };

    cachedValue = resolved;
    cachedAt = now;
    return resolved;
  } catch (err) {
    console.error(
      '[ai_settings READ]',
      err instanceof Error ? err.message : 'DB read failed'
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
    updatedAt: s.updatedAt,
  };
}
