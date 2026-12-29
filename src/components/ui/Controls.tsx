import React, { useEffect, useId, useState } from 'react';
import { Check, AlertTriangle, Info, X, Bot } from 'lucide-react';
import agentLogoSrc from '../../assets/images/agent_logo_1798478828890.jpg';

export interface ToastItem {
  id: string;
  tone: 'success' | 'error' | 'info';
  message: string;
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 disabled:cursor-not-allowed disabled:opacity-50 ${
        checked
          ? 'border-cyan-400/50 bg-gradient-to-r from-cyan-500 to-purple-500 shadow-[0_0_16px_-2px_rgba(34,211,238,0.55)]'
          : 'border-slate-700/80 bg-slate-900/90'
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

export function SectionHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-50 sm:text-3xl">
          {title}
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-400">
          {description}
        </p>
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

export function TelegramLogo({
  className = 'h-4 w-4',
  variant = 'brand',
}: {
  className?: string;
  variant?: 'brand' | 'mono';
}) {
  const gradId = `tg-grad-${useId().replace(/:/g, '')}`;

  if (variant === 'mono') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <path d="M21.93 4.32c.24-1.02-.72-1.85-1.69-1.45L2.79 10.04c-.94.39-.88 1.75.1 2.05l4.47 1.38 1.73 5.56c.29.93 1.48 1.15 2.08.39l2.49-3.13 4.74 3.47c.8.59 1.94.15 2.15-.82l1.38-14.62ZM8.86 12.83l9.29-5.82c.22-.14.44.16.25.33l-7.55 6.97-.3 3.4-1.69-4.88Z" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#37AEE2" />
          <stop offset="100%" stopColor="#1E96C8" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="12" fill={`url(#${gradId})`} />
      <path
        fill="#FFFFFF"
        d="M5.44 11.74c3.47-1.51 5.79-2.51 6.95-2.99 3.31-1.38 4-1.62 4.45-1.63.1 0 .32.02.46.14.12.1.15.23.17.32.02.09.04.31.02.48-.18 1.91-.97 6.54-1.37 8.68-.17.9-.5 1.21-.82 1.24-.7.06-1.23-.46-1.91-.9-1.06-.7-1.66-1.13-2.69-1.81-1.19-.78-.42-1.21.26-1.91.18-.18 3.25-2.98 3.31-3.23.01-.03.01-.15-.06-.21-.07-.06-.18-.04-.25-.02-.11.02-1.83 1.16-5.17 3.42-.49.34-.93.5-1.33.49-.44-.01-1.28-.25-1.91-.45-.77-.25-1.38-.38-1.33-.81.03-.22.33-.45.9-.68Z"
      />
    </svg>
  );
}

export function AgentLogo({
  alt = 'Agent',
  className = 'h-11 w-11 rounded-xl',
}: {
  alt?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center bg-gradient-to-br from-cyan-500/25 via-slate-900 to-purple-500/30 text-cyan-300 ring-1 ring-cyan-400/35 ${className}`}
        role="img"
        aria-label={alt}
      >
        <Bot className="h-1/2 w-1/2" />
      </div>
    );
  }

  return (
    <img
      src={agentLogoSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`shrink-0 object-cover ring-1 ring-cyan-400/30 shadow-[0_0_24px_-6px_rgba(34,211,238,0.55)] ${className}`}
    />
  );
}

export function AvatarFrame({
  src,
  alt,
  className = 'h-12 w-12 rounded-xl',
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return <AgentLogo alt={alt} className={className} />;
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`shrink-0 object-cover ${className}`}
    />
  );
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2.5 pl-4"
    >
      {toasts.map((toast) => {
        const icon =
          toast.tone === 'success' ? (
            <Check className="h-4 w-4 shrink-0 text-cyan-300" />
          ) : toast.tone === 'error' ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-300" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-purple-300" />
          );

        return (
          <div
            key={toast.id}
            className="pointer-events-auto view-enter glass-panel flex items-start gap-3 rounded-xl px-4 py-3 shadow-2xl"
          >
            <div className="mt-0.5">{icon}</div>
            <p className="min-w-0 flex-1 text-sm leading-snug text-slate-100">
              {toast.message}
            </p>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Yopish"
              className="rounded-md p-0.5 text-slate-400 transition-colors hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function ModalShell({
  open,
  title,
  description,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#03050b]/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="view-enter glass-panel relative w-full max-w-lg rounded-2xl p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-50">
              {title}
            </h2>
            {description ? (
              <p className="mt-1 text-sm text-slate-400">{description}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
