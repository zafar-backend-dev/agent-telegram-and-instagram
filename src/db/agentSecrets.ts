import { and, asc, desc, eq, sql } from 'drizzle-orm';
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
  await db
    .insert(agentSettings)
    .values({
      userId,
      aiProviderMode: 'auto',
      omniRouteUrl: (process.env.OMNIROUTE_URL || '').trim(),
      omniRouteModel: normalizeOmniRouteModel(process.env.OMNIROUTE_MODEL),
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
  const rawApiId = decryptSecret(s.telegramApiIdEnc) || (process.env.TELEGRAM_API_ID || '').trim();
  const parsedApiId = /^\d+$/.test(rawApiId) ? Number(rawApiId) : null;

  const mode: AiProviderMode =
    s.aiProviderMode === 'omniroute' || s.aiProviderMode === 'gemini_pool'
      ? s.aiProviderMode
      : 'auto';

  return {
    userId,
    uid,
    aiProviderMode: mode,
    omniRouteUrl: (s.omniRouteUrl || (process.env.OMNIROUTE_URL || '')).trim(),
    omniRouteModel: normalizeOmniRouteModel(
      s.omniRouteModel || process.env.OMNIROUTE_MODEL
    ),
    omniRouteApiKey:
      decryptSecret(s.omniRouteApiKeyEnc) || (process.env.OMNIROUTE_API_KEY || '').trim(),
    geminiModel: (s.geminiModel || 'gemini-helium').trim(),
    telegramApiId: parsedApiId,
    telegramApiHash:
      decryptSecret(s.telegramApiHashEnc) || (process.env.TELEGRAM_API_HASH || '').trim(),
    telegramSession:
      decryptSecret(s.telegramSessionEnc) || (process.env.TELEGRAM_SESSION || '').trim(),
    telegramPhoneMasked: s.telegramPhoneMasked || '',
    telegramAccountName: s.telegramAccountName || '',
    telegramUsername: s.telegramUsername || '',
    telegramConnected: Boolean(s.telegramConnected),
    pexelsApiKey:
      decryptSecret(s.pexelsApiKeyEnc) || (process.env.PEXELS_API_KEY || '').trim(),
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
  const keys = await listGeminiKeysPublic(userId);
  const activeCount = keys.filter((k) => k.enabled && k.status === 'active').length;

  const hasApiId =
    Boolean(s.telegramApiIdEnc) || Boolean((process.env.TELEGRAM_API_ID || '').trim());
  const hasApiHash =
    Boolean(s.telegramApiHashEnc) || Boolean((process.env.TELEGRAM_API_HASH || '').trim());
  const hasSession =
    Boolean(s.telegramSessionEnc) || Boolean((process.env.TELEGRAM_SESSION || '').trim());
  const hasOmniKey =
    Boolean(s.omniRouteApiKeyEnc) || Boolean((process.env.OMNIROUTE_API_KEY || '').trim());
  const hasPexelsKey =
    Boolean(s.pexelsApiKeyEnc) || Boolean((process.env.PEXELS_API_KEY || '').trim());

  const aiProviderMode: AiProviderMode =
    s.aiProviderMode === 'omniroute' || s.aiProviderMode === 'gemini_pool'
      ? s.aiProviderMode
      : 'auto';

  return {
    aiProviderMode,
    omniRouteUrl: s.omniRouteUrl || (process.env.OMNIROUTE_URL || '').trim(),
    omniRouteModel: normalizeOmniRouteModel(
      s.omniRouteModel || process.env.OMNIROUTE_MODEL
    ),
    omniRouteApiKeyMask: s.omniRouteApiKeyMask || (hasOmniKey ? 'env••••' : ''),
    geminiModel: s.geminiModel || 'gemini-helium',
    geminiKeysCount: keys.length,
    geminiActiveKeysCount: activeCount,
    telegramApiIdConfigured: hasApiId,
    telegramApiHashConfigured: hasApiHash,
    telegramSessionConfigured: hasSession,
    telegramConnected: Boolean(s.telegramConnected && hasSession),
    telegramRuntimeOnline: runtimeOnline,
    telegramPhoneMasked: s.telegramPhoneMasked || '',
    telegramAccountName: s.telegramAccountName || '',
    telegramUsername: s.telegramUsername || '',
    omniRouteApiKeyConfigured: hasOmniKey,
    pexelsApiKeyConfigured: hasPexelsKey,
    pexelsApiKeyMask: s.pexelsApiKeyMask || (hasPexelsKey ? 'env••••' : ''),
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

export async function appendAgentLog(
  userId: number,
  level: LogLevel,
  moduleName: string,
  message: string
): Promise<void> {
  const timestampLabel = getTashkentTime(true);
  const externalId = `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  if (!isDatabaseConfigured) {
    const state = memEnsureState(userId);
    state.logs.push({
      id: externalId,
      timestamp: timestampLabel,
      level,
      module: moduleName.slice(0, 40),
      message: message.slice(0, 1000),
    });
    if (state.logs.length > 200) state.logs.splice(0, state.logs.length - 200);
    return;
  }
  await db.insert(appLogs).values({
    userId,
    externalId,
    timestampLabel,
    level,
    module: moduleName.slice(0, 40),
    message: message.slice(0, 1000),
  });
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
