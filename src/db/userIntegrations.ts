import { and, eq } from 'drizzle-orm';
import { decryptSecret, encryptSecret, maskSecret } from '../server/crypto.ts';
import { db, isDatabaseConfigured } from './index.ts';
import { userIntegrations } from './schema.ts';

export type IntegrationPlatform = 'telegram' | 'instagram' | 'youtube';
export type TelegramIntegrationMode = 'bot_token' | 'session';

export interface TelegramCredentialsPayload {
  mode: TelegramIntegrationMode;
  botToken?: string;
  sessionString?: string;
  apiId?: string;
  apiHash?: string;
}

export interface UserIntegrationPublicItem {
  platform: IntegrationPlatform;
  status: 'connected' | 'disconnected' | 'coming_soon' | 'error';
  connected: boolean;
  mode?: TelegramIntegrationMode;
  accountName?: string;
  username?: string;
  phoneMasked?: string;
  tokenMask?: string;
  runtimeOnline?: boolean;
  updatedAt: string | null;
}

export interface UserIntegrationsPublicMap {
  telegram: UserIntegrationPublicItem;
  instagram: UserIntegrationPublicItem;
  youtube: UserIntegrationPublicItem;
}

export interface DecryptedTelegramIntegration {
  userId: string;
  status: string;
  mode: TelegramIntegrationMode;
  botToken: string;
  sessionString: string;
  apiId: string;
  apiHash: string;
  meta: Record<string, unknown>;
}

const memFallback = new Map<
  string,
  {
    credentialsEncrypted: string;
    status: string;
    metaJson: Record<string, unknown>;
    updatedAt: Date;
  }
>();

function memKey(uid: string, platform: IntegrationPlatform): string {
  return `${uid}::${platform}`;
}

function buildComingSoon(platform: 'instagram' | 'youtube'): UserIntegrationPublicItem {
  return {
    platform,
    status: 'coming_soon',
    connected: false,
    updatedAt: null,
  };
}

export async function listUserIntegrationsPublic(
  uid: string,
  runtimeOnline = false
): Promise<UserIntegrationsPublicMap> {
  const defaultTelegram: UserIntegrationPublicItem = {
    platform: 'telegram',
    status: 'disconnected',
    connected: false,
    runtimeOnline: false,
    updatedAt: null,
  };

  if (!isDatabaseConfigured) {
    const row = memFallback.get(memKey(uid, 'telegram'));
    if (!row) {
      return {
        telegram: defaultTelegram,
        instagram: buildComingSoon('instagram'),
        youtube: buildComingSoon('youtube'),
      };
    }
    const meta = row.metaJson || {};
    return {
      telegram: {
        platform: 'telegram',
        status: row.status === 'connected' ? 'connected' : row.status === 'error' ? 'error' : 'disconnected',
        connected: row.status === 'connected',
        mode: meta.mode === 'bot_token' ? 'bot_token' : 'session',
        accountName: typeof meta.accountName === 'string' ? meta.accountName : '',
        username: typeof meta.username === 'string' ? meta.username : '',
        phoneMasked: typeof meta.phoneMasked === 'string' ? meta.phoneMasked : '',
        tokenMask: typeof meta.tokenMask === 'string' ? meta.tokenMask : '',
        runtimeOnline: row.status === 'connected' && runtimeOnline,
        updatedAt: row.updatedAt.toISOString(),
      },
      instagram: buildComingSoon('instagram'),
      youtube: buildComingSoon('youtube'),
    };
  }

  const rows = await db
    .select()
    .from(userIntegrations)
    .where(and(eq(userIntegrations.userId, uid), eq(userIntegrations.platform, 'telegram')))
    .limit(1);

  const tgRow = rows[0];
  if (!tgRow) {
    return {
      telegram: defaultTelegram,
      instagram: buildComingSoon('instagram'),
      youtube: buildComingSoon('youtube'),
    };
  }

  const meta = (tgRow.metaJson || {}) as Record<string, unknown>;
  const isConnected = tgRow.status === 'connected' && Boolean(tgRow.credentialsEncrypted);

  return {
    telegram: {
      platform: 'telegram',
      status: isConnected ? 'connected' : tgRow.status === 'error' ? 'error' : 'disconnected',
      connected: isConnected,
      mode: meta.mode === 'bot_token' ? 'bot_token' : 'session',
      accountName: typeof meta.accountName === 'string' ? meta.accountName : '',
      username: typeof meta.username === 'string' ? meta.username : '',
      phoneMasked: typeof meta.phoneMasked === 'string' ? meta.phoneMasked : '',
      tokenMask: typeof meta.tokenMask === 'string' ? meta.tokenMask : '',
      runtimeOnline: isConnected && runtimeOnline,
      updatedAt: tgRow.updatedAt ? new Date(tgRow.updatedAt).toISOString() : null,
    },
    instagram: buildComingSoon('instagram'),
    youtube: buildComingSoon('youtube'),
  };
}

export async function getUserTelegramIntegrationDecrypted(
  uid: string
): Promise<DecryptedTelegramIntegration | null> {
  let rawEnc = '';
  let status = 'disconnected';
  let meta: Record<string, unknown> = {};

  if (!isDatabaseConfigured) {
    const row = memFallback.get(memKey(uid, 'telegram'));
    if (!row) return null;
    rawEnc = row.credentialsEncrypted;
    status = row.status;
    meta = row.metaJson || {};
  } else {
    const rows = await db
      .select()
      .from(userIntegrations)
      .where(and(eq(userIntegrations.userId, uid), eq(userIntegrations.platform, 'telegram')))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    rawEnc = row.credentialsEncrypted;
    status = row.status;
    meta = (row.metaJson || {}) as Record<string, unknown>;
  }

  if (!rawEnc) return null;
  const decryptedJson = decryptSecret(rawEnc);
  if (!decryptedJson) return null;

  try {
    const parsed = JSON.parse(decryptedJson) as Partial<TelegramCredentialsPayload>;
    return {
      userId: uid,
      status,
      mode: parsed.mode === 'bot_token' ? 'bot_token' : 'session',
      botToken: typeof parsed.botToken === 'string' ? parsed.botToken.trim() : '',
      sessionString: typeof parsed.sessionString === 'string' ? parsed.sessionString.trim() : '',
      apiId: typeof parsed.apiId === 'string' ? parsed.apiId.trim() : '',
      apiHash: typeof parsed.apiHash === 'string' ? parsed.apiHash.trim() : '',
      meta,
    };
  } catch {
    return null;
  }
}

export async function listConnectedTelegramBotIntegrations(): Promise<
  Array<{ uid: string; botToken: string }>
> {
  const out: Array<{ uid: string; botToken: string }> = [];

  const extractBot = (uid: string, enc: string) => {
    const raw = decryptSecret(enc);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Partial<TelegramCredentialsPayload>;
      if (parsed.mode === 'bot_token' && parsed.botToken?.trim()) {
        out.push({ uid, botToken: parsed.botToken.trim() });
      }
    } catch {
      // ignore malformed credentials
    }
  };

  if (!isDatabaseConfigured) {
    for (const [k, row] of memFallback.entries()) {
      if (k.endsWith('::telegram') && row.status === 'connected' && row.credentialsEncrypted) {
        extractBot(k.slice(0, -'::telegram'.length), row.credentialsEncrypted);
      }
    }
    return out;
  }

  const rows = await db
    .select({
      userId: userIntegrations.userId,
      credentialsEncrypted: userIntegrations.credentialsEncrypted,
      status: userIntegrations.status,
    })
    .from(userIntegrations)
    .where(and(eq(userIntegrations.platform, 'telegram'), eq(userIntegrations.status, 'connected')));

  for (const r of rows) {
    if (r.credentialsEncrypted) {
      extractBot(r.userId, r.credentialsEncrypted);
    }
  }
  return out;
}

export async function upsertUserTelegramIntegration(options: {
  uid: string;
  credentials: TelegramCredentialsPayload;
  accountName: string;
  username: string;
  phoneMasked?: string;
}): Promise<UserIntegrationPublicItem> {
  const tokenPreview =
    options.credentials.mode === 'bot_token' && options.credentials.botToken
      ? maskSecret(options.credentials.botToken)
      : options.credentials.sessionString
      ? maskSecret(options.credentials.sessionString)
      : '';

  const encrypted = encryptSecret(JSON.stringify(options.credentials));
  const metaJson: Record<string, unknown> = {
    mode: options.credentials.mode,
    accountName: options.accountName.slice(0, 120),
    username: options.username.slice(0, 80),
    phoneMasked: (options.phoneMasked || '').slice(0, 40),
    tokenMask: tokenPreview,
  };
  const now = new Date();

  if (!isDatabaseConfigured) {
    memFallback.set(memKey(options.uid, 'telegram'), {
      credentialsEncrypted: encrypted,
      status: 'connected',
      metaJson,
      updatedAt: now,
    });
  } else {
    await db
      .insert(userIntegrations)
      .values({
        userId: options.uid,
        platform: 'telegram',
        credentialsEncrypted: encrypted,
        status: 'connected',
        metaJson,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [userIntegrations.userId, userIntegrations.platform],
        set: {
          credentialsEncrypted: encrypted,
          status: 'connected',
          metaJson,
          updatedAt: now,
        },
      });
  }

  return {
    platform: 'telegram',
    status: 'connected',
    connected: true,
    mode: options.credentials.mode,
    accountName: String(metaJson.accountName || ''),
    username: String(metaJson.username || ''),
    phoneMasked: String(metaJson.phoneMasked || ''),
    tokenMask: tokenPreview,
    runtimeOnline: true,
    updatedAt: now.toISOString(),
  };
}

export async function disconnectUserTelegramIntegration(uid: string): Promise<void> {
  const now = new Date();
  if (!isDatabaseConfigured) {
    memFallback.delete(memKey(uid, 'telegram'));
    return;
  }
  await db
    .insert(userIntegrations)
    .values({
      userId: uid,
      platform: 'telegram',
      credentialsEncrypted: '',
      status: 'disconnected',
      metaJson: {},
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [userIntegrations.userId, userIntegrations.platform],
      set: {
        credentialsEncrypted: '',
        status: 'disconnected',
        metaJson: {},
        updatedAt: now,
      },
    });
}
