import { and, asc, desc, eq, lt, sql } from 'drizzle-orm';
import { getServerConfig } from '../../const.js';
import { db, isDatabaseConfigured } from './index.ts';
import {
  getMemoryStore,
  memEnsureSettings,
  memEnsureState,
  memGetGeminiKeys,
  memNextGeminiKeyId,
} from './memoryFallback.ts';
import {
  agentSettings,
  appLogs,
  conversations,
  dashboardConfigs,
  geminiApiKeys,
  reactionMemory,
  reactionRules,
  telegramGroups,
  users,
} from './schema.ts';
import { readGlobalAiSettings } from './globalSettings.ts';
import { decryptSecret, encryptSecret, maskSecret } from '../server/crypto.ts';
import { normalizeOmniRouteModel } from '../server/urlSafety.ts';
import type {
  AiProviderMode,
  ConversationMessage,
  GeminiKeyItem,
  GeminiKeyStatus,
  LogLevel,
  PublicServerConfig,
  TelegramGroup,
} from '../types.ts';

export interface DecryptedAgentSecrets {
  userId: number;
  uid: string;
  aiProviderMode: AiProviderMode;
  omniRouteUrl: string;
  omniRouteModel: string;
  omniRouteApiKey: string;
  geminiModel: string;
  telegramApiId: number | null;
  telegramApiHash: string;
  telegramSession: string;
  telegramPhoneMasked: string;
  telegramAccountName: string;
  telegramUsername: string;
  telegramConnected: boolean;
  pexelsApiKey: string;
}

export interface DecryptedGeminiKey {
  id: number;
  label: string;
  apiKey: string;
  keyMask: string;
  enabled: boolean;
  status: GeminiKeyStatus;
  cooldownUntil: Date | null;
  lastError: string;
  successCount: number;
  errorCount: number;
  sortOrder: number;
}

export async function ensureAgentSettingsRow(userId: number) {
  if (!isDatabaseConfigured) {
    return memEnsureSettings(userId);
  }
  const omni = getServerConfig().omniRoute;
  await db
    .insert(agentSettings)
    .values({
      userId,
      aiProviderMode: 'gemini_pool',
      omniRouteUrl: omni.url,
      omniRouteModel: normalizeOmniRouteModel(omni.model),
      geminiModel: 'gemini-helium',
      updatedAt: new Date(),
    })
    .onConflictDoNothing({ target: agentSettings.userId });

  const rows = await db
    .select()
    .from(agentSettings)
    .where(eq(agentSettings.userId, userId))
    .limit(1);
  return rows[0];
}

export async function getDecryptedSecretsForUser(
  userId: number,
  uid: string
): Promise<DecryptedAgentSecrets> {
  const s = await ensureAgentSettingsRow(userId);
  const globalAi = await readGlobalAiSettings();
  const cfg = getServerConfig();

  const globalAppId = globalAi.telegram.appId;
  const rawApiId = decryptSecret(s.telegramApiIdEnc) || cfg.keys.telegramApiId;
  const parsedApiId = globalAppId ?? (/^\d+$/.test(rawApiId) ? Number(rawApiId) : null);

  return {
    userId,
    uid,
    aiProviderMode: globalAi.providerMode,
    omniRouteUrl: globalAi.omniRouteUrl,
    omniRouteModel: normalizeOmniRouteModel(globalAi.omniRouteModel),
    omniRouteApiKey: globalAi.omniRouteApiKey,
    geminiModel: globalAi.geminiModel || 'gemini-helium',
    telegramApiId: parsedApiId,
    telegramApiHash:
      globalAi.telegram.appHash ||
      decryptSecret(s.telegramApiHashEnc) ||
      cfg.keys.telegramApiHash,
    telegramSession: decryptSecret(s.telegramSessionEnc) || globalAi.telegram.session || cfg.keys.telegramSession,
    telegramPhoneMasked: s.telegramPhoneMasked || '',
    telegramAccountName: s.telegramAccountName || '',
    telegramUsername: s.telegramUsername || '',
    telegramConnected: Boolean(s.telegramConnected),
    pexelsApiKey: decryptSecret(s.pexelsApiKeyEnc) || cfg.keys.pexelsApiKey,
  };
}

export async function updateAgentSecretsForUser(
  userId: number,
  patch: {
    aiProviderMode?: AiProviderMode;
    omniRouteUrl?: string;
    omniRouteModel?: string;
    omniRouteApiKey?: string;
    geminiModel?: string;
    telegramApiId?: string;
    telegramApiHash?: string;
    telegramSession?: string;
    telegramPhoneMasked?: string;
    telegramAccountName?: string;
    telegramUsername?: string;
    telegramConnected?: boolean;
    pexelsApiKey?: string;
    clearFields?: string[];
  }
): Promise<void> {
  if (!isDatabaseConfigured) {
    const row = memEnsureSettings(userId);
    const clears = new Set(Array.isArray(patch.clearFields) ? patch.clearFields : []);
    if (
      patch.aiProviderMode === 'auto' ||
      patch.aiProviderMode === 'omniroute' ||
      patch.aiProviderMode === 'gemini_pool'
    ) {
      row.aiProviderMode = patch.aiProviderMode;
    }
    if (typeof patch.omniRouteUrl === 'string') {
      row.omniRouteUrl = patch.omniRouteUrl.trim();
    }
    if (typeof patch.omniRouteModel === 'string' && patch.omniRouteModel.trim()) {
      row.omniRouteModel = normalizeOmniRouteModel(patch.omniRouteModel).slice(0, 120);
    }
    if (typeof patch.geminiModel === 'string' && patch.geminiModel.trim()) {
      row.geminiModel = patch.geminiModel.trim().slice(0, 120);
    }
    if (typeof patch.omniRouteApiKey === 'string' && patch.omniRouteApiKey.trim()) {
      row.omniRouteApiKeyEnc = encryptSecret(patch.omniRouteApiKey);
      row.omniRouteApiKeyMask = maskSecret(patch.omniRouteApiKey);
    }
    if (typeof patch.telegramApiId === 'string' && /^\d{4,12}$/.test(patch.telegramApiId.trim())) {
      row.telegramApiIdEnc = encryptSecret(patch.telegramApiId.trim());
    }
    if (typeof patch.telegramApiHash === 'string' && patch.telegramApiHash.trim()) {
      row.telegramApiHashEnc = encryptSecret(patch.telegramApiHash.trim());
    }
    if (typeof patch.telegramSession === 'string' && patch.telegramSession.trim()) {
      row.telegramSessionEnc = encryptSecret(patch.telegramSession.trim());
    }
    if (typeof patch.telegramPhoneMasked === 'string') {
      row.telegramPhoneMasked = patch.telegramPhoneMasked.slice(0, 40);
    }
    if (typeof patch.telegramAccountName === 'string') {
      row.telegramAccountName = patch.telegramAccountName.slice(0, 120);
    }
    if (typeof patch.telegramUsername === 'string') {
      row.telegramUsername = patch.telegramUsername.slice(0, 80);
    }
    if (typeof patch.telegramConnected === 'boolean') {
      row.telegramConnected = patch.telegramConnected;
    }
    if (typeof patch.pexelsApiKey === 'string' && patch.pexelsApiKey.trim()) {
      row.pexelsApiKeyEnc = encryptSecret(patch.pexelsApiKey);
      row.pexelsApiKeyMask = maskSecret(patch.pexelsApiKey);
    }
    if (clears.has('omniRouteApiKey')) {
      row.omniRouteApiKeyEnc = '';
      row.omniRouteApiKeyMask = '';
    }
    if (clears.has('pexelsApiKey')) {
      row.pexelsApiKeyEnc = '';
      row.pexelsApiKeyMask = '';
    }
    if (clears.has('telegramSession')) {
      row.telegramSessionEnc = '';
      row.telegramConnected = false;
      row.telegramPhoneMasked = '';
      row.telegramAccountName = '';
      row.telegramUsername = '';
    }
    if (clears.has('telegramCredentials')) {
      row.telegramApiIdEnc = '';
      row.telegramApiHashEnc = '';
      row.telegramSessionEnc = '';
      row.telegramConnected = false;
      row.telegramPhoneMasked = '';
      row.telegramAccountName = '';
      row.telegramUsername = '';
    }
    row.updatedAt = new Date();
    return;
  }
  await ensureAgentSettingsRow(userId);
  const update: Record<string, unknown> = { updatedAt: new Date() };
  const clears = new Set(Array.isArray(patch.clearFields) ? patch.clearFields : []);

  if (
    patch.aiProviderMode === 'auto' ||
    patch.aiProviderMode === 'omniroute' ||
    patch.aiProviderMode === 'gemini_pool'
  ) {
    update.aiProviderMode = patch.aiProviderMode;
  }
  if (typeof patch.omniRouteUrl === 'string') {
    update.omniRouteUrl = patch.omniRouteUrl.trim();
  }
  if (typeof patch.omniRouteModel === 'string' && patch.omniRouteModel.trim()) {
    update.omniRouteModel = normalizeOmniRouteModel(patch.omniRouteModel).slice(0, 120);
  }
  if (typeof patch.geminiModel === 'string' && patch.geminiModel.trim()) {
    update.geminiModel = patch.geminiModel.trim().slice(0, 120);
  }
  if (typeof patch.omniRouteApiKey === 'string' && patch.omniRouteApiKey.trim()) {
    update.omniRouteApiKeyEnc = encryptSecret(patch.omniRouteApiKey);
    update.omniRouteApiKeyMask = maskSecret(patch.omniRouteApiKey);
  }
  if (typeof patch.telegramApiId === 'string' && /^\d{4,12}$/.test(patch.telegramApiId.trim())) {
    update.telegramApiIdEnc = encryptSecret(patch.telegramApiId.trim());
  }
  if (typeof patch.telegramApiHash === 'string' && patch.telegramApiHash.trim()) {
    update.telegramApiHashEnc = encryptSecret(patch.telegramApiHash.trim());
  }
  if (typeof patch.telegramSession === 'string' && patch.telegramSession.trim()) {
    update.telegramSessionEnc = encryptSecret(patch.telegramSession.trim());
  }
  if (typeof patch.telegramPhoneMasked === 'string') {
    update.telegramPhoneMasked = patch.telegramPhoneMasked.slice(0, 40);
  }
  if (typeof patch.telegramAccountName === 'string') {
    update.telegramAccountName = patch.telegramAccountName.slice(0, 120);
  }
  if (typeof patch.telegramUsername === 'string') {
    update.telegramUsername = patch.telegramUsername.slice(0, 80);
  }
  if (typeof patch.telegramConnected === 'boolean') {
    update.telegramConnected = patch.telegramConnected;
  }
  if (typeof patch.pexelsApiKey === 'string' && patch.pexelsApiKey.trim()) {
    update.pexelsApiKeyEnc = encryptSecret(patch.pexelsApiKey);
    update.pexelsApiKeyMask = maskSecret(patch.pexelsApiKey);
  }

  if (clears.has('omniRouteApiKey')) {
    update.omniRouteApiKeyEnc = '';
    update.omniRouteApiKeyMask = '';
  }
  if (clears.has('pexelsApiKey')) {
    update.pexelsApiKeyEnc = '';
    update.pexelsApiKeyMask = '';
  }
  if (clears.has('telegramSession')) {
    update.telegramSessionEnc = '';
    update.telegramConnected = false;
    update.telegramPhoneMasked = '';
    update.telegramAccountName = '';
    update.telegramUsername = '';
  }
  if (clears.has('telegramCredentials')) {
    update.telegramApiIdEnc = '';
    update.telegramApiHashEnc = '';
    update.telegramSessionEnc = '';
    update.telegramConnected = false;
    update.telegramPhoneMasked = '';
    update.telegramAccountName = '';
    update.telegramUsername = '';
  }

  await db
    .update(agentSettings)
    .set(update)
    .where(eq(agentSettings.userId, userId));
}

export async function listGeminiKeysPublic(userId: number): Promise<GeminiKeyItem[]> {
  if (!isDatabaseConfigured) {
    const now = Date.now();
    return memGetGeminiKeys(userId)
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
      .map((r) => {
        let status: GeminiKeyStatus =
          r.status === 'cooldown' || r.status === 'invalid' ? r.status : 'active';
        if (status === 'cooldown' && r.cooldownUntil && r.cooldownUntil.getTime() <= now) {
          status = 'active';
        }
        return {
          id: r.id,
          label: r.label,
          keyMask: r.keyMask,
          enabled: r.enabled,
          status,
          cooldownUntil: r.cooldownUntil ? r.cooldownUntil.toISOString() : null,
          lastError: r.lastError,
          successCount: r.successCount,
          errorCount: r.errorCount,
          lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
        };
      });
  }
  const rows = await db
    .select()
    .from(geminiApiKeys)
    .where(eq(geminiApiKeys.userId, userId))
    .orderBy(asc(geminiApiKeys.sortOrder), asc(geminiApiKeys.id));

  const now = Date.now();
  return rows.map((r) => {
    let status: GeminiKeyStatus =
      r.status === 'cooldown' || r.status === 'invalid' ? r.status : 'active';
    if (status === 'cooldown' && r.cooldownUntil && r.cooldownUntil.getTime() <= now) {
      status = 'active';
    }
    return {
      id: r.id,
      label: r.label,
      keyMask: r.keyMask,
      enabled: r.enabled,
      status,
      cooldownUntil: r.cooldownUntil ? r.cooldownUntil.toISOString() : null,
      lastError: r.lastError,
      successCount: r.successCount,
      errorCount: r.errorCount,
      lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
    };
  });
}

export async function listGeminiKeysDecrypted(userId: number): Promise<DecryptedGeminiKey[]> {
  if (!isDatabaseConfigured) {
    return memGetGeminiKeys(userId)
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
      .map((r) => {
        const apiKey = decryptSecret(r.apiKeyEnc);
        if (!apiKey) return null;
        return {
          id: r.id,
          label: r.label || `Kalit #${r.id}`,
          apiKey,
          keyMask: r.keyMask,
          enabled: r.enabled,
          status: r.status,
          cooldownUntil: r.cooldownUntil,
          lastError: r.lastError,
          successCount: r.successCount,
          errorCount: r.errorCount,
          sortOrder: r.sortOrder,
        };
      })
      .filter((x): x is DecryptedGeminiKey => x !== null);
  }
  const rows = await db
    .select()
    .from(geminiApiKeys)
    .where(eq(geminiApiKeys.userId, userId))
    .orderBy(asc(geminiApiKeys.sortOrder), asc(geminiApiKeys.id));

  const out: DecryptedGeminiKey[] = [];
  for (const r of rows) {
    const apiKey = decryptSecret(r.apiKeyEnc);
    if (!apiKey) continue;
    out.push({
      id: r.id,
      label: r.label || `Kalit #${r.id}`,
      apiKey,
      keyMask: r.keyMask,
      enabled: r.enabled,
      status: r.status === 'cooldown' || r.status === 'invalid' ? r.status : 'active',
      cooldownUntil: r.cooldownUntil,
      lastError: r.lastError,
      successCount: r.successCount,
      errorCount: r.errorCount,
      sortOrder: r.sortOrder,
    });
  }
  return out;
}

/**
 * Server-only helper that returns all enabled Gemini API keys stored in the
 * `gemini_api_keys` table across the instance (e.g. uploaded by admin under
 * another userId) so every user's LLM and TTS/STT calls share the rotating pool.
 * Raw keys MUST never be returned to client responses.
 */
export async function listAllSharedGeminiKeysDecrypted(): Promise<DecryptedGeminiKey[]> {
  if (!isDatabaseConfigured) {
    return [];
  }
  const rows = await db
    .select()
    .from(geminiApiKeys)
    .orderBy(asc(geminiApiKeys.sortOrder), asc(geminiApiKeys.id));

  const out: DecryptedGeminiKey[] = [];
  for (const r of rows) {
    if (!r.enabled) continue;
    const apiKey = decryptSecret(r.apiKeyEnc);
    if (!apiKey) continue;
    out.push({
      id: r.id,
      label: r.label || `Kalit #${r.id}`,
      apiKey,
      keyMask: r.keyMask,
      enabled: r.enabled,
      status: r.status === 'cooldown' || r.status === 'invalid' ? r.status : 'active',
      cooldownUntil: r.cooldownUntil,
      lastError: r.lastError,
      successCount: r.successCount,
      errorCount: r.errorCount,
      sortOrder: r.sortOrder,
    });
  }
  return out;
}

export async function addGeminiKeysForUser(
  userId: number,
  entries: Array<{ label?: string; apiKey: string }>
): Promise<GeminiKeyItem[]> {
  if (!isDatabaseConfigured) {
    const list = memGetGeminiKeys(userId);
    let maxOrder = list.reduce((m, r) => Math.max(m, r.sortOrder), -1);
    let count = list.length;
    for (const e of entries) {
      const rawKey = e.apiKey.trim();
      if (rawKey.length < 16) continue;
      count += 1;
      maxOrder += 1;
      const now = new Date();
      list.push({
        id: memNextGeminiKeyId(),
        userId,
        label: (e.label || '').trim().slice(0, 60) || `Gemini #${count}`,
        apiKeyEnc: encryptSecret(rawKey),
        keyMask: maskSecret(rawKey),
        enabled: true,
        status: 'active',
        cooldownUntil: null,
        lastError: '',
        successCount: 0,
        errorCount: 0,
        lastUsedAt: null,
        sortOrder: maxOrder,
        createdAt: now,
        updatedAt: now,
      });
    }
    return listGeminiKeysPublic(userId);
  }
  const existing = await db
    .select({ id: geminiApiKeys.id, keyMask: geminiApiKeys.keyMask, sortOrder: geminiApiKeys.sortOrder })
    .from(geminiApiKeys)
    .where(eq(geminiApiKeys.userId, userId));

  let maxOrder = existing.reduce((m, r) => Math.max(m, r.sortOrder), -1);
  let count = existing.length;

  const toInsert = entries
    .map((e) => ({
      rawKey: e.apiKey.trim(),
      label: (e.label || '').trim().slice(0, 60),
    }))
    .filter((e) => e.rawKey.length >= 16);

  if (toInsert.length > 0) {
    await db.insert(geminiApiKeys).values(
      toInsert.map((item) => {
        count += 1;
        maxOrder += 1;
        return {
          userId,
          label: item.label || `Gemini #${count}`,
          apiKeyEnc: encryptSecret(item.rawKey),
          keyMask: maskSecret(item.rawKey),
          enabled: true,
          status: 'active',
          lastError: '',
          sortOrder: maxOrder,
          updatedAt: new Date(),
        };
      })
    );
  }

  return listGeminiKeysPublic(userId);
}

export async function updateGeminiKeyForUser(
  userId: number,
  keyId: number,
  patch: { label?: string; enabled?: boolean; resetStatus?: boolean }
): Promise<boolean> {
  if (!isDatabaseConfigured) {
    const item = memGetGeminiKeys(userId).find((k) => k.id === keyId);
    if (!item) return false;
    if (typeof patch.label === 'string') item.label = patch.label.trim().slice(0, 60);
    if (typeof patch.enabled === 'boolean') item.enabled = patch.enabled;
    if (patch.resetStatus) {
      item.status = 'active';
      item.cooldownUntil = null;
      item.lastError = '';
    }
    item.updatedAt = new Date();
    return true;
  }
  const update: Record<string, unknown> = { updatedAt: new Date() };
  if (typeof patch.label === 'string') {
    update.label = patch.label.trim().slice(0, 60);
  }
  if (typeof patch.enabled === 'boolean') {
    update.enabled = patch.enabled;
  }
  if (patch.resetStatus) {
    update.status = 'active';
    update.cooldownUntil = null;
    update.lastError = '';
  }
  const rows = await db
    .update(geminiApiKeys)
    .set(update)
    .where(and(eq(geminiApiKeys.userId, userId), eq(geminiApiKeys.id, keyId)))
    .returning({ id: geminiApiKeys.id });
  return rows.length > 0;
}

export async function deleteGeminiKeyForUser(userId: number, keyId: number): Promise<boolean> {
  if (!isDatabaseConfigured) {
    const list = memGetGeminiKeys(userId);
    const idx = list.findIndex((k) => k.id === keyId);
    if (idx === -1) return false;
    list.splice(idx, 1);
    return true;
  }
  const rows = await db
    .delete(geminiApiKeys)
    .where(and(eq(geminiApiKeys.userId, userId), eq(geminiApiKeys.id, keyId)))
    .returning({ id: geminiApiKeys.id });
  return rows.length > 0;
}

export async function markGeminiKeySuccess(keyId: number): Promise<void> {
  if (!isDatabaseConfigured) {
    for (const list of getMemoryStore().geminiKeysByUserId.values()) {
      const item = list.find((k) => k.id === keyId);
      if (item) {
        item.status = 'active';
        item.cooldownUntil = null;
        item.lastError = '';
        item.successCount += 1;
        item.lastUsedAt = new Date();
        item.updatedAt = new Date();
        return;
      }
    }
    return;
  }
  await db
    .update(geminiApiKeys)
    .set({
      status: 'active',
      cooldownUntil: null,
      lastError: '',
      successCount: sql`${geminiApiKeys.successCount} + 1`,
      lastUsedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(geminiApiKeys.id, keyId));
}

export async function markGeminiKeyFailure(
  keyId: number,
  status: 'cooldown' | 'invalid',
  errorMessage: string,
  cooldownSeconds = 60
): Promise<void> {
  const cooldownUntil =
    status === 'cooldown' ? new Date(Date.now() + cooldownSeconds * 1000) : null;
  if (!isDatabaseConfigured) {
    for (const list of getMemoryStore().geminiKeysByUserId.values()) {
      const item = list.find((k) => k.id === keyId);
      if (item) {
        item.status = status;
        item.cooldownUntil = cooldownUntil;
        item.lastError = errorMessage.slice(0, 240);
        item.errorCount += 1;
        item.lastUsedAt = new Date();
        item.updatedAt = new Date();
        return;
      }
    }
    return;
  }
  await db
    .update(geminiApiKeys)
    .set({
      status,
      cooldownUntil,
      lastError: errorMessage.slice(0, 240),
      errorCount: sql`${geminiApiKeys.errorCount} + 1`,
      lastUsedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(geminiApiKeys.id, keyId));
}

export async function buildEnhancedPublicConfig(
  userId: number,
  runtimeOnline: boolean
): Promise<PublicServerConfig> {
  const s = await ensureAgentSettingsRow(userId);
  const cfg = getServerConfig();

  const hasApiId = Boolean(s.telegramApiIdEnc) || Boolean(cfg.keys.telegramApiId);
  const hasApiHash = Boolean(s.telegramApiHashEnc) || Boolean(cfg.keys.telegramApiHash);
  const hasSession = Boolean(s.telegramSessionEnc) || Boolean(cfg.keys.telegramSession);

  // Never expose global admin keys, URLs, key masks, models, or key counts to user panel network responses.
  return {
    aiProviderMode: 'gemini_pool',
    omniRouteUrl: '',
    omniRouteModel: '',
    omniRouteApiKeyMask: '',
    geminiModel: '',
    geminiKeysCount: 0,
    geminiActiveKeysCount: 0,
    telegramApiIdConfigured: hasApiId,
    telegramApiHashConfigured: hasApiHash,
    telegramSessionConfigured: hasSession,
    telegramConnected: Boolean(s.telegramConnected && hasSession),
    telegramRuntimeOnline: runtimeOnline,
    telegramPhoneMasked: s.telegramPhoneMasked || '',
    telegramAccountName: s.telegramAccountName || '',
    telegramUsername: s.telegramUsername || '',
    omniRouteApiKeyConfigured: false,
    pexelsApiKeyConfigured: false,
    pexelsApiKeyMask: '',
    connectedMode: 'cloudsql',
  };
}

function getTashkentTime(withSeconds = false): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tashkent',
    hour: '2-digit',
    minute: '2-digit',
    second: withSeconds ? '2-digit' : undefined,
    hour12: false,
  }).formatToParts(new Date());
  const hh = String(Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24).padStart(2, '0');
  const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
  if (!withSeconds) return `${hh}:${mm}`;
  const ss = parts.find((p) => p.type === 'second')?.value ?? '00';
  return `${hh}:${mm}:${ss}`;
}

export async function saveTelegramEmojisForUser(
  userId: number,
  emojis: string[]
): Promise<{ emojis: string[]; syncedAt: string }> {
  const cleaned = Array.from(
    new Set(emojis.map((e) => e.trim()).filter((e) => e.length > 0 && e.length <= 16))
  ).slice(0, 120);
  const syncedAt = new Date().toISOString();

  if (!isDatabaseConfigured) {
    const state = memEnsureState(userId);
    state.reactions.telegramEmojis = cleaned;
    state.reactions.telegramEmojisSyncedAt = syncedAt;
    return { emojis: cleaned, syncedAt };
  }

  const rows = await db
    .select({ reactionsMetaJson: dashboardConfigs.reactionsMetaJson })
    .from(dashboardConfigs)
    .where(eq(dashboardConfigs.userId, userId))
    .limit(1);

  const prevMeta = (rows[0]?.reactionsMetaJson ?? {}) as Record<string, unknown>;
  await db
    .update(dashboardConfigs)
    .set({
      reactionsMetaJson: {
        ...prevMeta,
        telegramEmojis: cleaned,
        telegramEmojisSyncedAt: syncedAt,
      },
      updatedAt: new Date(),
    })
    .where(eq(dashboardConfigs.userId, userId));

  return { emojis: cleaned, syncedAt };
}

function redactSensitiveText(input: string): string {
  return String(input || '')
    .replace(/AIza[A-Za-z0-9_-]{12,}/g, 'AIza••••[REDACTED]')
    .replace(/v1:[A-Za-z0-9+/=_-]{4,}:[A-Za-z0-9+/=_-]{4,}:[A-Za-z0-9+/=_-]{4,}/g, 'v1:[CIPHERTEXT_REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
}

let cachedFallbackLogUserId: number | null = null;
let cachedFallbackLogUserAt = 0;

async function resolveDiagnosticUserId(preferred?: number | null): Promise<number | null> {
  if (typeof preferred === 'number' && Number.isFinite(preferred) && preferred > 0) {
    return Math.floor(preferred);
  }
  if (!isDatabaseConfigured) {
    const first = getMemoryStore().usersById.keys().next().value;
    return typeof first === 'number' ? first : 1;
  }
  const now = Date.now();
  if (cachedFallbackLogUserId && now - cachedFallbackLogUserAt < 60_000) {
    return cachedFallbackLogUserId;
  }
  try {
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .orderBy(asc(users.id))
      .limit(1);
    const id = rows[0]?.id ?? null;
    if (id) {
      cachedFallbackLogUserId = id;
      cachedFallbackLogUserAt = now;
    }
    return id;
  } catch {
    return null;
  }
}

export async function appendAgentLog(
  userId: number,
  level: LogLevel,
  moduleName: string,
  message: string
): Promise<void> {
  const safeMsg = redactSensitiveText(message).slice(0, 1500);
  const safeModule = moduleName.slice(0, 40);
  const timestampLabel = getTashkentTime(true);
  const externalId = `log-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  if (!isDatabaseConfigured) {
    const state = memEnsureState(userId);
    state.logs.push({
      id: externalId,
      timestamp: timestampLabel,
      level,
      module: safeModule,
      message: safeMsg,
    });
    if (state.logs.length > 400) state.logs.splice(0, state.logs.length - 400);
    return;
  }
  await db.insert(appLogs).values({
    userId,
    externalId,
    timestampLabel,
    level,
    module: safeModule,
    message: safeMsg,
  });
}

/**
 * Guaranteed non-throwing diagnostic logger for every backend lifecycle step.
 * Redacts secrets automatically, mirrors to stdout/stderr, and writes to public.app_logs.
 */
export async function appendDiagnosticLog(
  userId: number | null | undefined,
  level: LogLevel,
  moduleName: string,
  message: string
): Promise<void> {
  const safeMsg = redactSensitiveText(message).slice(0, 1500);
  const safeModule = moduleName.slice(0, 40);
  const consoleLine = `[${safeModule}] [${level}] ${safeMsg}`;
  if (level === 'ERROR') console.error(consoleLine);
  else if (level === 'WARNING') console.warn(consoleLine);
  else console.log(consoleLine);

  try {
    const resolvedId = await resolveDiagnosticUserId(userId);
    if (!resolvedId) return;
    await appendAgentLog(resolvedId, level, safeModule, safeMsg);
  } catch {
    // Logging must never crash the request flow
  }
}

export interface AdminLogRecord {
  id: number;
  userId: number;
  userUid: string;
  userEmail: string;
  userName: string;
  externalId: string;
  timestamp: string;
  level: LogLevel;
  module: string;
  message: string;
  createdAt: string;
}

export async function listAdminAppLogs(options: {
  limit?: number;
  level?: string;
  module?: string;
  userId?: number | null;
  search?: string;
  beforeId?: number | null;
} = {}): Promise<{
  logs: AdminLogRecord[];
  hasMore: boolean;
  nextCursor: number | null;
}> {
  const safeLimit = Math.max(1, Math.min(250, Math.floor(Number(options.limit) || 100)));
  const levelFilter = options.level?.trim().toUpperCase() || '';
  const moduleFilter = options.module?.trim().toLowerCase() || '';
  const searchFilter = options.search?.trim().toLowerCase() || '';
  const userIdFilter =
    typeof options.userId === 'number' && Number.isFinite(options.userId) && options.userId > 0
      ? Math.floor(options.userId)
      : null;
  const beforeId =
    typeof options.beforeId === 'number' && Number.isFinite(options.beforeId) && options.beforeId > 0
      ? Math.floor(options.beforeId)
      : null;

  if (!isDatabaseConfigured) {
    const store = getMemoryStore();
    const collected: AdminLogRecord[] = [];
    let syntheticId = 1;
    for (const [uid, st] of store.statesByUserId.entries()) {
      const u = store.usersById.get(uid);
      for (const l of st.logs) {
        collected.push({
          id: syntheticId++,
          userId: uid,
          userUid: u?.uid || String(uid),
          userEmail: u?.email || '',
          userName: u?.displayName || 'User',
          externalId: l.id,
          timestamp: l.timestamp,
          level: l.level,
          module: l.module,
          message: l.message,
          createdAt: new Date().toISOString(),
        });
      }
    }
    const filtered = collected
      .sort((a, b) => b.id - a.id)
      .filter((r) => (!levelFilter || r.level === levelFilter))
      .filter((r) => (!moduleFilter || r.module.toLowerCase() === moduleFilter))
      .filter((r) => (!userIdFilter || r.userId === userIdFilter))
      .filter((r) => (!searchFilter || r.message.toLowerCase().includes(searchFilter) || r.module.toLowerCase().includes(searchFilter)))
      .filter((r) => (beforeId === null || r.id < beforeId));
    const hasMore = filtered.length > safeLimit;
    const logs = hasMore ? filtered.slice(0, safeLimit) : filtered;
    return {
      logs,
      hasMore,
      nextCursor: hasMore && logs.length > 0 ? logs[logs.length - 1].id : null,
    };
  }

  const conditions = [];
  if (levelFilter) conditions.push(eq(appLogs.level, levelFilter));
  if (moduleFilter) conditions.push(eq(appLogs.module, moduleFilter));
  if (userIdFilter !== null) conditions.push(eq(appLogs.userId, userIdFilter));
  if (beforeId !== null) conditions.push(lt(appLogs.id, beforeId));

  const query = db
    .select({
      id: appLogs.id,
      userId: appLogs.userId,
      userUid: users.uid,
      userEmail: users.email,
      userName: users.displayName,
      externalId: appLogs.externalId,
      timestamp: appLogs.timestampLabel,
      level: appLogs.level,
      module: appLogs.module,
      message: appLogs.message,
      createdAt: appLogs.createdAt,
    })
    .from(appLogs)
    .leftJoin(users, eq(users.id, appLogs.userId));

  const rowsRaw = await (conditions.length > 0
    ? query.where(conditions.length === 1 ? conditions[0] : and(...conditions))
    : query
  )
    .orderBy(desc(appLogs.id))
    .limit(searchFilter ? safeLimit * 3 : safeLimit + 1);

  const filtered = searchFilter
    ? rowsRaw.filter(
        (r) =>
          (r.message || '').toLowerCase().includes(searchFilter) ||
          (r.module || '').toLowerCase().includes(searchFilter)
      )
    : rowsRaw;

  const hasMore = filtered.length > safeLimit;
  const sliced = hasMore ? filtered.slice(0, safeLimit) : filtered;
  const logs: AdminLogRecord[] = sliced.map((r) => ({
    id: r.id,
    userId: r.userId,
    userUid: r.userUid || String(r.userId),
    userEmail: r.userEmail || '',
    userName: r.userName || 'Foydalanuvchi',
    externalId: r.externalId,
    timestamp: r.timestamp,
    level: (r.level === 'ERROR' || r.level === 'WARNING' || r.level === 'SUCCESS' ? r.level : 'INFO') as LogLevel,
    module: r.module,
    message: r.message,
    createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString(),
  }));

  return {
    logs,
    hasMore,
    nextCursor: hasMore && logs.length > 0 ? logs[logs.length - 1].id : null,
  };
}

const MAX_STORED_MESSAGES_PER_CHAT = 200;

export async function appendArchiveMessage(options: {
  userId: number;
  externalId: string;
  chatTitle: string;
  chatType: 'private' | 'group' | 'channel';
  username: string;
  role: 'user' | 'assistant';
  senderName: string;
  text: string;
  mediaTag?: string;
}): Promise<void> {
  const timeStr = getTashkentTime(false);
  if (!isDatabaseConfigured) {
    const state = memEnsureState(options.userId);
    const msgEntry: ConversationMessage = {
      id: `${options.role === 'assistant' ? 'a' : 'u'}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      role: options.role,
      text: options.text.slice(0, 2000),
      time: timeStr,
      ...(options.senderName ? { senderName: options.senderName.slice(0, 80) } : {}),
      ...(options.mediaTag ? { mediaTag: options.mediaTag.slice(0, 60) } : {}),
    };
    const summary = options.mediaTag
      ? `${options.mediaTag}${options.text ? ` · ${options.text}` : ''}`.slice(0, 160)
      : options.text.slice(0, 160);
    const existing = state.conversations.find((c) => c.id === options.externalId);
    if (!existing) {
      state.conversations.unshift({
        id: options.externalId,
        chatTitle: options.chatTitle.slice(0, 120),
        chatType: options.chatType,
        username: options.username.slice(0, 80),
        messageCount: 1,
        lastActive: 'Hozirgina',
        summary,
        messages: [msgEntry],
      });
    } else {
      existing.chatTitle = options.chatTitle.slice(0, 120);
      existing.chatType = options.chatType;
      existing.username = options.username.slice(0, 80);
      existing.messageCount += 1;
      existing.lastActive = 'Hozirgina';
      existing.summary = summary;
      existing.messages = [...existing.messages, msgEntry].slice(-MAX_STORED_MESSAGES_PER_CHAT);
    }
    return;
  }
  const existing = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.userId, options.userId), eq(conversations.externalId, options.externalId)))
    .limit(1);

  const prevMessages: ConversationMessage[] = Array.isArray(existing[0]?.messagesJson)
    ? (existing[0].messagesJson as unknown as ConversationMessage[])
    : [];

  const msgEntry: ConversationMessage = {
    id: `${options.role === 'assistant' ? 'a' : 'u'}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    role: options.role,
    text: options.text.slice(0, 2000),
    time: timeStr,
    ...(options.senderName ? { senderName: options.senderName.slice(0, 80) } : {}),
    ...(options.mediaTag ? { mediaTag: options.mediaTag.slice(0, 60) } : {}),
  };

  const nextMessages = [...prevMessages, msgEntry].slice(-MAX_STORED_MESSAGES_PER_CHAT);
  const summary = options.mediaTag
    ? `${options.mediaTag}${options.text ? ` · ${options.text}` : ''}`.slice(0, 160)
    : options.text.slice(0, 160);

  if (existing.length === 0) {
    await db.insert(conversations).values({
      userId: options.userId,
      externalId: options.externalId,
      chatTitle: options.chatTitle.slice(0, 120),
      chatType: options.chatType,
      username: options.username.slice(0, 80),
      messageCount: 1,
      lastActive: 'Hozirgina',
      summary,
      messagesJson: nextMessages.map((m) => ({ ...m })),
      sortOrder: 0,
      updatedAt: new Date(),
    });
  } else {
    await db
      .update(conversations)
      .set({
        chatTitle: options.chatTitle.slice(0, 120),
        chatType: options.chatType,
        username: options.username.slice(0, 80),
        messageCount: (existing[0].messageCount || 0) + 1,
        lastActive: 'Hozirgina',
        summary,
        messagesJson: nextMessages.map((m) => ({ ...m })),
        updatedAt: new Date(),
      })
      .where(eq(conversations.id, existing[0].id));
  }
}

export async function appendConversationTurn(
  userId: number,
  externalId: string,
  chatTitle: string,
  chatType: 'private' | 'group' | 'channel',
  username: string,
  userText: string,
  assistantText: string,
  _contextWindow = MAX_STORED_MESSAGES_PER_CHAT,
  mediaTag?: string,
  senderName?: string
): Promise<void> {
  const timeStr = getTashkentTime(false);
  if (!isDatabaseConfigured) {
    const state = memEnsureState(userId);
    const userEntry: ConversationMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: userText.slice(0, 2000),
      time: timeStr,
      ...(senderName ? { senderName: senderName.slice(0, 80) } : {}),
      ...(mediaTag ? { mediaTag: mediaTag.slice(0, 60) } : {}),
    };
    const assistantEntry: ConversationMessage = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant',
      text: assistantText.slice(0, 2000),
      time: timeStr,
      senderName: 'Siz (agent)',
    };
    const summary = mediaTag
      ? `${mediaTag}${userText ? ` · ${userText}` : ''}`.slice(0, 160)
      : userText.slice(0, 160);
    const existing = state.conversations.find((c) => c.id === externalId);
    if (!existing) {
      state.conversations.unshift({
        id: externalId,
        chatTitle: chatTitle.slice(0, 120),
        chatType,
        username: username.slice(0, 80),
        messageCount: 2,
        lastActive: 'Hozirgina',
        summary,
        messages: [userEntry, assistantEntry],
      });
    } else {
      existing.chatTitle = chatTitle.slice(0, 120);
      existing.chatType = chatType;
      existing.username = username.slice(0, 80);
      existing.messageCount += 2;
      existing.lastActive = 'Hozirgina';
      existing.summary = summary;
      existing.messages = [...existing.messages, userEntry, assistantEntry].slice(-MAX_STORED_MESSAGES_PER_CHAT);
    }
    return;
  }
  const existing = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.userId, userId), eq(conversations.externalId, externalId)))
    .limit(1);

  const prevMessages: ConversationMessage[] = Array.isArray(existing[0]?.messagesJson)
    ? (existing[0].messagesJson as unknown as ConversationMessage[])
    : [];
  const userEntry: ConversationMessage = {
    id: `u-${Date.now()}`,
    role: 'user' as const,
    text: userText.slice(0, 2000),
    time: timeStr,
    ...(senderName ? { senderName: senderName.slice(0, 80) } : {}),
    ...(mediaTag ? { mediaTag: mediaTag.slice(0, 60) } : {}),
  };
  const nextMessages: ConversationMessage[] = [
    ...prevMessages,
    userEntry,
    {
      id: `a-${Date.now() + 1}`,
      role: 'assistant' as const,
      text: assistantText.slice(0, 2000),
      time: timeStr,
      senderName: 'Siz (agent)',
    },
  ].slice(-MAX_STORED_MESSAGES_PER_CHAT);

  const summary = mediaTag
    ? `${mediaTag}${userText ? ` · ${userText}` : ''}`.slice(0, 160)
    : userText.slice(0, 160);

  if (existing.length === 0) {
    await db.insert(conversations).values({
      userId,
      externalId,
      chatTitle: chatTitle.slice(0, 120),
      chatType,
      username: username.slice(0, 80),
      messageCount: 2,
      lastActive: 'Hozirgina',
      summary,
      messagesJson: nextMessages.map((m) => ({ ...m })),
      sortOrder: 0,
      updatedAt: new Date(),
    });
  } else {
    await db
      .update(conversations)
      .set({
        chatTitle: chatTitle.slice(0, 120),
        chatType,
        username: username.slice(0, 80),
        messageCount: (existing[0].messageCount || 0) + 2,
        lastActive: 'Hozirgina',
        summary,
        messagesJson: nextMessages.map((m) => ({ ...m })),
        updatedAt: new Date(),
      })
      .where(eq(conversations.id, existing[0].id));
  }
}

export async function getConversationHistory(
  userId: number,
  externalId: string,
  limit = 100
): Promise<ConversationMessage[]> {
  if (!isDatabaseConfigured) {
    const conv = memEnsureState(userId).conversations.find((c) => c.id === externalId);
    return conv ? conv.messages.slice(-limit) : [];
  }
  const rows = await db
    .select({ messagesJson: conversations.messagesJson })
    .from(conversations)
    .where(and(eq(conversations.userId, userId), eq(conversations.externalId, externalId)))
    .limit(1);
  if (!rows[0] || !Array.isArray(rows[0].messagesJson)) return [];
  return (rows[0].messagesJson as unknown as ConversationMessage[]).slice(-limit);
}

export async function appendReactionMemory(
  userId: number,
  chatTitle: string,
  senderName: string,
  triggerMessage: string,
  reactionApplied: string,
  delayUsedSec: number,
  replySent?: string
): Promise<void> {
  const timestampLabel = getTashkentTime(false);
  if (!isDatabaseConfigured) {
    memEnsureState(userId).reactionMemory.unshift({
      id: `rm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      chatTitle: chatTitle.slice(0, 120),
      senderName: senderName.slice(0, 100),
      triggerMessage: triggerMessage.slice(0, 500),
      reactionApplied: reactionApplied.slice(0, 16),
      replySent: replySent ? replySent.slice(0, 500) : undefined,
      delayUsedSec,
      timestamp: timestampLabel,
    });
    return;
  }
  await db.insert(reactionMemory).values({
    userId,
    externalId: `rm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    chatTitle: chatTitle.slice(0, 120),
    senderName: senderName.slice(0, 100),
    triggerMessage: triggerMessage.slice(0, 500),
    reactionApplied: reactionApplied.slice(0, 16),
    replySent: replySent ? replySent.slice(0, 500) : null,
    delayUsedSec,
    timestampLabel,
  });
}

export async function incrementAgentStat(
  userId: number,
  field: 'message' | 'reaction',
  responseMs?: number
): Promise<void> {
  if (!isDatabaseConfigured) {
    const st = memEnsureState(userId).status;
    if (field === 'message') {
      st.messagesToday += 1;
      st.messagesTotal += 1;
      if (typeof responseMs === 'number' && responseMs > 0) {
        const prev = st.avgResponseMs || responseMs;
        st.avgResponseMs = Math.round(prev * 0.7 + responseMs * 0.3);
      }
    } else {
      st.reactionsToday += 1;
      st.reactionsTotal += 1;
    }
    st.lastActivityAt = 'Hozirgina';
    return;
  }
  const rows = await db
    .select({ statusJson: dashboardConfigs.statusJson })
    .from(dashboardConfigs)
    .where(eq(dashboardConfigs.userId, userId))
    .limit(1);
  if (!rows[0]) return;
  const st = { ...(rows[0].statusJson ?? {}) } as Record<string, unknown>;
  if (field === 'message') {
    st.messagesToday = Number(st.messagesToday || 0) + 1;
    st.messagesTotal = Number(st.messagesTotal || 0) + 1;
    if (typeof responseMs === 'number' && responseMs > 0) {
      const prev = Number(st.avgResponseMs || responseMs);
      st.avgResponseMs = Math.round(prev * 0.7 + responseMs * 0.3);
    }
  } else {
    st.reactionsToday = Number(st.reactionsToday || 0) + 1;
    st.reactionsTotal = Number(st.reactionsTotal || 0) + 1;
  }
  st.lastActivityAt = 'Hozirgina';
  await db
    .update(dashboardConfigs)
    .set({ statusJson: st, updatedAt: new Date() })
    .where(eq(dashboardConfigs.userId, userId));
}

export async function listConnectedUsersForAutostart() {
  if (!isDatabaseConfigured) {
    const store = getMemoryStore();
    const out: Array<{
      userId: number;
      uid: string;
      telegramConnected: boolean;
      telegramSessionEnc: string;
      running: boolean;
    }> = [];
    for (const [userId, s] of store.settingsByUserId.entries()) {
      const user = store.usersById.get(userId);
      const state = store.statesByUserId.get(userId);
      if (user && state && s.telegramConnected && s.telegramSessionEnc.length > 0 && state.status.running) {
        out.push({
          userId,
          uid: user.uid,
          telegramConnected: s.telegramConnected,
          telegramSessionEnc: s.telegramSessionEnc,
          running: state.status.running,
        });
      }
    }
    return out;
  }
  const rows = await db
    .select({
      userId: agentSettings.userId,
      uid: users.uid,
      telegramConnected: agentSettings.telegramConnected,
      telegramSessionEnc: agentSettings.telegramSessionEnc,
      running: dashboardConfigs.running,
    })
    .from(agentSettings)
    .innerJoin(users, eq(users.id, agentSettings.userId))
    .innerJoin(dashboardConfigs, eq(dashboardConfigs.userId, agentSettings.userId))
    .orderBy(desc(agentSettings.updatedAt));

  return rows.filter(
    (r) => r.telegramConnected && r.telegramSessionEnc.length > 0 && r.running
  );
}

export async function getRuntimeRulesForUser(userId: number) {
  if (!isDatabaseConfigured) {
    const state = memEnsureState(userId);
    return {
      cfg: {
        running: state.status.running,
        aiJson: state.ai as unknown as Record<string, unknown>,
        reactionsMetaJson: {
          enabled: state.reactions.enabled,
          globalDelaySeconds: state.reactions.globalDelaySeconds,
          cooldownSeconds: state.reactions.cooldownSeconds,
          quietHoursEnabled: state.reactions.quietHoursEnabled,
          quietStart: state.reactions.quietStart,
          quietEnd: state.reactions.quietEnd,
        },
        groupsMetaJson: {
          enabled: state.groups.enabled,
          replyInPrivateGroups: state.groups.replyInPrivateGroups ?? true,
          defaultMentionRule: state.groups.defaultMentionRule,
          triggerKeywords: state.groups.triggerKeywords,
          ignoreBots: state.groups.ignoreBots,
          maxReplyPerMinute: state.groups.maxReplyPerMinute,
        },
      },
      reactionRules: state.reactions.rules.map((r, idx) => ({
        id: idx + 1,
        userId,
        externalId: r.id,
        enabled: r.enabled,
        triggerText: r.triggerText,
        responseType: r.responseType,
        emoji: r.emoji,
        replyText: r.replyText,
        delaySeconds: r.delaySeconds,
        matchMode: r.matchMode,
        sortOrder: idx,
        updatedAt: new Date(),
      })),
      groups: state.groups.groups.map((g, idx) => ({
        id: idx + 1,
        userId,
        externalId: g.id,
        title: g.title,
        username: g.username,
        enabled: g.enabled,
        mentionRuleOverride: g.mentionRuleOverride,
        memberCount: g.memberCount,
        messagesHandled: g.messagesHandled,
        lastMessageAt: g.lastMessageAt,
        sortOrder: idx,
        updatedAt: new Date(),
      })),
    };
  }
  const [cfgRows, rRules, gRows] = await Promise.all([
    db
      .select()
      .from(dashboardConfigs)
      .where(eq(dashboardConfigs.userId, userId))
      .limit(1),
    db
      .select()
      .from(reactionRules)
      .where(eq(reactionRules.userId, userId))
      .orderBy(asc(reactionRules.sortOrder), asc(reactionRules.id)),
    db
      .select()
      .from(telegramGroups)
      .where(eq(telegramGroups.userId, userId))
      .orderBy(asc(telegramGroups.sortOrder), asc(telegramGroups.id)),
  ]);
  return {
    cfg: cfgRows[0] ?? null,
    reactionRules: rRules,
    groups: gRows,
  };
}

export async function mergeSyncedTelegramGroups(
  userId: number,
  incoming: Array<{
    id: string;
    title: string;
    username: string;
    memberCount: number;
  }>
): Promise<TelegramGroup[]> {
  if (!isDatabaseConfigured) {
    const state = memEnsureState(userId);
    const byId = new Map(state.groups.groups.map((g) => [g.id, g]));
    for (const item of incoming) {
      const prev = byId.get(item.id);
      if (prev) {
        prev.title = item.title;
        prev.username = item.username;
        prev.memberCount = item.memberCount;
      } else {
        const isPrivate = !item.username || item.username === 'Maxfiy guruh';
        state.groups.groups.push({
          id: item.id,
          title: item.title,
          username: item.username,
          enabled: isPrivate,
          mentionRuleOverride: 'default',
          memberCount: item.memberCount,
          messagesHandled: 0,
          lastMessageAt: '—',
        });
      }
    }
    return structuredClone(state.groups.groups);
  }
  const existing = await db
    .select()
    .from(telegramGroups)
    .where(eq(telegramGroups.userId, userId));
  const byExt = new Map(existing.map((g) => [g.externalId, g]));

  await db.transaction(async (tx) => {
    for (let i = 0; i < incoming.length; i++) {
      const item = incoming[i];
      const prev = byExt.get(item.id);
      if (prev) {
        await tx
          .update(telegramGroups)
          .set({
            title: item.title,
            username: item.username,
            memberCount: item.memberCount,
            updatedAt: new Date(),
          })
          .where(eq(telegramGroups.id, prev.id));
      } else {
        const isPrivate = !item.username || item.username === 'Maxfiy guruh';
        await tx.insert(telegramGroups).values({
          userId,
          externalId: item.id,
          title: item.title,
          username: item.username,
          enabled: isPrivate, // Reply in private groups by default; keep large public groups opt-in
          mentionRuleOverride: 'default',
          memberCount: item.memberCount,
          messagesHandled: 0,
          lastMessageAt: '—',
          sortOrder: existing.length + i,
          updatedAt: new Date(),
        });
      }
    }
  });

  const updated = await db
    .select()
    .from(telegramGroups)
    .where(eq(telegramGroups.userId, userId))
    .orderBy(asc(telegramGroups.sortOrder), asc(telegramGroups.id));

  return updated.map((g) => ({
    id: g.externalId,
    title: g.title,
    username: g.username,
    enabled: g.enabled,
    mentionRuleOverride: (g.mentionRuleOverride as TelegramGroup['mentionRuleOverride']) || 'default',
    memberCount: g.memberCount,
    messagesHandled: g.messagesHandled,
    lastMessageAt: g.lastMessageAt,
  }));
}
