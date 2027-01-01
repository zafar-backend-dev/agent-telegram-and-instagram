import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  AtSign,
  BadgeCheck,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mic,
  Phone,
  Play,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Square,
  Unplug,
} from 'lucide-react';
import type { UserIntegrationsMap } from '../types';
import {
  fetchElevenLabsSettings,
  fetchUserIntegrations,
  saveElevenLabsSettings,
  telegramControl,
  telegramSendCode,
  telegramVerifyCode,
  telegramVerifyPassword,
  testElevenLabsSettings,
} from '../services/api';

type LoginStep = 'phone' | 'code' | 'password';

type FeedbackState = {
  tone: 'success' | 'warning' | 'error';
  message: string;
};

function TelegramLogo({ className = 'h-24 w-24' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 240 240"
      className={className}
      role="img"
      aria-label="Telegram rasmiy logotipi"
    >
      <defs>
        <linearGradient id="tg-brand-bg" x1="0.5" y1="0" x2="0.5" y2="1">
          <stop offset="0%" stopColor="#2AABEE" />
          <stop offset="55%" stopColor="#229ED9" />
          <stop offset="100%" stopColor="#0088CC" />
        </linearGradient>
        <linearGradient id="tg-plane-shadow" x1="0.6" y1="0.4" x2="0.4" y2="0.9">
          <stop offset="0%" stopColor="#D7E6F4" />
          <stop offset="100%" stopColor="#A9C9DD" />
        </linearGradient>
      </defs>
      <circle cx="120" cy="120" r="120" fill="url(#tg-brand-bg)" />
      <path
        d="M98 175c-3.888 0-3.227-1.468-4.568-5.17L82 132.207 170 80"
        fill="#C8DAEA"
      />
      <path
        d="M98 175c3 0 4.325-1.372 6-3l16-15.558-19.958-12.035"
        fill="url(#tg-plane-shadow)"
      />
      <path
        d="M100.04 144.41l48.36 35.729c5.519 3.045 9.501 1.468 10.876-5.123l19.685-92.763c2.015-8.08-3.08-11.746-8.36-9.349l-115.59 44.571c-7.89 3.165-7.843 7.567-1.438 9.528l29.663 9.259 68.673-43.325c3.242-1.966 6.218-.91 3.776 1.258"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function InstagramLogo({ className = 'h-14 w-14' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label="Instagram rasmiy logotipi"
    >
      <defs>
        <radialGradient id="ig-brand-bg" cx="0.28" cy="1.05" r="1.25">
          <stop offset="0%" stopColor="#FEDA75" />
          <stop offset="22%" stopColor="#FA7E1E" />
          <stop offset="48%" stopColor="#D62976" />
          <stop offset="76%" stopColor="#962FBF" />
          <stop offset="100%" stopColor="#4F5BD5" />
        </radialGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#ig-brand-bg)" />
      <rect
        x="14"
        y="14"
        width="36"
        height="36"
        rx="10.5"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="3.8"
      />
      <circle
        cx="32"
        cy="32"
        r="8.7"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="3.8"
      />
      <circle cx="42.4" cy="21.6" r="2.6" fill="#FFFFFF" />
    </svg>
  );
}

function YouTubeLogo({ className = 'h-14 w-14' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label="YouTube rasmiy logotipi"
    >
      <defs>
        <linearGradient id="yt-brand-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FF1A1A" />
          <stop offset="100%" stopColor="#D90000" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#yt-brand-bg)" />
      <path
        d="M49.2 24.4a5.02 5.02 0 0 0-3.54-3.55C42.54 20 32 20 32 20s-10.54 0-13.66.85a5.02 5.02 0 0 0-3.54 3.55C14 27.54 14 32 14 32s0 4.46.8 7.6a5.02 5.02 0 0 0 3.54 3.55C21.46 44 32 44 32 44s10.54 0 13.66-.85a5.02 5.02 0 0 0 3.54-3.55C50 36.46 50 32 50 32s0-4.46-.8-7.6Z"
        fill="#FFFFFF"
      />
      <path d="M28.2 37.2V26.8L37.4 32l-9.2 5.2Z" fill="#E60000" />
    </svg>
  );
}

function formatPhoneInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 15);
  if (!digits) return raw.trim().startsWith('+') ? '+' : '';
  if (digits.startsWith('998')) {
    const p1 = digits.slice(0, 3);
    const p2 = digits.slice(3, 5);
    const p3 = digits.slice(5, 8);
    const p4 = digits.slice(8, 10);
    const p5 = digits.slice(10, 12);
    return ['+' + p1, p2, p3, p4, p5].filter(Boolean).join(' ');
  }
  return `+${digits}`;
}

function toE164Phone(formatted: string): string {
  const digits = formatted.replace(/\D/g, '');
  return digits ? `+${digits}` : '';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function SettingsSkeleton() {
  return (
    <div
      className="mx-auto w-full max-w-[760px] space-y-6 py-4 sm:py-8"
      aria-busy="true"
      aria-label="Sozlamalar yuklanmoqda"
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="settings-skeleton h-9 w-48 rounded-xl" />
        <div className="settings-skeleton h-4 w-72 max-w-full rounded-lg" />
      </div>

      <div className="rounded-[24px] border border-[#243242] bg-[#17212B] p-8 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.85)] sm:p-12">
        <div className="flex flex-col items-center gap-5">
          <div className="settings-skeleton h-5 w-24 rounded-full" />
          <div className="settings-skeleton h-24 w-24 rounded-full" />
          <div className="settings-skeleton h-7 w-56 rounded-xl" />
          <div className="settings-skeleton h-4 w-80 max-w-full rounded-lg" />
        </div>
        <div className="mx-auto mt-8 max-w-md space-y-4">
          <div className="settings-skeleton h-[58px] w-full rounded-[14px]" />
          <div className="settings-skeleton h-[54px] w-full rounded-[16px]" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div className="settings-skeleton h-36 rounded-[22px] border border-[#243242]" />
        <div className="settings-skeleton h-36 rounded-[22px] border border-[#243242]" />
      </div>
    </div>
  );
}

function StatusIndicator({
  connected,
  online,
  hasError,
}: {
  connected: boolean;
  online: boolean;
  hasError: boolean;
}) {
  if (hasError && !connected) {
    return (
      <span className="inline-flex items-center gap-2 text-xs font-semibold tracking-wide text-[#FBBF24]">
        <span className="relative flex h-2.5 w-2.5">
          <span className="settings-status-ping absolute inline-flex h-full w-full rounded-full bg-[#F59E0B]" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#F59E0B] shadow-[0_0_10px_rgba(245,158,11,0.9)]" />
        </span>
        Xatolik
      </span>
    );
  }
  if (connected) {
    return (
      <span className="inline-flex items-center gap-2 text-xs font-semibold tracking-wide text-[#4ADE80]">
        <span className="relative flex h-2.5 w-2.5">
          <span className="settings-status-ping absolute inline-flex h-full w-full rounded-full bg-[#22C55E]" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#22C55E] shadow-[0_0_10px_rgba(34,197,94,0.9)]" />
        </span>
        {online ? 'Ulangan va faol' : 'Ulangan'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 text-xs font-semibold tracking-wide text-[#8E9AA7]">
      <span className="inline-flex h-2.5 w-2.5 rounded-full bg-[#6B7785]" />
      Ulanmagan
    </span>
  );
}

function StepDots({ step }: { step: LoginStep }) {
  const steps: LoginStep[] = ['phone', 'code', 'password'];
  const activeIdx = steps.indexOf(step);
  const visibleCount = step === 'password' ? 3 : 2;

  return (
    <div
      className="flex items-center justify-center gap-2"
      aria-label="Ulanish bosqichi"
    >
      {steps.slice(0, visibleCount).map((key, idx) => {
        const isCurrent = idx === activeIdx;
        const isDone = idx < activeIdx;
        return (
          <span
            key={key}
            className={`h-1.5 rounded-full transition-all duration-300 ease-out ${
              isCurrent
                ? 'w-7 bg-gradient-to-r from-[#0088CC] to-[#2AABEE] shadow-[0_0_10px_rgba(42,171,238,0.6)]'
                : isDone
                ? 'w-2.5 bg-[#22C55E]'
                : 'w-2 bg-[#2B3948]'
            }`}
          />
        );
      })}
    </div>
  );
}

export function SettingsView({
  onNotify,
}: {
  onNotify: (tone: 'success' | 'info' | 'error', message: string) => void;
}) {
  const [integrations, setIntegrations] = useState<UserIntegrationsMap | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [step, setStep] = useState<LoginStep>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [authSessionId, setAuthSessionId] = useState('');
  const [pendingPhoneMasked, setPendingPhoneMasked] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [codeJustSent, setCodeJustSent] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const loadIntegrations = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchUserIntegrations();
      if (res.ok && res.integrations) {
        setIntegrations(res.integrations);
      } else if (!res.ok) {
        setFeedback({
          tone: 'error',
          message: res.message || 'Ulanish holatini yuklab bo‘lmadi.',
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadIntegrations();
  }, [loadIntegrations]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  const tg = integrations?.telegram;
  const tgConnected = Boolean(tg?.connected);
  const tgOnline = Boolean(tg?.runtimeOnline);
  const hasError = feedback?.tone === 'error' || tg?.status === 'error';

  const resetLoginFlow = () => {
    setStep('phone');
    setAuthSessionId('');
    setPendingPhoneMasked('');
    setCodeInput('');
    setCodeJustSent(false);
    setPasswordInput('');
    setShowPassword(false);
    setResendSeconds(0);
    setFeedback(null);
  };

  const handleSendCode = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setFeedback(null);

    const e164 = toE164Phone(phoneInput);
    if (!/^\+\d{9,15}$/.test(e164)) {
      setFeedback({
        tone: 'error',
        message: 'Telefon raqamini to‘liq kiriting. Masalan: +998 90 123 45 67',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await telegramSendCode({ phone: e164 });
      if (!res.ok || !res.authSessionId) {
        const msg = res.message || 'Telegram serveriga ulanib bo‘lmadi.';
        setFeedback({ tone: 'error', message: msg });
        onNotify('error', msg);
        return;
      }

      setAuthSessionId(res.authSessionId);
      setPendingPhoneMasked(res.phoneMasked || phoneInput.trim());
      setCodeInput('');
      setCodeJustSent(true);
      setStep('code');
      setResendSeconds(60);
      const infoMsg = 'Tasdiqlash kodi Telegram ilovangizga yuborildi.';
      setFeedback({ tone: 'success', message: infoMsg });
      onNotify('info', infoMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const cleanCode = codeInput.replace(/\D/g, '');
    if (cleanCode.length < 5 || cleanCode.length > 6) {
      setFeedback({
        tone: 'error',
        message: 'Telegramga kelgan 5 yoki 6 xonali kodni kiriting.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await telegramVerifyCode({
        authSessionId,
        code: cleanCode,
      });
      if (!res.ok) {
        const msg = res.message || 'Tasdiqlash kodi noto‘g‘ri.';
        setFeedback({ tone: 'error', message: msg });
        onNotify('error', msg);
        return;
      }

      if (res.needs2fa) {
        setStep('password');
        setCodeJustSent(false);
        setPasswordInput('');
        setFeedback({
          tone: 'warning',
          message: 'Akkauntingizda ikki bosqichli parol (2FA) yoqilgan. Parolni kiriting.',
        });
        return;
      }

      if (res.integrations) {
        setIntegrations(res.integrations);
      } else {
        await loadIntegrations();
      }
      resetLoginFlow();
      setPhoneInput('');
      const okMsg = 'Telegram akkauntingiz muvaffaqiyatli ulandi.';
      setFeedback({ tone: 'success', message: okMsg });
      onNotify('success', okMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!passwordInput.trim()) {
      setFeedback({
        tone: 'error',
        message: 'Ikki bosqichli parolni kiriting.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await telegramVerifyPassword({
        authSessionId,
        password: passwordInput,
      });
      if (!res.ok) {
        const msg = res.message || 'Ikki bosqichli parol noto‘g‘ri.';
        setFeedback({ tone: 'error', message: msg });
        onNotify('error', msg);
        return;
      }

      if (res.integrations) {
        setIntegrations(res.integrations);
      } else {
        await loadIntegrations();
      }
      resetLoginFlow();
      setPhoneInput('');
      const okMsg = 'Telegram akkauntingiz muvaffaqiyatli ulandi.';
      setFeedback({ tone: 'success', message: okMsg });
      onNotify('success', okMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleControl = async (action: 'start' | 'stop' | 'disconnect') => {
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await telegramControl(action);
      if (!res.ok) {
        const msg = res.message || 'Amalni bajarib bo‘lmadi.';
        setFeedback({ tone: 'error', message: msg });
        onNotify('error', msg);
        return;
      }
      if (res.integrations) {
        setIntegrations(res.integrations);
      } else {
        await loadIntegrations();
      }
      setConfirmDisconnect(false);
      if (action === 'disconnect') {
        resetLoginFlow();
        const msg = 'Telegram akkaunti uzildi.';
        setFeedback({ tone: 'warning', message: msg });
        onNotify('info', msg);
      } else if (action === 'start') {
        const msg = 'Telegram ulanishi ishga tushirildi.';
        setFeedback({ tone: 'success', message: msg });
        onNotify('success', msg);
      } else {
        const msg = 'Telegram ulanishi vaqtincha to‘xtatildi.';
        setFeedback({ tone: 'warning', message: msg });
        onNotify('info', msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <SettingsSkeleton />;
  }

  const cardStateKey = tgConnected ? `connected-${tgOnline}` : `disconnected-${step}`;
  const accountDisplayName = tg?.accountName?.trim() || 'Telegram akkaunt';

  const telegramBtnBaseClass =
    'inline-flex items-center justify-center gap-2.5 rounded-[16px] bg-gradient-to-r from-[#0088CC] via-[#1B9AD6] to-[#229ED9] px-6 text-[15px] font-semibold tracking-[0.01em] text-white shadow-[0_14px_34px_-10px_rgba(0,136,204,0.72),inset_0_1px_0_rgba(255,255,255,0.22)] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:brightness-110 hover:shadow-[0_18px_40px_-10px_rgba(42,171,238,0.68),inset_0_1px_0_rgba(255,255,255,0.28)] active:translate-y-0 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 whitespace-nowrap';

  return (
    <div className="relative mx-auto w-full max-w-[760px] px-1 py-4 sm:py-8">
      {/* Telegram Brand Ambient Gradient Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 left-1/2 -z-10 h-[460px] w-[min(940px,100vw)] -translate-x-1/2"
        style={{
          backgroundImage:
            'radial-gradient(46% 52% at 50% 30%, rgba(0,136,204,0.28), transparent 72%), radial-gradient(36% 42% at 72% 48%, rgba(34,158,217,0.18), transparent 70%)',
        }}
      />

      {/* Page Heading */}
      <header
        className="settings-stagger mb-7 text-center sm:mb-9"
        style={{ animationDelay: '0ms' }}
      >
        <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
          Sozlamalar
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#8E9AA7] sm:text-[15px]">
          Telegram akkauntingizni ulang va boshqaring.
        </p>
      </header>

      <div className="space-y-6">
        {/* Main Telegram Native Connection Card */}
        <section
          className="settings-stagger group relative overflow-hidden rounded-[24px] border border-[#243242] bg-[#17212B] shadow-[0_28px_80px_-24px_rgba(0,0,0,0.88),0_0_0_1px_rgba(42,171,238,0.06)_inset] transition-all duration-200 ease-out hover:border-[#229ED9]/40"
          style={{ animationDelay: '60ms' }}
        >
          {/* Telegram Blue Header Wash */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-[#0088CC]/22 via-[#229ED9]/08 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-[#2AABEE]/70 to-transparent"
          />

          <div
            key={cardStateKey}
            className="settings-stagger relative px-6 py-8 sm:px-12 sm:py-11"
          >
            {/* Card Top Status & Emblem */}
            <div className="flex flex-col items-center text-center">
              <div className="mb-6 flex items-center gap-3">
                <StatusIndicator
                  connected={tgConnected}
                  online={tgOnline}
                  hasError={hasError}
                />
              </div>

              {/* Large Official Telegram Brand Logo (96px) with Glow & Loading Pulse */}
              <div className="relative mb-6">
                <div
                  aria-hidden="true"
                  className={`tg-glow-pulse absolute -inset-3.5 rounded-full blur-2xl transition-colors duration-300 ${
                    tgConnected
                      ? 'bg-[#22C55E]/32'
                      : hasError
                      ? 'bg-[#F59E0B]/28'
                      : 'bg-[#229ED9]/48'
                  }`}
                />
                <div
                  className={`relative flex h-24 w-24 items-center justify-center rounded-full shadow-[0_18px_42px_-12px_rgba(0,136,204,0.85)] ring-2 ring-[#2AABEE]/35 transition-transform duration-200 ease-out ${
                    submitting ? 'tg-logo-loading' : 'group-hover:scale-[1.04]'
                  }`}
                >
                  <TelegramLogo className="h-24 w-24" />
                  {step === 'code' && !tgConnected && codeJustSent && (
                    <span
                      aria-hidden="true"
                      className="tg-code-sent-pop absolute -right-1 -bottom-1 flex h-8 w-8 items-center justify-center rounded-full bg-[#22C55E] text-white shadow-[0_6px_16px_-2px_rgba(34,197,94,0.75)] ring-4 ring-[#17212B]"
                    >
                      <Check className="h-4 w-4 stroke-[3]" />
                    </span>
                  )}
                </div>
              </div>

              {/* Title & Description */}
              {!tgConnected && step === 'code' && codeJustSent ? (
                <div className="tg-plane-launch mb-2 inline-flex items-center gap-2 text-sm font-semibold text-[#5EB5F7]">
                  <Send className="h-4 w-4" />
                  <span>Kod yuborildi</span>
                </div>
              ) : null}

              <h2 className="font-display text-[26px] font-bold tracking-tight text-white sm:text-[30px]">
                Telegram ulanishi
              </h2>
              <p className="mt-2.5 max-w-md text-[14px] leading-relaxed text-[#8E9AA7] sm:text-[15px]">
                {tgConnected
                  ? 'Akkauntingiz Telegram orqali muvaffaqiyatli tasdiqlangan va boshqarishga tayyor.'
                  : step === 'phone'
                  ? 'Telefon raqamingizni kiriting — Telegram orqali tasdiqlash kodi yuboriladi.'
                  : step === 'code'
                  ? `${pendingPhoneMasked} raqamiga kelgan tasdiqlash kodini kiriting.`
                  : 'Akkauntingizda yoqilgan ikki bosqichli himoya (2FA) parolini kiriting.'}
              </p>

              {!tgConnected && (
                <div className="mt-5">
                  <StepDots step={step} />
                </div>
              )}
            </div>

            {/* Connected View — Telegram Profile Sheet Style */}
            {tgConnected && tg ? (
              <div className="mx-auto mt-8 w-full max-w-lg space-y-6">
                <div className="overflow-hidden rounded-[20px] border border-[#243242] bg-[#0E1621]/85">
                  {/* Profile Header */}
                  <div className="flex flex-col items-center gap-4 border-b border-[#202C39] px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 flex-col items-center gap-3.5 text-center sm:flex-row sm:text-left">
                      <div className="relative shrink-0">
                        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-[#2AABEE] to-[#0088CC] text-base font-bold text-white shadow-[0_8px_22px_-8px_rgba(0,136,204,0.85)]">
                          {getInitials(accountDisplayName)}
                        </div>
                        <span
                          aria-hidden="true"
                          className={`absolute right-0 bottom-0 h-4 w-4 rounded-full border-[3px] border-[#0E1621] ${
                            tgOnline ? 'bg-[#22C55E]' : 'bg-[#6B7785]'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center justify-center gap-1.5 sm:justify-start">
                          <p className="truncate text-lg font-bold tracking-tight text-white">
                            {accountDisplayName}
                          </p>
                          <BadgeCheck
                            className="h-5 w-5 shrink-0 text-[#2AABEE]"
                            aria-label="Tasdiqlangan Telegram akkaunt"
                          />
                        </div>
                        <p className="mt-0.5 text-xs font-medium text-[#8E9AA7]">
                          {tgOnline ? 'Tarmoqda · faol' : 'Ulangan · kutilmoqda'}
                        </p>
                      </div>
                    </div>

                    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[#4ADE80] whitespace-nowrap">
                      <CheckCircle2 className="h-4 w-4" />
                      Tasdiqlangan
                    </span>
                  </div>

                  {/* Telegram Info Rows */}
                  <dl className="divide-y divide-[#202C39] text-sm">
                    {tg.username ? (
                      <div className="flex items-center justify-between gap-4 px-6 py-3.5">
                        <dt className="flex items-center gap-2.5 text-[#8E9AA7]">
                          <AtSign className="h-4 w-4 text-[#5EB5F7]" />
                          Foydalanuvchi nomi
                        </dt>
                        <dd className="truncate font-semibold text-[#5EB5F7]">
                          {tg.username.startsWith('@') ? tg.username : `@${tg.username}`}
                        </dd>
                      </div>
                    ) : null}

                    {tg.phoneMasked ? (
                      <div className="flex items-center justify-between gap-4 px-6 py-3.5">
                        <dt className="flex items-center gap-2.5 text-[#8E9AA7]">
                          <Phone className="h-4 w-4 text-[#5EB5F7]" />
                          Telefon raqami
                        </dt>
                        <dd className="font-mono text-[13px] font-medium tabular-nums text-white">
                          {tg.phoneMasked}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </div>

                {feedback && <FeedbackBanner feedback={feedback} />}

                {/* Action Buttons */}
                <div className="flex flex-col gap-3 sm:flex-row">
                  {tgOnline ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleControl('stop')}
                      className="inline-flex h-[52px] flex-1 items-center justify-center gap-2.5 rounded-[16px] border border-[#F59E0B]/40 bg-[#F59E0B]/12 px-6 text-sm font-semibold text-[#FCD34D] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:bg-[#F59E0B]/20 active:translate-y-0 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-55 whitespace-nowrap"
                    >
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Square className="h-4 w-4 fill-current" />
                      )}
                      To‘xtatish
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleControl('start')}
                      className={`${telegramBtnBaseClass} h-[52px] flex-1`}
                    >
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Play className="h-4 w-4 fill-current" />
                      )}
                      Ishga tushirish
                    </button>
                  )}

                  {!confirmDisconnect ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setConfirmDisconnect(true)}
                      className="inline-flex h-[52px] flex-1 items-center justify-center gap-2.5 rounded-[16px] border border-red-500/45 bg-transparent px-6 text-sm font-semibold text-red-400 transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-red-500 hover:bg-red-500 hover:text-white active:translate-y-0 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-55 whitespace-nowrap"
                    >
                      <Unplug className="h-4 w-4" />
                      Akkauntni uzish
                    </button>
                  ) : (
                    <div className="flex flex-1 gap-2.5">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleControl('disconnect')}
                        className="inline-flex h-[52px] flex-1 items-center justify-center gap-1.5 rounded-[16px] bg-red-500 px-5 text-sm font-semibold text-white transition-all duration-200 ease-out hover:bg-red-600 active:scale-[0.97] disabled:opacity-55 whitespace-nowrap"
                      >
                        {submitting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          'Ha, uzish'
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => setConfirmDisconnect(false)}
                        className="inline-flex h-[52px] items-center justify-center rounded-[16px] border border-[#2B3948] bg-[#0E1621] px-5 text-sm font-medium text-[#D1DAE3] transition-all duration-200 ease-out hover:bg-[#1E2B38] active:scale-[0.97] whitespace-nowrap"
                      >
                        Bekor
                      </button>
                    </div>
                  )}
                </div>

                <p className="flex items-center justify-center gap-1.5 text-center text-xs text-[#6C7A89]">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  Sessiyangiz himoyalangan va shifrlangan holda saqlanadi
                </p>
              </div>
            ) : (
              /* Disconnected Multi-Step Native Telegram Login Form */
              <div className="mx-auto mt-8 w-full max-w-[400px]">
                {step === 'phone' && (
                  <form onSubmit={handleSendCode} className="space-y-4">
                    <div className="group/field relative">
                      <Phone className="pointer-events-none absolute top-1/2 left-4 h-[19px] w-[19px] -translate-y-1/2 text-[#6C7A89] transition-colors duration-200 group-focus-within/field:text-[#2AABEE]" />
                      <input
                        id="tg-phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(formatPhoneInput(e.target.value))}
                        placeholder=" "
                        className="peer h-[58px] w-full rounded-[14px] border border-[#2B3948] bg-[#0E1621] pr-4 pl-12 pt-4 pb-1 font-mono text-[16px] tracking-wide tabular-nums text-white transition-all duration-200 ease-out placeholder:text-transparent hover:border-[#3A4D61] focus:border-[#229ED9] focus:bg-[#0B121B] focus:shadow-[0_0_0_3.5px_rgba(34,158,217,0.22)] focus:outline-none"
                      />
                      <label
                        htmlFor="tg-phone"
                        className="pointer-events-none absolute top-1/2 left-12 origin-left -translate-y-1/2 text-[15px] text-[#7D8B99] transition-all duration-200 ease-out peer-focus:top-3 peer-focus:translate-y-0 peer-focus:text-[11px] peer-focus:font-semibold peer-focus:text-[#2AABEE] peer-[:not(:placeholder-shown)]:top-3 peer-[:not(:placeholder-shown)]:translate-y-0 peer-[:not(:placeholder-shown)]:text-[11px] peer-[:not(:placeholder-shown)]:font-medium peer-[:not(:placeholder-shown)]:text-[#8E9AA7]"
                      >
                        Telefon raqami (+998 90 123 45 67)
                      </label>
                    </div>

                    {feedback && <FeedbackBanner feedback={feedback} />}

                    <button
                      type="submit"
                      disabled={submitting}
                      className={`${telegramBtnBaseClass} h-[54px] w-full`}
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4.5 w-4.5 animate-spin" />
                          Kod yuborilmoqda...
                        </>
                      ) : (
                        <>
                          <span>Saqlash va ulash</span>
                          <Send className="h-4 w-4" />
                        </>
                      )}
                    </button>
                  </form>
                )}

                {step === 'code' && (
                  <form onSubmit={handleVerifyCode} className="space-y-4">
                    <div className="group/field relative">
                      <ShieldCheck className="pointer-events-none absolute top-1/2 left-4 h-[19px] w-[19px] -translate-y-1/2 text-[#6C7A89] transition-colors duration-200 group-focus-within/field:text-[#2AABEE]" />
                      <input
                        id="tg-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        autoFocus
                        maxLength={6}
                        value={codeInput}
                        onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder=" "
                        className="peer h-[58px] w-full rounded-[14px] border border-[#2B3948] bg-[#0E1621] pr-4 pl-12 pt-4 pb-1 font-mono text-[20px] tracking-[0.32em] tabular-nums text-white transition-all duration-200 ease-out placeholder:text-transparent hover:border-[#3A4D61] focus:border-[#229ED9] focus:bg-[#0B121B] focus:shadow-[0_0_0_3.5px_rgba(34,158,217,0.22)] focus:outline-none"
                      />
                      <label
                        htmlFor="tg-code"
                        className="pointer-events-none absolute top-1/2 left-12 origin-left -translate-y-1/2 text-[15px] text-[#7D8B99] transition-all duration-200 ease-out peer-focus:top-3 peer-focus:translate-y-0 peer-focus:text-[11px] peer-focus:font-semibold peer-focus:text-[#2AABEE] peer-[:not(:placeholder-shown)]:top-3 peer-[:not(:placeholder-shown)]:translate-y-0 peer-[:not(:placeholder-shown)]:text-[11px] peer-[:not(:placeholder-shown)]:font-medium peer-[:not(:placeholder-shown)]:text-[#8E9AA7]"
                      >
                        Tasdiqlash kodi
                      </label>
                    </div>

                    {feedback && <FeedbackBanner feedback={feedback} />}

                    <button
                      type="submit"
                      disabled={submitting}
                      className={`${telegramBtnBaseClass} h-[54px] w-full`}
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4.5 w-4.5 animate-spin" />
                          Tekshirilmoqda...
                        </>
                      ) : (
                        <>
                          <span>Kodni tasdiqlash</span>
                          <CheckCircle2 className="h-4 w-4" />
                        </>
                      )}
                    </button>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={resetLoginFlow}
                        className="inline-flex items-center gap-1.5 font-medium text-[#8E9AA7] transition-colors duration-200 hover:text-white whitespace-nowrap"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Raqamni o‘zgartirish
                      </button>
                      <button
                        type="button"
                        disabled={submitting || resendSeconds > 0}
                        onClick={() => void handleSendCode()}
                        className="inline-flex items-center gap-1.5 font-medium text-[#5EB5F7] transition-colors duration-200 hover:text-white disabled:cursor-not-allowed disabled:text-[#5B6875] whitespace-nowrap"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {resendSeconds > 0
                          ? `Qayta yuborish (${resendSeconds}s)`
                          : 'Kodni qayta yuborish'}
                      </button>
                    </div>
                  </form>
                )}

                {step === 'password' && (
                  <form onSubmit={handleVerifyPassword} className="space-y-4">
                    <div className="group/field relative">
                      <Lock className="pointer-events-none absolute top-1/2 left-4 h-[19px] w-[19px] -translate-y-1/2 text-[#6C7A89] transition-colors duration-200 group-focus-within/field:text-[#2AABEE]" />
                      <input
                        id="tg-2fa"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        autoFocus
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        placeholder=" "
                        className="peer h-[58px] w-full rounded-[14px] border border-[#2B3948] bg-[#0E1621] pr-12 pl-12 pt-4 pb-1 text-[15px] text-white transition-all duration-200 ease-out placeholder:text-transparent hover:border-[#3A4D61] focus:border-[#229ED9] focus:bg-[#0B121B] focus:shadow-[0_0_0_3.5px_rgba(34,158,217,0.22)] focus:outline-none"
                      />
                      <label
                        htmlFor="tg-2fa"
                        className="pointer-events-none absolute top-1/2 left-12 origin-left -translate-y-1/2 text-[15px] text-[#7D8B99] transition-all duration-200 ease-out peer-focus:top-3 peer-focus:translate-y-0 peer-focus:text-[11px] peer-focus:font-semibold peer-focus:text-[#2AABEE] peer-[:not(:placeholder-shown)]:top-3 peer-[:not(:placeholder-shown)]:translate-y-0 peer-[:not(:placeholder-shown)]:text-[11px] peer-[:not(:placeholder-shown)]:font-medium peer-[:not(:placeholder-shown)]:text-[#8E9AA7]"
                      >
                        Ikki bosqichli parol (2FA)
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Parolni yashirish' : 'Parolni ko‘rsatish'}
                        className="absolute top-1/2 right-2.5 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-xl text-[#8E9AA7] transition-colors hover:bg-[#1E2B38] hover:text-white"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>

                    {feedback && <FeedbackBanner feedback={feedback} />}

                    <button
                      type="submit"
                      disabled={submitting}
                      className={`${telegramBtnBaseClass} h-[54px] w-full`}
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4.5 w-4.5 animate-spin" />
                          Tasdiqlanmoqda...
                        </>
                      ) : (
                        <>
                          <span>Tasdiqlash va ulash</span>
                          <CheckCircle2 className="h-4 w-4" />
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={resetLoginFlow}
                      className="inline-flex w-full items-center justify-center gap-1.5 pt-1 text-xs font-medium text-[#8E9AA7] transition-colors duration-200 hover:text-white"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Boshidan boshlash
                    </button>
                  </form>
                )}

                <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-xs text-[#6C7A89]">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  Sessiyangiz himoyalangan va shifrlangan holda saqlanadi
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Upcoming Integrations Grid */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <section
            aria-disabled="true"
            className="settings-stagger group relative cursor-not-allowed overflow-hidden rounded-[22px] border border-[#243242] bg-[#17212B]/75 p-6 opacity-80 shadow-[0_18px_48px_-24px_rgba(0,0,0,0.75)] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#304256] hover:opacity-95"
            style={{ animationDelay: '120ms' }}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="relative">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-1.5 rounded-2xl bg-[#D62976]/22 blur-lg"
                />
                <div className="relative h-14 w-14 overflow-hidden rounded-2xl opacity-85 shadow-lg shadow-[#D62976]/25 ring-1 ring-white/15 transition-transform duration-200 ease-out group-hover:scale-105">
                  <InstagramLogo className="h-14 w-14" />
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center text-[11px] font-semibold tracking-wide text-[#8E9AA7] whitespace-nowrap">
                Tez orada
              </span>
            </div>
            <div className="mt-5">
              <h3 className="font-display text-lg font-bold tracking-tight text-slate-200">
                Instagram ulanishi
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#8E9AA7]">
                Direct xabarlar va izohlarni boshqarish imkoniyati tez kunda qo‘shiladi.
              </p>
            </div>
          </section>

          <section
            aria-disabled="true"
            className="settings-stagger group relative cursor-not-allowed overflow-hidden rounded-[22px] border border-[#243242] bg-[#17212B]/75 p-6 opacity-80 shadow-[0_18px_48px_-24px_rgba(0,0,0,0.75)] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#304256] hover:opacity-95"
            style={{ animationDelay: '180ms' }}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="relative">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-1.5 rounded-2xl bg-[#FF0000]/20 blur-lg"
                />
                <div className="relative h-14 w-14 overflow-hidden rounded-2xl opacity-85 shadow-lg shadow-[#FF0000]/25 ring-1 ring-white/15 transition-transform duration-200 ease-out group-hover:scale-105">
                  <YouTubeLogo className="h-14 w-14" />
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center text-[11px] font-semibold tracking-wide text-[#8E9AA7] whitespace-nowrap">
                Tez orada
              </span>
            </div>
            <div className="mt-5">
              <h3 className="font-display text-lg font-bold tracking-tight text-slate-200">
                YouTube ulanishi
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#8E9AA7]">
                Kanal izohlariga aqlli javob berish imkoniyati tez kunda qo‘shiladi.
              </p>
            </div>
          </section>
        </div>

        {/* ElevenLabs Speech-to-Text (STT) Settings Card */}
        <ElevenLabsSttCard />
      </div>
    </div>
  );
}

function ElevenLabsSttCard() {
  const [loading, setLoading] = useState(true);
  const [isConfigured, setIsConfigured] = useState(false);
  const [maskedKey, setMaskedKey] = useState('');
  const [sttModel, setSttModel] = useState('scribe_v1');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    const res = await fetchElevenLabsSettings();
    if (res.ok) {
      setIsConfigured(res.isConfigured);
      setMaskedKey(res.maskedKey);
      setSttModel(res.sttModel || 'scribe_v1');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = apiKeyInput.trim();
    if (!trimmed && !isConfigured) {
      setFeedback({ tone: 'warning', message: 'Saqlash uchun ElevenLabs API kalitini kiriting.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    const res = await saveElevenLabsSettings({
      ...(trimmed ? { apiKey: trimmed } : {}),
      sttModel,
    });
    setSaving(false);
    if (!res.ok) {
      setFeedback({ tone: 'error', message: res.message || 'Saqlashda xatolik yuz berdi.' });
      return;
    }
    setIsConfigured(res.isConfigured);
    setMaskedKey(res.maskedKey);
    setSttModel(res.sttModel);
    setApiKeyInput('');
    setShowKey(false);
    setFeedback({
      tone: 'success',
      message: res.message || 'ElevenLabs STT sozlamalari DB ga saqlandi.',
    });
  };

  const handleTest = async () => {
    setTesting(true);
    setFeedback(null);
    const candidate = apiKeyInput.trim() || undefined;
    const res = await testElevenLabsSettings(candidate);
    setTesting(false);
    setFeedback({
      tone: res.ok ? 'success' : 'error',
      message: res.message,
    });
  };

  return (
    <section
      className="settings-stagger mt-6 relative overflow-hidden rounded-[22px] border border-[#243242] bg-[#17212B]/90 p-6 sm:p-7 shadow-[0_18px_48px_-24px_rgba(0,0,0,0.75)]"
      style={{ animationDelay: '210ms' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#2AABEE]/15 text-[#2AABEE] ring-1 ring-[#2AABEE]/30">
            <Mic className="h-6 w-6" />
          </div>
          <div>
            <h3 className="font-display text-lg font-bold tracking-tight text-slate-100">
              Ovozni tanish (ElevenLabs STT)
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-[#8E9AA7]">
              Barcha 4 ta agent bilan ovozli muloqotda foydalanuvchi nutqini matnga aylantirish uchun ishlatiladi.
            </p>
          </div>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${
            loading
              ? 'border-slate-700 bg-slate-800/70 text-slate-400'
              : isConfigured
                ? 'border-[#22C55E]/35 bg-[#22C55E]/12 text-[#86EFAC]'
                : 'border-[#F59E0B]/35 bg-[#F59E0B]/12 text-[#FDE68A]'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              loading ? 'bg-slate-400' : isConfigured ? 'bg-[#4ADE80]' : 'bg-[#FBBF24]'
            }`}
          />
          {loading
            ? 'Tekshirilmoqda…'
            : isConfigured
              ? `Ulangan: ${maskedKey || '••••'}`
              : 'Sozlanmagan'}
        </span>
      </div>

      <form onSubmit={handleSave} className="mt-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-8 space-y-1.5">
            <label
              htmlFor="elevenlabs-api-key"
              className="block text-xs font-medium text-[#8E9AA7]"
            >
              ElevenLabs API kaliti (DB da shifrlangan holda saqlanadi)
            </label>
            <div className="relative">
              <input
                id="elevenlabs-api-key"
                type={showKey ? 'text' : 'password'}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={
                  isConfigured
                    ? `Yangi kalit kiriting (joriy: ${maskedKey})`
                    : 'sk_... ElevenLabs API kalitini kiriting'
                }
                autoComplete="off"
                className="h-11 w-full rounded-[14px] border border-[#243242] bg-[#0E1621] pl-3.5 pr-11 font-mono text-sm text-slate-100 placeholder:text-[#5B6B7C] focus:border-[#2AABEE] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? 'Kalitni yashirish' : 'Kalitni ko‘rsatish'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#8E9AA7] hover:bg-white/5 hover:text-slate-100"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="sm:col-span-4 space-y-1.5">
            <label
              htmlFor="elevenlabs-stt-model"
              className="block text-xs font-medium text-[#8E9AA7]"
            >
              STT Modeli
            </label>
            <select
              id="elevenlabs-stt-model"
              value={sttModel}
              onChange={(e) => setSttModel(e.target.value)}
              className="h-11 w-full rounded-[14px] border border-[#243242] bg-[#0E1621] px-3.5 font-mono text-sm text-slate-100 focus:border-[#2AABEE] focus:outline-none"
            >
              <option value="scribe_v1">scribe_v1 (Tavsiya etiladi)</option>
              <option value="scribe_v1_experimental">scribe_v1_experimental</option>
              <option value="scribe_v2">scribe_v2</option>
            </select>
          </div>
        </div>

        {feedback && <FeedbackBanner feedback={feedback} />}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-[#6E7F91]">
            Kalit kiritilmasa yoki limiti tugasa, tizim avtomatik Gemini STT zaxirasiga o‘tadi.
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={testing || saving || (!isConfigured && !apiKeyInput.trim())}
              onClick={() => void handleTest()}
              className="inline-flex h-10 items-center gap-2 rounded-[12px] border border-[#2D3E52] bg-[#1E2C3A] px-4 text-xs font-semibold text-slate-200 transition hover:bg-[#253647] disabled:opacity-50"
            >
              {testing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-[#2AABEE]" />
              )}
              Tekshirish (Test)
            </button>
            <button
              type="submit"
              disabled={saving || testing}
              className="inline-flex h-10 items-center gap-2 rounded-[12px] bg-[#2AABEE] px-4 text-xs font-semibold text-white shadow-sm shadow-[#2AABEE]/25 transition hover:bg-[#229ED9] disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Saqlash
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}

function FeedbackBanner({ feedback }: { feedback: FeedbackState }) {
  const styles =
    feedback.tone === 'success'
      ? 'border-[#22C55E]/35 bg-[#22C55E]/12 text-[#BBF7D0]'
      : feedback.tone === 'warning'
      ? 'border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#FDE68A]'
      : 'border-[#EF4444]/40 bg-[#EF4444]/12 text-[#FECACA]';

  const iconWrap =
    feedback.tone === 'success'
      ? 'bg-[#22C55E]/20 text-[#4ADE80]'
      : feedback.tone === 'warning'
      ? 'bg-[#F59E0B]/20 text-[#FBBF24]'
      : 'bg-[#EF4444]/20 text-[#F87171]';

  const Icon = feedback.tone === 'success' ? CheckCircle2 : AlertTriangle;

  return (
    <div
      role="status"
      className={`settings-stagger flex items-center gap-3 rounded-[14px] border px-4 py-3 text-[13px] font-medium leading-snug ${styles}`}
    >
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${iconWrap}`}
      >
        <Icon className="h-4 w-4" />
      </span>
      <span>{feedback.message}</span>
    </div>
  );
}
