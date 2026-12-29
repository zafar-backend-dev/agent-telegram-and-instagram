import { useEffect, useState, useCallback, useRef, type ReactElement } from 'react';
import {
  Routes,
  Route,
  Navigate,
  NavLink,
  Outlet,
  useLocation,
} from 'react-router-dom';
import { Menu, Loader2, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { LoginView } from './views/LoginView';
import { SignUpView } from './views/SignUpView';
import { ForgotPasswordView } from './views/ForgotPasswordView';
import { CompleteProfileView } from './views/CompleteProfileView';
import type {
  DashboardState,
  GroupSettings,
  MentionRule,
  TelegramGroup,
} from './types';
import { INITIAL_STATE } from './data/defaults';
import {
  fetchDashboardState,
  saveUiPrefs,
} from './services/api';
import { Sidebar, NAV_ITEMS } from './components/Sidebar';
import { ToastStack, type ToastItem } from './components/ui/Controls';
import { AgentChatView } from './views/AgentChatView';
import { TasksView } from './views/TasksView';
import { SettingsView } from './views/SettingsView';
import { preloadAgentModels } from './components/virtual-office/gltfAssetLoader';

const VALID_MENTION_RULES = new Set<MentionRule>([
  'mention_only',
  'mention_or_reply',
  'all_messages',
  'keywords',
]);

function normalizeGroupSettings(
  raw: unknown,
  fallback: GroupSettings
): GroupSettings {
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;
  const rawList = Array.isArray(obj.groups)
    ? obj.groups
    : Array.isArray(raw)
    ? raw
    : fallback.groups;

  const groups: TelegramGroup[] = rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const rawOverride = String(
        item.mentionRuleOverride ?? item.mention_rule_override ?? 'default'
      );
      const mentionRuleOverride: MentionRule | 'default' = VALID_MENTION_RULES.has(
        rawOverride as MentionRule
      )
        ? (rawOverride as MentionRule)
        : 'default';
      const memberCountNum = Number(item.memberCount ?? item.member_count ?? 0);
      const messagesHandledNum = Number(
        item.messagesHandled ?? item.messages_handled ?? 0
      );
      return {
        id: String(item.id ?? item.chatId ?? item.chat_id ?? `grp-${idx}`),
        title: String(item.title ?? item.name ?? 'Nomsiz guruh'),
        username: String(item.username ?? ''),
        enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
        mentionRuleOverride,
        memberCount: Number.isFinite(memberCountNum) ? memberCountNum : 0,
        messagesHandled: Number.isFinite(messagesHandledNum) ? messagesHandledNum : 0,
        lastMessageAt: String(
          item.lastMessageAt ?? item.last_message_at ?? '—'
        ),
      };
    });

  const rawRule = String(
    obj.defaultMentionRule ?? obj.default_mention_rule ?? fallback.defaultMentionRule
  );
  const defaultMentionRule: MentionRule = VALID_MENTION_RULES.has(
    rawRule as MentionRule
  )
    ? (rawRule as MentionRule)
    : fallback.defaultMentionRule;

  const maxReplyNum = Number(
    obj.maxReplyPerMinute ?? obj.max_reply_per_minute ?? fallback.maxReplyPerMinute
  );

  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : fallback.enabled,
    replyInPrivateGroups:
      typeof obj.replyInPrivateGroups === 'boolean'
        ? obj.replyInPrivateGroups
        : typeof obj.reply_in_private_groups === 'boolean'
        ? obj.reply_in_private_groups
        : fallback.replyInPrivateGroups ?? true,
    defaultMentionRule,
    triggerKeywords: Array.isArray(obj.triggerKeywords)
      ? obj.triggerKeywords.map((k) => String(k))
      : Array.isArray(obj.trigger_keywords)
      ? obj.trigger_keywords.map((k) => String(k))
      : fallback.triggerKeywords,
    ignoreBots:
      typeof obj.ignoreBots === 'boolean'
        ? obj.ignoreBots
        : typeof obj.ignore_bots === 'boolean'
        ? obj.ignore_bots
        : fallback.ignoreBots,
    maxReplyPerMinute: Number.isFinite(maxReplyNum)
      ? maxReplyNum
      : fallback.maxReplyPerMinute,
    groups,
  };
}

function AppLayout({
  mobileMenuOpen,
  setMobileMenuOpen,
  sidebarCollapsed,
  onToggleSidebar,
  state,
  toasts,
  onDismissToast,
  onNotify,
}: {
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (v: boolean) => void;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  state: DashboardState;
  toasts: ToastItem[];
  onDismissToast: (id: string) => void;
  onNotify: (tone: ToastItem['tone'], message: string) => void;
}) {
  const { pathname } = useLocation();
  const { user, signOut } = useAuth();
  const isOfficeRoute = pathname.startsWith('/agent-chat');
  const officeRouteAgentId = isOfficeRoute ? pathname.split('/').filter(Boolean)[1] : undefined;
  const [officeMounted, setOfficeMounted] = useState(isOfficeRoute);

  useEffect(() => {
    if (isOfficeRoute) {
      setOfficeMounted(true);
    }
  }, [isOfficeRoute]);

  const breadcrumbSegments = (() => {
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length === 0) return ['3D Ofis'];
    if (parts[0] === 'agent-chat') {
      const agentLabels: Record<string, string> = {
        javlon: 'Javlon',
        madina: 'Madina',
        sardor: 'Sardor',
        aziz: 'Aziz',
        commander: 'Javlon',
        analyst: 'Madina',
        sentinel: 'Sardor',
        scout: 'Aziz',
      };
      const agentLabel = parts[1] ? agentLabels[parts[1]] : undefined;
      return agentLabel ? ['3D Ofis', agentLabel] : ['3D Ofis'];
    }
    if (parts[0] === 'vazifalar') return ['Vazifalar'];
    if (parts[0] === 'sozlamalar') return ['Sozlamalar'];
    const match = NAV_ITEMS.find(
      (i) => i.path !== '/' && pathname.startsWith(`/${i.path.split('/')[1]}`)
    );
    return [match ? match.label : '3D Ofis'];
  })();

  return (
    <div className="flex h-screen w-full overflow-hidden text-slate-100 print:h-auto print:overflow-visible">
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        desktopCollapsed={sidebarCollapsed}
        botRunning={state.status.running}
        botName={`${state.profile.firstName} ${state.profile.lastName}`.trim()}
        username={state.profile.username}
        avatarUrl={state.profile.currentAvatarUrl}
        authUser={user}
        onSignOut={() => {
          void signOut();
        }}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden print:overflow-visible">
        <header className="glass-topbar relative z-40 flex h-16 shrink-0 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Menyuni ochish"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-300 transition-colors hover:bg-white/5 hover:text-white lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={onToggleSidebar}
              aria-label={sidebarCollapsed ? 'Menyuni ochish' : 'Menyuni yashirish'}
              title={sidebarCollapsed ? 'Menyuni ochish' : 'Menyuni yashirish'}
              className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-500/10 text-cyan-100 shadow-sm shadow-cyan-500/10 transition-colors hover:border-cyan-300/60 hover:bg-cyan-500/20 hover:text-white lg:inline-flex"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-[18px] w-[18px]" />
              ) : (
                <PanelLeftClose className="h-[18px] w-[18px]" />
              )}
            </button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 truncate text-sm text-slate-400">
              <NavLink to="/agent-chat" className="shrink-0 transition-colors hover:text-cyan-300">
                AGENT
              </NavLink>
              {breadcrumbSegments.map((seg, i) => (
                <span key={`${seg}-${i}`} className="flex min-w-0 items-center gap-1.5">
                  <span className="text-slate-600">/</span>
                  <span
                    className={`truncate ${
                      i === breadcrumbSegments.length - 1
                        ? 'font-medium text-slate-100'
                        : 'text-slate-400'
                    }`}
                  >
                    {seg}
                  </span>
                </span>
              ))}
            </nav>
          </div>
        </header>

        <div className="relative h-[calc(100vh-4rem)] w-full flex-1 overflow-hidden print:h-auto print:overflow-visible">
          {officeMounted && (
            <div
              aria-hidden={!isOfficeRoute}
              className={
                isOfficeRoute
                  ? 'h-full w-full'
                  : 'invisible pointer-events-none absolute inset-0 -z-10'
              }
            >
              <AgentChatView
                isRouteActive={isOfficeRoute}
                routeAgentId={officeRouteAgentId}
                onNotify={onNotify}
              />
            </div>
          )}

          {!isOfficeRoute && (
            <div className="relative z-10 h-full overflow-y-auto overflow-x-hidden print:overflow-visible">
              <main
                className={`mx-auto w-full px-4 py-7 transition-all duration-200 sm:px-6 lg:px-8 lg:py-8 ${
                  sidebarCollapsed ? 'max-w-[1440px]' : 'max-w-[1320px]'
                }`}
              >
                <Outlet />
              </main>
            </div>
          )}
        </div>
      </div>

      <ToastStack toasts={toasts} onDismiss={onDismissToast} />
    </div>
  );
}

function RequireAuth({ children }: { children: ReactElement }) {
  const { loading, authenticated, profileCompleted } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-cyan-300" />
      </div>
    );
  }

  if (!authenticated) {
    return (
      <Navigate
        to="/login"
        state={{ from: `${location.pathname}${location.search}` }}
        replace
      />
    );
  }

  if (!profileCompleted && location.pathname !== '/complete-profile') {
    return <Navigate to="/complete-profile" replace />;
  }

  return children;
}

export default function App() {
  const { authenticated, user } = useAuth();
  const [state, setState] = useState<DashboardState>(INITIAL_STATE);
  const [hydratingDb, setHydratingDb] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem('sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('sidebar-collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      if (authenticated) {
        void saveUiPrefs({ sidebarCollapsed: next });
      }
      return next;
    });
  }, [authenticated]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const hydratedFromServerRef = useRef(false);

  // Preload the 4 compressed 3D agent models once after authentication & initial paint
  useEffect(() => {
    if (!authenticated) return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => preloadAgentModels(), { timeout: 600 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => preloadAgentModels(), 180);
    return () => window.clearTimeout(timer);
  }, [authenticated]);

  const userId = user?.id ?? '';
  const lastFocusSyncRef = useRef(0);

  const syncFullStateFromServer = useCallback(async (showErrorToast = false) => {
    let attempts = 0;
    let serverState: DashboardState | null = null;
    while (attempts < 2 && !serverState) {
      attempts += 1;
      serverState = await fetchDashboardState();
      if (!serverState && attempts < 2) {
        await new Promise((r) => window.setTimeout(r, 450));
      }
    }
    if (serverState) {
      setState({
        ...serverState,
        groups: normalizeGroupSettings(serverState.groups, serverState.groups),
      });
      if (typeof serverState.uiPrefs?.sidebarCollapsed === 'boolean') {
        setSidebarCollapsed(serverState.uiPrefs.sidebarCollapsed);
        try {
          window.localStorage.setItem(
            'sidebar-collapsed',
            serverState.uiPrefs.sidebarCollapsed ? '1' : '0'
          );
        } catch {
          // ignore storage errors
        }
      }
      return true;
    }
    if (showErrorToast) {
      setToasts((prev) => [
        ...prev.slice(-2),
        {
          id: `toast-${Date.now()}-sync`,
          tone: 'error',
          message: 'Ma’lumotlarni bazadan yuklab bo‘lmadi. Sahifani yangilang.',
        },
      ]);
    }
    return false;
  }, []);

  useEffect(() => {
    if (!authenticated || !userId) {
      hydratedFromServerRef.current = false;
      setHydratingDb(false);
      setState(INITIAL_STATE);
      return;
    }
    let active = true;
    setHydratingDb(true);
    void syncFullStateFromServer(true).finally(() => {
      if (!active) return;
      hydratedFromServerRef.current = true;
      setHydratingDb(false);
    });
    return () => {
      active = false;
    };
  }, [authenticated, userId, syncFullStateFromServer]);

  useEffect(() => {
    if (!authenticated || !userId) return;
    const handleFocusSync = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastFocusSyncRef.current < 3000) return;
      lastFocusSyncRef.current = now;
      void syncFullStateFromServer(false);
    };
    window.addEventListener('focus', handleFocusSync);
    document.addEventListener('visibilitychange', handleFocusSync);
    return () => {
      window.removeEventListener('focus', handleFocusSync);
      document.removeEventListener('visibilitychange', handleFocusSync);
    };
  }, [authenticated, userId, syncFullStateFromServer]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pushToast = useCallback((tone: ToastItem['tone'], message: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  if (authenticated && hydratingDb && !hydratedFromServerRef.current) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-cyan-300" />
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginView />} />
      <Route path="/signup" element={<SignUpView />} />
      <Route path="/forgot-password" element={<ForgotPasswordView />} />
      <Route path="/complete-profile" element={<CompleteProfileView />} />

      <Route
        element={
          <RequireAuth>
            <AppLayout
              mobileMenuOpen={mobileMenuOpen}
              setMobileMenuOpen={setMobileMenuOpen}
              sidebarCollapsed={sidebarCollapsed}
              onToggleSidebar={toggleSidebar}
              state={state}
              toasts={toasts}
              onDismissToast={(id) =>
                setToasts((prev) => prev.filter((t) => t.id !== id))
              }
              onNotify={pushToast}
            />
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/agent-chat" replace />} />
        <Route path="3d-ofis" element={<Navigate to="/agent-chat" replace />} />
        <Route path="admin/*" element={<Navigate to="/agent-chat" replace />} />
        <Route path="admin" element={<Navigate to="/agent-chat" replace />} />
        <Route path="auth-logs/*" element={<Navigate to="/agent-chat" replace />} />
        <Route path="auth-logs" element={<Navigate to="/agent-chat" replace />} />
        <Route path="env-settings/*" element={<Navigate to="/agent-chat" replace />} />
        <Route path="env-settings" element={<Navigate to="/agent-chat" replace />} />
        <Route path="env/*" element={<Navigate to="/agent-chat" replace />} />
        <Route path="env" element={<Navigate to="/agent-chat" replace />} />

        <Route path="agent-chat" element={null} />
        <Route path="agent-chat/:agentId" element={null} />

        <Route
          path="vazifalar"
          element={<TasksView onNotify={pushToast} />}
        />

        <Route
          path="sozlamalar"
          element={<Navigate to="/sozlamalar/telegram" replace />}
        />
        <Route
          path="sozlamalar/omniroute"
          element={<Navigate to="/sozlamalar/telegram" replace />}
        />
        <Route
          path="sozlamalar/prompt"
          element={<Navigate to="/sozlamalar/telegram" replace />}
        />
        <Route
          path="sozlamalar/:section"
          element={<SettingsView onNotify={pushToast} />}
        />

        {/* Redirect removed admin routes back to 3D Ofis */}
        <Route path="database" element={<Navigate to="/agent-chat" replace />} />
        <Route path="ai/*" element={<Navigate to="/agent-chat" replace />} />
        <Route path="ai" element={<Navigate to="/agent-chat" replace />} />
        <Route path="loglar/*" element={<Navigate to="/agent-chat" replace />} />
        <Route path="loglar" element={<Navigate to="/agent-chat" replace />} />
        <Route path="hisobot" element={<Navigate to="/agent-chat" replace />} />
        <Route path="profil/*" element={<Navigate to="/agent-chat" replace />} />
        <Route path="profil" element={<Navigate to="/agent-chat" replace />} />
        <Route path="reaksiyalar/*" element={<Navigate to="/agent-chat" replace />} />
        <Route path="reaksiyalar" element={<Navigate to="/agent-chat" replace />} />
        <Route path="guruhlar/*" element={<Navigate to="/agent-chat" replace />} />
        <Route path="guruhlar" element={<Navigate to="/agent-chat" replace />} />
        <Route path="xotira/*" element={<Navigate to="/agent-chat" replace />} />
        <Route path="xotira" element={<Navigate to="/agent-chat" replace />} />
        <Route path="media/*" element={<Navigate to="/agent-chat" replace />} />
        <Route path="media" element={<Navigate to="/agent-chat" replace />} />

        <Route path="*" element={<Navigate to="/agent-chat" replace />} />
      </Route>
    </Routes>
  );
}
