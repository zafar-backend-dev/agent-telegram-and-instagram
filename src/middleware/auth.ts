import type { Request, Response, NextFunction } from 'express';
import { getServerConfig } from '../../const.js';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getSupabasePublicClient } from '../server/supabaseServer.ts';

export interface VerifiedAuthUser {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
  email_verified?: boolean;
  provider: 'supabase' | 'firebase';
  authProvider?: 'google' | 'email';
  isAdmin: boolean;
}

export interface AuthRequest extends Request {
  user?: VerifiedAuthUser;
}

const DEFAULT_ADMIN_EMAILS = ['osonmarket24@gmail.com'];

export function isAdminEmail(email: string | undefined | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  const configured = getServerConfig().admin?.emails ?? [];
  const allowlist = configured.length > 0 ? configured : DEFAULT_ADMIN_EMAILS;
  return allowlist.includes(normalized);
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      ok: false,
      errorType: 'Authorization failed',
      message: 'Tizimga kiring.',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      ok: false,
      errorType: 'Authorization failed',
      message: 'Avtorizatsiya tokeni bo‘sh.',
    });
    return;
  }

  // 1) Try verifying as a Supabase JWT
  const supabase = getSupabasePublicClient();
  if (supabase) {
    try {
      const { data, error } = await supabase.auth.getUser(token);
      if (!error && data?.user?.id) {
        const u = data.user;
        const meta = (u.user_metadata || {}) as Record<string, unknown>;
        const appMeta = (u.app_metadata || {}) as Record<string, unknown>;
        const fullName =
          typeof meta.full_name === 'string' && meta.full_name.trim()
            ? meta.full_name.trim()
            : [meta.first_name, meta.last_name].filter((x) => typeof x === 'string' && x.trim()).join(' ').trim();
        const providerRaw = String(appMeta.provider || meta.provider || 'email').toLowerCase();
        const authProvider: 'google' | 'email' = providerRaw.includes('google') ? 'google' : 'email';
        req.user = {
          uid: u.id,
          email: u.email || '',
          name: fullName || undefined,
          picture:
            typeof meta.avatar_url === 'string'
              ? meta.avatar_url
              : typeof meta.picture === 'string'
              ? meta.picture
              : undefined,
          email_verified: Boolean(u.email_confirmed_at),
          provider: 'supabase',
          authProvider,
          isAdmin: isAdminEmail(u.email),
        };
        next();
        return;
      }
    } catch {
      // Fall through to Firebase Admin verification
    }
  }

  // 2) Fallback: verify as a Firebase ID token (for existing Firebase Google sessions)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email : '',
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
      picture: typeof decoded.picture === 'string' ? decoded.picture : undefined,
      email_verified: Boolean(decoded.email_verified),
      provider: 'firebase',
      authProvider: 'google',
      isAdmin: isAdminEmail(typeof decoded.email === 'string' ? decoded.email : ''),
    };
    next();
  } catch {
    res.status(401).json({
      ok: false,
      errorType: 'Authorization failed',
      message: 'Sessiya yaroqsiz yoki muddati tugagan. Qayta kiring.',
    });
  }
};
