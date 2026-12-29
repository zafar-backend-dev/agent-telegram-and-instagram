import React, { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  loginWithEmailPassword,
  resendVerificationCode,
  verifyEmailCode,
} from '../services/authApi';
import { AuthLayout, GoogleIcon, SuccessCheckAnimation } from '../components/auth/AuthLayout';
import { FloatingInput } from '../components/auth/FloatingInput';
import { VerificationCodeInput } from '../components/auth/VerificationCodeInput';
import {
  CodeCountdownTimer,
  VERIFICATION_CODE_TOTAL_SEC,
} from '../components/auth/CodeCountdownTimer';
import {
  GoogleAuthErrorBanner,
  parseGoogleAuthError,
  type GoogleAuthErrorInfo,
} from '../components/auth/GoogleAuthErrorBanner';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface LoginNavState {
  from?: string;
  successMessage?: string;
}

type Mode = 'login' | 'verify_email';

export function LoginView() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    authenticated,
    loading,
    profileCompleted,
    signInWithGoogle,
    setAuthenticatedSession,
  } = useAuth();

  const [mode, setMode] = useState<Mode>('login');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ identifier?: string; password?: string }>({});
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<GoogleAuthErrorInfo | null>(null);
  const navState = (location.state as LoginNavState | null) ?? null;
  const [infoMsg, setInfoMsg] = useState<string | null>(navState?.successMessage ?? null);
  const [needsVerificationEmail, setNeedsVerificationEmail] = useState<string | null>(null);

  // Verify email code state (when user tries logging in with unverified account)
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeExpired, setCodeExpired] = useState(false);
  const [codeRemainingSec, setCodeRemainingSec] = useState(VERIFICATION_CODE_TOTAL_SEC);
  const [cooldown, setCooldown] = useState(0);
  const [verifiedSuccess, setVerifiedSuccess] = useState(false);

  const returnTo =
    navState?.from && navState.from !== '/login' && navState.from !== '/signup' && navState.from !== '/forgot-password'
      ? navState.from
      : '/agent-chat';

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  useEffect(() => {
    if (mode !== 'verify_email' || verifiedSuccess || codeRemainingSec <= 0) return;
    const t = window.setInterval(() => {
      setCodeRemainingSec((prev) => {
        if (prev <= 1) {
          setCodeExpired(true);
          setCodeError('Kod muddati tugadi. Qayta yuborish');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [mode, verifiedSuccess, codeRemainingSec]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-cyan-300" />
      </div>
    );
  }

  if (authenticated) {
    if (!profileCompleted) {
      return <Navigate to="/complete-profile" replace />;
    }
    return <Navigate to={returnTo} replace />;
  }

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setGoogleError(null);
    setInfoMsg(null);
    setGoogleBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setGoogleError(
        parseGoogleAuthError(err, 'Google orqali kirib bo‘lmadi. Keyinroq qayta urinib ko‘ring.')
      );
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setGoogleError(null);
    setInfoMsg(null);
    setFieldErrors({});
    setNeedsVerificationEmail(null);

    const cleanIdentifier = identifier.trim();
    const nextFieldErrors: { identifier?: string; password?: string } = {};
    if (!cleanIdentifier) {
      nextFieldErrors.identifier = 'Email yoki username kiriting';
    } else if (cleanIdentifier.includes('@') && !EMAIL_RE.test(cleanIdentifier.toLowerCase())) {
      nextFieldErrors.identifier = 'Email formati noto‘g‘ri';
    }
    if (!password) {
      nextFieldErrors.password = 'Parol kiriting';
    } else if (password.length < 8) {
      nextFieldErrors.password = 'Parol kamida 8 belgi bo‘lishi kerak';
    }
    if (nextFieldErrors.identifier || nextFieldErrors.password) {
      setFieldErrors(nextFieldErrors);
      return;
    }

    setBusy(true);
    const res = await loginWithEmailPassword({ identifier: cleanIdentifier, password });
    setBusy(false);

    if (!res.ok) {
      if (res.code === 'EMAIL_NOT_VERIFIED') {
        const target = res.email || (cleanIdentifier.includes('@') ? cleanIdentifier.toLowerCase() : '');
        setNeedsVerificationEmail(target);
        setEmail(target);
        setErrorMsg('Email tasdiqlanmagan. Tasdiqlash kodini qayta yuboring');
        return;
      }
      if (res.code === 'INVALID_CREDENTIALS' || res.code === 'USERNAME_NOT_FOUND') {
        setErrorMsg('Email/username yoki parol noto‘g‘ri');
        return;
      }
      if (res.code === 'RATE_LIMITED') {
        setErrorMsg('Server band, keyinroq urinib ko‘ring');
        return;
      }
      if (res.code === 'NETWORK_ERROR') {
        setErrorMsg('Internet aloqasini tekshiring');
        return;
      }
      if (res.field === 'identifier') {
        setFieldErrors({ identifier: res.message || 'Email yoki username kiriting' });
      } else if (res.field === 'password') {
        setFieldErrors({ password: res.message || 'Parol noto‘g‘ri' });
      }
      setErrorMsg(res.message || 'Email/username yoki parol noto‘g‘ri');
      return;
    }

    if (res.accessToken && res.user) {
      setAuthenticatedSession({
        accessToken: res.accessToken,
        expiresAt: res.expiresAt,
        user: res.user,
        profileCompleted: res.profileCompleted,
      });
      navigate(res.profileCompleted === false ? '/complete-profile' : returnTo, {
        replace: true,
      });
    }
  };

  const handleStartVerifyFromLogin = async () => {
    const target = needsVerificationEmail || email.trim().toLowerCase();
    if (!target) return;
    setBusy(true);
    setErrorMsg(null);
    setCodeError(null);
    setCodeExpired(false);
    const res = await resendVerificationCode(target);
    setBusy(false);
    if (!res.ok && res.code !== 'COOLDOWN') {
      setErrorMsg(res.message || 'Email yuborib bo‘lmadi. Keyinroq urinib ko‘ring');
      return;
    }
    setCode('');
    setCodeRemainingSec(VERIFICATION_CODE_TOTAL_SEC);
    setCooldown(res.cooldownSec || res.retryAfterSec || 60);
    setInfoMsg('Emailingizga tasdiqlash kodi yuborildi');
    setMode('verify_email');
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (codeExpired || codeRemainingSec <= 0) {
      setCodeError('Kod muddati tugadi. Qayta yuborish');
      return;
    }
    const target = needsVerificationEmail || email.trim().toLowerCase();
    if (code.length !== 6) {
      setCodeError('6 xonali kodni to‘liq kiriting.');
      return;
    }
    setBusy(true);
    setCodeError(null);
    setCodeExpired(false);
    const res = await verifyEmailCode({ email: target, code, password });
    setBusy(false);

    if (!res.ok) {
      if (res.code === 'CODE_EXPIRED') {
        setCodeExpired(true);
        setCodeRemainingSec(0);
        setCodeError('Kod muddati tugadi. Qayta yuborish');
      } else {
        setCodeError(res.message || 'Kod noto‘g‘ri. Qayta urinib ko‘ring.');
      }
      return;
    }

    setVerifiedSuccess(true);
    if (res.accessToken && res.user) {
      window.setTimeout(() => {
        setAuthenticatedSession({
          accessToken: res.accessToken!,
          expiresAt: res.expiresAt,
          user: res.user!,
          profileCompleted: res.profileCompleted,
        });
        navigate('/agent-chat', { replace: true });
      }, 900);
    } else {
      window.setTimeout(() => {
        setMode('login');
        setVerifiedSuccess(false);
        setNeedsVerificationEmail(null);
        setInfoMsg('Email tasdiqlandi! Endi tizimga kiring.');
      }, 900);
    }
  };

  if (verifiedSuccess) {
    return (
      <AuthLayout title="Tasdiqlandi!" subtitle="Hisobingiz faollashtirildi" showTabs={false}>
        <SuccessCheckAnimation label="Email muvaffaqiyatli tasdiqlandi" />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={mode === 'verify_email' ? 'Email tasdiqlash' : 'Xush kelibsiz'}
      subtitle={
        mode === 'verify_email'
          ? `${needsVerificationEmail || email} manziliga yuborilgan kodni kiriting`
          : 'Virtual AI ofisingizga kirish uchun tizimga ulaning'
      }
      showTabs={mode === 'login'}
    >
      {googleError ? <GoogleAuthErrorBanner error={googleError} /> : null}

      {errorMsg ? (
        <div className="mb-4 flex flex-col gap-2 rounded-2xl border border-rose-400/35 bg-rose-500/12 px-4 py-3 text-xs leading-relaxed text-rose-200">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>{errorMsg}</span>
          </div>
          {needsVerificationEmail && mode === 'login' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStartVerifyFromLogin()}
              className="self-start rounded-xl bg-rose-500/25 px-3 py-1.5 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/35"
            >
              Tasdiqlash kodini qayta yuborish
            </button>
          ) : null}
        </div>
      ) : null}

      {infoMsg ? (
        <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-emerald-400/35 bg-emerald-500/12 px-4 py-3 text-xs leading-relaxed text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
          <span>{infoMsg}</span>
        </div>
      ) : null}

      {mode === 'login' ? (
        <div className="space-y-5">
          <button
            type="button"
            disabled={googleBusy || busy}
            onClick={() => void handleGoogleLogin()}
            className="flex w-full items-center justify-center gap-3 rounded-2xl bg-white px-5 py-3.5 text-sm font-semibold text-slate-900 shadow-lg transition-all hover:bg-slate-100 active:scale-[0.99] disabled:opacity-65"
          >
            {googleBusy ? (
              <Loader2 className="h-5 w-5 animate-spin text-slate-700" />
            ) : (
              <GoogleIcon className="h-5 w-5" />
            )}
            <span>Google bilan davom etish</span>
          </button>

          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="h-px flex-1 bg-slate-800" />
            <span>yoki email / username bilan</span>
            <span className="h-px flex-1 bg-slate-800" />
          </div>

          <form noValidate onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-4">
            <FloatingInput
              id="login-identifier"
              label="Email yoki Username"
              placeholder="Email yoki username"
              type="text"
              value={identifier}
              onChange={(v) => {
                setIdentifier(v);
                if (fieldErrors.identifier) {
                  setFieldErrors((prev) => ({ ...prev, identifier: undefined }));
                }
              }}
              error={fieldErrors.identifier}
              autoComplete="username"
              icon={
                identifier.includes('@') ? (
                  <Mail className="h-4 w-4 text-cyan-300" />
                ) : (
                  <User className="h-4 w-4" />
                )
              }
              disabled={busy}
            />
            <FloatingInput
              id="login-password"
              label="Parol"
              type="password"
              value={password}
              onChange={(v) => {
                setPassword(v);
                if (fieldErrors.password) {
                  setFieldErrors((prev) => ({ ...prev, password: undefined }));
                }
              }}
              error={fieldErrors.password}
              autoComplete="current-password"
              icon={<Lock className="h-4 w-4" />}
              disabled={busy}
            />

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => navigate('/forgot-password')}
                className="text-xs font-medium text-cyan-300 transition hover:text-cyan-200"
              >
                Parolni unutdingizmi?
              </button>
            </div>

            <button
              type="submit"
              disabled={busy || googleBusy}
              className="btn-neon flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>{busy ? 'Yuklanmoqda...' : 'Kirish'}</span>
            </button>
          </form>
        </div>
      ) : (
        <form noValidate onSubmit={(e) => void handleVerifyCode(e)} className="space-y-5">
          <CodeCountdownTimer remainingSec={codeRemainingSec} />

          <VerificationCodeInput
            value={code}
            onChange={(next) => {
              setCode(next);
              if (codeError && !codeExpired) setCodeError(null);
            }}
            disabled={busy || codeExpired}
            hasError={Boolean(codeError)}
          />
          {codeError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-500/12 px-3 py-2 text-xs text-rose-200 ring-1 ring-rose-400/30">
              <span className="inline-flex items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-300" />
                <span>{codeError}</span>
              </span>
              {codeExpired && cooldown === 0 ? (
                <button
                  type="button"
                  onClick={() => void handleStartVerifyFromLogin()}
                  className="font-semibold text-cyan-300 hover:underline"
                >
                  Qayta yuborish
                </button>
              ) : null}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={busy || codeExpired || code.length !== 6}
            className="btn-neon flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-semibold text-white disabled:opacity-55"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>{busy ? 'Yuklanmoqda...' : 'Tasdiqlash'}</span>
          </button>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => setMode('login')}
              className="flex items-center gap-1 text-slate-400 hover:text-slate-200"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Orqaga</span>
            </button>
            <button
              type="button"
              disabled={busy || cooldown > 0}
              onClick={() => void handleStartVerifyFromLogin()}
              className="inline-flex items-center gap-1.5 font-medium text-cyan-300 transition hover:text-cyan-200 disabled:text-slate-500"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{cooldown > 0 ? `Qayta yuborish (${cooldown}s)` : 'Qayta yuborish'}</span>
            </button>
          </div>
        </form>
      )}
    </AuthLayout>
  );
}
