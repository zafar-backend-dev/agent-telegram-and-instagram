import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  Power,
  MessageSquareText,
  Sparkles,
  Users,
  ArrowUpRight,
  Clock,
} from 'lucide-react';
import type { BotStatus, ProfileSettings, LogEntry } from '../types';
import { SectionHeader, AvatarFrame } from '../components/ui/Controls';

export function OverviewView({
  status,
  profile,
  logs,
  activeGroupsCount,
  onToggleBot,
}: {
  status: BotStatus;
  profile: ProfileSettings;
  logs: LogEntry[];
  activeGroupsCount: number;
  onToggleBot: () => void;
}) {
  const kpis = [
    {
      label: 'Bugungi xabarlar',
      value: status.messagesToday.toLocaleString('uz-UZ'),
      sub: `Jami ${status.messagesTotal.toLocaleString('uz-UZ')}`,
      icon: MessageSquareText,
      accent: 'text-cyan-300',
      to: '/xotira/suhbatlar',
    },
    {
      label: 'Reaksiyalar',
      value: status.reactionsToday.toLocaleString('uz-UZ'),
      sub: `Jami ${status.reactionsTotal.toLocaleString('uz-UZ')}`,
      icon: Sparkles,
      accent: 'text-purple-300',
      to: '/reaksiyalar/qoidalar',
    },
    {
      label: 'Faol guruhlar',
      value: String(activeGroupsCount),
      sub:
        status.avgResponseMs > 0
          ? `O‘rtacha javob ${status.avgResponseMs} ms`
          : 'Hali javob yuborilmagan',
      icon: Users,
      accent: 'text-cyan-300',
      to: '/guruhlar/royxat',
    },
  ];

  const recentLogs = logs.slice(-8).reverse();

  return (
    <div className="view-enter space-y-6">
      <SectionHeader
        title="Bosh sahifa"
        description="Telegram agent holati, real xabarlar statistikasi va oxirgi voqealar."
        actions={
          <button
            type="button"
            onClick={onToggleBot}
            className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold whitespace-nowrap transition-all duration-150 ${
              status.running
                ? 'border border-rose-400/35 bg-rose-500/12 text-rose-200 hover:bg-rose-500/20'
                : 'btn-neon text-white'
            }`}
          >
            <Power className="h-4 w-4" />
            <span>{status.running ? 'Agentni to‘xtatish' : 'Agentni ishga tushirish'}</span>
          </button>
        }
      />

      {/* Top status strip + profile card */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="glass-panel relative overflow-hidden rounded-2xl p-6 xl:col-span-8">
          <div className="pointer-events-none absolute -top-24 -right-16 h-56 w-56 rounded-full bg-cyan-500/12 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-purple-500/12 blur-3xl" />

          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span
                  className={
                    status.running ? 'font-medium text-cyan-300' : 'font-medium text-rose-300'
                  }
                >
                  {status.running ? 'Ishlamoqda' : 'To‘xtatilgan'}
                </span>
                {profile.username ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{profile.username}</span>
                  </>
                ) : null}
                {status.phoneMasked ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{status.phoneMasked}</span>
                  </>
                ) : null}
              </div>
              <h2 className="font-display text-2xl font-bold text-slate-50">
                {status.running
                  ? 'Agent ulangan chatlarni kuzatmoqda'
                  : 'Agent kutish rejimida'}
              </h2>
              <p className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
                <Clock className="h-4 w-4 text-slate-500" />
                <span>Oxirgi faollik: {status.lastActivityAt || '—'}</span>
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <NavLink
                to="/sozlamalar/omniroute"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/60 px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-200 whitespace-nowrap"
              >
                <span>Sozlamalar</span>
                <ArrowUpRight className="h-4 w-4" />
              </NavLink>
            </div>
          </div>
        </div>

        <div className="glass-panel flex flex-col justify-between rounded-2xl p-6 xl:col-span-4">
          <div className="flex items-center gap-4">
            <AvatarFrame
              src={profile.currentAvatarUrl}
              alt={`${profile.firstName} ${profile.lastName}`.trim() || 'Telegram profil'}
              className="h-14 w-14 rounded-2xl ring-1 ring-cyan-400/30"
            />
            <div className="min-w-0 flex-1">
              <h3 className="truncate font-display text-lg font-bold text-slate-50">
                {`${profile.firstName} ${profile.lastName}`.trim() || 'Telegram profil'}
              </h3>
              <p className="truncate text-xs text-slate-400">
                {profile.username || status.phoneMasked || 'Ulanmagan'}
              </p>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-end border-t border-slate-800/70 pt-4">
            <NavLink
              to="/profil"
              className="text-xs font-medium text-cyan-300 transition-colors hover:text-cyan-200"
            >
              Profilni tahrirlash
            </NavLink>
          </div>
        </div>
      </div>

      {/* 3-column real KPI strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.label}
              to={item.to}
              className="glass-panel glass-panel-hover block rounded-2xl p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-400">{item.label}</span>
                <Icon className={`h-[18px] w-[18px] ${item.accent}`} />
              </div>
              <p className="mt-3 font-display text-3xl font-bold tracking-tight text-slate-50 tabular-nums">
                {item.value}
              </p>
              <p className="mt-1.5 text-xs text-slate-400 tabular-nums">
                {item.sub}
              </p>
            </NavLink>
          );
        })}
      </div>

      {/* Recent real logs */}
      <div className="glass-panel rounded-2xl p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-slate-50">
            Oxirgi voqealar
          </h2>
          <NavLink
            to="/loglar"
            className="text-xs font-medium text-cyan-300 transition-colors hover:text-cyan-200"
          >
            Barchasi
          </NavLink>
        </div>

        {recentLogs.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            Hozircha voqealar yo‘q.
          </p>
        ) : (
          <div className="divide-y divide-slate-800/70">
            {recentLogs.map((log) => {
              const levelColor =
                log.level === 'SUCCESS'
                  ? 'text-cyan-300'
                  : log.level === 'WARNING'
                  ? 'text-amber-300'
                  : log.level === 'ERROR'
                  ? 'text-rose-300'
                  : 'text-slate-400';

              return (
                <div key={log.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500">
                    <span className="tabular-nums">{log.timestamp}</span>
                    <span aria-hidden="true">·</span>
                    <span className={levelColor}>{log.level}</span>
                    <span aria-hidden="true">·</span>
                    <span>{log.module}</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    {log.message}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
