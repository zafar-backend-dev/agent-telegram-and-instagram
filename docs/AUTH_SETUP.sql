-- Supabase PostgreSQL Auth Setup Script
-- Run this inside Supabase SQL Editor.

-- 1. User profiles table (linked to Supabase auth.users)
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  first_name text NOT NULL DEFAULT '',
  last_name text NOT NULL DEFAULT '',
  username text NOT NULL UNIQUE,
  birth_date date,
  email text UNIQUE,
  avatar_url text NOT NULL DEFAULT '',
  email_verified boolean NOT NULL DEFAULT false,
  provider text NOT NULL DEFAULT 'email',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS user_profiles_username_lower_idx
  ON public.user_profiles (lower(username));

CREATE INDEX IF NOT EXISTS user_profiles_email_lower_idx
  ON public.user_profiles (lower(email));

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own profile" ON public.user_profiles;
CREATE POLICY "Users can view own profile"
  ON public.user_profiles
  FOR SELECT
  USING (auth.uid() = id);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.user_profiles;
CREATE POLICY "Users can insert own profile"
  ON public.user_profiles
  FOR INSERT
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.user_profiles;
CREATE POLICY "Users can update own profile"
  ON public.user_profiles
  FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 2. Email verification codes (strictly server / service_role only)
CREATE TABLE IF NOT EXISTS public.email_verification_codes (
  id serial PRIMARY KEY,
  email text NOT NULL,
  code text NOT NULL,
  expires_at timestamptz NOT NULL,
  used boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS email_verification_codes_email_created_idx
  ON public.email_verification_codes (lower(email), created_at DESC);

ALTER TABLE public.email_verification_codes ENABLE ROW LEVEL SECURITY;
-- No anon/authenticated policies: accessible exclusively via service_role on the backend.

-- 2b. Password reset codes (strictly server / service_role only)
CREATE TABLE IF NOT EXISTS public.password_reset_codes (
  id bigserial PRIMARY KEY,
  email text NOT NULL,
  code text NOT NULL,
  expires_at timestamptz NOT NULL,
  used boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS password_reset_codes_email_created_idx
  ON public.password_reset_codes (lower(email), created_at DESC);

ALTER TABLE public.password_reset_codes ENABLE ROW LEVEL SECURITY;
-- No anon/authenticated policies: accessible exclusively via service_role on the backend.

-- 3. Auth audit logs (strictly server / service_role only)
CREATE TABLE IF NOT EXISTS public.auth_logs (
  id bigserial PRIMARY KEY,
  user_id uuid,
  email text,
  event_type text NOT NULL,
  status text NOT NULL,
  error_message text,
  ip_address text,
  user_agent text,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS auth_logs_created_at_idx
  ON public.auth_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS auth_logs_email_lower_idx
  ON public.auth_logs (lower(email));

CREATE INDEX IF NOT EXISTS auth_logs_event_status_idx
  ON public.auth_logs (event_type, status);

ALTER TABLE public.auth_logs ENABLE ROW LEVEL SECURITY;
-- No anon/authenticated policies: readable/writable exclusively via service_role on the backend.

-- 4. Retention cleanup function (delete logs older than 90 days)
CREATE OR REPLACE FUNCTION public.cleanup_old_auth_logs()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  DELETE FROM public.auth_logs
  WHERE created_at < now() - interval '90 days';

  DELETE FROM public.email_verification_codes
  WHERE expires_at < now() - interval '1 day';

  DELETE FROM public.password_reset_codes
  WHERE expires_at < now() - interval '1 day';
END;
$$;

-- Optional: schedule daily cleanup if pg_cron is enabled in Supabase
-- SELECT cron.schedule('cleanup-auth-logs-daily', '0 3 * * *', 'SELECT public.cleanup_old_auth_logs();');
