import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { getServerConfig } from '../../const.js';
import {
  cleanupOldAuthLogs,
  createEmailVerificationCode,
  createPasswordResetCode,
  getLastCodeSentAt,
  getLastResetCodeSentAt,
  getLatestPasswordResetCode,
  getLatestUnusedVerificationCode,
  getUserProfileByEmail,
  getUserProfileById,
  getUserProfileByUsername,
  isPgInvalidUuidError,
  isProfileComplete,
  isUsernameTaken,
  listAuthLogs,
  markPasswordResetCodeUsed,
  markProfileEmailVerified,
  markVerificationCodeUsed,
  upsertUserProfile,
  writeAuthLog,
  type AuthEventType,
} from '../db/authStore.ts';
import { requireAuth, isAdminEmail, type AuthRequest } from '../middleware/auth.ts';
import { getGlobalEnvValueSync } from '../db/envVariablesStore.ts';
import {
  VERIFICATION_CODE_TTL_MINUTES,
  VERIFICATION_RESEND_COOLDOWN_SEC,
  generateSixDigitCode,
  safeCompareCodes,
  sendPasswordResetCodeViaBrevo,
  sendVerificationCodeViaBrevo,
} from './brevo.ts';
import {
  ensureSupabaseAdminClient,
  ensureSupabasePublicClient,
} from './supabaseServer.ts';
import type { UserProfileRecord } from '../db/authStore.ts';

const USERNAME_RE = /^[a-zA-Z0-9_]{3,32}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CODE_RE = /^\d{6}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SERVICE_ROLE_MISSING_MSG = 'SUPABASE_SERVICE_ROLE_KEY topilmadi. Admin panelda sozlang.';
const CONFIG_INCOMPLETE_MSG = "Tizim sozlamalari to'liq emas. Administrator bilan bog'laning.";

function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function mapSupabaseProfileRow(row: Record<string, unknown>): UserProfileRecord {
  return {
    id: String(row.id || ''),
    firstName: String(row.first_name || ''),
    lastName: String(row.last_name || ''),
    username: String(row.username || ''),
    birthDate: row.birth_date ? String(row.birth_date).slice(0, 10) : null,
    email: String(row.email || '').trim().toLowerCase(),
    avatarUrl: String(row.avatar_url || ''),
    emailVerified: Boolean(row.email_verified),
    provider: String(row.provider || 'email'),
    createdAt: row.created_at ? String(row.created_at) : new Date().toISOString(),
    updatedAt: row.updated_at ? String(row.updated_at) : new Date().toISOString(),
  };
}

/**
 * Bypass RLS using SUPABASE_SERVICE_ROLE_KEY admin client when available,
 * falling back to direct PostgreSQL (also RLS-bypassed) or in-memory store.
 */
async function lookupProfileByUsernameViaAdminOrDb(
  username: string
): Promise<UserProfileRecord | null> {
  const normalized = username.trim().toLowerCase();
  if (!normalized) return null;

  const adminClient = await ensureSupabaseAdminClient();
  if (adminClient) {
    try {
      const { data, error } = await adminClient
        .from('user_profiles')
        .select('id, first_name, last_name, username, birth_date, email, avatar_url, email_verified, provider, created_at, updated_at')
        .ilike('username', escapeIlikePattern(username.trim()))
        .limit(5);
      if (!error && Array.isArray(data)) {
        const exact = data.find(
          (row) => String((row as Record<string, unknown>).username || '').trim().toLowerCase() === normalized
        );
        if (exact) {
          return mapSupabaseProfileRow(exact as Record<string, unknown>);
        }
      }
    } catch {
      // Fallback to direct DB lookup below
    }
  }

  return getUserProfileByUsername(username);
}

/**
 * Bypass RLS using SUPABASE_SERVICE_ROLE_KEY admin client when available,
 * falling back to direct PostgreSQL or in-memory store.
 */
async function lookupProfileByEmailViaAdminOrDb(
  email: string
): Promise<UserProfileRecord | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  const adminClient = await ensureSupabaseAdminClient();
  if (adminClient) {
    try {
      const { data, error } = await adminClient
        .from('user_profiles')
        .select('id, first_name, last_name, username, birth_date, email, avatar_url, email_verified, provider, created_at, updated_at')
        .eq('email', normalized)
        .limit(1)
        .maybeSingle();
      if (!error && data) {
        return mapSupabaseProfileRow(data as Record<string, unknown>);
      }
    } catch {
      // Fallback to direct DB lookup below
    }
  }

  return getUserProfileByEmail(normalized);
}

/**
 * Resolves a Firebase/Google UID (non-UUID) to a PostgreSQL-compatible user_profiles.id:
 * 1) If already a UUID (Supabase Auth), return as-is.
 * 2) If verified email already has a profile, reuse that profile id (prevents duplicate email rows).
 * 3) If Supabase Admin API is available, find or create an email-confirmed auth.users record and return its UUID
 *    (satisfies foreign key & RLS policies on public.user_profiles without manual SQL changes).
 * 4) Otherwise return the original UID (works when user_profiles.id is text or in memory mode).
 */
async function resolveProfileIdForCompleteProfile(
  user: NonNullable<AuthRequest['user']>,
  metadata: { firstName: string; lastName: string; username: string; birthDate: string }
): Promise<string> {
  if (UUID_RE.test(user.uid)) {
    return user.uid;
  }

  const normalizedEmail = (user.email || '').trim().toLowerCase();
  if (normalizedEmail && user.email_verified) {
    const existing = await lookupProfileByEmailViaAdminOrDb(normalizedEmail);
    if (existing?.id) {
      return existing.id;
    }
  }

  if (normalizedEmail && user.email_verified) {
    const adminClient = await ensureSupabaseAdminClient();
    if (adminClient) {
      try {
        const { data, error } = await adminClient.auth.admin.createUser({
          email: normalizedEmail,
          password: randomBytes(24).toString('base64url'),
          email_confirm: true,
          user_metadata: {
            first_name: metadata.firstName,
            last_name: metadata.lastName,
            full_name: `${metadata.firstName} ${metadata.lastName}`.trim(),
            username: metadata.username,
            birth_date: metadata.birthDate,
            firebase_uid: user.uid,
            provider: user.authProvider || 'google',
          },
        });
        if (!error && data?.user?.id && UUID_RE.test(data.user.id)) {
          return data.user.id;
        }
        // User may already exist in auth.users without a user_profiles row yet
        if (error && /already|exists|registered/i.test(error.message || '')) {
          for (let page = 1; page <= 10; page += 1) {
            const { data: listData, error: listErr } = await adminClient.auth.admin.listUsers({
              page,
              perPage: 200,
            });
            if (listErr || !listData?.users?.length) break;
            const match = listData.users.find(
              (u) => (u.email || '').trim().toLowerCase() === normalizedEmail
            );
            if (match?.id && UUID_RE.test(match.id)) {
              return match.id;
            }
            if (listData.users.length < 200) break;
          }
        }
      } catch {
        // Fall through to original UID (works if user_profiles.id is text or memory mode)
      }
    }
  }

  return user.uid;
}

const CLIENT_ALLOWED_EVENTS = new Set<AuthEventType>([
  'google_oauth_start',
  'google_oauth_failed',
  'logout',
]);

// --- Sliding-window in-memory IP rate limiter ---
function createIpRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIp(req) || 'unknown';
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Juda ko‘p urinish. Bir daqiqadan keyin qayta urinib ko‘ring.',
      });
      return;
    }
    recent.push(now);
    hits.set(ip, recent);

    // Opportunistic cleanup to keep memory bounded
    if (hits.size > 5000) {
      for (const [key, timestamps] of hits.entries()) {
        const filtered = timestamps.filter((ts) => now - ts < windowMs);
        if (filtered.length === 0) hits.delete(key);
        else hits.set(key, filtered);
      }
    }
    next();
  };
}

function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64);
  }
  if (Array.isArray(xff) && xff[0]) {
    return String(xff[0]).split(',')[0].trim().slice(0, 64);
  }
  return String(req.socket?.remoteAddress || req.ip || '').slice(0, 64);
}

function getClientMeta(req: Request) {
  const ipAddress = getClientIp(req);
  const rawUa = req.headers['user-agent'];
  const userAgent = typeof rawUa === 'string' ? rawUa.slice(0, 512) : null;
  return { ipAddress, userAgent };
}

function getPasswordValidationError(raw: string): string | null {
  if (!raw) return 'Parol kiriting';
  if (raw.length < 8) return 'Parol kamida 8 belgi bo‘lishi kerak';
  if (raw.length > 128) return 'Parol juda uzun (maksimum 128 belgi)';
  if (!/[A-Za-z]/.test(raw) || !/\d/.test(raw)) {
    return 'Parolda kamida 1 harf va 1 raqam bo‘lishi kerak';
  }
  return null;
}

function getBirthDateValidationError(raw: string): string | null {
  if (!raw) return 'Tug‘ilgan sanani kiriting';
  if (!DATE_RE.test(raw)) return 'Tug‘ilgan sana noto‘g‘ri';
  const parsed = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return 'Tug‘ilgan sana noto‘g‘ri';
  const [y, m, d] = raw.split('-').map(Number);
  if (
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() + 1 !== m ||
    parsed.getUTCDate() !== d ||
    y < 1900
  ) {
    return 'Tug‘ilgan sana noto‘g‘ri';
  }
  const todayStr = new Date().toISOString().slice(0, 10);
  if (raw > todayStr) return 'Tug‘ilgan sana kelajakda bo‘lishi mumkin emas';
  return null;
}

function getUsernameValidationError(raw: string): string | null {
  if (!raw) return 'Username kiriting';
  if (!/^[a-zA-Z0-9_]+$/.test(raw)) {
    return 'Faqat harflar, raqamlar va _ ishlatilishi mumkin';
  }
  if (raw.length < 3) return 'Username kamida 3 belgi bo‘lishi kerak';
  if (raw.length > 32) return 'Username ko‘pi bilan 32 belgi bo‘lishi kerak';
  return null;
}

function mapSupabaseAuthError(message: string): { status: number; code?: string; message: string } {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials') || m.includes('invalid_credentials')) {
    return { status: 401, code: 'INVALID_CREDENTIALS', message: 'Email/username yoki parol noto‘g‘ri' };
  }
  if (m.includes('email not confirmed')) {
    return {
      status: 403,
      code: 'EMAIL_NOT_VERIFIED',
      message: 'Email tasdiqlanmagan. Tasdiqlash kodini qayta yuboring',
    };
  }
  if (m.includes('already registered') || m.includes('already exists') || m.includes('user_already_exists')) {
    return {
      status: 409,
      code: 'EMAIL_EXISTS',
      message: 'Bu email allaqachon ro‘yxatdan o‘tgan. Kirish sahifasiga o‘ting',
    };
  }
  if (m.includes('password') && (m.includes('weak') || m.includes('short') || m.includes('at least'))) {
    return {
      status: 400,
      code: 'WEAK_PASSWORD',
      message: 'Parolda kamida 1 harf va 1 raqam bo‘lishi kerak',
    };
  }
  if (m.includes('email rate limit') || (m.includes('rate limit') && m.includes('email'))) {
    return {
      status: 429,
      code: 'EMAIL_RATE_LIMITED',
      message: 'Server band, keyinroq urinib ko‘ring',
    };
  }
  if (m.includes('rate limit') || m.includes('too many') || m.includes('429')) {
    return { status: 429, code: 'RATE_LIMITED', message: 'Server band, keyinroq urinib ko‘ring' };
  }
  if (m.includes('fetch failed') || m.includes('network') || m.includes('timeout')) {
    return { status: 503, code: 'NETWORK_ERROR', message: 'Internet aloqasini tekshiring' };
  }
  return { status: 400, message: 'Server band, keyinroq urinib ko‘ring' };
}

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; cause?: { code?: string }; message?: string };
  return (
    e.code === '23505' ||
    e.cause?.code === '23505' ||
    /duplicate key|unique constraint/i.test(String(e.message || ''))
  );
}

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function requireAdminOrToken(req: AuthRequest, res: Response, next: NextFunction): void {
  const configuredToken = (
    getGlobalEnvValueSync('ADMIN_API_TOKEN') ||
    getServerConfig().admin?.apiToken ||
    ''
  ).trim();
  const headerToken =
    typeof req.headers['x-admin-token'] === 'string'
      ? req.headers['x-admin-token'].trim()
      : '';
  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
  const suppliedToken = headerToken || bearerToken;

  if (
    configuredToken &&
    suppliedToken &&
    timingSafeEqual(sha256Digest(suppliedToken), sha256Digest(configuredToken))
  ) {
    next();
    return;
  }

  res.status(403).json({
    ok: false,
    message: 'Bu bo‘limga faqat admin panel tokeni bilan kirish mumkin.',
  });
}

function csvSafeCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function startAuthLogCleanupSchedule(): void {
  const RUN_INTERVAL_MS = 24 * 60 * 60 * 1000;
  // Initial non-blocking cleanup after boot
  setTimeout(() => {
    void cleanupOldAuthLogs().catch(() => {});
  }, 30_000).unref();
  const timer = setInterval(() => {
    void cleanupOldAuthLogs().catch(() => {});
  }, RUN_INTERVAL_MS);
  timer.unref();
}

export function registerAuthRoutes(app: Express): void {
  const strictAuthLimiter = createIpRateLimiter(5, 60 * 1000);
  const usernameLimiter = createIpRateLimiter(60, 60 * 1000);
  const passwordResetSessions = new Map<
    string,
    { tokenDigest: Buffer; email: string; userId: string; expiresAtMs: number }
  >();

  const pruneResetSessions = () => {
    const now = Date.now();
    for (const [key, session] of passwordResetSessions.entries()) {
      if (session.expiresAtMs <= now) {
        passwordResetSessions.delete(key);
      }
    }
  };

  const issueResetSession = (email: string, userId: string): string => {
    pruneResetSessions();
    // Invalidate any prior pending reset sessions for this email
    for (const [key, session] of passwordResetSessions.entries()) {
      if (session.email === email) {
        passwordResetSessions.delete(key);
      }
    }
    const rawToken = randomBytes(32).toString('hex');
    const digest = sha256Digest(rawToken);
    const key = digest.toString('hex');
    passwordResetSessions.set(key, {
      tokenDigest: digest,
      email,
      userId,
      expiresAtMs: Date.now() + 5 * 60 * 1000,
    });
    return rawToken;
  };

  const consumeResetSession = (
    rawToken: string,
    email: string
  ): { email: string; userId: string } | null => {
    pruneResetSessions();
    if (!rawToken || rawToken.length < 32) return null;
    const digest = sha256Digest(rawToken);
    const key = digest.toString('hex');
    const session = passwordResetSessions.get(key);
    if (!session) return null;
    if (!timingSafeEqual(session.tokenDigest, digest)) return null;
    if (session.email !== email || session.expiresAtMs <= Date.now()) {
      return null;
    }
    passwordResetSessions.delete(key);
    return { email: session.email, userId: session.userId };
  };

  // --- 1. Username availability check (debounced from frontend) ---
  app.get('/api/auth/check-username', usernameLimiter, async (req: Request, res: Response) => {
    const meta = getClientMeta(req);
    const username = typeof req.query.username === 'string' ? req.query.username.trim() : '';
    const excludeUserId = typeof req.query.excludeUserId === 'string' ? req.query.excludeUserId.trim() : undefined;

    await writeAuthLog({
      eventType: 'username_check',
      status: 'pending',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { username },
    });

    const usernameError = getUsernameValidationError(username);
    if (usernameError) {
      res.status(400).json({
        ok: false,
        available: false,
        message: usernameError,
      });
      return;
    }

    try {
      const taken = await isUsernameTaken(username, excludeUserId);
      await writeAuthLog({
        eventType: taken ? 'username_taken' : 'username_available',
        status: 'success',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { username },
      });
      res.json({
        ok: true,
        available: !taken,
        message: taken ? 'Bu username allaqachon band' : 'Bu username mavjud',
      });
    } catch (err) {
      await writeAuthLog({
        eventType: 'username_check',
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Server xatoligi',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { username },
      });
      res.status(500).json({
        ok: false,
        available: false,
        message: 'Server band, keyinroq urinib ko‘ring',
      });
    }
  });

  // --- 2. Email Sign Up (Step 1: create Supabase user + profile + send Brevo 6-digit code) ---
  app.post('/api/auth/signup', strictAuthLimiter, async (req: Request, res: Response) => {
    const meta = getClientMeta(req);
    const body = (req.body || {}) as Record<string, unknown>;
    const firstName = String(body.firstName || '').trim();
    const lastName = String(body.lastName || '').trim();
    const birthDate = String(body.birthDate || '').trim();
    const username = String(body.username || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const confirmPassword = String(body.confirmPassword || '');

    await writeAuthLog({
      email: email || null,
      eventType: 'signup_attempt',
      status: 'pending',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { username, provider: 'email' },
    });

    const fail = async (status: number, message: string, field?: string) => {
      await writeAuthLog({
        email: email || null,
        eventType: 'signup_failed',
        status: 'failed',
        errorMessage: message,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { username, field },
      });
      res.status(status).json({ ok: false, message, field });
    };

    if (firstName.length < 2 || firstName.length > 60) {
      await fail(400, 'Ism kamida 2 belgi bo‘lishi kerak', 'firstName');
      return;
    }
    if (lastName.length < 2 || lastName.length > 60) {
      await fail(400, 'Familiya kamida 2 belgi bo‘lishi kerak', 'lastName');
      return;
    }
    const birthDateError = getBirthDateValidationError(birthDate);
    if (birthDateError) {
      await fail(400, birthDateError, 'birthDate');
      return;
    }
    const usernameError = getUsernameValidationError(username);
    if (usernameError) {
      await fail(400, usernameError, 'username');
      return;
    }
    if (!email) {
      await fail(400, 'Email kiriting', 'email');
      return;
    }
    if (!EMAIL_RE.test(email) || email.length > 254) {
      await fail(400, 'Email formati noto‘g‘ri', 'email');
      return;
    }
    const passwordError = getPasswordValidationError(password);
    if (passwordError) {
      await fail(400, passwordError, 'password');
      return;
    }
    if (!confirmPassword) {
      await fail(400, 'Parolni tasdiqlang', 'confirmPassword');
      return;
    }
    if (password !== confirmPassword) {
      await fail(400, 'Parollar mos kelmadi', 'confirmPassword');
      return;
    }

    try {
      const existingProfile = await lookupProfileByEmailViaAdminOrDb(email);
      if (existingProfile?.emailVerified) {
        await fail(409, 'Bu email allaqachon ro‘yxatdan o‘tgan. Kirish sahifasiga o‘ting', 'email');
        return;
      }

      const taken = await isUsernameTaken(username, existingProfile?.id);
      if (taken) {
        await fail(409, 'Bu username allaqachon band', 'username');
        return;
      }

      // Check 60s resend cooldown before creating/sending code
      const lastSent = await getLastCodeSentAt(email);
      if (lastSent && Date.now() - lastSent.getTime() < VERIFICATION_RESEND_COOLDOWN_SEC * 1000) {
        const retryAfterSec = Math.ceil(
          (VERIFICATION_RESEND_COOLDOWN_SEC * 1000 - (Date.now() - lastSent.getTime())) / 1000
        );
        res.status(429).json({
          ok: false,
          code: 'COOLDOWN',
          retryAfterSec,
          message: `Iltimos, qayta yuborishdan oldin ${retryAfterSec} soniya kuting.`,
        });
        return;
      }

      const adminClient = await ensureSupabaseAdminClient();
      let supabaseUserId = existingProfile?.id || '';

      // If user does not exist yet, create in Supabase Auth via Admin API ONLY
      // (email_confirm: false) so Supabase NEVER sends its own email or hits email rate limits.
      // Only Brevo API sends the 6-digit verification code.
      if (!supabaseUserId) {
        if (!adminClient) {
          await writeAuthLog({
            email,
            eventType: 'signup_failed',
            status: 'failed',
            errorMessage: SERVICE_ROLE_MISSING_MSG,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { username, missingKey: 'SUPABASE_SERVICE_ROLE_KEY', source: 'enviroment_variables_and_env' },
          });
          res.status(503).json({
            ok: false,
            code: 'MISSING_SERVICE_ROLE_KEY',
            message: SERVICE_ROLE_MISSING_MSG,
          });
          return;
        }

        const { data, error } = await adminClient.auth.admin.createUser({
          email,
          password,
          email_confirm: false,
          user_metadata: {
            first_name: firstName,
            last_name: lastName,
            full_name: `${firstName} ${lastName}`.trim(),
            username,
            birth_date: birthDate,
          },
        });
        if (error) {
          const mapped = mapSupabaseAuthError(error.message);
          await fail(mapped.status, mapped.message, mapped.code === 'EMAIL_EXISTS' ? 'email' : undefined);
          return;
        }
        supabaseUserId = data.user?.id || '';
      } else if (adminClient) {
        // Keep password/metadata synced for unverified retry when admin client is available
        await adminClient.auth.admin
          .updateUserById(supabaseUserId, {
            password,
            user_metadata: {
              first_name: firstName,
              last_name: lastName,
              full_name: `${firstName} ${lastName}`.trim(),
              username,
              birth_date: birthDate,
            },
          })
          .catch(() => {});
      }

      if (!supabaseUserId) {
        await fail(500, 'Foydalanuvchi yaratib bo‘lmadi. Qayta urinib ko‘ring.');
        return;
      }

      try {
        await upsertUserProfile({
          id: supabaseUserId,
          firstName,
          lastName,
          username,
          birthDate,
          email,
          emailVerified: false,
          provider: 'email',
        });
      } catch (dbErr) {
        if (isPgUniqueViolation(dbErr)) {
          await fail(409, 'Bu username allaqachon band', 'username');
          return;
        }
        throw dbErr;
      }

      const code = generateSixDigitCode();
      await createEmailVerificationCode(email, code);

      const brevoRes = await sendVerificationCodeViaBrevo({
        toEmail: email,
        code,
        firstName,
      });

      if (!brevoRes.ok) {
        const isMissingKey = Boolean(brevoRes.missingKey);
        await writeAuthLog({
          userId: supabaseUserId,
          email,
          eventType: 'email_code_sent',
          status: 'failed',
          errorMessage: isMissingKey
            ? `${brevoRes.missingKey} topilmadi`
            : brevoRes.error || 'Brevo API xatoligi',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            provider: 'brevo',
            ...(isMissingKey ? { missingKey: brevoRes.missingKey } : {}),
          },
        });
        res.status(isMissingKey ? 503 : 502).json({
          ok: false,
          code: isMissingKey ? 'CONFIG_INCOMPLETE' : 'BREVO_ERROR',
          email,
          step: 'verify_email',
          message: isMissingKey
            ? CONFIG_INCOMPLETE_MSG
            : 'Email yuborib bo‘lmadi. Keyinroq urinib ko‘ring',
        });
        return;
      }

      await writeAuthLog({
        userId: supabaseUserId,
        email,
        eventType: 'email_code_sent',
        status: 'success',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { provider: 'brevo' },
      });

      await writeAuthLog({
        userId: supabaseUserId,
        email,
        eventType: 'signup_success',
        status: 'pending',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { username, provider: 'email', step: 'awaiting_verification' },
      });

      res.json({
        ok: true,
        step: 'verify_email',
        email,
        cooldownSec: VERIFICATION_RESEND_COOLDOWN_SEC,
        expiresInSec: VERIFICATION_CODE_TTL_MINUTES * 60,
        message: 'Emailingizga tasdiqlash kodi yuborildi',
      });
    } catch (err) {
      await writeAuthLog({
        email: email || null,
        eventType: 'signup_failed',
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Server xatoligi',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { username },
      });
      res.status(500).json({ ok: false, message: 'Server band, keyinroq urinib ko‘ring' });
    }
  });

  // --- 3. Resend 6-digit verification code via Brevo (60s cooldown enforced) ---
  app.post('/api/auth/resend-code', strictAuthLimiter, async (req: Request, res: Response) => {
    const meta = getClientMeta(req);
    const body = (req.body || {}) as Record<string, unknown>;
    const email = String(body.email || '').trim().toLowerCase();

    if (!email) {
      res.status(400).json({ ok: false, message: 'Email kiriting' });
      return;
    }
    if (!EMAIL_RE.test(email)) {
      res.status(400).json({ ok: false, message: 'Email formati noto‘g‘ri' });
      return;
    }

    try {
      const lastSent = await getLastCodeSentAt(email);
      if (lastSent && Date.now() - lastSent.getTime() < VERIFICATION_RESEND_COOLDOWN_SEC * 1000) {
        const retryAfterSec = Math.ceil(
          (VERIFICATION_RESEND_COOLDOWN_SEC * 1000 - (Date.now() - lastSent.getTime())) / 1000
        );
        res.status(429).json({
          ok: false,
          code: 'COOLDOWN',
          retryAfterSec,
          message: `Kod yuborildi. ${retryAfterSec} soniyadan keyin qayta yuboring.`,
        });
        return;
      }

      const profile = await getUserProfileByEmail(email);
      const code = generateSixDigitCode();
      await createEmailVerificationCode(email, code);

      const brevoRes = await sendVerificationCodeViaBrevo({
        toEmail: email,
        code,
        firstName: profile?.firstName,
      });

      if (!brevoRes.ok) {
        const isMissingKey = Boolean(brevoRes.missingKey);
        await writeAuthLog({
          userId: profile?.id ?? null,
          email,
          eventType: 'email_code_resent',
          status: 'failed',
          errorMessage: isMissingKey
            ? `${brevoRes.missingKey} topilmadi`
            : brevoRes.error || 'Brevo API xatoligi',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            provider: 'brevo',
            ...(isMissingKey ? { missingKey: brevoRes.missingKey } : {}),
          },
        });
        res.status(isMissingKey ? 503 : 502).json({
          ok: false,
          code: isMissingKey ? 'CONFIG_INCOMPLETE' : 'BREVO_ERROR',
          message: isMissingKey
            ? CONFIG_INCOMPLETE_MSG
            : 'Email yuborib bo‘lmadi. Keyinroq urinib ko‘ring',
        });
        return;
      }

      await writeAuthLog({
        userId: profile?.id ?? null,
        email,
        eventType: 'email_code_resent',
        status: 'success',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { provider: 'brevo' },
      });

      res.json({
        ok: true,
        cooldownSec: VERIFICATION_RESEND_COOLDOWN_SEC,
        expiresInSec: VERIFICATION_CODE_TTL_MINUTES * 60,
        message: 'Emailingizga tasdiqlash kodi qayta yuborildi',
      });
    } catch (err) {
      await writeAuthLog({
        email,
        eventType: 'email_code_resent',
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Server xatoligi',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      res.status(500).json({
        ok: false,
        message: 'Server band, keyinroq urinib ko‘ring',
      });
    }
  });

  // --- 4. Verify 6-digit code & confirm email in Supabase ---
  app.post('/api/auth/verify-code', strictAuthLimiter, async (req: Request, res: Response) => {
    const meta = getClientMeta(req);
    const body = (req.body || {}) as Record<string, unknown>;
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.code || '').trim();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!EMAIL_RE.test(email) || !CODE_RE.test(code)) {
      res.status(400).json({
        ok: false,
        message: '6 xonali raqamli kodni to‘liq kiriting.',
      });
      return;
    }

    try {
      const profile = await getUserProfileByEmail(email);
      const record = await getLatestUnusedVerificationCode(email);

      if (!record) {
        await writeAuthLog({
          userId: profile?.id ?? null,
          email,
          eventType: 'email_code_expired',
          status: 'failed',
          errorMessage: 'Faol tasdiqlash kodi topilmadi',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(400).json({
          ok: false,
          code: 'CODE_EXPIRED',
          message: 'Kod muddati tugadi. Qayta yuborish',
        });
        return;
      }

      if (record.expiresAt.getTime() < Date.now()) {
        await markVerificationCodeUsed(record.id);
        await writeAuthLog({
          userId: profile?.id ?? null,
          email,
          eventType: 'email_code_expired',
          status: 'failed',
          errorMessage: `Kod muddati tugagan (${VERIFICATION_CODE_TTL_MINUTES} daqiqa)`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(400).json({
          ok: false,
          code: 'CODE_EXPIRED',
          message: 'Kod muddati tugadi. Qayta yuborish',
        });
        return;
      }

      if (!safeCompareCodes(record.code, code)) {
        await writeAuthLog({
          userId: profile?.id ?? null,
          email,
          eventType: 'email_code_failed',
          status: 'failed',
          errorMessage: 'Kod noto‘g‘ri kiritildi',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(400).json({
          ok: false,
          code: 'INVALID_CODE',
          message: 'Kod noto‘g‘ri. Qayta urinib ko‘ring',
        });
        return;
      }

      await markVerificationCodeUsed(record.id);
      const updatedProfile = await markProfileEmailVerified(email);

      const adminClient = await ensureSupabaseAdminClient();
      if (adminClient && updatedProfile?.id) {
        await adminClient.auth.admin
          .updateUserById(updatedProfile.id, { email_confirm: true })
          .catch(() => {});
      }

      await writeAuthLog({
        userId: updatedProfile?.id ?? profile?.id ?? null,
        email,
        eventType: 'email_code_verified',
        status: 'success',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      // Optionally sign user straight in (in-memory session token returned to client)
      let accessToken: string | null = null;
      let expiresAt: number | null = null;
      const publicClient = await ensureSupabasePublicClient();
      if (password && publicClient) {
        const { data: signInData, error: signInErr } = await publicClient.auth.signInWithPassword({
          email,
          password,
        });
        if (!signInErr && signInData.session) {
          accessToken = signInData.session.access_token;
          expiresAt = signInData.session.expires_at ?? null;
          await writeAuthLog({
            userId: signInData.user?.id ?? updatedProfile?.id ?? null,
            email,
            eventType: 'login_success',
            status: 'success',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { provider: 'email', autoAfterVerify: true },
          });
        }
      }

      res.json({
        ok: true,
        verified: true,
        accessToken,
        expiresAt,
        profileCompleted: isProfileComplete(updatedProfile),
        user: updatedProfile
          ? {
              id: updatedProfile.id,
              firstName: updatedProfile.firstName,
              lastName: updatedProfile.lastName,
              username: updatedProfile.username,
              birthDate: updatedProfile.birthDate,
              email: updatedProfile.email,
              emailVerified: true,
              profileCompleted: isProfileComplete(updatedProfile),
              isAdmin: isAdminEmail(updatedProfile.email),
              provider: 'email',
            }
          : null,
        message: 'Email muvaffaqiyatli tasdiqlandi!',
      });
    } catch (err) {
      await writeAuthLog({
        email,
        eventType: 'email_code_failed',
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Server xatoligi',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      res.status(500).json({
        ok: false,
        message: 'Server band, keyinroq urinib ko‘ring',
      });
    }
  });

  // --- 5. Email or Username / Password Login ---
  app.post('/api/auth/login', strictAuthLimiter, async (req: Request, res: Response) => {
    const meta = getClientMeta(req);
    const body = (req.body || {}) as Record<string, unknown>;
    const rawIdentifier = String(body.identifier ?? body.email ?? '').trim();
    const password = String(body.password || '');
    const isEmailInput = rawIdentifier.includes('@') && EMAIL_RE.test(rawIdentifier.toLowerCase());
    const inputType: 'email' | 'username' = isEmailInput ? 'email' : 'username';

    await writeAuthLog({
      email: isEmailInput ? rawIdentifier.toLowerCase() : null,
      eventType: 'login_attempt',
      status: 'pending',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        provider: 'email',
        inputType,
        ...(isEmailInput ? {} : { username: rawIdentifier }),
      },
    });

    if (!rawIdentifier) {
      await writeAuthLog({
        eventType: 'login_failed',
        status: 'failed',
        errorMessage: 'Email yoki username kiritilmadi',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { inputType },
      });
      res.status(400).json({
        ok: false,
        field: 'identifier',
        message: 'Email yoki username kiriting',
      });
      return;
    }

    if (!password) {
      await writeAuthLog({
        email: isEmailInput ? rawIdentifier.toLowerCase() : null,
        eventType: 'login_failed',
        status: 'failed',
        errorMessage: 'Parol kiritilmadi',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { inputType },
      });
      res.status(400).json({
        ok: false,
        field: 'password',
        message: 'Parol kiriting',
      });
      return;
    }

    if (rawIdentifier.includes('@') && !EMAIL_RE.test(rawIdentifier.toLowerCase())) {
      await writeAuthLog({
        email: rawIdentifier.toLowerCase(),
        eventType: 'login_failed',
        status: 'failed',
        errorMessage: 'Email formati noto‘g‘ri',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { inputType: 'email' },
      });
      res.status(400).json({
        ok: false,
        field: 'identifier',
        message: 'Email formati noto‘g‘ri',
      });
      return;
    }

    if (password.length < 8) {
      await writeAuthLog({
        email: isEmailInput ? rawIdentifier.toLowerCase() : null,
        eventType: 'login_failed',
        status: 'failed',
        errorMessage: 'Parol 8 belgidan kam',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { inputType },
      });
      res.status(400).json({
        ok: false,
        field: 'password',
        message: 'Parol kamida 8 belgi bo‘lishi kerak',
      });
      return;
    }

    let email = '';
    if (isEmailInput) {
      email = rawIdentifier.toLowerCase();
    } else {
      if (!USERNAME_RE.test(rawIdentifier)) {
        await writeAuthLog({
          eventType: 'login_failed',
          status: 'failed',
          errorMessage: 'Username formati noto‘g‘ri',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { inputType: 'username', username: rawIdentifier },
        });
        res.status(401).json({
          ok: false,
          code: 'INVALID_CREDENTIALS',
          field: 'identifier',
          message: 'Email/username yoki parol noto‘g‘ri',
        });
        return;
      }

      try {
        const matchedProfile = await lookupProfileByUsernameViaAdminOrDb(rawIdentifier);
        if (!matchedProfile?.email) {
          await writeAuthLog({
            eventType: 'login_failed',
            status: 'failed',
            errorMessage: 'Bunday username topilmadi',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { inputType: 'username', username: rawIdentifier },
          });
          // Generic response avoids username enumeration while preserving exact detail in auth_logs
          res.status(401).json({
            ok: false,
            code: 'INVALID_CREDENTIALS',
            message: 'Email/username yoki parol noto‘g‘ri',
          });
          return;
        }
        email = matchedProfile.email.trim().toLowerCase();
      } catch (lookupErr) {
        await writeAuthLog({
          eventType: 'login_failed',
          status: 'failed',
          errorMessage: lookupErr instanceof Error ? lookupErr.message : 'DB xatoligi',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { inputType: 'username', username: rawIdentifier },
        });
        res.status(503).json({ ok: false, message: 'Server band, keyinroq urinib ko‘ring' });
        return;
      }
    }

    const publicClient = await ensureSupabasePublicClient();
    if (!publicClient) {
      await writeAuthLog({
        email,
        eventType: 'login_failed',
        status: 'failed',
        errorMessage: 'SUPABASE_URL yoki SUPABASE_PUBLISHABLE_KEY topilmadi',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { missingKey: 'SUPABASE_URL/SUPABASE_PUBLISHABLE_KEY' },
      });
      res.status(503).json({
        ok: false,
        code: 'CONFIG_INCOMPLETE',
        message: CONFIG_INCOMPLETE_MSG,
      });
      return;
    }

    try {
      const { data, error } = await publicClient.auth.signInWithPassword({ email, password });
      if (error || !data.session || !data.user) {
        const mapped = mapSupabaseAuthError(error?.message || 'Invalid login credentials');
        const message =
          mapped.code === 'INVALID_CREDENTIALS'
            ? 'Email/username yoki parol noto‘g‘ri'
            : mapped.message;
        await writeAuthLog({
          email,
          eventType: 'login_failed',
          status: 'failed',
          errorMessage: message,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { inputType },
        });
        res.status(mapped.status).json({
          ok: false,
          code: mapped.code,
          email: mapped.code === 'EMAIL_NOT_VERIFIED' ? email : undefined,
          message,
        });
        return;
      }

      const profile = await getUserProfileById(data.user.id);
      if (profile && !profile.emailVerified && profile.provider === 'email') {
        await writeAuthLog({
          userId: data.user.id,
          email,
          eventType: 'login_failed',
          status: 'failed',
          errorMessage: 'Email tasdiqlanmagan',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { inputType },
        });
        res.status(403).json({
          ok: false,
          code: 'EMAIL_NOT_VERIFIED',
          email,
          message: 'Email tasdiqlanmagan. Tasdiqlash kodini qayta yuboring',
        });
        return;
      }

      await writeAuthLog({
        userId: data.user.id,
        email,
        eventType: 'login_success',
        status: 'success',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { provider: 'email' },
      });

      const userMeta = (data.user.user_metadata || {}) as Record<string, unknown>;
      const profileCompleted = isProfileComplete(profile);
      res.json({
        ok: true,
        accessToken: data.session.access_token,
        expiresAt: data.session.expires_at ?? null,
        profileCompleted,
        user: {
          id: data.user.id,
          firstName: profile?.firstName || String(userMeta.first_name || 'Foydalanuvchi'),
          lastName: profile?.lastName || String(userMeta.last_name || ''),
          username: profile?.username || String(userMeta.username || email),
          birthDate: profile?.birthDate || null,
          email,
          photoUrl: profile?.avatarUrl || undefined,
          emailVerified: true,
          profileCompleted,
          isAdmin: isAdminEmail(email),
          provider: 'email',
        },
      });
    } catch (err) {
      await writeAuthLog({
        email,
        eventType: 'login_failed',
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Tarmoq xatoligi',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      res.status(503).json({ ok: false, message: 'Server band, keyinroq urinib ko‘ring' });
    }
  });

  // --- 6. Legacy password reset request (delegates exclusively to Brevo 6-digit code) ---
  app.post('/api/auth/forgot-password', strictAuthLimiter, async (req: Request, res: Response) => {
    const meta = getClientMeta(req);
    const body = (req.body || {}) as Record<string, unknown>;
    const email = String(body.email || '').trim().toLowerCase();

    if (!email) {
      res.status(400).json({ ok: false, field: 'email', message: 'Email kiriting' });
      return;
    }
    if (!EMAIL_RE.test(email)) {
      res.status(400).json({ ok: false, field: 'email', message: 'Email formati noto‘g‘ri' });
      return;
    }

    await writeAuthLog({
      email,
      eventType: 'password_reset_request',
      status: 'pending',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { provider: 'brevo' },
    });

    try {
      const profile = await lookupProfileByEmailViaAdminOrDb(email);
      if (!profile) {
        await writeAuthLog({
          email,
          eventType: 'password_reset_failed',
          status: 'failed',
          errorMessage: 'Bu email ro‘yxatdan o‘tmagan',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(404).json({ ok: false, message: 'Bu email ro‘yxatdan o‘tmagan' });
        return;
      }

      const lastSent = await getLastResetCodeSentAt(email);
      if (lastSent && Date.now() - lastSent.getTime() < VERIFICATION_RESEND_COOLDOWN_SEC * 1000) {
        const retryAfterSec = Math.ceil(
          (VERIFICATION_RESEND_COOLDOWN_SEC * 1000 - (Date.now() - lastSent.getTime())) / 1000
        );
        res.status(429).json({
          ok: false,
          code: 'COOLDOWN',
          retryAfterSec,
          message: `Iltimos, qayta yuborishdan oldin ${retryAfterSec} soniya kuting.`,
        });
        return;
      }

      const code = generateSixDigitCode();
      await createPasswordResetCode(email, code);

      const brevoRes = await sendPasswordResetCodeViaBrevo({
        toEmail: email,
        code,
        firstName: profile.firstName,
      });

      if (!brevoRes.ok) {
        const isMissingKey = Boolean(brevoRes.missingKey);
        await writeAuthLog({
          userId: profile.id,
          email,
          eventType: 'password_reset_code_sent',
          status: 'failed',
          errorMessage: isMissingKey
            ? `${brevoRes.missingKey} topilmadi`
            : brevoRes.error || 'Brevo API xatoligi',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            provider: 'brevo',
            ...(isMissingKey ? { missingKey: brevoRes.missingKey } : {}),
          },
        });
        res.status(isMissingKey ? 503 : 502).json({
          ok: false,
          code: isMissingKey ? 'CONFIG_INCOMPLETE' : 'BREVO_ERROR',
          message: isMissingKey
            ? CONFIG_INCOMPLETE_MSG
            : 'Email yuborib bo‘lmadi. Keyinroq urinib ko‘ring',
        });
        return;
      }

      await writeAuthLog({
        userId: profile.id,
        email,
        eventType: 'password_reset_code_sent',
        status: 'success',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { provider: 'brevo' },
      });

      res.json({
        ok: true,
        cooldownSec: VERIFICATION_RESEND_COOLDOWN_SEC,
        expiresInSec: VERIFICATION_CODE_TTL_MINUTES * 60,
        message: 'Emailingizga 6 xonali kod yuborildi',
      });
    } catch (err) {
      await writeAuthLog({
        email,
        eventType: 'password_reset_failed',
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Xatolik',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      res.status(500).json({
        ok: false,
        message: 'Email yuborib bo‘lmadi. Keyinroq urinib ko‘ring.',
      });
    }
  });

  // --- 6b. Forgot Password Step 1: Send 6-digit reset code via Brevo ---
  app.post(
    '/api/auth/forgot-password/send-code',
    strictAuthLimiter,
    async (req: Request, res: Response) => {
      const meta = getClientMeta(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const email = String(body.email || '').trim().toLowerCase();

      await writeAuthLog({
        email: email || null,
        eventType: 'password_reset_request',
        status: 'pending',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { step: 'send_code' },
      });

      if (!email) {
        await writeAuthLog({
          email: null,
          eventType: 'password_reset_failed',
          status: 'failed',
          errorMessage: 'Email kiritilmadi',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { step: 'send_code' },
        });
        res.status(400).json({ ok: false, field: 'email', message: 'Email kiriting' });
        return;
      }

      if (!EMAIL_RE.test(email) || email.length > 254) {
        await writeAuthLog({
          email: email || null,
          eventType: 'password_reset_failed',
          status: 'failed',
          errorMessage: 'Email formati noto‘g‘ri',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { step: 'send_code' },
        });
        res.status(400).json({ ok: false, field: 'email', message: 'Email formati noto‘g‘ri' });
        return;
      }

      try {
        const profile = await lookupProfileByEmailViaAdminOrDb(email);
        if (!profile) {
          await writeAuthLog({
            email,
            eventType: 'password_reset_failed',
            status: 'failed',
            errorMessage: 'Bu email ro‘yxatdan o‘tmagan',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { step: 'send_code' },
          });
          res.status(404).json({
            ok: false,
            code: 'EMAIL_NOT_FOUND',
            field: 'email',
            message: 'Bu email ro‘yxatdan o‘tmagan',
          });
          return;
        }

        const lastSent = await getLastResetCodeSentAt(email);
        if (lastSent && Date.now() - lastSent.getTime() < VERIFICATION_RESEND_COOLDOWN_SEC * 1000) {
          const retryAfterSec = Math.ceil(
            (VERIFICATION_RESEND_COOLDOWN_SEC * 1000 - (Date.now() - lastSent.getTime())) / 1000
          );
          res.status(429).json({
            ok: false,
            code: 'COOLDOWN',
            retryAfterSec,
            message: `Iltimos, qayta yuborishdan oldin ${retryAfterSec} soniya kuting.`,
          });
          return;
        }

        const code = generateSixDigitCode();
        await createPasswordResetCode(email, code);

        const brevoRes = await sendPasswordResetCodeViaBrevo({
          toEmail: email,
          code,
          firstName: profile.firstName,
        });

        if (!brevoRes.ok) {
          const isMissingKey = Boolean(brevoRes.missingKey);
          await writeAuthLog({
            userId: profile.id,
            email,
            eventType: 'password_reset_code_sent',
            status: 'failed',
            errorMessage: isMissingKey
              ? `${brevoRes.missingKey} topilmadi`
              : brevoRes.error || 'Brevo API xatoligi',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              provider: 'brevo',
              ...(isMissingKey ? { missingKey: brevoRes.missingKey } : {}),
            },
          });
          res.status(isMissingKey ? 503 : 502).json({
            ok: false,
            code: isMissingKey ? 'CONFIG_INCOMPLETE' : 'BREVO_ERROR',
            message: isMissingKey
              ? CONFIG_INCOMPLETE_MSG
              : 'Email yuborib bo‘lmadi. Keyinroq urinib ko‘ring',
          });
          return;
        }

        await writeAuthLog({
          userId: profile.id,
          email,
          eventType: 'password_reset_code_sent',
          status: 'success',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { provider: 'brevo' },
        });

        res.json({
          ok: true,
          cooldownSec: VERIFICATION_RESEND_COOLDOWN_SEC,
          expiresInSec: VERIFICATION_CODE_TTL_MINUTES * 60,
          message: 'Emailingizga 6 xonali kod yuborildi',
        });
      } catch (err) {
        await writeAuthLog({
          email,
          eventType: 'password_reset_failed',
          status: 'failed',
          errorMessage: err instanceof Error ? err.message : 'Server xatoligi',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { step: 'send_code' },
        });
        res.status(500).json({
          ok: false,
          message: 'Server band, keyinroq urinib ko‘ring',
        });
      }
    }
  );

  // --- 6c. Forgot Password Step 2: Verify 6-digit reset code & issue single-use resetToken ---
  app.post(
    '/api/auth/forgot-password/verify-code',
    strictAuthLimiter,
    async (req: Request, res: Response) => {
      const meta = getClientMeta(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const email = String(body.email || '').trim().toLowerCase();
      const code = String(body.code || '').trim();

      if (!EMAIL_RE.test(email) || !CODE_RE.test(code)) {
        res.status(400).json({
          ok: false,
          message: '6 xonali raqamli kodni to‘liq kiriting.',
        });
        return;
      }

      try {
        const profile = await lookupProfileByEmailViaAdminOrDb(email);
        const record = await getLatestPasswordResetCode(email);

        if (!record) {
          await writeAuthLog({
            userId: profile?.id ?? null,
            email,
            eventType: 'password_reset_code_failed',
            status: 'failed',
            errorMessage: 'Faol tiklash kodi topilmadi',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
          res.status(400).json({
            ok: false,
            code: 'CODE_EXPIRED',
            message: 'Kod muddati tugadi. Qayta yuborish',
          });
          return;
        }

        if (record.used) {
          const matchedUsed = safeCompareCodes(record.code, code);
          await writeAuthLog({
            userId: profile?.id ?? null,
            email,
            eventType: 'password_reset_code_failed',
            status: 'failed',
            errorMessage: matchedUsed
              ? 'Bu kod allaqachon ishlatilgan'
              : 'Noto‘g‘ri kod kiritildi',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
          res.status(400).json({
            ok: false,
            code: matchedUsed ? 'CODE_USED' : 'INVALID_CODE',
            message: matchedUsed
              ? 'Bu kod allaqachon ishlatilgan.'
              : 'Kod noto‘g‘ri. Qayta urinib ko‘ring',
          });
          return;
        }

        if (record.expiresAt.getTime() < Date.now()) {
          await markPasswordResetCodeUsed(record.id);
          await writeAuthLog({
            userId: profile?.id ?? null,
            email,
            eventType: 'password_reset_code_failed',
            status: 'failed',
            errorMessage: `Kod muddati tugagan (${VERIFICATION_CODE_TTL_MINUTES} daqiqa)`,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
          res.status(400).json({
            ok: false,
            code: 'CODE_EXPIRED',
            message: 'Kod muddati tugadi. Qayta yuborish',
          });
          return;
        }

        if (!safeCompareCodes(record.code, code)) {
          await writeAuthLog({
            userId: profile?.id ?? null,
            email,
            eventType: 'password_reset_code_failed',
            status: 'failed',
            errorMessage: 'Kod noto‘g‘ri kiritildi',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
          res.status(400).json({
            ok: false,
            code: 'INVALID_CODE',
            message: 'Kod noto‘g‘ri. Qayta urinib ko‘ring',
          });
          return;
        }

        if (!profile) {
          res.status(404).json({
            ok: false,
            code: 'EMAIL_NOT_FOUND',
            message: 'Bu email ro‘yxatdan o‘tmagan',
          });
          return;
        }

        await markPasswordResetCodeUsed(record.id);
        const resetToken = issueResetSession(email, profile.id);

        await writeAuthLog({
          userId: profile.id,
          email,
          eventType: 'password_reset_code_verified',
          status: 'success',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        res.json({
          ok: true,
          resetToken,
          message: 'Kod tasdiqlandi! Yangi parol kiriting.',
        });
      } catch (err) {
        await writeAuthLog({
          email,
          eventType: 'password_reset_code_failed',
          status: 'failed',
          errorMessage: err instanceof Error ? err.message : 'Server xatoligi',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(500).json({
          ok: false,
          message: 'Server band, keyinroq urinib ko‘ring',
        });
      }
    }
  );

  // --- 6d. Forgot Password Step 3: Set new password using single-use resetToken ---
  app.post(
    '/api/auth/forgot-password/reset',
    strictAuthLimiter,
    async (req: Request, res: Response) => {
      const meta = getClientMeta(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const email = String(body.email || '').trim().toLowerCase();
      const resetToken = String(body.resetToken || '').trim();
      const password = String(body.password || '');
      const confirmPassword = String(body.confirmPassword || '');

      if (!EMAIL_RE.test(email)) {
        res.status(400).json({ ok: false, message: 'Email formati noto‘g‘ri' });
        return;
      }
      const passwordError = getPasswordValidationError(password);
      if (passwordError) {
        res.status(400).json({
          ok: false,
          field: 'password',
          message: passwordError,
        });
        return;
      }
      if (!confirmPassword) {
        res.status(400).json({
          ok: false,
          field: 'confirmPassword',
          message: 'Parolni tasdiqlang',
        });
        return;
      }
      if (password !== confirmPassword) {
        res.status(400).json({
          ok: false,
          field: 'confirmPassword',
          message: 'Parollar mos kelmadi',
        });
        return;
      }

      const session = consumeResetSession(resetToken, email);
      if (!session) {
        await writeAuthLog({
          email,
          eventType: 'password_reset_failed',
          status: 'failed',
          errorMessage: 'Tiklash sessiyasi yaroqsiz yoki muddati tugagan',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { step: 'reset' },
        });
        res.status(400).json({
          ok: false,
          code: 'RESET_SESSION_EXPIRED',
          message: 'Tiklash sessiyasi muddati tugadi. Iltimos, boshidan kod yuboring.',
        });
        return;
      }

      const adminClient = await ensureSupabaseAdminClient();
      if (!adminClient) {
        await writeAuthLog({
          userId: session.userId,
          email,
          eventType: 'password_reset_failed',
          status: 'failed',
          errorMessage: SERVICE_ROLE_MISSING_MSG,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { step: 'reset', missingKey: 'SUPABASE_SERVICE_ROLE_KEY' },
        });
        res.status(503).json({
          ok: false,
          code: 'MISSING_SERVICE_ROLE_KEY',
          message: SERVICE_ROLE_MISSING_MSG,
        });
        return;
      }

      try {
        const { error } = await adminClient.auth.admin.updateUserById(session.userId, {
          password,
        });
        if (error) {
          const mapped = mapSupabaseAuthError(error.message);
          await writeAuthLog({
            userId: session.userId,
            email,
            eventType: 'password_reset_failed',
            status: 'failed',
            errorMessage: mapped.message,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { step: 'reset' },
          });
          res.status(mapped.status).json({
            ok: false,
            code: mapped.code,
            message: mapped.message,
          });
          return;
        }

        await writeAuthLog({
          userId: session.userId,
          email,
          eventType: 'password_reset_success',
          status: 'success',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        res.json({
          ok: true,
          message: 'Parolingiz muvaffaqiyatli yangilandi. Endi yangi parol bilan kiring.',
        });
      } catch (err) {
        await writeAuthLog({
          userId: session.userId,
          email,
          eventType: 'password_reset_failed',
          status: 'failed',
          errorMessage: err instanceof Error ? err.message : 'Server xatoligi',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { step: 'reset' },
        });
        res.status(500).json({
          ok: false,
          message: 'Parolni yangilab bo‘lmadi. Keyinroq urinib ko‘ring.',
        });
      }
    }
  );

  // --- 7. Complete profile (Google OAuth users must provide username & birthDate) ---
  app.post('/api/auth/complete-profile', requireAuth, async (req: AuthRequest, res: Response) => {
    const meta = getClientMeta(req);
    const user = req.user;
    if (!user) {
      res.status(401).json({ ok: false, message: 'Tizimga kiring.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const firstName = String(body.firstName || '').trim();
    const lastName = String(body.lastName || '').trim();
    const username = String(body.username || '').trim();
    const birthDate = String(body.birthDate || '').trim();

    if (firstName.length < 2 || firstName.length > 60) {
      res.status(400).json({ ok: false, field: 'firstName', message: 'Ism kamida 2 belgi bo‘lishi kerak' });
      return;
    }
    if (lastName.length < 2 || lastName.length > 60) {
      res.status(400).json({ ok: false, field: 'lastName', message: 'Familiya kamida 2 belgi bo‘lishi kerak' });
      return;
    }
    const usernameError = getUsernameValidationError(username);
    if (usernameError) {
      res.status(400).json({
        ok: false,
        field: 'username',
        message: usernameError,
      });
      return;
    }
    const birthDateError = getBirthDateValidationError(birthDate);
    if (birthDateError) {
      res.status(400).json({
        ok: false,
        field: 'birthDate',
        message: birthDateError,
      });
      return;
    }

    try {
      const resolvedId = await resolveProfileIdForCompleteProfile(user, {
        firstName,
        lastName,
        username,
        birthDate,
      });

      const taken = await isUsernameTaken(username, resolvedId);
      if (taken) {
        res.status(409).json({
          ok: false,
          field: 'username',
          message: 'Bu username allaqachon band',
        });
        return;
      }

      const saved = await upsertUserProfile({
        id: resolvedId,
        firstName,
        lastName,
        username,
        birthDate,
        email: user.email || '',
        avatarUrl: user.picture || '',
        emailVerified: true,
        provider: user.authProvider || 'google',
      });

      await writeAuthLog({
        userId: saved.id,
        email: user.email || null,
        eventType: 'google_oauth_success',
        status: 'success',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { username, profileCompleted: true, provider: user.authProvider || 'google' },
      });

      res.json({
        ok: true,
        profileCompleted: true,
        user: {
          id: saved.id,
          firstName: saved.firstName,
          lastName: saved.lastName,
          username: saved.username,
          birthDate: saved.birthDate,
          email: saved.email,
          photoUrl: saved.avatarUrl || user.picture || undefined,
          emailVerified: true,
          profileCompleted: true,
          isAdmin: isAdminEmail(saved.email),
          provider: user.authProvider || 'google',
        },
      });
    } catch (err) {
      await writeAuthLog({
        userId: user.uid,
        email: user.email || null,
        eventType: 'google_oauth_failed',
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Profilni saqlashda xatolik',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { username, provider: user.authProvider || 'google' },
      });
      if (isPgUniqueViolation(err)) {
        res.status(409).json({ ok: false, field: 'username', message: 'Bu username allaqachon band' });
        return;
      }
      if (isPgInvalidUuidError(err)) {
        res.status(503).json({
          ok: false,
          code: 'PROFILE_ID_MISMATCH',
          message:
            'Profilni saqlab bo‘lmadi: bazadagi user_profiles.id turi UUID. Admin panelda SUPABASE_SERVICE_ROLE_KEY ni sozlang yoki jadval ustunini text turiga o‘tkazing.',
        });
        return;
      }
      console.error('[complete-profile] Failed:', err instanceof Error ? err.message : err);
      res.status(500).json({
        ok: false,
        message: 'Profilni saqlashda xatolik yuz berdi. Keyinroq urinib ko‘ring.',
      });
    }
  });

  // --- 8. Safe client auth event logger (google_oauth_start, google_oauth_failed, logout) ---
  app.post('/api/auth/event', async (req: Request, res: Response) => {
    const meta = getClientMeta(req);
    const body = (req.body || {}) as Record<string, unknown>;
    const eventType = String(body.eventType || '') as AuthEventType;
    if (!CLIENT_ALLOWED_EVENTS.has(eventType)) {
      res.status(400).json({ ok: false, message: 'Noto‘g‘ri hodisa turi.' });
      return;
    }
    const status =
      eventType === 'google_oauth_failed'
        ? 'failed'
        : eventType === 'google_oauth_start'
        ? 'pending'
        : 'success';
    await writeAuthLog({
      email: typeof body.email === 'string' ? body.email.slice(0, 254) : null,
      eventType,
      status,
      errorMessage: typeof body.errorMessage === 'string' ? body.errorMessage.slice(0, 300) : null,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { provider: typeof body.provider === 'string' ? body.provider.slice(0, 32) : 'google' },
    });
    res.json({ ok: true });
  });

  // --- 9. Admin Auth Logs (paginated, filtered, admin/service_role ONLY) ---
  app.get('/api/admin/auth-logs', requireAdminOrToken, async (req: AuthRequest, res: Response) => {
    try {
      const result = await listAuthLogs({
        eventType: typeof req.query.eventType === 'string' ? req.query.eventType : '',
        status: typeof req.query.status === 'string' ? req.query.status : '',
        email: typeof req.query.email === 'string' ? req.query.email : '',
        search: typeof req.query.search === 'string' ? req.query.search : '',
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : '',
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : '',
        page: Number(req.query.page) || 1,
        pageSize: Number(req.query.pageSize) || 50,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Auth loglarni yuklab bo‘lmadi.',
      });
    }
  });

  // --- 10. Admin Auth Logs Export (CSV / JSON) ---
  app.get('/api/admin/auth-logs/export', requireAdminOrToken, async (req: AuthRequest, res: Response) => {
    try {
      const format = String(req.query.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
      const result = await listAuthLogs({
        eventType: typeof req.query.eventType === 'string' ? req.query.eventType : '',
        status: typeof req.query.status === 'string' ? req.query.status : '',
        email: typeof req.query.email === 'string' ? req.query.email : '',
        search: typeof req.query.search === 'string' ? req.query.search : '',
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : '',
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : '',
        page: 1,
        pageSize: 100,
      });

      const dateTag = new Date().toISOString().slice(0, 10);
      if (format === 'csv') {
        const headers = ['id', 'created_at', 'email', 'user_id', 'event_type', 'status', 'ip_address', 'error_message', 'user_agent'];
        const lines = [
          headers.join(','),
          ...result.logs.map((row) =>
            [
              csvSafeCell(row.id),
              csvSafeCell(row.createdAt),
              csvSafeCell(row.email),
              csvSafeCell(row.userId),
              csvSafeCell(row.eventType),
              csvSafeCell(row.status),
              csvSafeCell(row.ipAddress),
              csvSafeCell(row.errorMessage),
              csvSafeCell(row.userAgent),
            ].join(',')
          ),
        ];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="auth-logs-${dateTag}.csv"`);
        res.send(lines.join('\n'));
        return;
      }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="auth-logs-${dateTag}.json"`);
      res.send(JSON.stringify({ exportedAt: new Date().toISOString(), count: result.logs.length, logs: result.logs }, null, 2));
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Eksport qilishda xatolik.',
      });
    }
  });
}
