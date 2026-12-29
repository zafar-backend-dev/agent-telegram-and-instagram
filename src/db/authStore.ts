import { and, desc, eq, gte, ilike, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import { db, isDatabaseConfigured } from './index.ts';
import {
  authLogs,
  emailVerificationCodes,
  passwordResetCodes,
  userProfiles,
} from './schema.ts';
import { VERIFICATION_CODE_TTL_MINUTES } from '../server/brevo.ts';

export type AuthEventType =
  | 'login_attempt'
  | 'login_success'
  | 'login_failed'
  | 'signup_attempt'
  | 'signup_success'
  | 'signup_failed'
  | 'email_code_sent'
  | 'email_code_verified'
  | 'email_code_failed'
  | 'email_code_expired'
  | 'email_code_resent'
  | 'username_check'
  | 'username_available'
  | 'username_taken'
  | 'google_oauth_start'
  | 'google_oauth_success'
  | 'google_oauth_failed'
  | 'password_reset_request'
  | 'password_reset_code_sent'
  | 'password_reset_code_verified'
  | 'password_reset_code_failed'
  | 'password_reset_success'
  | 'password_reset_failed'
  | 'logout';

export type AuthLogStatus = 'success' | 'failed' | 'pending';

export interface UserProfileRecord {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  birthDate: string | null;
  email: string;
  avatarUrl: string;
  emailVerified: boolean;
  provider: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailVerificationCodeRecord {
  id: number;
  email: string;
  code: string;
  expiresAt: Date;
  used: boolean;
  createdAt: Date;
}

export interface AuthLogRecord {
  id: number;
  userId: string | null;
  email: string | null;
  eventType: AuthEventType;
  status: AuthLogStatus;
  errorMessage: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AuthLogsQueryFilter {
  eventType?: string;
  status?: string;
  email?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}

interface AuthMemoryState {
  profilesById: Map<string, UserProfileRecord>;
  codes: EmailVerificationCodeRecord[];
  nextCodeId: number;
  resetCodes: EmailVerificationCodeRecord[];
  nextResetCodeId: number;
  logs: AuthLogRecord[];
  nextLogId: number;
}

const AUTH_MEM_KEY = '__agentAuthMemoryStore__';

function getAuthMem(): AuthMemoryState {
  const g = globalThis as typeof globalThis & { [AUTH_MEM_KEY]?: AuthMemoryState };
  if (!g[AUTH_MEM_KEY]) {
    g[AUTH_MEM_KEY] = {
      profilesById: new Map(),
      codes: [],
      nextCodeId: 1,
      resetCodes: [],
      nextResetCodeId: 1,
      logs: [],
      nextLogId: 1,
    };
  }
  if (!Array.isArray(g[AUTH_MEM_KEY]!.resetCodes)) {
    g[AUTH_MEM_KEY]!.resetCodes = [];
    g[AUTH_MEM_KEY]!.nextResetCodeId = 1;
  }
  return g[AUTH_MEM_KEY]!;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function safeUuidOrNull(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

export function isPgInvalidUuidError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; cause?: { code?: string; message?: string }; message?: string };
  return (
    e.code === '22P02' ||
    e.cause?.code === '22P02' ||
    /invalid input syntax for type uuid/i.test(String(e.message || e.cause?.message || ''))
  );
}

function mapProfileRow(row: typeof userProfiles.$inferSelect): UserProfileRecord {
  return {
    id: row.id,
    firstName: row.firstName || '',
    lastName: row.lastName || '',
    username: row.username || '',
    birthDate: row.birthDate ? String(row.birthDate).slice(0, 10) : null,
    email: row.email || '',
    avatarUrl: row.avatarUrl || '',
    emailVerified: Boolean(row.emailVerified),
    provider: row.provider || 'email',
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt),
  };
}

function mapLogRow(row: typeof authLogs.$inferSelect): AuthLogRecord {
  return {
    id: Number(row.id),
    userId: row.userId ?? null,
    email: row.email ?? null,
    eventType: row.eventType as AuthEventType,
    status: row.status as AuthLogStatus,
    errorMessage: row.errorMessage ?? null,
    ipAddress: row.ipAddress ?? null,
    userAgent: row.userAgent ?? null,
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
  };
}

export async function isUsernameTaken(
  username: string,
  excludeUserId?: string
): Promise<boolean> {
  const normalized = username.trim().toLowerCase();
  if (!normalized) return false;

  if (!isDatabaseConfigured) {
    for (const profile of getAuthMem().profilesById.values()) {
      if (excludeUserId && profile.id === excludeUserId) continue;
      if (profile.username.toLowerCase() === normalized) return true;
    }
    return false;
  }

  const rows = await db
    .select({ id: userProfiles.id })
    .from(userProfiles)
    .where(sql`lower(${userProfiles.username}) = ${normalized}`)
    .limit(1);

  if (rows.length === 0) return false;
  if (excludeUserId && rows[0].id === excludeUserId) return false;
  return true;
}

export async function getUserProfileById(
  id: string,
  fallbackEmail?: string
): Promise<UserProfileRecord | null> {
  if (!id && !fallbackEmail) return null;
  if (!isDatabaseConfigured) {
    if (id) {
      const byId = getAuthMem().profilesById.get(id);
      if (byId) return byId;
    }
    if (fallbackEmail) {
      const normalized = fallbackEmail.trim().toLowerCase();
      for (const profile of getAuthMem().profilesById.values()) {
        if (profile.email.toLowerCase() === normalized) return profile;
      }
    }
    return null;
  }
  if (id) {
    try {
      const rows = await db
        .select()
        .from(userProfiles)
        .where(eq(userProfiles.id, id))
        .limit(1);
      if (rows[0]) return mapProfileRow(rows[0]);
    } catch (err) {
      if (!isPgInvalidUuidError(err)) throw err;
    }
  }
  if (fallbackEmail) {
    return getUserProfileByEmail(fallbackEmail);
  }
  return null;
}

export async function getUserProfileByEmail(email: string): Promise<UserProfileRecord | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  if (!isDatabaseConfigured) {
    for (const profile of getAuthMem().profilesById.values()) {
      if (profile.email.toLowerCase() === normalized) return profile;
    }
    return null;
  }
  const rows = await db
    .select()
    .from(userProfiles)
    .where(sql`lower(${userProfiles.email}) = ${normalized}`)
    .limit(1);
  return rows[0] ? mapProfileRow(rows[0]) : null;
}

export async function getUserProfileByUsername(username: string): Promise<UserProfileRecord | null> {
  const normalized = username.trim().toLowerCase();
  if (!normalized) return null;
  if (!isDatabaseConfigured) {
    for (const profile of getAuthMem().profilesById.values()) {
      if (profile.username.toLowerCase() === normalized) return profile;
    }
    return null;
  }
  const rows = await db
    .select()
    .from(userProfiles)
    .where(sql`lower(${userProfiles.username}) = ${normalized}`)
    .limit(1);
  return rows[0] ? mapProfileRow(rows[0]) : null;
}

export async function upsertUserProfile(input: {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  birthDate?: string | null;
  email: string;
  avatarUrl?: string;
  emailVerified?: boolean;
  provider?: string;
}): Promise<UserProfileRecord> {
  const now = new Date();
  const normalizedEmail = input.email.trim().toLowerCase();
  const cleanUsername = input.username.trim();
  const cleanBirthDate = input.birthDate ? input.birthDate.trim().slice(0, 10) : null;

  if (!isDatabaseConfigured) {
    const mem = getAuthMem();
    const existing = mem.profilesById.get(input.id);
    const next: UserProfileRecord = {
      id: input.id,
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      username: cleanUsername,
      birthDate: cleanBirthDate ?? existing?.birthDate ?? null,
      email: normalizedEmail,
      avatarUrl: input.avatarUrl ?? existing?.avatarUrl ?? '',
      emailVerified: input.emailVerified ?? existing?.emailVerified ?? false,
      provider: input.provider ?? existing?.provider ?? 'email',
      createdAt: existing?.createdAt ?? now.toISOString(),
      updatedAt: now.toISOString(),
    };
    mem.profilesById.set(input.id, next);
    return next;
  }

  const rows = await db
    .insert(userProfiles)
    .values({
      id: input.id,
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      username: cleanUsername,
      birthDate: cleanBirthDate,
      email: normalizedEmail,
      avatarUrl: input.avatarUrl ?? '',
      emailVerified: input.emailVerified ?? false,
      provider: input.provider ?? 'email',
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userProfiles.id,
      set: {
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        username: cleanUsername,
        birthDate: cleanBirthDate,
        email: normalizedEmail,
        avatarUrl: input.avatarUrl ?? '',
        emailVerified: input.emailVerified ?? false,
        provider: input.provider ?? 'email',
        updatedAt: now,
      },
    })
    .returning();

  return mapProfileRow(rows[0]);
}

export async function markProfileEmailVerified(email: string): Promise<UserProfileRecord | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  if (!isDatabaseConfigured) {
    for (const [id, profile] of getAuthMem().profilesById.entries()) {
      if (profile.email.toLowerCase() === normalized) {
        const updated = { ...profile, emailVerified: true, updatedAt: new Date().toISOString() };
        getAuthMem().profilesById.set(id, updated);
        return updated;
      }
    }
    return null;
  }

  const rows = await db
    .update(userProfiles)
    .set({ emailVerified: true, updatedAt: new Date() })
    .where(sql`lower(${userProfiles.email}) = ${normalized}`)
    .returning();

  return rows[0] ? mapProfileRow(rows[0]) : null;
}

export function isProfileComplete(profile: UserProfileRecord | null): boolean {
  if (!profile) return false;
  return Boolean(
    profile.firstName.trim().length >= 2 &&
      profile.lastName.trim().length >= 2 &&
      profile.username.trim().length >= 3 &&
      profile.birthDate
  );
}

// --- Email Verification Codes ---

export async function getLastCodeSentAt(email: string): Promise<Date | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  if (!isDatabaseConfigured) {
    const matching = getAuthMem()
      .codes.filter((c) => c.email.toLowerCase() === normalized)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return matching[0]?.createdAt ?? null;
  }

  const rows = await db
    .select({ createdAt: emailVerificationCodes.createdAt })
    .from(emailVerificationCodes)
    .where(sql`lower(${emailVerificationCodes.email}) = ${normalized}`)
    .orderBy(desc(emailVerificationCodes.createdAt))
    .limit(1);

  return rows[0]?.createdAt ?? null;
}

export async function createEmailVerificationCode(
  email: string,
  code: string
): Promise<EmailVerificationCodeRecord> {
  const normalized = email.trim().toLowerCase();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + VERIFICATION_CODE_TTL_MINUTES * 60 * 1000);

  if (!isDatabaseConfigured) {
    const mem = getAuthMem();
    // Invalidate older unused codes for this email
    for (const c of mem.codes) {
      if (c.email.toLowerCase() === normalized && !c.used) {
        c.used = true;
      }
    }
    const record: EmailVerificationCodeRecord = {
      id: mem.nextCodeId++,
      email: normalized,
      code,
      expiresAt,
      used: false,
      createdAt: now,
    };
    mem.codes.push(record);
    return record;
  }

  await db
    .update(emailVerificationCodes)
    .set({ used: true })
    .where(
      and(
        sql`lower(${emailVerificationCodes.email}) = ${normalized}`,
        eq(emailVerificationCodes.used, false)
      )
    );

  const rows = await db
    .insert(emailVerificationCodes)
    .values({
      email: normalized,
      code,
      expiresAt,
      used: false,
      createdAt: now,
    })
    .returning();

  const row = rows[0];
  return {
    id: row.id,
    email: row.email,
    code: row.code,
    expiresAt: row.expiresAt,
    used: row.used,
    createdAt: row.createdAt,
  };
}

export async function getLatestUnusedVerificationCode(
  email: string
): Promise<EmailVerificationCodeRecord | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  if (!isDatabaseConfigured) {
    const matching = getAuthMem()
      .codes.filter((c) => c.email.toLowerCase() === normalized && !c.used)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return matching[0] ?? null;
  }

  const rows = await db
    .select()
    .from(emailVerificationCodes)
    .where(
      and(
        sql`lower(${emailVerificationCodes.email}) = ${normalized}`,
        eq(emailVerificationCodes.used, false)
      )
    )
    .orderBy(desc(emailVerificationCodes.createdAt))
    .limit(1);

  if (!rows[0]) return null;
  return {
    id: rows[0].id,
    email: rows[0].email,
    code: rows[0].code,
    expiresAt: rows[0].expiresAt,
    used: rows[0].used,
    createdAt: rows[0].createdAt,
  };
}

export async function markVerificationCodeUsed(id: number): Promise<void> {
  if (!isDatabaseConfigured) {
    const found = getAuthMem().codes.find((c) => c.id === id);
    if (found) found.used = true;
    return;
  }

  await db
    .update(emailVerificationCodes)
    .set({ used: true })
    .where(eq(emailVerificationCodes.id, id));
}

// --- Password Reset Codes ---

export async function getLastResetCodeSentAt(email: string): Promise<Date | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  if (!isDatabaseConfigured) {
    const matching = getAuthMem()
      .resetCodes.filter((c) => c.email.toLowerCase() === normalized)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return matching[0]?.createdAt ?? null;
  }

  const rows = await db
    .select({ createdAt: passwordResetCodes.createdAt })
    .from(passwordResetCodes)
    .where(sql`lower(${passwordResetCodes.email}) = ${normalized}`)
    .orderBy(desc(passwordResetCodes.createdAt))
    .limit(1);

  return rows[0]?.createdAt ?? null;
}

export async function createPasswordResetCode(
  email: string,
  code: string
): Promise<EmailVerificationCodeRecord> {
  const normalized = email.trim().toLowerCase();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + VERIFICATION_CODE_TTL_MINUTES * 60 * 1000);

  if (!isDatabaseConfigured) {
    const mem = getAuthMem();
    for (const c of mem.resetCodes) {
      if (c.email.toLowerCase() === normalized && !c.used) {
        c.used = true;
      }
    }
    const record: EmailVerificationCodeRecord = {
      id: mem.nextResetCodeId++,
      email: normalized,
      code,
      expiresAt,
      used: false,
      createdAt: now,
    };
    mem.resetCodes.push(record);
    return record;
  }

  await db
    .update(passwordResetCodes)
    .set({ used: true })
    .where(
      and(
        sql`lower(${passwordResetCodes.email}) = ${normalized}`,
        eq(passwordResetCodes.used, false)
      )
    );

  const rows = await db
    .insert(passwordResetCodes)
    .values({
      email: normalized,
      code,
      expiresAt,
      used: false,
      createdAt: now,
    })
    .returning();

  const row = rows[0];
  return {
    id: Number(row.id),
    email: row.email,
    code: row.code,
    expiresAt: row.expiresAt,
    used: row.used,
    createdAt: row.createdAt,
  };
}

export async function getLatestPasswordResetCode(
  email: string
): Promise<EmailVerificationCodeRecord | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  if (!isDatabaseConfigured) {
    const matching = getAuthMem()
      .resetCodes.filter((c) => c.email.toLowerCase() === normalized)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return matching[0] ?? null;
  }

  const rows = await db
    .select()
    .from(passwordResetCodes)
    .where(sql`lower(${passwordResetCodes.email}) = ${normalized}`)
    .orderBy(desc(passwordResetCodes.createdAt), desc(passwordResetCodes.id))
    .limit(1);

  if (!rows[0]) return null;
  return {
    id: Number(rows[0].id),
    email: rows[0].email,
    code: rows[0].code,
    expiresAt: rows[0].expiresAt,
    used: rows[0].used,
    createdAt: rows[0].createdAt,
  };
}

export async function markPasswordResetCodeUsed(id: number): Promise<void> {
  if (!isDatabaseConfigured) {
    const found = getAuthMem().resetCodes.find((c) => c.id === id);
    if (found) found.used = true;
    return;
  }

  await db
    .update(passwordResetCodes)
    .set({ used: true })
    .where(eq(passwordResetCodes.id, id));
}

// --- Auth Audit Logs ---

function sanitizeMetadata(meta?: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!meta || typeof meta !== 'object') return null;
  const blocked = new Set(['password', 'confirmPassword', 'code', 'token', 'accessToken', 'apiKey', 'secret']);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (blocked.has(k) || /password|secret|token|apikey|code/i.test(k)) continue;
    out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : null;
}

export async function writeAuthLog(entry: {
  userId?: string | null;
  email?: string | null;
  eventType: AuthEventType;
  status: AuthLogStatus;
  errorMessage?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<void> {
  try {
    const cleanEmail = entry.email ? entry.email.trim().toLowerCase().slice(0, 255) : null;
    const cleanError = entry.errorMessage ? String(entry.errorMessage).slice(0, 500) : null;
    const cleanIp = entry.ipAddress ? String(entry.ipAddress).slice(0, 64) : null;
    const cleanUa = entry.userAgent ? String(entry.userAgent).slice(0, 512) : null;
    const cleanMeta = sanitizeMetadata(entry.metadata);
    const validUuid = safeUuidOrNull(entry.userId);

    if (!isDatabaseConfigured) {
      const mem = getAuthMem();
      mem.logs.unshift({
        id: mem.nextLogId++,
        userId: validUuid,
        email: cleanEmail,
        eventType: entry.eventType,
        status: entry.status,
        errorMessage: cleanError,
        ipAddress: cleanIp,
        userAgent: cleanUa,
        metadata: cleanMeta,
        createdAt: new Date().toISOString(),
      });
      // Keep memory bounded
      if (mem.logs.length > 5000) {
        mem.logs.length = 5000;
      }
      return;
    }

    await db.insert(authLogs).values({
      userId: validUuid,
      email: cleanEmail,
      eventType: entry.eventType,
      status: entry.status,
      errorMessage: cleanError,
      ipAddress: cleanIp,
      userAgent: cleanUa,
      metadata: cleanMeta,
      createdAt: new Date(),
    });
  } catch (err) {
    console.warn('[auth_logs] Failed to write log:', err instanceof Error ? err.message : err);
  }
}

export async function listAuthLogs(filter: AuthLogsQueryFilter): Promise<{
  logs: AuthLogRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const pageSize = Math.min(100, Math.max(1, Math.floor(filter.pageSize || 50)));
  const page = Math.max(1, Math.floor(filter.page || 1));
  const offset = (page - 1) * pageSize;

  const eventType = (filter.eventType || '').trim();
  const status = (filter.status || '').trim();
  const email = (filter.email || '').trim().toLowerCase();
  const search = (filter.search || '').trim().toLowerCase();
  const dateFrom = filter.dateFrom ? new Date(filter.dateFrom) : null;
  const dateTo = filter.dateTo ? new Date(filter.dateTo) : null;

  if (!isDatabaseConfigured) {
    let items = [...getAuthMem().logs];
    if (eventType && eventType !== 'all') {
      items = items.filter((l) => l.eventType === eventType);
    }
    if (status && status !== 'all') {
      items = items.filter((l) => l.status === status);
    }
    if (email) {
      items = items.filter((l) => (l.email || '').toLowerCase().includes(email));
    }
    if (search) {
      items = items.filter(
        (l) =>
          (l.email || '').toLowerCase().includes(search) ||
          (l.ipAddress || '').toLowerCase().includes(search) ||
          (l.errorMessage || '').toLowerCase().includes(search)
      );
    }
    if (dateFrom && !Number.isNaN(dateFrom.getTime())) {
      items = items.filter((l) => new Date(l.createdAt).getTime() >= dateFrom.getTime());
    }
    if (dateTo && !Number.isNaN(dateTo.getTime())) {
      const endMs = dateTo.getTime();
      items = items.filter((l) => new Date(l.createdAt).getTime() <= endMs);
    }
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    return {
      logs: items.slice(offset, offset + pageSize),
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  const conditions: SQL[] = [];
  if (eventType && eventType !== 'all') {
    conditions.push(eq(authLogs.eventType, eventType));
  }
  if (status && status !== 'all') {
    conditions.push(eq(authLogs.status, status));
  }
  if (email) {
    conditions.push(ilike(authLogs.email, `%${email}%`));
  }
  if (search) {
    const pattern = `%${search}%`;
    const searchCond = or(
      ilike(authLogs.email, pattern),
      ilike(authLogs.ipAddress, pattern)
    );
    if (searchCond) conditions.push(searchCond);
  }
  if (dateFrom && !Number.isNaN(dateFrom.getTime())) {
    conditions.push(gte(authLogs.createdAt, dateFrom));
  }
  if (dateTo && !Number.isNaN(dateTo.getTime())) {
    conditions.push(lte(authLogs.createdAt, dateTo));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countResult, rows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(authLogs)
      .where(whereClause),
    db
      .select()
      .from(authLogs)
      .where(whereClause)
      .orderBy(desc(authLogs.createdAt), desc(authLogs.id))
      .limit(pageSize)
      .offset(offset),
  ]);

  const total = Number(countResult[0]?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return {
    logs: rows.map(mapLogRow),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function cleanupOldAuthLogs(): Promise<number> {
  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const expiredCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);

  if (!isDatabaseConfigured) {
    const mem = getAuthMem();
    const before = mem.logs.length;
    mem.logs = mem.logs.filter((l) => new Date(l.createdAt).getTime() >= cutoff.getTime());
    mem.codes = mem.codes.filter((c) => c.expiresAt.getTime() >= expiredCutoff.getTime());
    mem.resetCodes = mem.resetCodes.filter((c) => c.expiresAt.getTime() >= expiredCutoff.getTime());
    return before - mem.logs.length;
  }

  const deletedLogs = await db
    .delete(authLogs)
    .where(lt(authLogs.createdAt, cutoff))
    .returning({ id: authLogs.id });

  await db
    .delete(emailVerificationCodes)
    .where(lt(emailVerificationCodes.expiresAt, expiredCutoff));

  await db
    .delete(passwordResetCodes)
    .where(lt(passwordResetCodes.expiresAt, expiredCutoff));

  return deletedLogs.length;
}
