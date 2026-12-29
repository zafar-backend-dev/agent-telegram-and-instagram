import React, { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { AlertCircle, Check, Copy, Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AgentLogo } from '../components/ui/Controls';
import { copyToClipboard } from '../services/api';

interface LoginNavState {
  from?: string;
}

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export function LoginView() {
  const location = useLocation();
  const { authenticated, loading, signInWithGoogle } = useAuth();
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [unauthorizedHost, setUnauthorizedHost] = useState<string | null>(null);
  const [copiedHost, setCopiedHost] = useState(false);

  const navState = (location.state as LoginNavState | null) ?? null;
  const returnTo = navState?.from || '/';

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-cyan-300" />
      </div>
    );
  }

  if (authenticated) {
    return <Navigate to={returnTo} replace />;
  }

  const handleCopyHost = async () => {
    if (!unauthorizedHost) return;
    const ok = await copyToClipboard(unauthorizedHost);
    if (ok) {
      setCopiedHost(true);
      setTimeout(() => setCopiedHost(false), 1800);
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setUnauthorizedHost(null);
    setCopiedHost(false);
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Kirish oynasi yopildi. Qayta urinib ko‘ring.');
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg('Brauzer popup oynasini blokladi. Ruxsat berib qayta urining.');
      } else if (code === 'auth/unauthorized-domain') {
        setUnauthorizedHost(host);
        setErrorMsg(
          'Bu domen Firebase Authentication ruxsat etilgan domenlar ro‘yxatida (Authorized domains) yo‘q. Quyidagi domenni Firebase Console → Authentication → Settings → Authorized domains bo‘limiga qo‘shing.'
        );
      } else if (code === 'auth/operation-not-allowed') {
        setErrorMsg('Firebase Console’da Google kirish usuli (Sign-in method) yoqilmagan.');
      } else if (code === 'auth/invalid-api-key' || code === 'auth/configuration-not-found') {
        setErrorMsg(`Firebase sozlamasi noto‘g‘ri (${code}).`);
      } else if (code === 'auth/network-request-failed') {
        setErrorMsg('Tarmoq xatoligi. Internet aloqasini tekshirib qayta urining.');
      } else if (code) {
        setErrorMsg(`Google orqali kirib bo‘lmadi (${code}).`);
      } else {
        setErrorMsg('Google orqali kirib bo‘lmadi. Keyinroq qayta urinib ko‘ring.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center px-4 py-10">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute top-[-10%] left-[15%] h-80 w-80 rounded-full bg-cyan-500/12 blur-[110px]" />
        <div className="absolute right-[12%] bottom-[-8%] h-80 w-80 rounded-full bg-purple-500/12 blur-[110px]" />
      </div>

      <div className="view-enter glass-panel relative w-full max-w-[440px] rounded-2xl p-7 shadow-2xl sm:p-9">
        <div className="mb-7 flex flex-col items-center text-center">
          <AgentLogo alt="Agent" className="mb-4 h-14 w-14 rounded-2xl" />
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-50">
            Agent
          </h1>
          <p className="mt-2 max-w-xs text-sm leading-relaxed text-slate-400">
            Barcha AI sozlamalari, guruh qoidalari, reaksiyalar va suhbat xotirasini bir joyda boshqaring.
          </p>
        </div>

        {errorMsg ? (
          <div className="mb-5 space-y-2.5 rounded-xl bg-rose-500/12 px-3.5 py-3 text-xs leading-relaxed text-rose-200 ring-1 ring-rose-400/25">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <span>{errorMsg}</span>
            </div>
            {unauthorizedHost ? (
              <div className="flex items-center gap-2 rounded-lg bg-slate-950/60 px-2.5 py-2 ring-1 ring-rose-300/20">
                <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-rose-100">
                  {unauthorizedHost}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyHost()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md bg-rose-500/20 px-2 py-1 text-[11px] font-medium text-rose-100 transition hover:bg-rose-500/30"
                >
                  {copiedHost ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedHost ? 'Nusxalandi' : 'Nusxalash'}</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleGoogleLogin()}
          className="flex w-full items-center justify-center gap-3 rounded-xl bg-white px-5 py-3.5 text-sm font-semibold text-slate-900 shadow-lg transition-all hover:bg-slate-100 active:scale-[0.99] disabled:opacity-65"
        >
          {busy ? (
            <Loader2 className="h-5 w-5 animate-spin text-slate-700" />
          ) : (
            <GoogleIcon className="h-5 w-5" />
          )}
          <span>Google orqali kirish</span>
        </button>

        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-cyan-400/80" />
          <span>Har bir foydalanuvchi sozlamalari alohida himoyalangan</span>
        </div>
      </div>
    </div>
  );
}
