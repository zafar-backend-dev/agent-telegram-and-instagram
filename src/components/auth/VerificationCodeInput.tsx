import React, { useRef } from 'react';

export function VerificationCodeInput({
  value,
  onChange,
  disabled,
  hasError,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  hasError?: boolean;
}) {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');

  const setDigitAt = (index: number, char: string) => {
    const cleanChar = char.replace(/\D/g, '').slice(-1);
    const nextDigits = [...digits];
    nextDigits[index] = cleanChar;
    onChange(nextDigits.join(''));
    if (cleanChar && index < 5) {
      inputsRef.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputsRef.current[index - 1]?.focus();
    }
    if (e.key === 'ArrowLeft' && index > 0) {
      inputsRef.current[index - 1]?.focus();
    }
    if (e.key === 'ArrowRight' && index < 5) {
      inputsRef.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    onChange(pasted);
    const focusIdx = Math.min(pasted.length, 5);
    inputsRef.current[focusIdx]?.focus();
  };

  return (
    <div className="grid grid-cols-6 gap-2 sm:gap-2.5" role="group" aria-label="6 xonali tasdiqlash kodi">
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(el) => {
            inputsRef.current[index] = el;
          }}
          type="text"
          inputMode="numeric"
          maxLength={1}
          value={digit}
          disabled={disabled}
          aria-label={`Kodning ${index + 1}-raqami`}
          onChange={(e) => setDigitAt(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={handlePaste}
          className={`h-13 w-full rounded-2xl bg-slate-950/75 text-center font-mono text-xl font-bold text-cyan-200 outline-none transition-all sm:h-14 sm:text-2xl ${
            hasError
              ? 'border border-rose-400/80 shadow-[0_0_0_3px_rgba(244,63,94,0.16)]'
              : 'border border-slate-700/80 focus:border-cyan-400 focus:shadow-[0_0_0_3px_rgba(34,211,238,0.18)]'
          } disabled:cursor-not-allowed disabled:opacity-40`}
        />
      ))}
    </div>
  );
}
