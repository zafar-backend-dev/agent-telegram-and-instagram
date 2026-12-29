import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  UserRound,
  HeartHandshake,
  Users,
  Database,
  Terminal,
  BarChart3,
  Sparkles,
  Server,
  Settings,
  LogOut,
  X,
} from 'lucide-react';
import type { AuthUser, NavSection } from '../types';
import { AvatarFrame } from './ui/Controls';

export const NAV_ITEMS: Array<{
  id: NavSection;
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', path: '/', label: 'Bosh sahifa', icon: LayoutDashboard },
  { id: 'profile', path: '/profil', label: 'Profil', icon: UserRound },
  { id: 'reactions', path: '/reaksiyalar', label: 'Reaksiyalar', icon: HeartHandshake },
  { id: 'groups', path: '/guruhlar', label: 'Guruhlar', icon: Users },
  { id: 'memory', path: '/xotira/suhbatlar', label: 'Xotira', icon: Database },
  { id: 'logs', path: '/loglar', label: 'Loglar', icon: Terminal },
  { id: 'report', path: '/hisobot', label: 'Hisobot', icon: BarChart3 },
  { id: 'agent-chat', path: '/agent-chat', label: 'Agent Chat', icon: Sparkles },
  { id: 'database', path: '/database', label: 'Database', icon: Server },
  { id: 'settings', path: '/sozlamalar/omniroute', label: 'Sozlamalar', icon: Settings },
];

export function Sidebar({
  mobileOpen,
  onCloseMobile,
  desktopCollapsed = false,
  botRunning,
  botName,
  username,
  avatarUrl,
  authUser,
  onSignOut,
}: {
  mobileOpen: boolean;
  onCloseMobile: () => void;
  desktopCollapsed?: boolean;
  botRunning: boolean;
  botName: string;
  username: string;
  avatarUrl: string;
  authUser: AuthUser | null;
  onSignOut: () => void;
}) {
  const { pathname } = useLocation();

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-5 pt-6 pb-5">
        <NavLink
          to="/profil"
          onClick={onCloseMobile}
          className="flex min-w-0 flex-1 items-center gap-3 text-left transition-opacity hover:opacity-90 focus-visible:outline-none"
        >
          <AvatarFrame
            src={authUser?.photoUrl || avatarUrl}
            alt={
              botName ||
              (authUser
                ? `${authUser.firstName} ${authUser.lastName}`.trim()
                : 'Profil')
            }
            className="h-10 w-10 rounded-xl ring-1 ring-cyan-400/35 shadow-[0_0_20px_-6px_rgba(34,211,238,0.6)]"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-base font-bold tracking-tight text-slate-50">
              {botName ||
                (authUser
                  ? `${authUser.firstName} ${authUser.lastName}`.trim()
                  : 'Agent')}
            </p>
            <p className="truncate text-[11px] text-slate-400">
              {username || authUser?.username || authUser?.phoneMasked || 'Telegram'}
            </p>
          </div>
        </NavLink>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Menyuni yopish"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-100 lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Router Navigation */}
      <nav aria-label="Asosiy navigatsiya" className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const matchPath =
            item.id === 'memory'
              ? '/xotira'
              : item.id === 'settings'
              ? '/sozlamalar'
              : item.path;

          const activeState =
            item.path === '/'
              ? pathname === '/'
              : pathname.startsWith(matchPath);

          return (
            <NavLink
              key={item.id}
              to={item.path}
              end={item.path === '/'}
              onClick={onCloseMobile}
              className={`group flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-150 ${
                activeState
                  ? 'bg-gradient-to-r from-cyan-500/18 to-purple-500/14 text-cyan-200 ring-1 ring-cyan-400/30'
                  : 'text-slate-400 hover:bg-white/[0.045] hover:text-slate-100'
              }`}
            >
              <Icon
                className={`h-[18px] w-[18px] shrink-0 transition-colors duration-150 ${
                  activeState
                    ? 'text-cyan-300'
                    : 'text-slate-400 group-hover:text-slate-200'
                }`}
              />
              <span className="truncate whitespace-nowrap">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Bottom account */}
      <div className="border-t border-slate-800/70 p-4">
        <div className="flex items-center gap-3 px-1">
          <AvatarFrame
            src={authUser?.photoUrl || avatarUrl}
            alt={authUser ? `${authUser.firstName} ${authUser.lastName}` : botName}
            className="h-9 w-9 rounded-full ring-1 ring-cyan-400/25"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-100">
              {botName ||
                (authUser
                  ? `${authUser.firstName} ${authUser.lastName}`.trim()
                  : 'Agent')}
            </p>
            <p className="truncate text-xs text-slate-400">
              {botRunning ? 'Faol' : 'To‘xtatilgan'}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Tizimdan chiqish"
            title="Chiqish"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-500/12 hover:text-rose-300"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`glass-sidebar hidden h-full w-[256px] shrink-0 overflow-y-auto ${
          desktopCollapsed ? 'lg:hidden' : 'lg:block'
        }`}
      >
        {sidebarContent}
      </aside>

      {mobileOpen ? (
        <div
          className="fixed inset-0 z-50 bg-[#03050b]/75 backdrop-blur-sm lg:hidden"
          onClick={onCloseMobile}
        >
          <aside
            className="glass-sidebar h-full w-[272px] max-w-[82vw] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      ) : null}
    </>
  );
}
