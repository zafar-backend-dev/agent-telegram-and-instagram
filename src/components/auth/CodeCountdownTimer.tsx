import React from 'react';
import { Clock, AlertCircle } from 'lucide-react';

export const VERIFICATION_CODE_TOTAL_SEC = 120;

export function formatCountdown(totalSec: number): { short: string; padded: string } {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  const secStr = String(secs).padStart(2, '0');
  const minStr = String(mins).padStart(2, '0');
  return {
    short: `${mins}:${secStr}`,
    padded: `${minStr}:${secStr}`,
  };
}

export function CodeCountdownTimer({
  remainingSec,
  totalSec = VERIFICATION_CODE_TOTAL_SEC,
}: {
  remainingSec: number;
  totalSec?: number;
}) {
  const safeRemaining = Math.max(0, remainingSec);
  const safeTotal = Math.max(1, totalSec);
  const expired = safeRemaining <= 0;
  const urgent = !expired && safeRemaining <= 30;
  const percent = Math.min(100, Math.max(0, (safeRemaining / safeTotal) * 100));
  const { short, padded } = formatCountdown(safeRemaining);

  return (
    <div
      className={`rounded-2xl border px-3.5 py-2.5 transition-colors ${
        expired
          ? 'border-rose-400/40 bg-rose-500/10'
          : urgent
          ? 'border-amber-400/40 bg-amber-500/10'
          : 'border-cyan-400/25 bg-slate-950/65'
      }`}
    >
      <div className="mb-2 flex items-center justify-between gap-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          {expired ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-300" />
          ) : (
            <Clock
              className={`h-3.5 w-3.5 shrink-0 ${
                urgent ? 'text-amber-300' : 'text-cyan-300'
              }`}
            />
          )}
          <span
            className={`truncate font-medium ${
              expired
                ? 'text-rose-200'
                : urgent
                ? 'text-amber-100'
                : 'text-slate-200'
            }`}
          >
            {expired
              ? 'Kod muddati tugadi. Qayta yuborish'
              : `Kod ${short} daqiqa amal qiladi`}
          </span>
        </div>

        <span
          className={`shrink-0 font-mono text-xs font-semibold tabular-nums ${
            expired
              ? 'text-rose-300'
              : urgent
              ? 'text-amber-300'
              : 'text-cyan-300'
          }`}
        >
          {padded}
        </span>
      </div>

      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/80">
        <div
          className={`h-full rounded-full transition-[width,background-color] duration-700 ease-linear ${
            expired
              ? 'bg-rose-400'
              : urgent
              ? 'bg-gradient-to-r from-amber-400 to-rose-400'
              : 'bg-gradient-to-r from-cyan-400 to-purple-500'
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
