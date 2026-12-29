import React, { useState } from 'react';
import { AlertCircle, Check, Copy } from 'lucide-react';
import { copyToClipboard } from '../../services/api';

export interface GoogleAuthErrorInfo {
  message: string;
  code?: string;
  unauthorizedHost?: string;
  unauthorizedOrigin?: string;
}

export function parseGoogleAuthError(
  err: unknown,
  fallbackText = 'Google orqali kirib bo‘lmadi. Keyinroq qayta urinib ko‘ring.'
): GoogleAuthErrorInfo {
  const errObj = (err && typeof err === 'object' ? err : {}) as {
    code?: string;
    message?: string;
  };
  const code = typeof errObj.code === 'string' ? errObj.code : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      unauthorizedHost: host,
      unauthorizedOrigin: origin,
      message:
        'Bu domen Firebase Authentication ruxsat etilgan domenlar ro‘yxatida (Authorized domains) yo‘q. Quyidagi domenni Firebase Console → Authentication → Settings → Authorized domains bo‘limiga qo‘shing.',
    };
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return { code, message: 'Kirish oynasi yopildi. Qayta urinib ko‘ring.' };
  }
  if (code === 'auth/popup-blocked') {
    return { code, message: 'Brauzer popup oynasini blokladi. Ruxsat berib qayta urining.' };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      code,
      message: 'Firebase Console’da Google kirish usuli (Sign-in method) yoqilmagan.',
    };
  }
  if (code === 'auth/invalid-api-key' || code === 'auth/configuration-not-found') {
    return { code, message: `Firebase sozlamasi noto‘g‘ri (${code}).` };
  }
  if (code === 'auth/network-request-failed') {
    return { code, message: 'Internet aloqasini tekshiring' };
  }
  if (code) {
    return {
      code,
      message: `Google orqali kirib bo‘lmadi (${code}).`,
    };
  }
  if (typeof errObj.message === 'string' && errObj.message.trim()) {
    return { message: errObj.message.trim() };
  }
  return { message: fallbackText };
}

export function GoogleAuthErrorBanner({ error }: { error: GoogleAuthErrorInfo }) {
  const [copiedKey, setCopiedKey] = useState<'host' | 'origin' | null>(null);

  const handleCopy = async (value: string, key: 'host' | 'origin') => {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  return (
    <div className="mb-4 space-y-2.5 rounded-2xl border border-rose-400/35 bg-rose-500/12 px-4 py-3 text-xs leading-relaxed text-rose-200">
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
        <div className="min-w-0 space-y-1">
          <p>{error.message}</p>
          {error.code ? (
            <p className="font-mono text-[11px] text-rose-300/90">Xatolik kodi: {error.code}</p>
          ) : null}
        </div>
      </div>

      {error.unauthorizedHost ? (
        <div className="space-y-2 pt-1">
          <div className="space-y-1">
            <p className="text-[10px] font-semibold tracking-wide text-rose-200/80 uppercase">
              Firebase Authorized domains uchun domen:
            </p>
            <div className="flex items-center gap-2 rounded-xl bg-slate-950/70 px-2.5 py-2 ring-1 ring-rose-300/25">
              <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-cyan-200">
                {error.unauthorizedHost}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy(error.unauthorizedHost!, 'host')}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-500/25 px-2 py-1 text-[11px] font-medium text-rose-100 transition hover:bg-rose-500/35"
              >
                {copiedKey === 'host' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-300" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedKey === 'host' ? 'Nusxalandi' : 'Nusxalash'}</span>
              </button>
            </div>
          </div>

          {error.unauthorizedOrigin ? (
            <div className="space-y-1">
              <p className="text-[10px] font-semibold tracking-wide text-rose-200/80 uppercase">
                To‘liq URL (OAuth Redirect / Origin):
              </p>
              <div className="flex items-center gap-2 rounded-xl bg-slate-950/70 px-2.5 py-2 ring-1 ring-rose-300/25">
                <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-cyan-200">
                  {error.unauthorizedOrigin}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy(error.unauthorizedOrigin!, 'origin')}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-500/25 px-2 py-1 text-[11px] font-medium text-rose-100 transition hover:bg-rose-500/35"
                >
                  {copiedKey === 'origin' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedKey === 'origin' ? 'Nusxalandi' : 'Nusxalash'}</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
