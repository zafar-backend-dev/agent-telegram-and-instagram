import crypto from 'node:crypto';
import { getServerConfig } from '../../const.js';
import {
  appendDiagnosticLog,
  listAllSharedGeminiKeysDecrypted,
  listGeminiKeysDecrypted,
  markGeminiKeyFailure,
  markGeminiKeySuccess,
} from '../db/agentSecrets.ts';
import { readGlobalAiSettings } from '../db/globalSettings.ts';

export type PooledKeyState = 'active' | 'cooldown' | 'exhausted';

export interface RotatedGeminiKey {
  fingerprint: string;
  dbRowId: number; // > 0 for rows in gemini_api_keys table, 0 for read-only ai_settings / ENV
  source: 'ai_settings' | 'gemini_api_keys' | 'env';
  label: string;
  apiKey: string;
  keyMask: string;
  state: PooledKeyState;
  cooldownUntilMs: number | null;
  consecutiveErrors: number;
  successCount: number;
  errorCount: number;
  lastError: string;
  lastUsedAtMs: number | null;
}

export interface GeminiPoolHealthItem {
  label: string;
  keyMask: string;
  source: 'ai_settings' | 'gemini_api_keys' | 'env';
  state: PooledKeyState;
  cooldownRemainingSec: number;
  successCount: number;
  errorCount: number;
  lastError: string;
  lastUsedAt: string | null;
}

interface RuntimeKeyHealth {
  state: PooledKeyState;
  cooldownUntilMs: number | null;
  consecutiveQuotaHits: number;
  consecutiveErrors: number;
  successCount: number;
  errorCount: number;
  lastError: string;
  lastUsedAtMs: number | null;
}

interface PoolGlobalState {
  cursor: number;
  healthByFingerprint: Map<string, RuntimeKeyHealth>;
}

const POOL_GLOBAL_KEY = '__agentGeminiKeyPoolState__';

function getPoolState(): PoolGlobalState {
  const g = globalThis as typeof globalThis & {
    [POOL_GLOBAL_KEY]?: PoolGlobalState;
  };
  if (!g[POOL_GLOBAL_KEY]) {
    g[POOL_GLOBAL_KEY] = {
      cursor: 0,
      healthByFingerprint: new Map<string, RuntimeKeyHealth>(),
    };
  }
  return g[POOL_GLOBAL_KEY]!;
}

export const COOLDOWN_429_SEC = 60;
export const COOLDOWN_503_SEC = 30;
export const EXHAUSTED_RECOVERY_SEC = 300;
export const SERVER_BUSY_MESSAGE_UZ = 'Server band, birozdan keyin urinib ko‘ring.';

export function hashApiKeyFingerprint(apiKey: string): string {
  return crypto.createHash('sha256').update(apiKey.trim(), 'utf8').digest('hex').slice(0, 24);
}

export function isQuotaOr429Error(status: number, message: string): boolean {
  const m = message.toLowerCase();
  return (
    status === 429 ||
    m.includes('429') ||
    m.includes('resource_exhausted') ||
    m.includes('quota') ||
    m.includes('rate limit') ||
    m.includes('rate_limit') ||
    m.includes('too many requests')
  );
}

export function isBusyOr503Error(status: number, message: string): boolean {
  const m = message.toLowerCase();
  return (
    status === 503 ||
    status === 502 ||
    status === 504 ||
    m.includes('503') ||
    m.includes('service unavailable') ||
    m.includes('unavailable') ||
    m.includes('overloaded') ||
    m.includes('high demand') ||
    m.includes('temporarily') ||
    m.includes('timeout') ||
    m.includes('timed out') ||
    m.includes('deadline exceeded')
  );
}

export function isInvalidOrAuthError(status: number, message: string): boolean {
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

export type GeminiKeyScope = 'llm' | 'tts' | 'stt';

export function isRequestOrModelError(status: number, message: string): boolean {
  if (isInvalidOrAuthError(status, message) || isQuotaOr429Error(status, message)) {
    return false;
  }
  const m = message.toLowerCase();
  return (
    status === 400 ||
    status === 404 ||
    m.includes('invalid_argument') ||
    m.includes('not_found') ||
    m.includes('is not found') ||
    m.includes('not supported for') ||
    m.includes('unsupported model') ||
    m.includes('unknown voice')
  );
}

function getScopedHealthKey(fingerprint: string, scope: GeminiKeyScope): string {
  return `${scope}:${fingerprint}`;
}

function getOrInitRuntimeHealth(fingerprint: string, scope: GeminiKeyScope = 'llm'): RuntimeKeyHealth {
  const state = getPoolState();
  const key = getScopedHealthKey(fingerprint, scope);
  let h = state.healthByFingerprint.get(key);
  if (!h) {
    h = {
      state: 'active',
      cooldownUntilMs: null,
      consecutiveQuotaHits: 0,
      consecutiveErrors: 0,
      successCount: 0,
      errorCount: 0,
      lastError: '',
      lastUsedAtMs: null,
    };
    state.healthByFingerprint.set(key, h);
  }
  return h;
}

function resolveEffectiveState(
  runtime: RuntimeKeyHealth,
  dbStatus: string | undefined,
  dbCooldownUntil: Date | null | undefined,
  nowMs: number,
  scope: GeminiKeyScope
): { state: PooledKeyState; cooldownUntilMs: number | null } {
  if (dbStatus === 'invalid') {
    return { state: 'exhausted', cooldownUntilMs: null };
  }

  // Only LLM scope merges global DB cooldown so TTS/STT rate limits never lock out LLM chat
  const dbCd = scope === 'llm' && dbCooldownUntil ? dbCooldownUntil.getTime() : null;
  const rtCd = runtime.cooldownUntilMs;
  const activeCooldown =
    dbCd && rtCd ? Math.max(dbCd, rtCd) : dbCd ?? rtCd ?? null;

  if (runtime.state === 'exhausted' && !activeCooldown) {
    return { state: 'exhausted', cooldownUntilMs: null };
  }

  if (activeCooldown && activeCooldown > nowMs) {
    return {
      state: runtime.state === 'exhausted' ? 'exhausted' : 'cooldown',
      cooldownUntilMs: activeCooldown,
    };
  }

  // Cooldown expired -> auto-recover back to active
  if (runtime.state !== 'active' && (!activeCooldown || activeCooldown <= nowMs)) {
    runtime.state = 'active';
    runtime.cooldownUntilMs = null;
  }

  return { state: 'active', cooldownUntilMs: null };
}

/**
 * Loads all enabled Gemini API keys from:
 *   1) Read-only global `ai_settings.gemini_api_keys` (managed in Admin Panel)
 *   2) Per-user / legacy `gemini_api_keys` table rows
 *   3) Server `process.env.GEMINI_API_KEY` fallback (if distinct)
 *
 * Returns keys ordered via a global monotonic round-robin cursor:
 * key 1 -> key 2 -> key 3 -> key 1, placing `active` keys first,
 * followed by soonest-expiring `cooldown` keys skipped only if active keys exist.
 * Permanently `exhausted` (invalid) keys are excluded from rotation.
 */
export async function getRotatedGeminiPool(options: {
  userId: number;
  scope?: GeminiKeyScope;
  advanceCursor?: boolean;
  includeCoolingFallback?: boolean;
}): Promise<{
  orderedKeys: RotatedGeminiKey[];
  allPoolKeys: RotatedGeminiKey[];
  hasActiveKey: boolean;
  allBusyOrExhausted: boolean;
  soonestReadyInSec: number | null;
}> {
  const scope: GeminiKeyScope = options.scope ?? 'llm';
  const nowMs = Date.now();
  const seen = new Set<string>();
  const rawPool: RotatedGeminiKey[] = [];

  const pushKey = (item: {
    dbRowId: number;
    source: 'ai_settings' | 'gemini_api_keys' | 'env';
    label: string;
    apiKey: string;
    keyMask: string;
    dbStatus?: string;
    dbCooldownUntil?: Date | null;
    dbSuccessCount?: number;
    dbErrorCount?: number;
    dbLastError?: string;
  }) => {
    const cleaned = item.apiKey.trim();
    if (!cleaned) return;
    const fp = hashApiKeyFingerprint(cleaned);
    if (seen.has(fp)) return;
    seen.add(fp);

    const rt = getOrInitRuntimeHealth(fp, scope);
    const { state, cooldownUntilMs } = resolveEffectiveState(
      rt,
      item.dbStatus,
      item.dbCooldownUntil,
      nowMs,
      scope
    );

    rawPool.push({
      fingerprint: fp,
      dbRowId: item.dbRowId,
      source: item.source,
      label: item.label,
      apiKey: cleaned,
      keyMask: item.keyMask,
      state,
      cooldownUntilMs,
      consecutiveErrors: rt.consecutiveErrors,
      successCount: Math.max(rt.successCount, item.dbSuccessCount ?? 0),
      errorCount: Math.max(rt.errorCount, item.dbErrorCount ?? 0),
      lastError: rt.lastError || item.dbLastError || '',
      lastUsedAtMs: rt.lastUsedAtMs,
    });
  };

  // 1. Admin global pool (public.ai_settings, read-only, strictly enabled === true && status === 'active')
  const globalAi = await readGlobalAiSettings();
  const sortedGlobalKeys = [...globalAi.geminiApiKeys].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
  );
  for (let i = 0; i < sortedGlobalKeys.length; i++) {
    const k = sortedGlobalKeys[i];
    if (k.enabled !== true || k.status !== 'active') continue;
    pushKey({
      dbRowId: 0,
      source: 'ai_settings',
      label: k.label || `Global #${i + 1}`,
      apiKey: k.apiKey,
      keyMask: k.keyMask,
      dbStatus: k.status,
    });
  }

  // 2. DB table gemini_api_keys (per-user keys first, then shared admin/service keys across instance)
  const [userDbKeys, sharedDbKeys] = await Promise.all([
    listGeminiKeysDecrypted(options.userId).catch(() => []),
    listAllSharedGeminiKeysDecrypted().catch(() => []),
  ]);
  for (const k of [...userDbKeys, ...sharedDbKeys]) {
    if (!k.enabled) continue;
    pushKey({
      dbRowId: k.id,
      source: 'gemini_api_keys',
      label: k.label || `Pool #${k.id}`,
      apiKey: k.apiKey,
      keyMask: k.keyMask,
      dbStatus: k.status,
      dbCooldownUntil: k.cooldownUntil,
      dbSuccessCount: k.successCount,
      dbErrorCount: k.errorCount,
      dbLastError: k.lastError,
    });
  }

  // 3. Server ENV fallback
  const envKey = (getServerConfig().keys.geminiApiKey || '').trim();
  if (envKey) {
    pushKey({
      dbRowId: 0,
      source: 'env',
      label: 'Server ENV',
      apiKey: envKey,
      keyMask: `${envKey.slice(0, 4)}••••${envKey.slice(-4)}`,
    });
  }

  const activeKeys = rawPool.filter((k) => k.state === 'active');
  const coolingKeys = rawPool
    .filter((k) => k.state === 'cooldown' && k.cooldownUntilMs && k.cooldownUntilMs > nowMs)
    .sort((a, b) => (a.cooldownUntilMs ?? 0) - (b.cooldownUntilMs ?? 0));

  const poolState = getPoolState();
  let rotatedActive = activeKeys;
  if (activeKeys.length > 1) {
    const startIdx = poolState.cursor % activeKeys.length;
    rotatedActive = [
      ...activeKeys.slice(startIdx),
      ...activeKeys.slice(0, startIdx),
    ];
    if (options.advanceCursor !== false) {
      poolState.cursor = (poolState.cursor + 1) % activeKeys.length;
    }
  } else if (activeKeys.length === 1 && options.advanceCursor !== false) {
    poolState.cursor = (poolState.cursor + 1) % 1000000;
  }

  const orderedKeys =
    options.includeCoolingFallback && rotatedActive.length === 0
      ? [...coolingKeys]
      : [...rotatedActive];

  const soonestReadyInSec =
    coolingKeys.length > 0 && coolingKeys[0].cooldownUntilMs
      ? Math.max(1, Math.ceil((coolingKeys[0].cooldownUntilMs - nowMs) / 1000))
      : null;

  if (options.advanceCursor !== false) {
    const aiSettingsCnt = rawPool.filter((k) => k.source === 'ai_settings').length;
    const dbTableCnt = rawPool.filter((k) => k.source === 'gemini_api_keys').length;
    const envCnt = rawPool.filter((k) => k.source === 'env').length;
    const orderPreview = orderedKeys
      .slice(0, 8)
      .map((k) => `${k.label}(${k.keyMask})[${k.source}/${k.state}]`)
      .join(' -> ');
    void appendDiagnosticLog(
      options.userId,
      orderedKeys.length === 0 ? 'ERROR' : 'INFO',
      'tts_pool',
      `Pool tayyor (scope=${scope}): jami=${rawPool.length} (ai_settings=${aiSettingsCnt}, gemini_api_keys=${dbTableCnt}, env=${envCnt}) ` +
        `active=${activeKeys.length} cooldown=${coolingKeys.length} exhausted=${rawPool.length - activeKeys.length - coolingKeys.length} ` +
        `${soonestReadyInSec !== null && activeKeys.length === 0 ? `soonestReadyInSec=${soonestReadyInSec} ` : ''}` +
        `cursor=${poolState.cursor} tartib=[${orderPreview || 'BOSH'}]`
    );
  }

  return {
    orderedKeys,
    allPoolKeys: rawPool,
    hasActiveKey: activeKeys.length > 0,
    allBusyOrExhausted: rawPool.length > 0 && activeKeys.length === 0,
    soonestReadyInSec,
  };
}

/**
 * Mark a Gemini key call as successful (resets cooldown and consecutive error counters).
 */
export async function recordGeminiKeySuccess(
  key: RotatedGeminiKey,
  scope: GeminiKeyScope = 'llm'
): Promise<void> {
  const rt = getOrInitRuntimeHealth(key.fingerprint, scope);
  rt.state = 'active';
  rt.cooldownUntilMs = null;
  rt.consecutiveQuotaHits = 0;
  rt.consecutiveErrors = 0;
  rt.successCount += 1;
  rt.lastError = '';
  rt.lastUsedAtMs = Date.now();

  if (key.dbRowId > 0) {
    await markGeminiKeySuccess(key.dbRowId).catch(() => {});
  }
  void appendDiagnosticLog(
    null,
    'SUCCESS',
    'tts_pool',
    `Kalit muvaffaqiyatli ishladi (scope=${scope}): label="${key.label}" mask="${key.keyMask}" source=${key.source} successTotal=${rt.successCount}`
  );
}

/**
 * Mark a Gemini key call as failed according to exact rotation policy:
 *  - 400/404 (request/model error): DO NOT cooldown key (not a key/quota issue)
 *  - 429 (quota/rate limit): cooldown 60s (or exhausted for 300s after 3 consecutive 429 hits)
 *  - 503 (busy/unavailable/timeout): cooldown 30s
 *  - 401/403 (invalid key): exhausted (permanent until admin updates)
 */
export async function recordGeminiKeyFailure(
  key: RotatedGeminiKey,
  status: number,
  message: string,
  scope: GeminiKeyScope = 'llm'
): Promise<{
  classified: 'quota' | 'busy' | 'invalid' | 'request_error' | 'other';
  cooldownSec: number;
}> {
  const nowMs = Date.now();
  const rt = getOrInitRuntimeHealth(key.fingerprint, scope);

  // Request/model errors (400/404) are NOT key failures — never poison the key pool!
  if (isRequestOrModelError(status, message)) {
    void appendDiagnosticLog(
      null,
      'WARNING',
      'tts_pool',
      `So‘rov/model xatosi (kalit cooldown qilinmadi, scope=${scope}): label="${key.label}" mask="${key.keyMask}" httpStatus=${status} err="${message.slice(0, 220)}"`
    );
    return { classified: 'request_error', cooldownSec: 0 };
  }

  rt.errorCount += 1;
  rt.consecutiveErrors += 1;
  rt.lastUsedAtMs = nowMs;

  if (isInvalidOrAuthError(status, message)) {
    rt.state = 'exhausted';
    rt.cooldownUntilMs = null;
    rt.lastError = 'API kalit noto‘g‘ri yoki ruxsat yo‘q';
    if (key.dbRowId > 0) {
      await markGeminiKeyFailure(key.dbRowId, 'invalid', rt.lastError).catch(() => {});
    }
    void appendDiagnosticLog(
      null,
      'ERROR',
      'tts_pool',
      `Kalit rad etildi (INVALID, scope=${scope}): label="${key.label}" mask="${key.keyMask}" source=${key.source} httpStatus=${status} err="${message.slice(0, 200)}"`
    );
    return { classified: 'invalid', cooldownSec: 0 };
  }

  if (isQuotaOr429Error(status, message)) {
    rt.consecutiveQuotaHits += 1;
    const isRepeated = rt.consecutiveQuotaHits >= 3;
    const cooldownSec = isRepeated ? EXHAUSTED_RECOVERY_SEC : COOLDOWN_429_SEC;
    rt.state = isRepeated ? 'exhausted' : 'cooldown';
    rt.cooldownUntilMs = nowMs + cooldownSec * 1000;
    rt.lastError = isRepeated
      ? `Limit tugadi (exhausted) — ${cooldownSec}s kutishda`
      : `Limit tugadi (429) — ${cooldownSec}s cooldown`;
    // Only persist global DB cooldown for LLM scope so TTS quota never blocks LLM chat
    if (scope === 'llm' && key.dbRowId > 0) {
      await markGeminiKeyFailure(key.dbRowId, 'cooldown', rt.lastError, cooldownSec).catch(() => {});
    }
    void appendDiagnosticLog(
      null,
      'WARNING',
      'tts_pool',
      `Kalit cooldown (429/QUOTA, scope=${scope}): label="${key.label}" mask="${key.keyMask}" source=${key.source} state=${rt.state} cooldownSec=${cooldownSec} err="${message.slice(0, 200)}"`
    );
    return { classified: 'quota', cooldownSec };
  }

  if (isBusyOr503Error(status, message)) {
    const cooldownSec = COOLDOWN_503_SEC;
    rt.state = 'cooldown';
    rt.cooldownUntilMs = nowMs + cooldownSec * 1000;
    rt.lastError = `Server band (503) — ${cooldownSec}s cooldown`;
    if (scope === 'llm' && key.dbRowId > 0) {
      await markGeminiKeyFailure(key.dbRowId, 'cooldown', rt.lastError, cooldownSec).catch(() => {});
    }
    void appendDiagnosticLog(
      null,
      'WARNING',
      'tts_pool',
      `Kalit cooldown (503/BUSY, scope=${scope}): label="${key.label}" mask="${key.keyMask}" source=${key.source} cooldownSec=${cooldownSec} err="${message.slice(0, 200)}"`
    );
    return { classified: 'busy', cooldownSec };
  }

  // Other transient upstream error: short 15s cooldown (scoped) so next key is tried immediately
  const cooldownSec = 15;
  rt.state = 'cooldown';
  rt.cooldownUntilMs = nowMs + cooldownSec * 1000;
  rt.lastError = message.slice(0, 180) || 'Vaqtincha xatolik';
  if (scope === 'llm' && key.dbRowId > 0) {
    await markGeminiKeyFailure(key.dbRowId, 'cooldown', rt.lastError, cooldownSec).catch(() => {});
  }
  void appendDiagnosticLog(
    null,
    'WARNING',
    'tts_pool',
    `Kalit cooldown (OTHER, scope=${scope}): label="${key.label}" mask="${key.keyMask}" source=${key.source} httpStatus=${status} cooldownSec=${cooldownSec} err="${message.slice(0, 200)}"`
  );
  return { classified: 'other', cooldownSec };
}

/**
 * Masked-only health report of the Gemini key pool for the admin panel.
 * Never returns raw API keys.
 */
export async function getGeminiPoolHealthSummary(userId = 0): Promise<{
  total: number;
  active: number;
  cooldown: number;
  exhausted: number;
  cursor: number;
  keys: GeminiPoolHealthItem[];
}> {
  const { allPoolKeys } = await getRotatedGeminiPool({
    userId,
    advanceCursor: false,
    includeCoolingFallback: false,
  });
  const nowMs = Date.now();
  const keys: GeminiPoolHealthItem[] = allPoolKeys.map((k) => ({
    label: k.label,
    keyMask: k.keyMask,
    source: k.source,
    state: k.state,
    cooldownRemainingSec:
      k.cooldownUntilMs && k.cooldownUntilMs > nowMs
        ? Math.ceil((k.cooldownUntilMs - nowMs) / 1000)
        : 0,
    successCount: k.successCount,
    errorCount: k.errorCount,
    lastError: k.lastError,
    lastUsedAt: k.lastUsedAtMs ? new Date(k.lastUsedAtMs).toISOString() : null,
  }));

  return {
    total: keys.length,
    active: keys.filter((k) => k.state === 'active').length,
    cooldown: keys.filter((k) => k.state === 'cooldown').length,
    exhausted: keys.filter((k) => k.state === 'exhausted').length,
    cursor: getPoolState().cursor,
    keys,
  };
}
