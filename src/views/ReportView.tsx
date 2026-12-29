import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { NavLink } from 'react-router-dom';
import {
  RefreshCw,
  Download,
  Loader2,
  MessageSquare,
  Users,
  HeartHandshake,
  Terminal,
  KeyRound,
  Radio,
  Film,
  ArrowUpRight,
  Activity,
  Sparkles,
} from 'lucide-react';
import type { FullReportData, LogLevel } from '../types';
import { serverProxyRequest } from '../services/api';
import { SectionHeader } from '../components/ui/Controls';
import type { ToastItem } from '../components/ui/Controls';

type ChatFilter = 'all' | 'private' | 'group' | 'channel';

const CHAT_TYPE_META: Record<
  'private' | 'group' | 'channel',
  { label: string; badgeClass: string }
> = {
  private: {
    label: 'Shaxsiy',
    badgeClass: 'bg-cyan-500/12 text-cyan-200 ring-1 ring-cyan-400/25',
  },
  group: {
    label: 'Guruh',
    badgeClass: 'bg-purple-500/12 text-purple-200 ring-1 ring-purple-400/25',
  },
  channel: {
    label: 'Kanal',
    badgeClass: 'bg-emerald-500/12 text-emerald-200 ring-1 ring-emerald-400/25',
  },
};

const LOG_LEVEL_CLASS: Record<LogLevel, string> = {
  SUCCESS: 'bg-emerald-500/12 text-emerald-300 ring-1 ring-emerald-400/25',
  INFO: 'bg-cyan-500/12 text-cyan-300 ring-1 ring-cyan-400/25',
  WARNING: 'bg-amber-500/12 text-amber-300 ring-1 ring-amber-400/25',
  ERROR: 'bg-rose-500/12 text-rose-300 ring-1 ring-rose-400/25',
};

const MEDIA_BAR_COLORS = [
  'bg-cyan-400/80',
  'bg-purple-400/80',
  'bg-emerald-400/80',
  'bg-amber-400/80',
  'bg-rose-400/80',
  'bg-sky-400/80',
  'bg-indigo-400/80',
];

export function ReportView({
  onNotify,
}: {
  onNotify: (tone: ToastItem['tone'], message: string) => void;
}) {
  const [report, setReport] = useState<FullReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all');

  const fetchReport = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await serverProxyRequest<{ report?: FullReportData }>(
          '/api/reports',
          'GET'
        );
        if (!res.ok || !res.data?.report) {
          const msg =
            res.message || res.errorType || 'Hisobotni yuklab bo‘lmadi.';
          setError(msg);
          if (isManual) onNotify('error', msg);
          return;
        }
        setReport(res.data.report);
        if (isManual) onNotify('success', 'Hisobot yangilandi.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    void fetchReport(false);
  }, [fetchReport]);

  const handleExport = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agent-hisobot-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('success', 'Hisobot JSON formatda yuklab olindi.');
  };

  const filteredRows = useMemo(() => {
    if (!report) return [];
    if (chatFilter === 'all') return report.chats.rows;
    return report.chats.rows.filter((row) => row.chatType === chatFilter);
  }, [report, chatFilter]);

  const maxMediaCount = useMemo(() => {
    if (!report || report.mediaBreakdown.length === 0) return 1;
    return Math.max(1, ...report.mediaBreakdown.map((item) => item.count));
  }, [report]);

  if (loading && !report) {
    return (
      <div className="view-enter flex min-h-[420px] items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-slate-400">
          <Loader2 className="h-7 w-7 animate-spin text-cyan-300" />
          <p className="text-sm">Hisobot tayyorlanmoqda...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="view-enter space-y-6">
      <SectionHeader
        title="Hisobot"
        description={
          report
            ? `Barcha shaxsiy chatlar, guruhlar, kanallar, reaksiyalar va AI faoliyati bo‘yicha umumiy ma’lumot · ${report.generatedAt} (Toshkent vaqti)`
            : 'Barcha chatlar, guruhlar, kanallar, reaksiyalar va AI faoliyati bo‘yicha umumiy hisobot.'
        }
        actions={
          <>
            <NavLink
              to="/agent-chat"
              className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-500/12 px-4 py-2.5 text-sm font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20 whitespace-nowrap"
            >
              <Sparkles className="h-4 w-4" />
              <span>Agentlardan so‘rash</span>
            </NavLink>
            <button
              type="button"
              onClick={() => {
                void fetchReport(true);
              }}
              disabled={refreshing}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/60 px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-200 disabled:opacity-60 whitespace-nowrap"
            >
              {refreshing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              <span>Yangilash</span>
            </button>
            <button
              type="button"
              onClick={handleExport}
              disabled={!report}
              className="btn-neon inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>JSON eksport</span>
            </button>
          </>
        }
      />

      {error && !report ? (
        <div className="glass-panel rounded-2xl p-10 text-center">
          <p className="text-sm text-rose-300">{error}</p>
          <button
            type="button"
            onClick={() => {
              void fetchReport(true);
            }}
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-500/12 px-4 py-2 text-sm font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Qayta urinish</span>
          </button>
        </div>
      ) : null}

      {report ? (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <div className="glass-panel rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-400">Jami chatlar</p>
                <MessageSquare className="h-4 w-4 text-cyan-300" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-slate-50 tabular-nums">
                {report.chats.total}
              </p>
              <p className="mt-2 text-xs text-slate-400">
                Shaxsiy: <span className="text-cyan-200 tabular-nums">{report.chats.private}</span> · Guruh:{' '}
                <span className="text-purple-200 tabular-nums">{report.chats.group}</span> · Kanal:{' '}
                <span className="text-emerald-200 tabular-nums">{report.chats.channel}</span>
              </p>
            </div>

            <div className="glass-panel rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-400">Saqlangan xabarlar</p>
                <Activity className="h-4 w-4 text-purple-300" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-slate-50 tabular-nums">
                {report.chats.totalMessages}
              </p>
              <p className="mt-2 text-xs text-slate-400">
                Xotirada mavjud:{' '}
                <span className="text-slate-200 tabular-nums">
                  {report.chats.storedMessages} ta
                </span>
              </p>
            </div>

            <div className="glass-panel rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-400">Reaksiyalar</p>
                <HeartHandshake className="h-4 w-4 text-rose-300" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-slate-50 tabular-nums">
                {report.reactions.totalEvents}
              </p>
              <p className="mt-2 text-xs text-slate-400">
                Telegramdan:{' '}
                <span className="text-cyan-200 tabular-nums">
                  {report.reactions.incomingFromTelegram}
                </span>{' '}
                · Agent:{' '}
                <span className="text-emerald-200 tabular-nums">
                  {report.reactions.sentByAgent}
                </span>{' '}
                · Qoidalar:{' '}
                <span className="text-slate-200 tabular-nums">
                  {report.reactions.activeRules}/{report.reactions.totalRules}
                </span>
              </p>
            </div>

            <div className="glass-panel rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-400">Guruhlar</p>
                <Users className="h-4 w-4 text-emerald-300" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-slate-50 tabular-nums">
                {report.groups.active}
                <span className="text-lg font-medium text-slate-500">
                  {' '}
                  / {report.groups.total}
                </span>
              </p>
              <p className="mt-2 text-xs text-slate-400">
                Maxfiy guruhlar:{' '}
                <span className="text-emerald-200 tabular-nums">
                  {report.groups.privateActive}/{report.groups.privateTotal}
                </span>{' '}
                faol
              </p>
            </div>

            <div className="glass-panel rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-400">Loglar</p>
                <Terminal className="h-4 w-4 text-amber-300" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-slate-50 tabular-nums">
                {report.logs.total}
              </p>
              <p className="mt-2 text-xs text-slate-400">
                <span className="text-emerald-300 tabular-nums">{report.logs.byLevel.SUCCESS}</span>{' '}
                ok ·{' '}
                <span className="text-cyan-300 tabular-nums">{report.logs.byLevel.INFO}</span>{' '}
                info ·{' '}
                <span className="text-amber-300 tabular-nums">{report.logs.byLevel.WARNING}</span>{' '}
                ogoh ·{' '}
                <span className="text-rose-300 tabular-nums">{report.logs.byLevel.ERROR}</span>{' '}
                xato
              </p>
            </div>

            <div className="glass-panel rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-400">AI kalitlar</p>
                <KeyRound className="h-4 w-4 text-sky-300" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-slate-50 tabular-nums">
                {report.aiKeys.active}
                <span className="text-lg font-medium text-slate-500">
                  {' '}
                  / {report.aiKeys.total}
                </span>
              </p>
              <p className="mt-2 text-xs text-slate-400">
                Muvaffaqiyatli:{' '}
                <span className="text-emerald-200 tabular-nums">
                  {report.aiKeys.successCalls}
                </span>{' '}
                · Xato:{' '}
                <span className="text-rose-200 tabular-nums">
                  {report.aiKeys.errorCalls}
                </span>
              </p>
            </div>
          </div>

          {/* Media Breakdown + Top Reactions */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="glass-panel rounded-2xl p-6 xl:col-span-7">
              <div className="mb-5 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-50">
                    Media taqsimoti
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Barcha saqlangan xabar turlari bo‘yicha soni
                  </p>
                </div>
                <Film className="h-5 w-5 text-cyan-300" />
              </div>

              {report.mediaBreakdown.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  Hozircha media statistikasi mavjud emas.
                </p>
              ) : (
                <div className="space-y-3.5">
                  {report.mediaBreakdown.map((item, idx) => {
                    const pct = Math.max(
                      item.count > 0 ? 3 : 0,
                      Math.round((item.count / maxMediaCount) * 100)
                    );
                    const barColor =
                      MEDIA_BAR_COLORS[idx % MEDIA_BAR_COLORS.length];
                    return (
                      <div key={item.label} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-200">
                            {item.label}
                          </span>
                          <span className="font-mono text-slate-400 tabular-nums">
                            {item.count}
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900/90 ring-1 ring-slate-800/80">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="glass-panel rounded-2xl p-6 xl:col-span-5">
              <div className="mb-5 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-50">
                    Top reaksiyalar
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Eng ko‘p uchragan emoji reaksiyalari
                  </p>
                </div>
                <HeartHandshake className="h-5 w-5 text-rose-300" />
              </div>

              {report.reactions.topEmojis.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  Hozircha reaksiya hodisalari qayd etilmagan.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-2">
                  {report.reactions.topEmojis.map((item) => (
                    <div
                      key={item.emoji}
                      className="flex items-center justify-between rounded-xl bg-slate-900/70 px-4 py-3 ring-1 ring-slate-800/80"
                    >
                      <span className="text-2xl leading-none">{item.emoji}</span>
                      <span className="font-mono text-sm font-semibold text-cyan-200 tabular-nums">
                        {item.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* All chats report table */}
          <div className="glass-panel rounded-2xl p-6">
            <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-50">
                  Barcha chatlar hisoboti
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Botlardan tashqari barcha shaxsiy chatlar, guruhlar va kanallar
                </p>
              </div>

              <div className="inline-flex w-fit flex-wrap rounded-xl bg-slate-950/75 p-1 ring-1 ring-slate-800/80">
                {(
                  [
                    { key: 'all', label: `Barchasi (${report.chats.total})` },
                    { key: 'private', label: `Shaxsiy (${report.chats.private})` },
                    { key: 'group', label: `Guruhlar (${report.chats.group})` },
                    { key: 'channel', label: `Kanallar (${report.chats.channel})` },
                  ] as Array<{ key: ChatFilter; label: string }>
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setChatFilter(item.key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      chatFilter === item.key
                        ? 'bg-gradient-to-r from-cyan-500/20 to-purple-500/18 text-cyan-200 ring-1 ring-cyan-400/35'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                    <th className="pb-3 pr-4">Chat nomi</th>
                    <th className="pb-3 pr-4">Turi</th>
                    <th className="pb-3 pr-4 text-right">Xabarlar</th>
                    <th className="pb-3 pr-4 text-right">Media</th>
                    <th className="pb-3 pr-4">Oxirgi faollik</th>
                    <th className="pb-3 pr-4">Qisqa mazmun</th>
                    <th className="pb-3 text-right">Tarix</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredRows.map((row) => {
                    const meta =
                      CHAT_TYPE_META[row.chatType] ?? CHAT_TYPE_META.private;
                    return (
                      <tr
                        key={row.id}
                        className="transition-colors hover:bg-white/[0.025]"
                      >
                        <td className="py-3.5 pr-4">
                          <p className="font-medium text-slate-100">
                            {row.chatTitle}
                          </p>
                          <p className="text-xs text-slate-500">{row.username}</p>
                        </td>
                        <td className="py-3.5 pr-4">
                          <span
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${meta.badgeClass}`}
                          >
                            {row.chatType === 'channel' ? (
                              <Radio className="h-3 w-3" />
                            ) : null}
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-3.5 pr-4 text-right font-mono text-xs text-slate-200 tabular-nums">
                          {row.messageCount}{' '}
                          <span className="text-slate-500">
                            ({row.storedMessages})
                          </span>
                        </td>
                        <td className="py-3.5 pr-4 text-right font-mono text-xs text-cyan-300 tabular-nums">
                          {row.mediaCount}
                        </td>
                        <td className="py-3.5 pr-4 font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                          {row.lastActive}
                        </td>
                        <td className="max-w-[260px] py-3.5 pr-4">
                          <p className="truncate text-xs text-slate-400">
                            {row.summary || '—'}
                          </p>
                        </td>
                        <td className="py-3.5 text-right">
                          <NavLink
                            to={`/xotira/suhbatlar/${encodeURIComponent(row.id)}`}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-cyan-300 transition-colors hover:bg-cyan-500/12 whitespace-nowrap"
                          >
                            <span>Ochish</span>
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </NavLink>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-12 text-center text-sm text-slate-500"
                      >
                        Ushbu toifada chatlar topilmadi.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent system events */}
          <div className="glass-panel rounded-2xl p-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-50">
                  Oxirgi tizim hodisalari
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Telegram, AI, guruhlar, kanallar va reaksiyalar bo‘yicha so‘nggi 12 ta yozuv
                </p>
              </div>
              <NavLink
                to="/loglar"
                className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-cyan-300 transition-colors hover:bg-cyan-500/12 whitespace-nowrap"
              >
                <span>Barcha loglar</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </NavLink>
            </div>

            {report.logs.recent.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                Hozircha tizim hodisalari qayd etilmagan.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/60">
                {report.logs.recent.slice(0, 12).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:gap-4"
                  >
                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {entry.timestamp}
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold ${LOG_LEVEL_CLASS[entry.level]}`}
                      >
                        {entry.level}
                      </span>
                      <span className="rounded-md bg-slate-900/90 px-2 py-0.5 font-mono text-[10px] text-slate-300 ring-1 ring-slate-800">
                        {entry.module}
                      </span>
                    </div>
                    <p className="min-w-0 flex-1 text-xs leading-relaxed text-slate-300">
                      {entry.message}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
