import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  sendPasswordResetCode,
  submitNewPassword,
  verifyPasswordResetCode,
} from '../services/authApi';
import { AuthLayout, SuccessCheckAnimation } from '../components/auth/AuthLayout';
import { FloatingInput } from '../components/auth/FloatingInput';
import { VerificationCodeInput } from '../components/auth/VerificationCodeInput';
import {
  CodeCountdownTimer,
  VERIFICATION_CODE_TOTAL_SEC,
} from '../components/auth/CodeCountdownTimer';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type WizardStep = 1 | 2 | 3;

const WIZARD_STEPS: Array<{ id: WizardStep; label: string }> = [
  { id: 1, label: 'Email' },
  { id: 2, label: 'Kod' },
  { id: 3, label: 'Yangi parol' },
];

export function ForgotPasswordView() {
  const navigate = useNavigate();
  const { authenticated, loading, profileCompleted } = useAuth();

  const [step, setStep] = useState<WizardStep>(1);
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeExpired, setCodeExpired] = useState(false);
  const [codeRemainingSec, setCodeRemainingSec] = useState(VERIFICATION_CODE_TOTAL_SEC);
  const [cooldown, setCooldown] = useState(0);

  const [resetToken, setResetToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordErrors, setPasswordErrors] = useState<{
    password?: string;
    confirmPassword?: string;
  }>({});

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (step !== 2 || completed || codeRemainingSec <= 0) return;
    const timer = window.setInterval(() => {
      setCodeRemainingSec((prev) => {
        if (prev <= 1) {
          setCodeExpired(true);
          setCodeError('Kod muddati tugadi. Qayta yuborish');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step, completed, codeRemainingSec]);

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

  const handleSendCode = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg(null);
    setEmailError(null);
    setInfoMsg(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setEmailError('Email kiriting');
      return;
    }
    if (!EMAIL_RE.test(cleanEmail)) {
      setEmailError('Email formati noto‘g‘ri');
      return;
    }

    setBusy(true);
    const res = await sendPasswordResetCode(cleanEmail);
    setBusy(false);

    if (!res.ok) {
      if (res.code === 'COOLDOWN') {
        setCooldown(res.retryAfterSec || 60);
        setErrorMsg(res.message);
        if (step === 1) {
          setStep(2);
        }
        return;
      }
      if (step === 1) {
        setEmailError(res.message);
      } else {
        setErrorMsg(res.message);
      }
      return;
    }

    setEmail(cleanEmail);
    setCode('');
    setCodeError(null);
    setCodeExpired(false);
    setCodeRemainingSec(VERIFICATION_CODE_TOTAL_SEC);
    setCooldown(res.cooldownSec || 60);
    setInfoMsg('Emailingizga 6 xonali kod yuborildi');
    setStep(2);
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setCodeError(null);
    setCodeExpired(false);
    setInfoMsg(null);

    if (codeExpired || codeRemainingSec <= 0) {
      setCodeError('Kod muddati tugadi. Qayta yuborish');
      return;
    }

    if (code.length !== 6) {
      setCodeError('6 xonali raqamli kodni to‘liq kiriting.');
      return;
    }

    setBusy(true);
    const res = await verifyPasswordResetCode({
      email: email.trim().toLowerCase(),
      code,
    });
    setBusy(false);

    if (!res.ok) {
      if (res.code === 'CODE_EXPIRED') {
        setCodeExpired(true);
        setCodeRemainingSec(0);
        setCodeError('Kod muddati tugadi. Qayta yuborish');
      } else if (res.code === 'CODE_USED') {
        setCodeError('Bu kod allaqachon ishlatilgan.');
      } else {
        setCodeError(res.message || 'Kod noto‘g‘ri. Qayta urinib ko‘ring');
      }
      return;
    }

    setResetToken(res.resetToken || '');
    setInfoMsg('Kod tasdiqlandi! Endi yangi parol o‘rnating.');
    setStep(3);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setPasswordErrors({});

    const nextErrors: { password?: string; confirmPassword?: string } = {};
    if (!password) {
      nextErrors.password = 'Parol kiriting';
    } else if (password.length < 8) {
      nextErrors.password = 'Parol kamida 8 belgi bo‘lishi kerak';
    } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      nextErrors.password = 'Parolda kamida 1 harf va 1 raqam bo‘lishi kerak';
    }
    if (!confirmPassword) {
      nextErrors.confirmPassword = 'Parolni tasdiqlang';
    } else if (confirmPassword !== password) {
      nextErrors.confirmPassword = 'Parollar mos kelmadi';
    }
    if (nextErrors.password || nextErrors.confirmPassword) {
      setPasswordErrors(nextErrors);
      return;
    }

    setBusy(true);
    const res = await submitNewPassword({
      email: email.trim().toLowerCase(),
      resetToken,
      password,
      confirmPassword,
    });
    setBusy(false);

    if (!res.ok) {
      if (res.field === 'password') {
        setPasswordErrors({ password: res.message });
      } else if (res.field === 'confirmPassword') {
        setPasswordErrors({ confirmPassword: res.message });
      } else {
        setErrorMsg(res.message);
      }
      return;
    }

    const successText =
      res.message || 'Parolingiz muvaffaqiyatli yangilandi. Endi yangi parol bilan kiring.';
    setCompleted(true);
    window.setTimeout(() => {
      navigate('/login', {
        replace: true,
        state: { successMessage: successText },
      });
    }, 1600);
  };

  if (completed) {
    return (
      <AuthLayout title="Parol yangilandi!" subtitle="Hisobingiz himoyasi yangilandi" showTabs={false}>
        <SuccessCheckAnimation
          label="Parolingiz muvaffaqiyatli yangilandi. Endi yangi parol bilan kiring."
          subtitle="Kirish sahifasiga yo‘naltirilmoqda..."
        />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Parolni tiklash"
      subtitle={
        step === 1
          ? '6 xonali tiklash kodini olish uchun emailingizni kiriting'
          : step === 2
          ? `${email} manziliga yuborilgan kodni kiriting`
          : 'Hisobingiz uchun yangi kuchli parol yarating'
      }
      showTabs={false}
    >
      {/* 3-step Wizard Indicator */}
      <div className="mb-6 flex items-center justify-between gap-2 rounded-2xl bg-slate-950/70 px-3 py-3 ring-1 ring-slate-800/80">
        {WIZARD_STEPS.map((item, idx) => {
          const isDone = step > item.id;
          const isActive = step === item.id;
          return (
            <React.Fragment key={item.id}>
              <div className="flex min-w-0 items-center gap-2">
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-all ${
                    isDone
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/50'
                      : isActive
                      ? 'bg-gradient-to-br from-cyan-500 to-purple-600 text-white shadow-[0_0_16px_-4px_rgba(34,211,238,0.7)]'
                      : 'bg-slate-800/80 text-slate-500 ring-1 ring-slate-700/70'
                  }`}
                >
                  {isDone ? <Check className="h-3.5 w-3.5" /> : item.id}
                </div>
                <span
                  className={`truncate text-xs font-medium ${
                    isActive
                      ? 'text-cyan-200'
                      : isDone
                      ? 'text-emerald-300'
                      : 'text-slate-500'
                  }`}
                >
                  {item.label}
                </span>
              </div>
              {idx < WIZARD_STEPS.length - 1 ? (
                <div
                  className={`h-px flex-1 transition-colors ${
                    step > item.id ? 'bg-emerald-400/50' : 'bg-slate-800'
                  }`}
                />
              ) : null}
            </React.Fragment>
          );
        })}
      </div>

      {errorMsg ? (
        <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-rose-400/35 bg-rose-500/12 px-4 py-3 text-xs leading-relaxed text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {infoMsg ? (
        <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-emerald-400/35 bg-emerald-500/12 px-4 py-3 text-xs leading-relaxed text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
          <span>{infoMsg}</span>
        </div>
      ) : null}

      {step === 1 ? (
        <form noValidate onSubmit={(e) => void handleSendCode(e)} className="space-y-4">
          <FloatingInput
            id="reset-email"
            label="Email manzilingiz"
            placeholder="example@gmail.com"
            type="email"
            value={email}
            onChange={(val) => {
              setEmail(val);
              if (emailError) setEmailError(null);
            }}
            error={emailError}
            autoComplete="email"
            icon={<Mail className="h-4 w-4" />}
            disabled={busy}
          />

          <button
            type="submit"
            disabled={busy}
            className="btn-neon flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
            <span>{busy ? 'Yuklanmoqda...' : 'Kod yuborish'}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => navigate('/login')}
            className="flex w-full items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-medium text-slate-400 transition hover:text-slate-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Orqaga</span>
          </button>
        </form>
      ) : step === 2 ? (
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
                  disabled={busy}
                  onClick={() => void handleSendCode()}
                  className="shrink-0 font-semibold text-cyan-300 hover:underline"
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
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            <span>{busy ? 'Yuklanmoqda...' : 'Tasdiqlash'}</span>
          </button>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setErrorMsg(null);
                setInfoMsg(null);
                setCodeError(null);
                setCodeExpired(false);
                setStep(1);
              }}
              className="flex items-center gap-1 text-slate-400 transition hover:text-slate-200"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Orqaga</span>
            </button>
            <button
              type="button"
              disabled={busy || cooldown > 0}
              onClick={() => void handleSendCode()}
              className="inline-flex items-center gap-1.5 font-medium text-cyan-300 transition hover:text-cyan-200 disabled:text-slate-500"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{cooldown > 0 ? `Qayta yuborish (${cooldown}s)` : 'Qayta yuborish'}</span>
            </button>
          </div>
        </form>
      ) : (
        <form noValidate onSubmit={(e) => void handleResetPassword(e)} className="space-y-4">
          <FloatingInput
            id="new-password"
            label="Yangi parol"
            placeholder="Kamida 8 belgi, harf va raqam"
            type="password"
            value={password}
            onChange={(val) => {
              setPassword(val);
              if (passwordErrors.password) {
                setPasswordErrors((prev) => ({ ...prev, password: undefined }));
              }
            }}
            error={passwordErrors.password}
            autoComplete="new-password"
            icon={<Lock className="h-4 w-4" />}
            disabled={busy}
          />
          <FloatingInput
            id="confirm-new-password"
            label="Yangi parolni tasdiqlang"
            placeholder="Parolni qayta kiriting"
            type="password"
            value={confirmPassword}
            onChange={(val) => {
              setConfirmPassword(val);
              if (passwordErrors.confirmPassword) {
                setPasswordErrors((prev) => ({ ...prev, confirmPassword: undefined }));
              }
            }}
            error={passwordErrors.confirmPassword}
            autoComplete="new-password"
            icon={<Lock className="h-4 w-4" />}
            disabled={busy}
          />

          <p className="px-1 text-[11px] text-slate-500">
            Kamida 8 ta belgi, kamida 1 ta harf va 1 ta raqamdan iborat bo‘lsin.
          </p>

          <button
            type="submit"
            disabled={busy}
            className="btn-neon flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>{busy ? 'Yuklanmoqda...' : 'Parolni yangilash'}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setErrorMsg(null);
              setInfoMsg(null);
              setPasswordErrors({});
              setStep(2);
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-medium text-slate-400 transition hover:text-slate-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Orqaga</span>
          </button>
        </form>
      )}
    </AuthLayout>
  );
}
