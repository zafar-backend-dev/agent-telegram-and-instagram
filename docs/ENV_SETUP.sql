-- Supabase / PostgreSQL setup for DB-backed environment variables
-- Table name intentionally matches: public.enviroment_variables
-- Only the 5 database bootstrap variables stay in .env:
--   DB_URL, DB_USER, DB_PASSWORD, SQL_PORT, SQL_SSL

CREATE TABLE IF NOT EXISTS "public"."enviroment_variables" (
  "id" serial PRIMARY KEY NOT NULL,
  "key" text NOT NULL UNIQUE,
  "value" text DEFAULT '' NOT NULL,
  "is_secret" boolean DEFAULT true NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "category" text DEFAULT 'general' NOT NULL,
  "updated_by" text DEFAULT '' NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "enviroment_variables_key_idx"
  ON "public"."enviroment_variables" ("key");

-- Restrict direct public/anon access; server reads/writes via direct Postgres or admin API only.
ALTER TABLE "public"."enviroment_variables" ENABLE ROW LEVEL SECURITY;

-- Optional placeholder seed rows (leave empty until filled from your Admin Panel)
INSERT INTO "public"."enviroment_variables" ("key", "value", "is_secret", "category", "description")
VALUES
  ('SUPABASE_URL', '', false, 'supabase', 'Supabase project URL'),
  ('SUPABASE_PROJECT_REF', '', false, 'supabase', 'Supabase project ref ID'),
  ('SUPABASE_PUBLISHABLE_KEY', '', false, 'supabase', 'Supabase publishable/anon key'),
  ('SUPABASE_SERVICE_ROLE_KEY', '', true, 'supabase', 'Supabase service role key (server only)'),
  ('BREVO_API_KEY', '', true, 'email', 'Brevo SMTP/Transactional API key'),
  ('BREVO_SENDER_EMAIL', 'codebyzplatform@gmail.com', false, 'email', 'Brevo sender email address'),
  ('BREVO_SENDER_NAME', 'Agent', false, 'email', 'Brevo sender display name'),
  ('GEMINI_API_KEY', '', true, 'ai', 'Default Gemini API key fallback'),
  ('OMNIROUTE_URL', '', false, 'ai', 'OmniRoute base URL'),
  ('OMNIROUTE_MODEL', 'smart-coder', false, 'ai', 'Default OmniRoute model'),
  ('OMNIROUTE_API_KEY', '', true, 'ai', 'OmniRoute API key'),
  ('PEXELS_API_KEY', '', true, 'ai', 'Pexels API key'),
  ('TELEGRAM_API_ID', '', true, 'telegram', 'Telegram App API ID'),
  ('TELEGRAM_API_HASH', '', true, 'telegram', 'Telegram App API Hash'),
  ('TELEGRAM_SESSION', '', true, 'telegram', 'Telegram StringSession fallback'),
  ('SECRETS_ENCRYPTION_KEY', '', true, 'security', 'AES-256-GCM encryption key (64 hex chars)'),
  ('ADMIN_API_TOKEN', '', true, 'security', 'External Admin Panel API bearer token'),
  ('ADMIN_EMAILS', 'osonmarket24@gmail.com', false, 'security', 'Comma-separated admin email allowlist'),
  ('CORS_ORIGIN', '', false, 'app', 'Additional allowed CORS origins (comma-separated)'),
  ('ALLOW_LOCAL_BACKEND', '', false, 'app', 'Allow local HTTP backend URLs when set to true'),
  ('FIREBASE_PROJECT_ID', '', false, 'firebase', 'Firebase project ID override'),
  ('GCLOUD_PROJECT', '', false, 'firebase', 'Google Cloud project ID override')
ON CONFLICT ("key") DO NOTHING;
