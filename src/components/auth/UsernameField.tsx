import React, { useEffect, useState } from 'react';
import { AtSign, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { FloatingInput } from './FloatingInput';
import { checkUsernameAvailability } from '../../services/authApi';

export type UsernameCheckState = 'idle' | 'invalid' | 'checking' | 'available' | 'taken' | 'error';

const USERNAME_RE = /^[a-zA-Z0-9_]{3,32}$/;

export function UsernameField({
  id = 'username',
  value,
  onChange,
  onStatusChange,
  excludeUserId,
  disabled,
  serverError,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onStatusChange: (status: UsernameCheckState) => void;
  excludeUserId?: string;
  disabled?: boolean;
  serverError?: string | null;
}) {
  const [status, setStatus] = useState<UsernameCheckState>('idle');
  const [feedback, setFeedback] = useState<string>('');

  useEffect(() => {
    const clean = value.trim();
    if (!clean) {
      setStatus('idle');
      setFeedback('');
      onStatusChange('idle');
      return;
    }

    if (!/^[a-zA-Z0-9_]+$/.test(clean)) {
      setStatus('invalid');
      setFeedback('Faqat harflar, raqamlar va _ ishlatilishi mumkin');
      onStatusChange('invalid');
      return;
    }

    if (clean.length < 3 || !USERNAME_RE.test(clean)) {
      setStatus('invalid');
      setFeedback('Username kamida 3 belgi bo‘lishi kerak');
      onStatusChange('invalid');
      return;
    }

    setStatus('checking');
    setFeedback('Tekshirilmoqda...');
    onStatusChange('checking');

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void checkUsernameAvailability(clean, excludeUserId).then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          setStatus('error');
          setFeedback(res.message);
          onStatusChange('error');
          return;
        }
        if (res.available) {
          setStatus('available');
          setFeedback('Bu username mavjud');
          onStatusChange('available');
        } else {
          setStatus('taken');
          setFeedback('Bu username allaqachon band');
          onStatusChange('taken');
        }
      });
    }, 500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [value, excludeUserId, onStatusChange]);

  const errorText =
    serverError ||
    (status === 'invalid' || status === 'taken' || status === 'error' ? feedback : null);

  return (
    <div className="space-y-1">
      <FloatingInput
        id={id}
        label="Username"
        value={value}
        disabled={disabled}
        autoComplete="username"
        icon={<AtSign className="h-4 w-4" />}
        onChange={(v) => onChange(v.replace(/\s+/g, ''))}
        error={errorText}
        rightSlot={
          status === 'checking' ? (
            <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
          ) : status === 'available' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          ) : status === 'taken' || status === 'invalid' ? (
            <XCircle className="h-4 w-4 text-rose-400" />
          ) : null
        }
      />
      {status === 'available' && !serverError ? (
        <p className="flex items-center gap-1.5 px-1 text-xs text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>Bu username mavjud</span>
        </p>
      ) : null}
    </div>
  );
}
