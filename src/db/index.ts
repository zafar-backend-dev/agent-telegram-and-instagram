import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import { getServerConfig } from '../../const.js';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export interface DbConnectionInput {
  host: string;
  port?: number;
  database: string;
  user: string;
  password: string;
  sslMode?: 'auto' | 'require' | 'disable';
}

export interface DbTableStat {
  name: string;
  rowCount: number;
  rlsEnabled: boolean;
}

export interface DbProbeResult {
  ok: boolean;
  message?: string;
  latencyMs: number;
  database?: string;
  user?: string;
  version?: string;
  tableCount?: number;
  tables?: DbTableStat[];
}

export const MANAGED_TABLES = [
  'users',
  'agent_settings',
  'ai_settings',
  'user_integrations',
  'gemini_api_keys',
  'dashboard_configs',
  'reaction_rules',
  'telegram_groups',
  'conversations',
  'reaction_memory',
  'app_logs',
  'agent_chat_messages',
  'user_agents',
  'agent_memory',
  'user_tasks',
  'user_profiles',
  'email_verification_codes',
  'password_reset_codes',
  'auth_logs',
  'enviroment_variables',
] as const;

export function resolveShouldUseSsl(
  target: string,
  sslMode: 'auto' | 'require' | 'disable' | string = 'auto'
): boolean {
  const mode = String(sslMode || 'auto').trim().toLowerCase();
  if (mode === 'true' || mode === '1' || mode === 'require') return true;
  if (mode === 'false' || mode === '0' || mode === 'disable') return false;
  const lower = target.toLowerCase();
  return (
    lower.includes('.supabase.co') ||
    lower.includes('.pooler.supabase.com') ||
    lower.includes('sslmode=require') ||
    lower.includes('sslmode=verify-ca') ||
    lower.includes('sslmode=verify-full') ||
    lower.includes('.neon.tech')
  );
}

function normalizeConnectionStringForSsl(
  rawUrl: string,
  useSsl: boolean
): string {
  if (!useSsl || !rawUrl) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.searchParams.has('sslmode')) {
      parsed.searchParams.delete('sslmode');
      return parsed.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl
      .replace(/([?&])sslmode=[^&]*&?/i, (_match, sep: string) =>
        sep === '?' ? '?' : ''
      )
      .replace(/[?&]$/, '');
  }
}

function readActiveConfigFromEnv(): {
  configured: boolean;
  poolConfig: PoolConfig | null;
} {
  const cfg = getServerConfig().db;
  const rawDatabaseUrl = cfg.databaseUrl;
  const rawSqlHost = cfg.host;
  const rawSqlDbName = cfg.database;
  const rawSqlUser = cfg.user;
  const rawSqlPassword = cfg.password;
  const rawSqlPort = cfg.port;
  const rawSqlSsl = cfg.ssl.toLowerCase();

  // Require either DATABASE_URL or a real password from process.env so preview
  // environments without secrets continue to use the in-memory fallback cleanly.
  const configured = Boolean(
    rawDatabaseUrl || (rawSqlHost && rawSqlDbName && rawSqlUser && rawSqlPassword)
  );
  if (!configured) {
    return { configured: false, poolConfig: null };
  }

  const useSsl = resolveShouldUseSsl(`${rawDatabaseUrl} ${rawSqlHost}`, rawSqlSsl);
  const ssl = useSsl ? { rejectUnauthorized: false } : undefined;
  const isServerless = Boolean(
    process.env['VERCEL'] || process.env['AWS_LAMBDA_FUNCTION_NAME']
  );
  const poolMax = isServerless ? 2 : 5;
  const idleTimeoutMillis = isServerless ? 10000 : 15000;
  const preferStructured = Boolean(rawSqlHost && rawSqlDbName && rawSqlUser && rawSqlPassword);

  const poolConfig: PoolConfig =
    rawDatabaseUrl && !preferStructured
      ? {
          connectionString: normalizeConnectionStringForSsl(rawDatabaseUrl, useSsl),
          ssl,
          max: poolMax,
          connectionTimeoutMillis: 15000,
          idleTimeoutMillis,
          allowExitOnIdle: isServerless,
        }
      : {
          host: rawSqlHost,
          port: Number.isFinite(rawSqlPort) && rawSqlPort > 0 ? rawSqlPort : 5432,
          user: rawSqlUser,
          password: rawSqlPassword,
          database: rawSqlDbName,
          ssl,
          max: poolMax,
          connectionTimeoutMillis: 15000,
          idleTimeoutMillis,
          allowExitOnIdle: isServerless,
        };

  return { configured: true, poolConfig };
}

function createNoOpDb(): ReturnType<typeof drizzle<typeof schema>> {
  const noOp = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    create: async (d: { data?: unknown }) => d?.data ?? {},
    update: async (d: { data?: unknown }) => d?.data ?? {},
    delete: async () => ({}),
  };
  return new Proxy(
    {},
    {
      get: (_, prop) =>
        prop === 'query'
          ? new Proxy({}, { get: () => noOp })
          : async () => [],
    }
  ) as unknown as ReturnType<typeof drizzle<typeof schema>>;
}

export let isDatabaseConfigured = readActiveConfigFromEnv().configured;

export const createPool = () => {
  const { configured, poolConfig } = readActiveConfigFromEnv();
  if (!configured || !poolConfig) {
    return null;
  }
  if (!global._postgresPool) {
    global._postgresPool = new Pool(poolConfig);
    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

let dbInstance: ReturnType<typeof drizzle<typeof schema>> = createNoOpDb();
try {
  const pool = createPool();
  if (pool) {
    dbInstance = drizzle(pool, { schema });
  } else {
    console.warn(
      '[AI Studio] PostgreSQL env vars not configured — using in-memory fallback store.'
    );
  }
} catch {
  console.warn(
    '[AI Studio] Database not connected — using in-memory fallback store.'
  );
}

export let db = dbInstance;

export async function reconfigureDatabasePool(): Promise<boolean> {
  const oldPool = global._postgresPool;
  global._postgresPool = undefined;
  if (oldPool) {
    try {
      await oldPool.end();
    } catch {
      // ignore close errors on replaced pool
    }
  }
  const { configured } = readActiveConfigFromEnv();
  isDatabaseConfigured = configured;
  if (configured) {
    const newPool = createPool();
    if (newPool) {
      db = drizzle(newPool, { schema });
      return true;
    }
  }
  db = createNoOpDb();
  return false;
}

export function buildPoolFromInput(input: DbConnectionInput): Pool {
  const port = Number(input.port || 5432);
  const useSsl = resolveShouldUseSsl(input.host, input.sslMode || 'auto');
  return new Pool({
    host: input.host.trim(),
    port: Number.isFinite(port) && port > 0 && port <= 65535 ? port : 5432,
    user: input.user.trim(),
    password: input.password,
    database: input.database.trim(),
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    max: 2,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 5000,
  });
}

async function readTableStats(pool: Pool): Promise<DbTableStat[]> {
  const rlsRes = await pool.query<{ tablename: string; rowsecurity: boolean }>(
    `SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public'`
  );
  const rlsMap = new Map<string, boolean>();
  for (const row of rlsRes.rows) {
    rlsMap.set(row.tablename, Boolean(row.rowsecurity));
  }

  const stats: DbTableStat[] = [];
  for (const name of MANAGED_TABLES) {
    if (!rlsMap.has(name)) continue;
    try {
      const countRes = await pool.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c FROM "public"."${name}"`
      );
      stats.push({
        name,
        rowCount: Number(countRes.rows[0]?.c || 0),
        rlsEnabled: Boolean(rlsMap.get(name)),
      });
    } catch {
      stats.push({
        name,
        rowCount: 0,
        rlsEnabled: Boolean(rlsMap.get(name)),
      });
    }
  }
  return stats;
}

export async function probeDatabasePool(pool: Pool): Promise<DbProbeResult> {
  const started = Date.now();
  try {
    const info = await pool.query<{ db: string; usr: string; ver: string }>(
      `SELECT current_database() AS db, current_user AS usr, version() AS ver`
    );
    const tables = await readTableStats(pool);
    const row = info.rows[0];
    return {
      ok: true,
      latencyMs: Date.now() - started,
      database: row?.db || '',
      user: row?.usr || '',
      version: (row?.ver || '').split(' ').slice(0, 2).join(' '),
      tableCount: tables.length,
      tables,
    };
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : 'Bazaga ulanib bo‘lmadi.';
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: msg,
    };
  }
}

export async function testDatabaseConnection(
  input: DbConnectionInput
): Promise<DbProbeResult> {
  const tempPool = buildPoolFromInput(input);
  try {
    return await probeDatabasePool(tempPool);
  } finally {
    try {
      await tempPool.end();
    } catch {
      // ignore
    }
  }
}

export async function ensureDatabaseSchemaOnPool(pool: Pool): Promise<void> {
  const statements = [
    `CREATE TABLE IF NOT EXISTS "public"."users" (
      "id" serial PRIMARY KEY NOT NULL,
      "uid" text NOT NULL UNIQUE,
      "email" text NOT NULL,
      "display_name" text DEFAULT '' NOT NULL,
      "photo_url" text DEFAULT '' NOT NULL,
      "created_at" timestamp DEFAULT now() NOT NULL,
      "updated_at" timestamp DEFAULT now() NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS "public"."agent_settings" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL UNIQUE REFERENCES "public"."users"("id") ON DELETE cascade,
      "ai_provider_mode" text DEFAULT 'gemini_pool' NOT NULL,
      "omni_route_url" text DEFAULT '' NOT NULL,
      "omni_route_model" text DEFAULT 'smart-coder' NOT NULL,
      "omni_route_api_key_enc" text DEFAULT '' NOT NULL,
      "omni_route_api_key_mask" text DEFAULT '' NOT NULL,
      "gemini_model" text DEFAULT 'gemini-helium' NOT NULL,
      "telegram_api_id_enc" text DEFAULT '' NOT NULL,
      "telegram_api_hash_enc" text DEFAULT '' NOT NULL,
      "telegram_session_enc" text DEFAULT '' NOT NULL,
      "telegram_phone_masked" text DEFAULT '' NOT NULL,
      "telegram_account_name" text DEFAULT '' NOT NULL,
      "telegram_username" text DEFAULT '' NOT NULL,
      "telegram_connected" boolean DEFAULT false NOT NULL,
      "pexels_api_key_enc" text DEFAULT '' NOT NULL,
      "pexels_api_key_mask" text DEFAULT '' NOT NULL,
      "updated_at" timestamp DEFAULT now() NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS "public"."ai_settings" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" text UNIQUE NOT NULL,
      "provider_mode" text DEFAULT 'gemini_pool' NOT NULL,
      "omni_route_url" text DEFAULT '' NOT NULL,
      "omni_route_api_key" text DEFAULT '' NOT NULL,
      "omni_route_api_key_mask" text DEFAULT '' NOT NULL,
      "omni_route_model" text DEFAULT 'smart-coder' NOT NULL,
      "gemini_model" text DEFAULT 'gemini-helium' NOT NULL,
      "gemini_api_keys" jsonb DEFAULT '[]'::jsonb NOT NULL,
      "telegram_session" jsonb DEFAULT '{}'::jsonb NOT NULL,
      "updated_at" timestamptz DEFAULT now() NOT NULL
    )`,
    `ALTER TABLE "public"."ai_settings" ADD COLUMN IF NOT EXISTS "omni_route_api_key_mask" text DEFAULT '' NOT NULL`,
    `ALTER TABLE "public"."ai_settings" ADD COLUMN IF NOT EXISTS "gemini_model" text DEFAULT 'gemini-helium' NOT NULL`,
    `ALTER TABLE "public"."ai_settings" ADD COLUMN IF NOT EXISTS "tts_config" jsonb DEFAULT '{}'::jsonb NOT NULL`,
    `CREATE TABLE IF NOT EXISTS "public"."user_integrations" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" text NOT NULL,
      "platform" text NOT NULL,
      "credentials_encrypted" text DEFAULT '' NOT NULL,
      "status" text DEFAULT 'disconnected' NOT NULL,
      "meta_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
      "updated_at" timestamptz DEFAULT now() NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "user_integrations_user_platform_idx" ON "public"."user_integrations" ("user_id", "platform")`,
    `CREATE TABLE IF NOT EXISTS "public"."gemini_api_keys" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
      "label" text DEFAULT '' NOT NULL,
      "api_key_enc" text NOT NULL,
      "key_mask" text DEFAULT '' NOT NULL,
      "enabled" boolean DEFAULT true NOT NULL,
      "status" text DEFAULT 'active' NOT NULL,
      "cooldown_until" timestamp,
      "last_error" text DEFAULT '' NOT NULL,
      "success_count" integer DEFAULT 0 NOT NULL,
      "error_count" integer DEFAULT 0 NOT NULL,
      "last_used_at" timestamp,
      "sort_order" integer DEFAULT 0 NOT NULL,
      "created_at" timestamp DEFAULT now() NOT NULL,
      "updated_at" timestamp DEFAULT now() NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS "public"."dashboard_configs" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL UNIQUE REFERENCES "public"."users"("id") ON DELETE cascade,
      "running" boolean DEFAULT true NOT NULL,
      "status_json" jsonb NOT NULL,
      "profile_json" jsonb NOT NULL,
      "ai_json" jsonb NOT NULL,
      "reactions_meta_json" jsonb NOT NULL,
      "groups_meta_json" jsonb NOT NULL,
      "media_json" jsonb NOT NULL,
      "ui_prefs_json" jsonb DEFAULT '{"sidebarCollapsed":false}'::jsonb NOT NULL,
      "updated_at" timestamp DEFAULT now() NOT NULL
    )`,
    `ALTER TABLE "public"."dashboard_configs" ADD COLUMN IF NOT EXISTS "ui_prefs_json" jsonb DEFAULT '{"sidebarCollapsed":false}'::jsonb NOT NULL`,
    `CREATE TABLE IF NOT EXISTS "public"."reaction_rules" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
      "external_id" text NOT NULL,
      "enabled" boolean DEFAULT true NOT NULL,
      "trigger_text" text DEFAULT '' NOT NULL,
      "response_type" text DEFAULT 'both' NOT NULL,
      "emoji" text DEFAULT '' NOT NULL,
      "reply_text" text DEFAULT '' NOT NULL,
      "delay_seconds" double precision DEFAULT 1.5 NOT NULL,
      "match_mode" text DEFAULT 'contains' NOT NULL,
      "sort_order" integer DEFAULT 0 NOT NULL,
      "updated_at" timestamp DEFAULT now() NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "reaction_rules_user_ext_idx" ON "public"."reaction_rules" ("user_id", "external_id")`,
    `CREATE TABLE IF NOT EXISTS "public"."telegram_groups" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
      "external_id" text NOT NULL,
      "title" text DEFAULT '' NOT NULL,
      "username" text DEFAULT '' NOT NULL,
      "enabled" boolean DEFAULT true NOT NULL,
      "mention_rule_override" text DEFAULT 'default' NOT NULL,
      "member_count" integer DEFAULT 0 NOT NULL,
      "messages_handled" integer DEFAULT 0 NOT NULL,
      "last_message_at" text DEFAULT '—' NOT NULL,
      "sort_order" integer DEFAULT 0 NOT NULL,
      "updated_at" timestamp DEFAULT now() NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "telegram_groups_user_ext_idx" ON "public"."telegram_groups" ("user_id", "external_id")`,
    `CREATE TABLE IF NOT EXISTS "public"."conversations" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
      "external_id" text NOT NULL,
      "chat_title" text DEFAULT '' NOT NULL,
      "chat_type" text DEFAULT 'private' NOT NULL,
      "username" text DEFAULT '' NOT NULL,
      "message_count" integer DEFAULT 0 NOT NULL,
      "last_active" text DEFAULT '' NOT NULL,
      "summary" text DEFAULT '' NOT NULL,
      "messages_json" jsonb NOT NULL,
      "sort_order" integer DEFAULT 0 NOT NULL,
      "updated_at" timestamp DEFAULT now() NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "conversations_user_ext_idx" ON "public"."conversations" ("user_id", "external_id")`,
    `CREATE TABLE IF NOT EXISTS "public"."reaction_memory" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
      "external_id" text NOT NULL,
      "chat_title" text DEFAULT '' NOT NULL,
      "sender_name" text DEFAULT '' NOT NULL,
      "trigger_message" text DEFAULT '' NOT NULL,
      "reaction_applied" text DEFAULT '' NOT NULL,
      "reply_sent" text,
      "delay_used_sec" double precision DEFAULT 0 NOT NULL,
      "timestamp_label" text DEFAULT '' NOT NULL,
      "created_at" timestamp DEFAULT now() NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "reaction_memory_user_ext_idx" ON "public"."reaction_memory" ("user_id", "external_id")`,
    `CREATE TABLE IF NOT EXISTS "public"."app_logs" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
      "external_id" text NOT NULL,
      "timestamp_label" text DEFAULT '' NOT NULL,
      "level" text DEFAULT 'INFO' NOT NULL,
      "module" text DEFAULT 'system' NOT NULL,
      "message" text DEFAULT '' NOT NULL,
      "created_at" timestamp DEFAULT now() NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "app_logs_user_ext_idx" ON "public"."app_logs" ("user_id", "external_id")`,
    `CREATE TABLE IF NOT EXISTS "public"."agent_chat_messages" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
      "external_id" text NOT NULL,
      "role" text NOT NULL,
      "text" text DEFAULT '' NOT NULL,
      "timestamp_label" text DEFAULT '' NOT NULL,
      "agent_id" text,
      "provider" text,
      "model" text,
      "key_label" text,
      "latency_ms" integer,
      "skipped_attempts_json" jsonb,
      "is_error" boolean DEFAULT false NOT NULL,
      "created_at" timestamp DEFAULT now() NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "agent_chat_messages_user_ext_idx" ON "public"."agent_chat_messages" ("user_id", "external_id")`,
    `ALTER TABLE "public"."conversations" ADD COLUMN IF NOT EXISTS "agent_id" text`,
    `ALTER TABLE "public"."conversations" ADD COLUMN IF NOT EXISTS "started_at" timestamptz DEFAULT now()`,
    `ALTER TABLE "public"."conversations" ADD COLUMN IF NOT EXISTS "last_message_at" timestamptz`,
    `CREATE TABLE IF NOT EXISTS "public"."user_agents" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
      "agent_id" text NOT NULL,
      "name" text NOT NULL,
      "role" text NOT NULL,
      "system_prompt" text DEFAULT '' NOT NULL,
      "status_kind" text DEFAULT 'passive' NOT NULL,
      "status_label" text DEFAULT 'Passiv' NOT NULL,
      "posture" text DEFAULT 'sit' NOT NULL,
      "updated_at" timestamptz DEFAULT now() NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "user_agents_user_agent_idx" ON "public"."user_agents" ("user_id", "agent_id")`,
    `CREATE TABLE IF NOT EXISTS "public"."agent_memory" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
      "agent_id" text NOT NULL,
      "key" text NOT NULL,
      "value" text DEFAULT '' NOT NULL,
      "updated_at" timestamptz DEFAULT now() NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "agent_memory_user_agent_key_idx" ON "public"."agent_memory" ("user_id", "agent_id", "key")`,
    `CREATE TABLE IF NOT EXISTS "public"."user_tasks" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
      "external_id" text NOT NULL,
      "agent_id" text DEFAULT 'commander' NOT NULL,
      "title" text NOT NULL,
      "status" text DEFAULT 'pending' NOT NULL,
      "priority" text DEFAULT 'normal' NOT NULL,
      "due_label" text DEFAULT 'Bugun' NOT NULL,
      "created_at" timestamptz DEFAULT now() NOT NULL,
      "updated_at" timestamptz DEFAULT now() NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "user_tasks_user_ext_idx" ON "public"."user_tasks" ("user_id", "external_id")`,
    `CREATE TABLE IF NOT EXISTS "public"."user_profiles" (
      "id" text PRIMARY KEY NOT NULL,
      "first_name" text DEFAULT '' NOT NULL,
      "last_name" text DEFAULT '' NOT NULL,
      "username" text NOT NULL UNIQUE,
      "birth_date" date,
      "email" text UNIQUE,
      "avatar_url" text DEFAULT '' NOT NULL,
      "email_verified" boolean DEFAULT false NOT NULL,
      "provider" text DEFAULT 'email' NOT NULL,
      "created_at" timestamptz DEFAULT now() NOT NULL,
      "updated_at" timestamptz DEFAULT now() NOT NULL
    )`,
    `DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'user_profiles'
          AND column_name = 'id' AND data_type = 'uuid'
      ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
        WHERE tc.table_schema = 'public' AND tc.table_name = 'user_profiles'
          AND tc.constraint_type = 'FOREIGN KEY' AND kcu.column_name = 'id'
      ) THEN
        ALTER TABLE "public"."user_profiles" ALTER COLUMN "id" TYPE text USING "id"::text;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "user_profiles_username_lower_idx" ON "public"."user_profiles" (lower("username"))`,
    `CREATE INDEX IF NOT EXISTS "user_profiles_email_lower_idx" ON "public"."user_profiles" (lower("email"))`,
    `CREATE TABLE IF NOT EXISTS "public"."email_verification_codes" (
      "id" serial PRIMARY KEY NOT NULL,
      "email" text NOT NULL,
      "code" text NOT NULL,
      "expires_at" timestamptz NOT NULL,
      "used" boolean DEFAULT false NOT NULL,
      "created_at" timestamptz DEFAULT now() NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS "email_verification_codes_email_created_idx" ON "public"."email_verification_codes" (lower("email"), "created_at" DESC)`,
    `CREATE TABLE IF NOT EXISTS "public"."password_reset_codes" (
      "id" bigserial PRIMARY KEY NOT NULL,
      "email" text NOT NULL,
      "code" text NOT NULL,
      "expires_at" timestamptz NOT NULL,
      "used" boolean DEFAULT false NOT NULL,
      "created_at" timestamptz DEFAULT now() NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS "password_reset_codes_email_created_idx" ON "public"."password_reset_codes" (lower("email"), "created_at" DESC)`,
    `CREATE TABLE IF NOT EXISTS "public"."auth_logs" (
      "id" bigserial PRIMARY KEY NOT NULL,
      "user_id" uuid,
      "email" text,
      "event_type" text NOT NULL,
      "status" text NOT NULL,
      "error_message" text,
      "ip_address" text,
      "user_agent" text,
      "metadata" jsonb,
      "created_at" timestamptz DEFAULT now() NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS "auth_logs_created_at_idx" ON "public"."auth_logs" ("created_at" DESC)`,
    `CREATE INDEX IF NOT EXISTS "auth_logs_email_lower_idx" ON "public"."auth_logs" (lower("email"))`,
    `CREATE INDEX IF NOT EXISTS "auth_logs_event_status_idx" ON "public"."auth_logs" ("event_type", "status")`,
    `CREATE TABLE IF NOT EXISTS "public"."enviroment_variables" (
      "id" serial PRIMARY KEY NOT NULL,
      "key" text NOT NULL UNIQUE,
      "value" text DEFAULT '' NOT NULL,
      "is_secret" boolean DEFAULT true NOT NULL,
      "description" text DEFAULT '' NOT NULL,
      "category" text DEFAULT 'general' NOT NULL,
      "updated_by" text DEFAULT '' NOT NULL,
      "created_at" timestamptz DEFAULT now() NOT NULL,
      "updated_at" timestamptz DEFAULT now() NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "enviroment_variables_key_idx" ON "public"."enviroment_variables" ("key")`,
  ];

  for (const sql of statements) {
    await pool.query(sql);
  }
  for (const t of MANAGED_TABLES) {
    await pool.query(`ALTER TABLE "public"."${t}" ENABLE ROW LEVEL SECURITY`);
  }
}

let schemaReadyPromise: Promise<boolean> | null = null;

/**
 * Idempotently applies all missing tables/columns (including Virtual Office
 * multi-user tables and new nullable columns on conversations) once per process.
 */
export async function ensureDatabaseSchemaReady(): Promise<boolean> {
  if (!isDatabaseConfigured) return false;
  if (schemaReadyPromise) return schemaReadyPromise;
  schemaReadyPromise = (async () => {
    const pool = createPool();
    if (!pool) return false;
    try {
      await ensureDatabaseSchemaOnPool(pool);
      console.log('[DB] Schema verified and up to date.');
      return true;
    } catch (err) {
      console.error(
        '[DB] Auto-migration failed:',
        err instanceof Error ? err.message : err
      );
      // Allow retry on next request/boot
      schemaReadyPromise = null;
      return false;
    }
  })();
  return schemaReadyPromise;
}


