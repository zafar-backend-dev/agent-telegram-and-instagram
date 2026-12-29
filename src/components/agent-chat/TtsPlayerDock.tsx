import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type { TtsPlaybackRate, TtsPlayerSnapshot } from '../../services/ttsPlayer';

const SPEEDS: TtsPlaybackRate[] = [1, 1.25, 1.5, 2];

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function getStageLabel(snap: TtsPlayerSnapshot): string {
  const total = snap.totalChunks;
  const current = Math.min(total || 1, snap.currentChunkIndex + 1);
  const ready = snap.readyChunks;

  switch (snap.stage) {
    case 'analyzing':
      return 'Matn tahlil qilinmoqda...';
    case 'chunking':
      return total > 0
        ? `Matn qismlarga ajratildi: ${total} qism`
        : 'Matn qismlarga ajratilmoqda...';
    case 'generating':
      return total > 0
        ? `Audio yaratilmoqda: ${Math.min(ready + 1, total)} / ${total} qism`
        : 'Ovoz yaratilmoqda...';
    case 'buffering':
      return `Keyingi qism tayyorlanmoqda: ${current} / ${total} qism`;
    case 'playing':
      return ready < total
        ? `Audio ijro etilmoqda · ${current}/${total} · Tayyor: ${ready}/${total}`
        : `Audio ijro etilmoqda · ${current} / ${total} qism`;
    case 'paused':
      return `To‘xtatilgan · ${current} / ${total} qism (${formatSec(snap.currentChunkOffsetSec)})`;
    case 'completed':
      return `Barcha qismlar tugadi (${total} / ${total})`;
    case 'error':
      return snap.errorMessage || 'Ovoz yaratishda xatolik yuz berdi.';
    default:
      return '';
  }
}

interface TtsPlayerDockProps {
  snapshot: TtsPlayerSnapshot;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onRestart: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSkipTo: (index: number) => void;
  onRetry: () => void;
  onSpeedChange: (rate: TtsPlaybackRate) => void;
}

export const TtsPlayerDock: React.FC<TtsPlayerDockProps> = ({
  snapshot,
  onPause,
  onResume,
  onStop,
  onRestart,
  onPrev,
  onNext,
  onSkipTo,
  onRetry,
  onSpeedChange,
}) => {
  if (snapshot.stage === 'idle') return null;

  const isBusy =
    snapshot.stage === 'analyzing' ||
    snapshot.stage === 'chunking' ||
    snapshot.stage === 'generating' ||
    snapshot.stage === 'buffering';
  const isPlaying = snapshot.stage === 'playing';
  const isError = snapshot.stage === 'error';
  const isCompleted = snapshot.stage === 'completed';

  const canPrev = snapshot.totalChunks > 1 && snapshot.currentChunkIndex > 0;
  const canNext =
    snapshot.totalChunks > 1 && snapshot.currentChunkIndex < snapshot.totalChunks - 1;

  const nextSpeed = () => {
    const idx = SPEEDS.indexOf(snapshot.playbackRate);
    const next = SPEEDS[(idx + 1) % SPEEDS.length];
    onSpeedChange(next);
  };

  return (
    <div
      className={`relative z-20 shrink-0 border-t px-3 py-2.5 sm:px-4 ${
        isError
          ? 'border-rose-400/40 bg-rose-950/55 text-rose-100'
          : 'border-sky-300/35 bg-[#071436]/90 text-slate-100'
      }`}
      role="region"
      aria-label="Audio pleyer"
    >
      {/* Top row: real backend status + controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {isBusy ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-300" />
          ) : isError ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-300" />
          ) : isCompleted ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
          ) : (
            <Volume2 className="h-4 w-4 shrink-0 text-sky-300" />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11.5px] font-medium leading-tight">
              {getStageLabel(snapshot)}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400 tabular-nums">
              {snapshot.voice ? <span>{snapshot.voice}</span> : null}
              {snapshot.totalChunks > 0 ? (
                <span>
                  {formatSec(snapshot.currentChunkOffsetSec)} /{' '}
                  {formatSec(snapshot.currentChunkDurationSec)}
                </span>
              ) : null}
              {snapshot.lastLatencyMs !== null ? (
                <span>{snapshot.lastLatencyMs} ms</span>
              ) : null}
              {snapshot.cachedChunks > 0 ? (
                <span className="text-emerald-300/90">
                  Kesh: {snapshot.cachedChunks}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Playback controls */}
        <div className="flex shrink-0 items-center gap-1">
          {isError && snapshot.canRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-lg border border-sky-400/50 bg-sky-500/20 px-2.5 py-1 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/30"
            >
              Qayta urinish
            </button>
          ) : null}

          <button
            type="button"
            onClick={onRestart}
            disabled={snapshot.totalChunks === 0}
            title="Boshidan boshlash"
            aria-label="Boshidan boshlash"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 hover:border-sky-400/45 hover:text-white disabled:opacity-35"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onPrev}
            disabled={!canPrev}
            title="Oldingi qism"
            aria-label="Oldingi qism"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 hover:border-sky-400/45 hover:text-white disabled:opacity-35"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={isPlaying ? onPause : onResume}
            disabled={snapshot.totalChunks === 0 && !isPlaying}
            title={isPlaying ? 'Pauza' : 'Davom ettirish'}
            aria-label={isPlaying ? 'Pauza' : 'Davom ettirish'}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-sky-400/60 bg-sky-500/25 text-white hover:bg-sky-500/35 disabled:opacity-40"
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={!canNext}
            title="Keyingi qism"
            aria-label="Keyingi qism"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 hover:border-sky-400/45 hover:text-white disabled:opacity-35"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={nextSpeed}
            title="Ijro tezligi"
            aria-label="Ijro tezligi"
            className="flex h-7 min-w-[38px] items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] px-1.5 font-mono text-[10.5px] font-semibold text-sky-200 hover:border-sky-400/45 hover:text-white tabular-nums"
          >
            {snapshot.playbackRate.toFixed(snapshot.playbackRate % 1 === 0 ? 1 : 2).replace(/\.00$/, '.0')}x
          </button>

          <button
            type="button"
            onClick={onStop}
            title="To‘xtatish"
            aria-label="To‘xtatish"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 hover:border-rose-400/50 hover:text-rose-200"
          >
            {isBusy || isPlaying ? (
              <Square className="h-3 w-3 fill-current" />
            ) : (
              <X className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Real segmented chunk progress bar (clickable to jump to any chunk) */}
      {snapshot.totalChunks > 0 ? (
        <div className="mt-2 flex items-center gap-[2px]" aria-label="Qismlar jarayoni">
          {snapshot.chunkStates.slice(0, 60).map((st, idx) => {
            const colorClass =
              st === 'done'
                ? 'bg-sky-400'
                : st === 'playing'
                  ? 'bg-violet-400'
                  : st === 'ready'
                    ? 'bg-sky-300/45'
                    : st === 'loading'
                      ? 'bg-amber-300/60 animate-pulse'
                      : st === 'error'
                        ? 'bg-rose-400'
                        : 'bg-white/12';
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onSkipTo(idx)}
                title={`${idx + 1}-qismga o‘tish`}
                aria-label={`${idx + 1}-qism`}
                className={`h-1.5 flex-1 rounded-full transition-colors ${colorClass} hover:opacity-100`}
              />
            );
          })}
          {snapshot.totalChunks > 60 ? (
            <span className="ml-1 shrink-0 font-mono text-[9.5px] text-slate-400">
              +{snapshot.totalChunks - 60}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
