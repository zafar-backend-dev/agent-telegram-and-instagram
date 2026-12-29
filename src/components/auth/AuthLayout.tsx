import React from 'react';
import { NavLink } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { AgentLogo } from '../ui/Controls';

export function GoogleIcon({ className }: { className?: string }) {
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

export function SuccessCheckAnimation({
  label,
  subtitle = 'Virtual ofisga yo‘naltirilmoqda...',
}: {
  label: string;
  subtitle?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-6 text-center">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/18 ring-2 ring-emerald-400/50 shadow-[0_0_28px_-6px_rgba(16,185,129,0.7)] animate-[pulse_1.8s_ease-in-out_infinite]">
        <svg className="h-9 w-9 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <p className="font-display text-lg font-semibold text-slate-50">{label}</p>
      <p className="mt-1 text-xs text-slate-400">{subtitle}</p>
    </div>
  );
}

export function AuthLayout({
  title,
  subtitle,
  showTabs = true,
  children,
}: {
  title: string;
  subtitle: string;
  showTabs?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen w-full items-center justify-center px-4 py-8 sm:py-12">
      {/* Ambient gradient backdrop */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-24 left-[12%] h-96 w-96 rounded-full bg-cyan-500/14 blur-[120px]" />
        <div className="absolute right-[10%] -bottom-24 h-96 w-96 rounded-full bg-purple-600/14 blur-[120px]" />
      </div>

      <div className="view-enter glass-panel relative w-full max-w-[468px] rounded-[24px] p-6 shadow-2xl sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <AgentLogo alt="Agent" className="mb-3.5 h-13 w-13 rounded-2xl" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-50 sm:text-[26px]">
            {title}
          </h1>
          <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-slate-400">
            {subtitle}
          </p>
        </div>

        {showTabs ? (
          <div className="mb-6 grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-950/75 p-1 ring-1 ring-slate-800/80">
            <NavLink
              to="/login"
              className={({ isActive }) =>
                `rounded-xl py-2.5 text-center text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-gradient-to-r from-cyan-500/25 to-purple-500/20 text-cyan-100 ring-1 ring-cyan-400/40 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100'
                }`
              }
            >
              Kirish
            </NavLink>
            <NavLink
              to="/signup"
              className={({ isActive }) =>
                `rounded-xl py-2.5 text-center text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-gradient-to-r from-cyan-500/25 to-purple-500/20 text-cyan-100 ring-1 ring-cyan-400/40 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100'
                }`
              }
            >
              Ro‘yxatdan o‘tish
            </NavLink>
          </div>
        ) : null}

        {children}

        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-cyan-400/80" />
          <span>Har bir foydalanuvchi ma’lumotlari shifrlangan va himoyalangan</span>
        </div>
      </div>
    </div>
  );
}
