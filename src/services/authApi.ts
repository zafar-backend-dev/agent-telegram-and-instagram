import { resolveApiUrl } from './api';
import { getSessionAccessToken } from '../lib/sessionToken';
import { auth } from '../lib/firebase';
import type { AuthLogsPage, AuthUser } from '../types';

async function authPublicFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const url = resolveApiUrl(path);
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'AgentDashboard');
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(url, { ...init, cache: 'no-store', headers });
}

async function authProtectedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const url = resolveApiUrl(path);
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'AgentDashboard');
  const sessionToken = getSessionAccessToken();
  if (sessionToken) {
    headers.set('Authorization', `Bearer ${sessionToken}`);
  } else {
    await auth.authStateReady();
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(url, { ...init, cache: 'no-store', headers });
}

async function safeParseJson<T>(res: Response): Promise<T & { ok?: boolean; message?: string; code?: string; field?: string; retryAfterSec?: number }> {
  try {
    return (await res.json()) as T & { ok?: boolean; message?: string; code?: string; field?: string; retryAfterSec?: number };
  } catch {
    return { ok: false, message: 'Server javobini o‘qib bo‘lmadi.' } as T & { ok?: boolean; message?: string };
  }
}

export async function checkUsernameAvailability(
  username: string,
  excludeUserId?: string
): Promise<{ ok: boolean; available: boolean; message: string }> {
  try {
    const qs = new URLSearchParams({ username });
    if (excludeUserId) qs.set('excludeUserId', excludeUserId);
    const res = await authPublicFetch(`/api/auth/check-username?${qs.toString()}`);
    const data = await safeParseJson<{ available?: boolean }>(res);
    return {
      ok: Boolean(data.ok),
      available: Boolean(data.available),
      message: data.message || (data.available ? 'Bu username mavjud' : 'Bu username allaqachon band'),
    };
  } catch {
    return { ok: false, available: false, message: 'Internet aloqasini tekshiring' };
  }
}

export async function signupWithEmail(payload: {
  firstName: string;
  lastName: string;
  birthDate: string;
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
}): Promise<{
  ok: boolean;
  step?: 'verify_email';
  email?: string;
  cooldownSec?: number;
  retryAfterSec?: number;
  code?: string;
  field?: string;
  message: string;
}> {
  try {
    const res = await authPublicFetch('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await safeParseJson<{
      step?: 'verify_email';
      email?: string;
      cooldownSec?: number;
    }>(res);
    return {
      ok: Boolean(res.ok && data.ok),
      step: data.step,
      email: data.email,
      cooldownSec: data.cooldownSec,
      retryAfterSec: data.retryAfterSec,
      code: data.code,
      field: data.field,
      message: data.message || (res.ok ? 'Emailingizga tasdiqlash kodi yuborildi' : 'Ro‘yxatdan o‘tib bo‘lmadi'),
    };
  } catch {
    return { ok: false, message: 'Internet aloqasini tekshiring' };
  }
}

export async function verifyEmailCode(payload: {
  email: string;
  code: string;
  password?: string;
}): Promise<{
  ok: boolean;
  verified?: boolean;
  accessToken?: string | null;
  expiresAt?: number | null;
  user?: AuthUser | null;
  profileCompleted?: boolean;
  code?: string;
  message: string;
}> {
  try {
    const res = await authPublicFetch('/api/auth/verify-code', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await safeParseJson<{
      verified?: boolean;
      accessToken?: string | null;
      expiresAt?: number | null;
      user?: AuthUser | null;
      profileCompleted?: boolean;
    }>(res);
    return {
      ok: Boolean(res.ok && data.ok),
      verified: data.verified,
      accessToken: data.accessToken,
      expiresAt: data.expiresAt,
      user: data.user,
      profileCompleted: data.profileCompleted,
      code: data.code,
      message: data.message || (res.ok ? 'Email tasdiqlandi!' : 'Kod noto‘g‘ri. Qayta urinib ko‘ring.'),
    };
  } catch {
    return { ok: false, message: 'Internet aloqasini tekshiring' };
  }
}

export async function resendVerificationCode(email: string): Promise<{
  ok: boolean;
  cooldownSec?: number;
  retryAfterSec?: number;
  code?: string;
  message: string;
}> {
  try {
    const res = await authPublicFetch('/api/auth/resend-code', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    const data = await safeParseJson<{ cooldownSec?: number }>(res);
    return {
      ok: Boolean(res.ok && data.ok),
      cooldownSec: data.cooldownSec,
      retryAfterSec: data.retryAfterSec,
      code: data.code,
      message: data.message || (res.ok ? 'Kod qayta yuborildi' : 'Email yuborib bo‘lmadi. Keyinroq urinib ko‘ring'),
    };
  } catch {
    return { ok: false, message: 'Internet aloqasini tekshiring' };
  }
}

export async function loginWithEmailPassword(payload: {
  identifier?: string;
  email?: string;
  password: string;
}): Promise<{
  ok: boolean;
  accessToken?: string;
  expiresAt?: number | null;
  user?: AuthUser;
  profileCompleted?: boolean;
  code?: string;
  field?: string;
  email?: string;
  message?: string;
}> {
  try {
    const res = await authPublicFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        identifier: payload.identifier ?? payload.email ?? '',
        email: payload.email,
        password: payload.password,
      }),
    });
    const data = await safeParseJson<{
      accessToken?: string;
      expiresAt?: number | null;
      user?: AuthUser;
      profileCompleted?: boolean;
      email?: string;
    }>(res);
    return {
      ok: Boolean(res.ok && data.ok),
      accessToken: data.accessToken,
      expiresAt: data.expiresAt,
      user: data.user,
      profileCompleted: data.profileCompleted,
      code: data.code,
      field: data.field,
      email: data.email,
      message: data.message,
    };
  } catch {
    return { ok: false, message: 'Internet aloqasini tekshiring' };
  }
}

export async function requestPasswordReset(email: string): Promise<{
  ok: boolean;
  message: string;
}> {
  try {
    const res = await authPublicFetch('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    const data = await safeParseJson<Record<string, never>>(res);
    return {
      ok: Boolean(res.ok && data.ok),
      message:
        data.message ||
        (res.ok
          ? 'Agar bu email ro‘yxatdan o‘tgan bo‘lsa, parolni tiklash havolasi yuborildi.'
          : 'So‘rovni bajarib bo‘lmadi.'),
    };
  } catch {
    return { ok: false, message: 'Internet aloqasini tekshiring' };
  }
}

export async function sendPasswordResetCode(email: string): Promise<{
  ok: boolean;
  cooldownSec?: number;
  retryAfterSec?: number;
  code?: string;
  message: string;
}> {
  try {
    const res = await authPublicFetch('/api/auth/forgot-password/send-code', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    const data = await safeParseJson<{ cooldownSec?: number }>(res);
    return {
      ok: Boolean(res.ok && data.ok),
      cooldownSec: data.cooldownSec,
      retryAfterSec: data.retryAfterSec,
      code: data.code,
      message:
        data.message ||
        (res.ok ? 'Emailingizga 6 xonali kod yuborildi' : 'Email yuborib bo‘lmadi. Keyinroq urinib ko‘ring'),
    };
  } catch {
    return { ok: false, message: 'Internet aloqasini tekshiring' };
  }
}

export async function verifyPasswordResetCode(payload: {
  email: string;
  code: string;
}): Promise<{
  ok: boolean;
  resetToken?: string;
  code?: string;
  message: string;
}> {
  try {
    const res = await authPublicFetch('/api/auth/forgot-password/verify-code', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await safeParseJson<{ resetToken?: string }>(res);
    return {
      ok: Boolean(res.ok && data.ok),
      resetToken: data.resetToken,
      code: data.code,
      message:
        data.message ||
        (res.ok ? 'Kod tasdiqlandi!' : 'Kod noto‘g‘ri. Qayta urinib ko‘ring.'),
    };
  } catch {
    return { ok: false, message: 'Internet aloqasini tekshiring' };
  }
}

export async function submitNewPassword(payload: {
  email: string;
  resetToken: string;
  password: string;
  confirmPassword: string;
}): Promise<{
  ok: boolean;
  field?: string;
  code?: string;
  message: string;
}> {
  try {
    const res = await authPublicFetch('/api/auth/forgot-password/reset', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await safeParseJson<Record<string, never>>(res);
    return {
      ok: Boolean(res.ok && data.ok),
      field: data.field,
      code: data.code,
      message:
        data.message ||
        (res.ok
          ? 'Parolingiz muvaffaqiyatli yangilandi. Endi yangi parol bilan kiring.'
          : 'Parolni yangilab bo‘lmadi.'),
    };
  } catch {
    return { ok: false, message: 'Internet aloqasini tekshiring' };
  }
}

export async function completeUserProfile(payload: {
  firstName: string;
  lastName: string;
  username: string;
  birthDate: string;
}): Promise<{
  ok: boolean;
  user?: AuthUser;
  profileCompleted?: boolean;
  field?: string;
  message?: string;
}> {
  try {
    const res = await authProtectedFetch('/api/auth/complete-profile', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await safeParseJson<{ user?: AuthUser; profileCompleted?: boolean }>(res);
    return {
      ok: Boolean(res.ok && data.ok),
      user: data.user,
      profileCompleted: data.profileCompleted,
      field: data.field,
      message: data.message,
    };
  } catch {
    return { ok: false, message: 'Internet aloqasini tekshiring' };
  }
}

export async function logAuthClientEvent(payload: {
  eventType: 'google_oauth_start' | 'google_oauth_failed' | 'logout';
  email?: string;
  errorMessage?: string;
  provider?: string;
}): Promise<void> {
  try {
    await authPublicFetch('/api/auth/event', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch {
    // non-fatal telemetry
  }
}

export async function fetchAdminAuthLogs(params: {
  eventType?: string;
  status?: string;
  email?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ ok: boolean; data?: AuthLogsPage; message?: string }> {
  try {
    const qs = new URLSearchParams();
    if (params.eventType && params.eventType !== 'all') qs.set('eventType', params.eventType);
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    if (params.email) qs.set('email', params.email);
    if (params.search) qs.set('search', params.search);
    if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params.dateTo) qs.set('dateTo', params.dateTo);
    qs.set('page', String(params.page || 1));
    qs.set('pageSize', String(params.pageSize || 50));

    const res = await authProtectedFetch(`/api/admin/auth-logs?${qs.toString()}`);
    const data = await safeParseJson<AuthLogsPage>(res);
    if (!res.ok || !data.ok) {
      return { ok: false, message: data.message || 'Auth loglarni yuklab bo‘lmadi.' };
    }
    return {
      ok: true,
      data: {
        logs: data.logs || [],
        total: data.total || 0,
        page: data.page || 1,
        pageSize: data.pageSize || 50,
        totalPages: data.totalPages || 1,
      },
    };
  } catch {
    return { ok: false, message: 'Internet aloqasini tekshiring' };
  }
}

export async function downloadAdminAuthLogsExport(
  format: 'csv' | 'json',
  params: {
    eventType?: string;
    status?: string;
    email?: string;
    search?: string;
    dateFrom?: string;
    dateTo?: string;
  }
): Promise<{ ok: boolean; message?: string }> {
  try {
    const qs = new URLSearchParams({ format });
    if (params.eventType && params.eventType !== 'all') qs.set('eventType', params.eventType);
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    if (params.email) qs.set('email', params.email);
    if (params.search) qs.set('search', params.search);
    if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params.dateTo) qs.set('dateTo', params.dateTo);

    const res = await authProtectedFetch(`/api/admin/auth-logs/export?${qs.toString()}`);
    if (!res.ok) {
      const data = await safeParseJson<Record<string, never>>(res);
      return { ok: false, message: data.message || 'Eksport qilishda xatolik.' };
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auth-logs-${new Date().toISOString().slice(0, 10)}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    return { ok: true };
  } catch {
    return { ok: false, message: 'Internet aloqasini tekshiring' };
  }
}
