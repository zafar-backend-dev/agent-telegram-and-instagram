import crypto from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { db, isDatabaseConfigured } from './index.ts';
import { enviromentVariables } from './schema.ts';

export type EnvVarCategory =
  | 'supabase'
  | 'email'
  | 'ai'
  | 'telegram'
  | 'security'
  | 'app'
  | 'firebase'
  | 'general';

export interface EnvVarDefinition {
  key: string;
  label: string;
  category: EnvVarCategory;
  isSecret: boolean;
  description: string;
}

export const MANAGED_DB_ENV_DEFINITIONS: readonly EnvVarDefinition[] = [
  { key: 'SUPABASE_URL', label: 'Supabase URL', category: 'supabase', isSecret: false, description: 'Supabase loyiha URL manzili' },
  { key: 'SUPABASE_PROJECT_REF', label: 'Supabase Project Ref', category: 'supabase', isSecret: false, description: 'Supabase loyiha identifikatori' },
  { key: 'SUPABASE_PUBLISHABLE_KEY', label: 'Supabase Publishable Key', category: 'supabase', isSecret: false, description: 'Supabase public/anon kaliti' },
  { key: 'SUPABASE_SERVICE_ROLE_KEY', label: 'Supabase Service Role Key', category: 'supabase', isSecret: true, description: 'Supabase server-side admin kaliti' },
  { key: 'BREVO_API_KEY', label: 'Brevo API Key', category: 'email', isSecret: true, description: 'Email tasdiqlash va parol tiklash uchun Brevo API kaliti' },
  { key: 'BREVO_SENDER_EMAIL', label: 'Brevo Sender Email', category: 'email', isSecret: false, description: 'Yuboruvchi email manzili' },
  { key: 'BREVO_SENDER_NAME', label: 'Brevo Sender Name', category: 'email', isSecret: false, description: 'Yuboruvchi nomi' },
  { key: 'GEMINI_API_KEY', label: 'Gemini API Key', category: 'ai', isSecret: true, description: 'Zaxira Gemini API kaliti' },
  { key: 'ELEVENLABS_API_KEY', label: 'ElevenLabs API Key', category: 'ai', isSecret: true, description: 'ElevenLabs Speech-to-Text (scribe_v1) API kaliti' },
  { key: 'ELEVENLABS_STT_MODEL', label: 'ElevenLabs STT Model', category: 'ai', isSecret: false, description: 'ElevenLabs STT modeli (standart: scribe_v1)' },
  { key: 'OMNIROUTE_URL', label: 'OmniRoute URL', category: 'ai', isSecret: false, description: 'OmniRoute bazaviy URL manzili' },
  { key: 'OMNIROUTE_MODEL', label: 'OmniRoute Model', category: 'ai', isSecret: false, description: 'Standart OmniRoute model nomi' },
  { key: 'OMNIROUTE_API_KEY', label: 'OmniRoute API Key', category: 'ai', isSecret: true, description: 'OmniRoute API kaliti' },
  { key: 'PEXELS_API_KEY', label: 'Pexels API Key', category: 'ai', isSecret: true, description: 'Media qidiruv uchun Pexels API kaliti' },
  { key: 'TELEGRAM_API_ID', label: 'Telegram API ID', category: 'telegram', isSecret: true, description: 'Telegram ilova API ID raqami' },
  { key: 'TELEGRAM_API_HASH', label: 'Telegram API Hash', category: 'telegram', isSecret: true, description: 'Telegram ilova API Hash qiymati' },
  { key: 'TELEGRAM_SESSION', label: 'Telegram Session', category: 'telegram', isSecret: true, description: 'Standart Telegram StringSession' },
  { key: 'SECRETS_ENCRYPTION_KEY', label: 'Secrets Encryption Key', category: 'security', isSecret: true, description: 'AES-256-GCM shifrlash kaliti (64 hex belgi)' },
  { key: 'ADMIN_API_TOKEN', label: 'Admin API Token', category: 'security', isSecret: true, description: 'Tashqi admin panel API bearer tokeni' },
  { key: 'ADMIN_EMAILS', label: 'Admin Emails', category: 'security', isSecret: false, description: 'Vergul bilan ajratilgan admin emaillar' },
  { key: 'CORS_ORIGIN', label: 'CORS Origins', category: 'app', isSecret: false, description: 'Qo‘shimcha ruxsat berilgan domenlar (vergul bilan)' },
  { key: 'ALLOW_LOCAL_BACKEND', label: 'Allow Local Backend', category: 'app', isSecret: false, description: 'true bo‘lsa lokal HTTP backendga ruxsat beradi' },
  { key: 'FIREBASE_PROJECT_ID', label: 'Firebase Project ID', category: 'firebase', isSecret: false, description: 'Firebase project ID' },
  { key: 'GCLOUD_PROJECT', label: 'Google Cloud Project', category: 'firebase', isSecret: false, description: 'GCP project ID' },
] as const;

const DEFINITION_BY_KEY = new Map<string, EnvVarDefinition>(
  MANAGED_DB_ENV_DEFINITIONS.map((d) => [d.key, d])
);

/**
 * Bootstrap database keys and process runtime keys MUST never be loaded from or
 * mutated through the database table to prevent bootstrap loops or hijack.
 */
const FORBIDDEN_DB_ENV_KEYS = new Set([
  'DB_URL',
  'DB_USER',
  'DB_PASSWORD',
  'SQL_PORT',
  'SQL_SSL',
  'DATABASE_URL',
  'SQL_HOST',
  'SQL_DB_NAME',
  'SQL_USER',
  'SQL_PASSWORD',
  'SQL_ADMIN_USER',
  'SQL_ADMIN_PASSWORD',
  'PORT',
  'NODE_ENV',
  'NODE_OPTIONS',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'PATH',
  'HOME',
  'PWD',
  'SHELL',
  'USER',
]);

const ENV_KEY_RE = /^[A-Z][A-Z0-9_]{1,63}$/;
const ENC_PREFIX = 'envv1:';
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const ENV_KEY_SALT = 'agent-enviroment-variables-v1';
const CACHE_TTL_MS = 5 * 60 * 1000;
const ERROR_RETRY_BACKOFF_MS = 10 * 1000;

const EPHEMERAL_FALLBACK = crypto.randomBytes(32);
let cachedSource = '';
let cachedKey: Buffer | null = null;

function getBootstrapEncryptionKey(): Buffer {
  const source = (process.env.DB_PASSWORD || process.env.SQL_PASSWORD || '').trim();
  if (!source) return EPHEMERAL_FALLBACK;
  if (cachedKey && cachedSource === source) return cachedKey;
  cachedSource = source;
  cachedKey = crypto.scryptSync(source, ENV_KEY_SALT, 32);
  return cachedKey;
}

export function isAllowedDbEnvKey(rawKey: string): boolean {
  const key = rawKey.trim().toUpperCase();
  if (!ENV_KEY_RE.test(key)) return false;
  if (FORBIDDEN_DB_ENV_KEYS.has(key)) return false;
  return DEFINITION_BY_KEY.has(key);
}

export function encryptDbEnvValue(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (!trimmed) return '';
  const key = getBootstrapEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptDbEnvValue(stored: string): string {
  if (!stored || typeof stored !== 'string') return '';
  const trimmed = stored.trim();
  if (!trimmed) return '';
  // Allow external admin panel or direct SQL rows inserted as plaintext
  if (!trimmed.startsWith(ENC_PREFIX)) {
    return trimmed;
  }
  const parts = trimmed.slice(ENC_PREFIX.length).split(':');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return '';
  try {
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const data = Buffer.from(parts[2], 'base64');
    if (iv.length < 12 || tag.length !== 16 || data.length === 0) return '';
    const decipher = crypto.createDecipheriv(ALGORITHM, getBootstrapEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function maskEnvValue(value: string, isSecret: boolean): string {
  const clean = value.trim();
  if (!clean) return '';
  if (!isSecret) return clean;
  if (clean.length <= 6) return '••••••';
  if (clean.length <= 12) return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

interface EnvMemRecord {
  id: number;
  key: string;
  value: string;
  isSecret: boolean;
  description: string;
  category: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

interface EnvMemState {
  nextId: number;
  rowsByKey: Map<string, EnvMemRecord>;
}

const g = globalThis as typeof globalThis & {
  __agentEnvVarsMemStore__?: EnvMemState;
};

function getMemStore(): EnvMemState {
  if (!g.__agentEnvVarsMemStore__) {
    g.__agentEnvVarsMemStore__ = {
      nextId: 1,
      rowsByKey: new Map(),
    };
  }
  return g.__agentEnvVarsMemStore__;
}

let lastLoadedAtMs = 0;
let activeLoadPromise: Promise<number> | null = null;
const appliedKeysFromDb = new Set<string>();
const dbEnvCache = new Map<string, string>();
const preDbEnvSnapshot = new Map<string, string | undefined>();
const reloadListeners = new Set<() => void>();

export function onEnvVariablesReloaded(listener: () => void): () => void {
  reloadListeners.add(listener);
  return () => {
    reloadListeners.delete(listener);
  };
}

function notifyReloadListeners(): void {
  for (const listener of reloadListeners) {
    try {
      listener();
    } catch {
      // Never break reload cycle on listener failure
    }
  }
}

/**
 * Synchronous global env reader with strict priority:
 * 1. DB cache (public.enviroment_variables)
 * 2. Original .env / process.env value
 */
export function getGlobalEnvValueSync(rawKey: string): string {
  const key = rawKey.trim().toUpperCase();
  if (!key) return '';
  const fromDb = dbEnvCache.get(key);
  if (fromDb && fromDb.trim()) {
    return fromDb.trim();
  }
  const snapshot = preDbEnvSnapshot.get(key);
  if (typeof snapshot === 'string' && snapshot.trim()) {
    return snapshot.trim();
  }
  const envVal = process.env[key];
  return typeof envVal === 'string' ? envVal.trim() : '';
}

/**
 * Async global env reader ensuring the DB cache is hydrated first.
 * Strict priority: public.enviroment_variables -> .env (process.env).
 */
export async function getGlobalEnvValue(rawKey: string): Promise<string> {
  await ensureEnvVariablesLoaded();
  return getGlobalEnvValueSync(rawKey);
}

/**
 * Returns non-secret source metadata for a managed env key ('db' | 'env' | 'missing').
 */
export function getGlobalEnvValueSource(rawKey: string): 'db' | 'env' | 'missing' {
  const key = rawKey.trim().toUpperCase();
  const fromDb = dbEnvCache.get(key);
  if (fromDb && fromDb.trim()) return 'db';
  const snapshot = preDbEnvSnapshot.get(key);
  if (typeof snapshot === 'string' && snapshot.trim()) return 'env';
  const envVal = process.env[key];
  if (typeof envVal === 'string' && envVal.trim()) return 'env';
  return 'missing';
}

function applyResolvedMapToProcessEnv(resolved: Map<string, string>): void {
  // Replace dedicated DB cache map
  dbEnvCache.clear();
  for (const [key, value] of resolved.entries()) {
    if (value) {
      dbEnvCache.set(key, value);
    }
  }

  // Remove keys that were previously loaded from DB but have now been deleted/cleared
  for (const prevKey of Array.from(appliedKeysFromDb)) {
    if (!resolved.has(prevKey)) {
      const original = preDbEnvSnapshot.get(prevKey);
      if (original === undefined) {
        delete process.env[prevKey];
      } else {
        process.env[prevKey] = original;
      }
      appliedKeysFromDb.delete(prevKey);
    }
  }

  for (const [key, value] of resolved.entries()) {
    if (!isAllowedDbEnvKey(key)) continue;
    if (!preDbEnvSnapshot.has(key)) {
      preDbEnvSnapshot.set(key, process.env[key]);
    }
    if (value) {
      process.env[key] = value;
      appliedKeysFromDb.add(key);
    } else if (appliedKeysFromDb.has(key)) {
      const original = preDbEnvSnapshot.get(key);
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
      appliedKeysFromDb.delete(key);
    }
  }

  notifyReloadListeners();
}

export async function loadEnvVariablesFromDb(force = false): Promise<{
  ok: boolean;
  loadedCount: number;
  source: 'database' | 'memory';
}> {
  const now = Date.now();
  if (!force && lastLoadedAtMs > 0 && now - lastLoadedAtMs < CACHE_TTL_MS) {
    return {
      ok: true,
      loadedCount: appliedKeysFromDb.size,
      source: isDatabaseConfigured ? 'database' : 'memory',
    };
  }

  if (activeLoadPromise) {
    const count = await activeLoadPromise;
    return {
      ok: true,
      loadedCount: count,
      source: isDatabaseConfigured ? 'database' : 'memory',
    };
  }

  let loadTask: Promise<number> | null = null;
  loadTask = (async () => {
    await Promise.resolve();
    try {
      const resolved = new Map<string, string>();
      if (!isDatabaseConfigured) {
        for (const rec of getMemStore().rowsByKey.values()) {
          if (!isAllowedDbEnvKey(rec.key)) continue;
          const plain = decryptDbEnvValue(rec.value);
          if (plain && !/[\r\n\0]/.test(plain)) {
            resolved.set(rec.key, plain);
          }
        }
      } else {
        const rows = await db
          .select()
          .from(enviromentVariables)
          .orderBy(asc(enviromentVariables.key));

        for (const row of rows) {
          const cleanKey = row.key.trim().toUpperCase();
          if (!isAllowedDbEnvKey(cleanKey)) continue;
          const plain = decryptDbEnvValue(row.value);
          if (plain && !/[\r\n\0]/.test(plain)) {
            resolved.set(cleanKey, plain);
          }
        }
      }

      applyResolvedMapToProcessEnv(resolved);
      lastLoadedAtMs = Date.now();
      return resolved.size;
    } catch (err) {
      console.warn(
        '[enviroment_variables] Failed to load from DB:',
        err instanceof Error ? err.message : err
      );
      // Use a short retry backoff instead of caching a DB error for the full 5-minute TTL
      lastLoadedAtMs = Date.now() - CACHE_TTL_MS + ERROR_RETRY_BACKOFF_MS;
      return appliedKeysFromDb.size;
    } finally {
      if (activeLoadPromise === loadTask) {
        activeLoadPromise = null;
      }
    }
  })();

  activeLoadPromise = loadTask;
  const loadedCount = await loadTask;
  return {
    ok: true,
    loadedCount,
    source: isDatabaseConfigured ? 'database' : 'memory',
  };
}

export async function ensureEnvVariablesLoaded(): Promise<void> {
  if (lastLoadedAtMs > 0 && Date.now() - lastLoadedAtMs < CACHE_TTL_MS) {
    return;
  }
  await loadEnvVariablesFromDb(false);
}

let refreshTimerStarted = false;
export function startEnvVariablesRefreshSchedule(): void {
  if (refreshTimerStarted) return;
  refreshTimerStarted = true;
  const timer = setInterval(() => {
    void loadEnvVariablesFromDb(true).catch(() => {});
  }, CACHE_TTL_MS);
  timer.unref();
}

export interface PublicEnvVariableItem {
  key: string;
  label: string;
  category: string;
  isSecret: boolean;
  description: string;
  configured: boolean;
  encrypted: boolean;
  preview: string;
  updatedBy: string;
  updatedAt: string | null;
}

export async function listEnvVariablesPublic(): Promise<{
  source: 'database' | 'memory';
  items: PublicEnvVariableItem[];
  bootstrapKeys: string[];
}> {
  const rowMap = new Map<string, EnvMemRecord>();

  if (!isDatabaseConfigured) {
    for (const [k, rec] of getMemStore().rowsByKey.entries()) {
      rowMap.set(k, rec);
    }
  } else {
    const rows = await db
      .select()
      .from(enviromentVariables)
      .orderBy(asc(enviromentVariables.key));
    for (const row of rows) {
      rowMap.set(row.key.trim().toUpperCase(), row);
    }
  }

  const items: PublicEnvVariableItem[] = MANAGED_DB_ENV_DEFINITIONS.map((def) => {
    const row = rowMap.get(def.key);
    const plain = row ? decryptDbEnvValue(row.value) : '';
    const isSecret = row ? row.isSecret : def.isSecret;
    return {
      key: def.key,
      label: def.label,
      category: row?.category || def.category,
      isSecret,
      description: row?.description || def.description,
      configured: Boolean(plain),
      encrypted: Boolean(row?.value?.startsWith(ENC_PREFIX)),
      preview: maskEnvValue(plain, isSecret),
      updatedBy: row?.updatedBy || '',
      updatedAt: row?.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    };
  });

  return {
    source: isDatabaseConfigured ? 'database' : 'memory',
    items,
    bootstrapKeys: ['DB_URL', 'DB_USER', 'DB_PASSWORD', 'SQL_PORT', 'SQL_SSL'],
  };
}

export async function upsertEnvVariable(input: {
  key: string;
  value: string;
  isSecret?: boolean;
  description?: string;
  category?: string;
  updatedBy?: string;
}): Promise<PublicEnvVariableItem> {
  const key = input.key.trim().toUpperCase();
  if (!isAllowedDbEnvKey(key)) {
    throw new Error(`Bu kalit ruxsat etilmagan yoki DB bootstrap kaliti hisoblanadi: ${key}`);
  }
  const rawValue = String(input.value ?? '').trim();
  if (/[\r\n\0]/.test(rawValue)) {
    throw new Error('Qiymatda yangi qator yoki ruxsat etilmagan belgi bo‘lmasligi kerak.');
  }
  if (rawValue.length > 8192) {
    throw new Error('Qiymat juda uzun (maksimal 8192 belgi).');
  }

  const def = DEFINITION_BY_KEY.get(key)!;
  const isSecret = typeof input.isSecret === 'boolean' ? input.isSecret : def.isSecret;
  const storedValue = rawValue ? (isSecret ? encryptDbEnvValue(rawValue) : rawValue) : '';
  const description = (input.description ?? def.description).trim().slice(0, 240);
  const category = (input.category ?? def.category).trim().slice(0, 40) || def.category;
  const updatedBy = (input.updatedBy || 'admin').trim().slice(0, 120);
  const now = new Date();

  if (!isDatabaseConfigured) {
    const mem = getMemStore();
    const existing = mem.rowsByKey.get(key);
    const next: EnvMemRecord = {
      id: existing?.id ?? mem.nextId++,
      key,
      value: storedValue,
      isSecret,
      description,
      category,
      updatedBy,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    mem.rowsByKey.set(key, next);
  } else {
    await db
      .insert(enviromentVariables)
      .values({
        key,
        value: storedValue,
        isSecret,
        description,
        category,
        updatedBy,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: enviromentVariables.key,
        set: {
          value: storedValue,
          isSecret,
          description,
          category,
          updatedBy,
          updatedAt: now,
        },
      });
  }

  await loadEnvVariablesFromDb(true);

  return {
    key,
    label: def.label,
    category,
    isSecret,
    description,
    configured: Boolean(rawValue),
    encrypted: Boolean(storedValue && isSecret),
    preview: maskEnvValue(rawValue, isSecret),
    updatedBy,
    updatedAt: now.toISOString(),
  };
}

export async function deleteEnvVariable(keyRaw: string): Promise<boolean> {
  const key = keyRaw.trim().toUpperCase();
  if (!isAllowedDbEnvKey(key)) {
    throw new Error(`Bu kalitni o‘chirib bo‘lmaydi: ${key}`);
  }

  let deleted = false;
  if (!isDatabaseConfigured) {
    deleted = getMemStore().rowsByKey.delete(key);
  } else {
    const rows = await db
      .delete(enviromentVariables)
      .where(eq(enviromentVariables.key, key))
      .returning({ id: enviromentVariables.id });
    deleted = rows.length > 0;
  }

  await loadEnvVariablesFromDb(true);
  return deleted;
}
