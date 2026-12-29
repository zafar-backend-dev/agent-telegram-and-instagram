import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  resendVerificationCode,
  signupWithEmail,
  verifyEmailCode,
} from '../services/authApi';
import { AuthLayout, GoogleIcon, SuccessCheckAnimation } from '../components/auth/AuthLayout';
import { FloatingInput } from '../components/auth/FloatingInput';
import { UsernameField, type UsernameCheckState } from '../components/auth/UsernameField';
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

export function SignUpView() {
  const navigate = useNavigate();
  const {
    authenticated,
    loading,
    profileCompleted,
    signInWithGoogle,
    setAuthenticatedSession,
  } = useAuth();

  const [step, setStep] = useState<1 | 2>(1);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<UsernameCheckState>('idle');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<GoogleAuthErrorInfo | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [emailExistsError, setEmailExistsError] = useState(false);

  // Step 2 state
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeExpired, setCodeExpired] = useState(false);
  const [codeRemainingSec, setCodeRemainingSec] = useState(VERIFICATION_CODE_TOTAL_SEC);
  const [cooldown, setCooldown] = useState(0);
  const [verifiedSuccess, setVerifiedSuccess] = useState(false);

  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const handleUsernameStatus = useCallback((status: UsernameCheckState) => {
    setUsernameStatus(status);
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  useEffect(() => {
    if (step !== 2 || verifiedSuccess || codeRemainingSec <= 0) return;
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
  }, [step, verifiedSuccess, codeRemainingSec]);

  const validation = useMemo(() => {
    const errors: Record<string, string> = {};
    if (firstName.trim().length < 2) {
      errors.firstName = 'Ism kamida 2 belgi bo‘lishi kerak';
    }
    if (lastName.trim().length < 2) {
      errors.lastName = 'Familiya kamida 2 belgi bo‘lishi kerak';
    }
    if (!birthDate) {
      errors.birthDate = 'Tug‘ilgan sanani kiriting';
    } else if (birthDate > todayStr) {
      errors.birthDate = 'Tug‘ilgan sana kelajakda bo‘lishi mumkin emas';
    }
    const cleanUser = username.trim();
    if (!cleanUser) {
      errors.username = 'Username kiriting';
    } else if (!/^[a-zA-Z0-9_]+$/.test(cleanUser)) {
      errors.username = 'Faqat harflar, raqamlar va _ ishlatilishi mumkin';
    } else if (cleanUser.length < 3) {
      errors.username = 'Username kamida 3 belgi bo‘lishi kerak';
    }
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      errors.email = 'Email kiriting';
    } else if (!EMAIL_RE.test(cleanEmail)) {
      errors.email = 'Email formati noto‘g‘ri';
    }
    if (!password) {
      errors.password = 'Parol kiriting';
    } else if (password.length < 8) {
      errors.password = 'Parol kamida 8 belgi bo‘lishi kerak';
    } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      errors.password = 'Parolda kamida 1 harf va 1 raqam bo‘lishi kerak';
    }
    if (!confirmPassword) {
      errors.confirmPassword = 'Parolni tasdiqlang';
    } else if (confirmPassword !== password) {
      errors.confirmPassword = 'Parollar mos kelmadi';
    }
    const isUsernameValid = usernameStatus === 'available';
    const isFormValid = Object.keys(errors).length === 0 && isUsernameValid;
    return { errors, isFormValid };
  }, [firstName, lastName, birthDate, todayStr, username, email, password, confirmPassword, usernameStatus]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-cyan-300" />
      </div>
    );
  }

  if (authenticated) {
    return <Navigate to={profileCompleted ? '/agent-chat' : '/complete-profile'} replace />;
  }

  const handleGoogleSignUp = async () => {
    setErrorMsg(null);
    setGoogleError(null);
    setGoogleBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setGoogleError(
        parseGoogleAuthError(err, 'Google orqali ro‘yxatdan o‘tib bo‘lmadi.')
      );
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleStep1Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setErrorMsg(null);
    setGoogleError(null);
    setInfoMsg(null);
    setFieldErrors({});
    setEmailExistsError(false);

    if (!validation.isFormValid) {
      return;
    }

    setBusy(true);
    const res = await signupWithEmail({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      birthDate,
      username: username.trim(),
      email: email.trim().toLowerCase(),
      password,
      confirmPassword,
    });
    setBusy(false);

    if (!res.ok) {
      if (res.step === 'verify_email') {
        setStep(2);
        setCode('');
        setCodeError(null);
        setCodeExpired(false);
        setCodeRemainingSec(VERIFICATION_CODE_TOTAL_SEC);
        setCooldown(0);
        setErrorMsg(res.message || 'Email yuborib bo‘lmadi. Keyinroq urinib ko‘ring');
        return;
      }
      if (res.code === 'EMAIL_EXISTS' || (res.field === 'email' && /allaqachon/i.test(res.message || ''))) {
        setEmailExistsError(true);
        setFieldErrors({ email: 'Bu email allaqachon ro‘yxatdan o‘tgan. Kirish sahifasiga o‘ting' });
        setErrorMsg('Bu email allaqachon ro‘yxatdan o‘tgan. Kirish sahifasiga o‘ting');
        return;
      }
      if (res.field) {
        setFieldErrors({ [res.field]: res.message });
      }
      setErrorMsg(res.message);
      if (res.retryAfterSec) {
        setCooldown(res.retryAfterSec);
      }
      return;
    }

    setCode('');
    setCodeError(null);
    setCodeExpired(false);
    setCodeRemainingSec(VERIFICATION_CODE_TOTAL_SEC);
    setCooldown(res.cooldownSec || 60);
    setInfoMsg(res.message || 'Emailingizga tasdiqlash kodi yuborildi');
    setStep(2);
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (codeExpired || codeRemainingSec <= 0) {
      setCodeError('Kod muddati tugadi. Qayta yuborish');
      return;
    }
    if (code.length !== 6) {
      setCodeError('6 xonali kodni to‘liq kiriting.');
      return;
    }
    setBusy(true);
    setCodeError(null);
    setCodeExpired(false);
    setErrorMsg(null);

    const res = await verifyEmailCode({
      email: email.trim().toLowerCase(),
      code,
      password,
    });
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
          profileCompleted: true,
        });
        navigate('/agent-chat', { replace: true });
      }, 1000);
    } else {
      window.setTimeout(() => {
        navigate('/login', { replace: true });
      }, 1000);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || busy) return;
    setBusy(true);
    setErrorMsg(null);
    setCodeError(null);
    setCodeExpired(false);
    const res = await resendVerificationCode(email.trim().toLowerCase());
    setBusy(false);

    if (!res.ok) {
      if (res.retryAfterSec) setCooldown(res.retryAfterSec);
      setErrorMsg(res.message || 'Email yuborib bo‘lmadi. Keyinroq urinib ko‘ring');
      return;
    }

    setCode('');
    setCodeRemainingSec(VERIFICATION_CODE_TOTAL_SEC);
    setCooldown(res.cooldownSec || 60);
    setInfoMsg('Emailingizga tasdiqlash kodi yuborildi');
  };

  if (verifiedSuccess) {
    return (
      <AuthLayout title="Tabriklaymiz!" subtitle="Hisobingiz muvaffaqiyatli yaratildi" showTabs={false}>
        <SuccessCheckAnimation label="Ro‘yxatdan o‘tish yakunlandi" />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={step === 1 ? 'Ro‘yxatdan o‘tish' : 'Emailni tasdiqlang'}
      subtitle={
        step === 1
          ? 'Yangi hisob yarating va 3D AI ofisdan foydalanishni boshlang'
          : `${email.trim().toLowerCase()} manziliga yuborilgan 6 xonali kodni kiriting`
      }
      showTabs={step === 1}
    >
      {googleError ? <GoogleAuthErrorBanner error={googleError} /> : null}

      {errorMsg ? (
        <div className="mb-4 flex flex-col gap-2 rounded-2xl border border-rose-400/35 bg-rose-500/12 px-4 py-3 text-xs leading-relaxed text-rose-200">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>{errorMsg}</span>
          </div>
          {emailExistsError ? (
            <Link
              to="/login"
              className="self-start rounded-xl bg-rose-500/25 px-3 py-1.5 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/35"
            >
              Kirish sahifasiga o‘tish
            </Link>
          ) : null}
        </div>
      ) : null}

      {infoMsg ? (
        <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-emerald-400/35 bg-emerald-500/12 px-4 py-3 text-xs leading-relaxed text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
          <span>{infoMsg}</span>
        </div>
      ) : null}

      {step === 1 ? (
        <div className="space-y-4">
          <button
            type="button"
            disabled={googleBusy || busy}
            onClick={() => void handleGoogleSignUp()}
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
            <span>yoki email bilan</span>
            <span className="h-px flex-1 bg-slate-800" />
          </div>

          <form noValidate onSubmit={(e) => void handleStep1Submit(e)} className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <FloatingInput
                id="signup-firstName"
                label="Ism"
                value={firstName}
                onChange={setFirstName}
                autoComplete="given-name"
                icon={<User className="h-4 w-4" />}
                error={fieldErrors.firstName || (touched ? validation.errors.firstName : null)}
                disabled={busy}
              />
              <FloatingInput
                id="signup-lastName"
                label="Familiya"
                value={lastName}
                onChange={setLastName}
                autoComplete="family-name"
                icon={<User className="h-4 w-4" />}
                error={fieldErrors.lastName || (touched ? validation.errors.lastName : null)}
                disabled={busy}
              />
            </div>

            <FloatingInput
              id="signup-birthDate"
              label="Tug‘ilgan sana"
              type="date"
              max={todayStr}
              value={birthDate}
              onChange={setBirthDate}
              icon={<Calendar className="h-4 w-4" />}
              error={fieldErrors.birthDate || (touched ? validation.errors.birthDate : null)}
              disabled={busy}
            />

            <UsernameField
              id="signup-username"
              value={username}
              onChange={(v) => {
                setUsername(v);
                if (fieldErrors.username) {
                  setFieldErrors((prev) => ({ ...prev, username: '' }));
                }
              }}
              onStatusChange={handleUsernameStatus}
              serverError={
                fieldErrors.username ||
                (touched && !username.trim() ? validation.errors.username : null)
              }
              disabled={busy}
            />

            <FloatingInput
              id="signup-email"
              label="Email"
              type="email"
              value={email}
              onChange={(v) => {
                setEmail(v);
                if (emailExistsError) setEmailExistsError(false);
                if (fieldErrors.email) {
                  setFieldErrors((prev) => ({ ...prev, email: '' }));
                }
              }}
              autoComplete="email"
              icon={<Mail className="h-4 w-4" />}
              error={fieldErrors.email || (touched ? validation.errors.email : null)}
              disabled={busy}
            />

            <FloatingInput
              id="signup-password"
              label="Parol"
              type="password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              icon={<Lock className="h-4 w-4" />}
              error={fieldErrors.password || (touched ? validation.errors.password : null)}
              disabled={busy}
            />

            <FloatingInput
              id="signup-confirmPassword"
              label="Parolni tasdiqlang"
              type="password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password"
              icon={<Lock className="h-4 w-4" />}
              error={fieldErrors.confirmPassword || (touched ? validation.errors.confirmPassword : null)}
              disabled={busy}
            />

            <button
              type="submit"
              disabled={busy || googleBusy}
              className="btn-neon mt-1 flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-55"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>{busy ? 'Yuklanmoqda...' : 'Ro‘yxatdan o‘tish'}</span>
            </button>
          </form>
        </div>
      ) : (
        <form noValidate onSubmit={(e) => void handleVerifySubmit(e)} className="space-y-5">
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
                  onClick={() => void handleResend()}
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
              onClick={() => setStep(1)}
              className="flex items-center gap-1 text-slate-400 hover:text-slate-200"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Orqaga</span>
            </button>

            <button
              type="button"
              disabled={busy || cooldown > 0}
              onClick={() => void handleResend()}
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
