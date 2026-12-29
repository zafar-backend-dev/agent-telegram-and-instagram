import React, { useEffect, useRef } from 'react';
import { NavLink, useParams, useSearchParams } from 'react-router-dom';
import {
  Play,
  Pause,
  Trash2,
  Download,
  Copy,
  Search,
  ArrowDownToLine,
} from 'lucide-react';
import type { LogEntry, LogLevel } from '../types';
import { copyToClipboard } from '../services/api';
import { SectionHeader } from '../components/ui/Controls';

const LEVELS: Array<'ALL' | LogLevel> = [
  'ALL',
  'INFO',
  'SUCCESS',
  'WARNING',
  'ERROR',
];

export function LogsView({
  logs,
  streaming,
  onToggleStream,
  onClear,
  onCopySuccess,
}: {
  logs: LogEntry[];
  streaming: boolean;
  onToggleStream: () => void;
  onClear: () => void;
  onCopySuccess: (msg: string) => void;
}) {
  const params = useParams<{ level?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawLevel = (params.level || 'ALL').toUpperCase();
  const level: 'ALL' | LogLevel = LEVELS.includes(rawLevel as 'ALL' | LogLevel)
    ? (rawLevel as 'ALL' | LogLevel)
    : 'ALL';
  const search = searchParams.get('q') || '';
  const autoScroll = searchParams.get('scroll') !== '0';
  const consoleRef = useRef<HTMLDivElement | null>(null);

  const filtered = (Array.isArray(logs) ? logs : []).filter((entry) => {
    if (!entry) return false;
    if (level !== 'ALL' && entry.level !== level) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      String(entry.message || '').toLowerCase().includes(q) ||
      String(entry.module || '').toLowerCase().includes(q) ||
      String(entry.level || '').toLowerCase().includes(q)
    );
  });

  useEffect(() => {
    if (autoScroll && consoleRef.current) {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
    }
  }, [filtered.length, autoScroll]);

  const toPlainText = () =>
    filtered
      .map((l) => `[${l.timestamp}] [${l.level}] [${l.module}] ${l.message}`)
      .join('\n');

  const handleCopy = async () => {
    const ok = await copyToClipboard(toPlainText());
    onCopySuccess(
      ok ? 'Loglar buferga nusxalandi.' : 'Nusxalab bo‘lmadi. Yuklab olish tugmasidan foydalaning.'
    );
  };

  const handleDownload = () => {
    const blob = new Blob([toPlainText()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agent-logs-${new Date().toISOString().slice(0, 10)}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="view-enter space-y-6">
      <SectionHeader
        title="Loglar"
        description="Real-time log oynasi: xabarlar oqimi, AI javoblari, media tahlili va xatoliklarni kuzating."
        actions={
          <>
            <button
              type="button"
              onClick={onToggleStream}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                streaming
                  ? 'border border-cyan-400/35 bg-cyan-500/12 text-cyan-200 hover:bg-cyan-500/20'
                  : 'border border-slate-700/80 bg-slate-900/60 text-slate-200 hover:border-cyan-400/40'
              }`}
            >
              {streaming ? (
                <Pause className="h-4 w-4" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              <span>{streaming ? 'Oqimni to‘xtatish' : 'Davom ettirish'}</span>
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/60 px-3.5 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-slate-500 whitespace-nowrap"
            >
              <Copy className="h-4 w-4" />
              <span>Nusxa</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/60 px-3.5 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-slate-500 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Yuklab olish</span>
            </button>
            <button
              type="button"
              onClick={onClear}
              aria-label="Loglarni tozalash"
              className="inline-flex items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-2.5 text-sm font-medium text-rose-200 transition-colors hover:bg-rose-500/20 whitespace-nowrap"
            >
              <Trash2 className="h-4 w-4" />
              <span>Tozalash</span>
            </button>
          </>
        }
      />

      {/* Filter toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5 rounded-xl bg-slate-950/75 p-1 ring-1 ring-slate-800/80">
          {LEVELS.map((lvl) => {
            const active = level === lvl;
            const target = lvl === 'ALL' ? '/loglar' : `/loglar/${lvl.toLowerCase()}`;
            return (
              <NavLink
                key={lvl}
                to={target}
                className={`rounded-lg px-3 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-gradient-to-r from-cyan-500/22 to-purple-500/18 text-cyan-200 ring-1 ring-cyan-400/35'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {lvl === 'ALL' ? 'Hammasi' : lvl}
              </NavLink>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                const next = new URLSearchParams(searchParams);
                if (e.target.value) next.set('q', e.target.value);
                else next.delete('q');
                setSearchParams(next, { replace: true });
              }}
              placeholder="Modul yoki xabar qidirish..."
              className="glass-input w-full rounded-xl py-2 pr-3 pl-9 text-sm text-slate-100 placeholder:text-slate-500"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              if (autoScroll) next.set('scroll', '0');
              else next.delete('scroll');
              setSearchParams(next, { replace: true });
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              autoScroll
                ? 'bg-purple-500/18 text-purple-200 ring-1 ring-purple-400/35'
                : 'bg-slate-900/75 text-slate-400 ring-1 ring-slate-800 hover:text-slate-200'
            }`}
          >
            <ArrowDownToLine className="h-3.5 w-3.5" />
            <span>Avto-skroll</span>
          </button>
        </div>
      </div>

      {/* Log console window */}
      <div className="glass-panel overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-800/80 bg-[#050812]/80 px-5 py-3 text-xs text-slate-400">
          <span className="font-mono">
            agent.log · {filtered.length} qator
          </span>
          <span>
            {streaming ? 'Real-time oqim faol' : 'Oqim vaqtincha to‘xtatilgan'}
          </span>
        </div>

        <div
          ref={consoleRef}
          className="h-[500px] overflow-y-auto bg-[#040711]/90 p-5 font-mono text-[13px] leading-relaxed"
        >
          {filtered.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-500">
              Ko‘rsatish uchun mos log yozuvlari yo‘q.
            </div>
          ) : (
            <div className="space-y-2">
              {filtered.map((entry, idx) => {
                const levelStyle =
                  entry.level === 'SUCCESS'
                    ? 'text-cyan-300'
                    : entry.level === 'WARNING'
                    ? 'text-amber-300'
                    : entry.level === 'ERROR'
                    ? 'text-rose-400'
                    : 'text-purple-300';

                const rowKey = entry.id
                  ? `${entry.id}-${idx}`
                  : `${entry.timestamp || 'log'}-${entry.module || 'app'}-${idx}`;

                return (
                  <div
                    key={rowKey}
                    className="grid grid-cols-1 gap-1 rounded-lg px-2 py-1 transition-colors hover:bg-white/[0.03] sm:grid-cols-[74px_76px_84px_1fr] sm:items-baseline sm:gap-3"
                  >
                    <span className="text-slate-500 tabular-nums">
                      {entry.timestamp}
                    </span>
                    <span className={`font-semibold ${levelStyle}`}>
                      {entry.level}
                    </span>
                    <span className="text-slate-400">{entry.module}</span>
                    <span className="text-slate-200 break-words">
                      {entry.message}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
