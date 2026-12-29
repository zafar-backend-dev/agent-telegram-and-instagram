import React, { useState } from 'react';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';

interface FloatingInputProps {
  id: string;
  label: string;
  type?: 'text' | 'email' | 'password' | 'date';
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string | null;
  disabled?: boolean;
  max?: string;
  autoComplete?: string;
  rightSlot?: React.ReactNode;
  icon?: React.ReactNode;
}

export function FloatingInput({
  id,
  label,
  type = 'text',
  value,
  onChange,
  placeholder = ' ',
  error,
  disabled,
  max,
  autoComplete,
  rightSlot,
  icon,
}: FloatingInputProps) {
  const [focused, setFocused] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = type === 'password';
  const inputType = isPassword ? (showPassword ? 'text' : 'password') : type;
  const raised = focused || value.length > 0 || type === 'date';

  return (
    <div className="space-y-1.5">
      <div className="relative">
        {icon ? (
          <div className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-400">
            {icon}
          </div>
        ) : null}

        <input
          id={id}
          type={inputType}
          value={value}
          disabled={disabled}
          max={max}
          autoComplete={autoComplete}
          placeholder={focused ? placeholder : ' '}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(e.target.value)}
          className={`peer w-full rounded-2xl bg-slate-950/65 px-4 pt-5 pb-2 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition-all duration-150 disabled:opacity-60 ${
            icon ? 'pl-10' : ''
          } ${isPassword || rightSlot ? 'pr-11' : ''} ${
            error
              ? 'border border-rose-400/75 shadow-[0_0_0_3px_rgba(244,63,94,0.14)]'
              : focused
              ? 'border border-cyan-400/80 shadow-[0_0_0_3px_rgba(34,211,238,0.16)]'
              : 'border border-slate-700/75 hover:border-slate-600'
          }`}
        />

        <label
          htmlFor={id}
          className={`pointer-events-none absolute transition-all duration-150 ${
            icon ? 'left-10' : 'left-4'
          } ${
            raised
              ? 'top-1.5 text-[10px] font-medium tracking-wide uppercase'
              : 'top-1/2 -translate-y-1/2 text-sm'
          } ${
            error
              ? 'text-rose-300'
              : focused
              ? 'text-cyan-300'
              : 'text-slate-400'
          }`}
        >
          {label}
        </label>

        {isPassword ? (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? 'Parolni yashirish' : 'Parolni ko‘rsatish'}
            className="absolute top-1/2 right-3 -translate-y-1/2 rounded-lg p-1 text-slate-400 transition hover:bg-white/5 hover:text-slate-200"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        ) : rightSlot ? (
          <div className="absolute top-1/2 right-3 -translate-y-1/2">{rightSlot}</div>
        ) : null}
      </div>

      {error ? (
        <p className="flex items-center gap-1.5 px-1 text-xs text-rose-300">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
