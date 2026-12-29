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
import type {
  DashboardState,
  LogEntry,
  ProfileSettings,
  AISettings,
  ReactionSettings,
  GroupSettings,
  MentionRule,
  TelegramGroup,
  PublicServerConfig,
  ConversationRecord,
  ReactionMemoryRecord,
} from './types';
import { INITIAL_STATE } from './data/defaults';
import {
  fetchServerConfig,
  fetchDashboardState,
  saveUiPrefs,
  serverProxyRequest,
  EMPTY_SERVER_CONFIG,
  nowTimeString,
} from './services/api';
import { Sidebar, NAV_ITEMS } from './components/Sidebar';
import { ToastStack, type ToastItem } from './components/ui/Controls';
import { OverviewView } from './views/OverviewView';
import { ProfileView } from './views/ProfileView';
import { ReactionsView } from './views/ReactionsView';
import { GroupsView } from './views/GroupsView';
import { MemoryView } from './views/MemoryView';
import { LogsView } from './views/LogsView';
import { ReportView } from './views/ReportView';
import { AgentChatView } from './views/AgentChatView';
import { DatabaseView } from './views/DatabaseView';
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
}: {
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (v: boolean) => void;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  state: DashboardState;
  toasts: ToastItem[];
  onDismissToast: (id: string) => void;
}) {
  const { pathname } = useLocation();
  const { user, signOut } = useAuth();

  const breadcrumbSegments = (() => {
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length === 0) return ['Bosh sahifa'];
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
      return agentLabel ? ['AGENT Virtual Office', agentLabel] : ['AGENT Virtual Office'];
    }
    const match = NAV_ITEMS.find(
      (i) => i.path !== '/' && pathname.startsWith(`/${i.path.split('/')[1]}`)
    );
    const rootLabel = match ? match.label : 'Bosh sahifa';
    if (parts.length === 1) return [rootLabel];
    const subLabels: Record<string, string> = {
      qoidalar: 'Qoidalar',
      hodisalar: 'Hodisalar',
      sozlamalar: 'Sozlamalar',
      yangi: 'Yangi',
      royxat: 'Ro‘yxat',
      suhbatlar: 'Suhbat tarixi',
      reaksiyalar: 'Reaksiyalar',
      prompt: 'Prompt va parametrlar',
      telegram: 'Telegram',
      omniroute: 'AI va Kalitlar',
      info: 'INFO',
      success: 'SUCCESS',
      warning: 'WARNING',
      error: 'ERROR',
      hisobot: 'Hisobot',
      'agent-chat': 'Agent Chat',
      database: 'Database',
    };
    const rest = parts
      .slice(1)
      .map((seg) => subLabels[seg.toLowerCase()] || decodeURIComponent(seg));
    return [rootLabel, ...rest];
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
              <NavLink to="/" className="shrink-0 transition-colors hover:text-cyan-300">
                Agent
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

        {pathname.startsWith('/agent-chat') ? (
          <div className="relative h-[calc(100vh-4rem)] w-full flex-1 overflow-hidden">
            <Outlet />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto overflow-x-hidden print:overflow-visible">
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

      <ToastStack toasts={toasts} onDismiss={onDismissToast} />
    </div>
  );
}

function RequireAuth({ children }: { children: ReactElement }) {
  const { loading, authenticated } = useAuth();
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

  return children;
}

export default function App() {
  const { authenticated, user } = useAuth();
  const [state, setState] = useState<DashboardState>(INITIAL_STATE);
  const [serverConfig, setServerConfig] =
    useState<PublicServerConfig>(EMPTY_SERVER_CONFIG);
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
  const [logStreaming, setLogStreaming] = useState(true);
  const [syncingProfile, setSyncingProfile] = useState(false);
  const [refreshingReactions, setRefreshingReactions] = useState(false);
  const [syncingReactions, setSyncingReactions] = useState(false);
  const [syncingGroups, setSyncingGroups] = useState(false);
  const [refreshingMemory, setRefreshingMemory] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const hydratedFromServerRef = useRef(false);

  // Preload the 4 compressed 3D agent models once right after initial paint
  useEffect(() => {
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
  }, []);

  const applyTelegramProfilePatch = useCallback(
    (
      prev: DashboardState,
      patch: {
        firstName?: string;
        lastName?: string;
        username?: string;
        bio?: string;
        phoneMasked?: string;
        photoUrl?: string;
        currentAvatarUrl?: string;
      }
    ): DashboardState => {
      const nextFirst = patch.firstName ?? prev.profile.firstName;
      const nextLast = patch.lastName ?? prev.profile.lastName;
      const nextUsername = patch.username ?? prev.profile.username;
      const nextBio = patch.bio ?? prev.profile.bio;
      const nextPhone = patch.phoneMasked || prev.status.phoneMasked;
      const nextAccount =
        `${nextFirst} ${nextLast}`.trim() || nextUsername || prev.status.connectedAccount;
      const rawCandidateAvatar = patch.photoUrl || patch.currentAvatarUrl;
      const safeCandidateAvatar =
        typeof rawCandidateAvatar === 'string' &&
        (rawCandidateAvatar.startsWith('https://') ||
          rawCandidateAvatar.startsWith('/') ||
          rawCandidateAvatar.startsWith('data:image/jpeg;base64,') ||
          rawCandidateAvatar.startsWith('data:image/png;base64,') ||
          rawCandidateAvatar.startsWith('data:image/webp;base64,'))
          ? rawCandidateAvatar
          : '';
      const nextAvatar = safeCandidateAvatar || prev.profile.currentAvatarUrl;

      return {
        ...prev,
        status: {
          ...prev.status,
          connectedAccount: nextAccount,
          phoneMasked: nextPhone,
        },
        profile: {
          ...prev.profile,
          firstName: nextFirst,
          lastName: nextLast,
          username: nextUsername,
          bio: nextBio,
          currentAvatarUrl: nextAvatar,
        },
      };
    },
    []
  );

  const userId = user?.id ?? '';
  const lastFocusSyncRef = useRef(0);

  const syncFullStateFromServer = useCallback(async (showErrorToast = false) => {
    let attempts = 0;
    let serverState: DashboardState | null = null;
    let cfg: PublicServerConfig = EMPTY_SERVER_CONFIG;
    while (attempts < 2 && !serverState) {
      attempts += 1;
      const [fetchedCfg, fetchedState] = await Promise.all([
        fetchServerConfig(),
        fetchDashboardState(),
      ]);
      cfg = fetchedCfg;
      serverState = fetchedState;
      if (!serverState && attempts < 2) {
        await new Promise((r) => window.setTimeout(r, 450));
      }
    }
    setServerConfig(cfg);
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
      setServerConfig(EMPTY_SERVER_CONFIG);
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

  const appendLog = useCallback((entry: Omit<LogEntry, 'id' | 'timestamp'>) => {
    const next: LogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowTimeString(),
      ...entry,
    };
    setState((prev) => ({
      ...prev,
      logs: [...prev.logs.slice(-199), next],
    }));
  }, []);

  useEffect(() => {
    if (!authenticated || !logStreaming) return;
    const interval = window.setInterval(async () => {
      const [logsRes, memRes] = await Promise.all([
        serverProxyRequest<{ logs?: LogEntry[] }>('/api/logs', 'GET'),
        serverProxyRequest<{
          conversations?: ConversationRecord[];
          reactionMemory?: ReactionMemoryRecord[];
        }>('/api/memory', 'GET'),
      ]);
      setState((prev) => ({
        ...prev,
        logs:
          logsRes.ok && Array.isArray(logsRes.data?.logs)
            ? logsRes.data!.logs!
            : prev.logs,
        conversations:
          memRes.ok && Array.isArray(memRes.data?.conversations)
            ? memRes.data!.conversations!
            : prev.conversations,
        reactionMemory:
          memRes.ok && Array.isArray(memRes.data?.reactionMemory)
            ? memRes.data!.reactionMemory!
            : prev.reactionMemory,
      }));
    }, 8000);
    return () => window.clearInterval(interval);
  }, [authenticated, logStreaming]);

  const callApi = async (
    endpoint: string,
    method: 'POST' | 'PUT' | 'DELETE',
    body?: unknown
  ): Promise<boolean> => {
    const res = await serverProxyRequest(endpoint, method, body);
    if (!res.ok) {
      pushToast('error', res.message || res.errorType || 'So‘rovni bajarib bo‘lmadi.');
      appendLog({
        level: 'ERROR',
        module: 'api',
        message: `${method} ${endpoint} — ${res.errorType || 'Xatolik'}: ${res.message ?? ''}`,
      });
      return false;
    }
    return true;
  };

  const handleToggleBot = async () => {
    const nextRunning = !state.status.running;
    const ok = await callApi('/api/bot/toggle', 'POST', {
      running: nextRunning,
    });
    if (!ok) return;
    setState((prev) => ({
      ...prev,
      status: {
        ...prev.status,
        running: nextRunning,
        lastActivityAt: 'Hozirgina',
      },
    }));
    appendLog({
      level: nextRunning ? 'SUCCESS' : 'WARNING',
      module: 'client',
      message: nextRunning
        ? 'Agent ishga tushirildi.'
        : 'Agent foydalanuvchi tomonidan to‘xtatildi.',
    });
    pushToast(
      nextRunning ? 'success' : 'info',
      nextRunning ? 'Userbot ishga tushirildi.' : 'Userbot to‘xtatildi.'
    );
  };

  const handleSaveProfile = async (next: ProfileSettings) => {
    const res = await serverProxyRequest<{ profile?: ProfileSettings }>(
      '/api/profile',
      'PUT',
      next
    );
    if (!res.ok) {
      pushToast('error', res.message || res.errorType || 'Profilni saqlab bo‘lmadi.');
      return;
    }
    const saved = res.data?.profile ?? next;
    setState((prev) => ({
      ...prev,
      status: {
        ...prev.status,
        connectedAccount: `${saved.firstName} ${saved.lastName}`.trim() || prev.status.connectedAccount,
      },
      profile: saved,
    }));
    appendLog({
      level: 'SUCCESS',
      module: 'profile',
      message: `Profil saqlandi: ${saved.firstName} ${saved.lastName}.`,
    });
    pushToast('success', 'Profil sozlamalari bazaga saqlandi.');
  };

  const handleSyncProfileFromTelegram = async () => {
    setSyncingProfile(true);
    try {
      const res = await serverProxyRequest<{
        profile?: {
          firstName?: string;
          lastName?: string;
          username?: string;
          bio?: string;
          phoneMasked?: string;
          photoUrl?: string;
          currentAvatarUrl?: string;
        };
      }>('/api/profile', 'GET');
      if (res.ok && res.data?.profile) {
        setState((prev) =>
          applyTelegramProfilePatch(prev, res.data!.profile!)
        );
        pushToast('success', 'Profil ma’lumotlari yangilandi.');
      } else {
        pushToast('error', res.message || 'Profilni yangilab bo‘lmadi.');
      }
    } finally {
      setSyncingProfile(false);
    }
  };

  const handleSaveAI = async (next: AISettings) => {
    const ok = await callApi('/api/ai', 'PUT', {
      ...next,
      apiKey: next.apiKey || undefined,
    });
    if (!ok) return;
    setState((prev) => ({ ...prev, ai: { ...next, apiKey: '' } }));
    appendLog({
      level: 'SUCCESS',
      module: 'ai',
      message: `AI sozlamalari yangilandi (model: ${next.modelName}).`,
    });
    pushToast('success', 'AI sozlamalari saqlandi.');
  };

  const handleSaveReactions = async (
    next: ReactionSettings,
    toastMessage = 'Reaksiya sozlamalari saqlandi.'
  ): Promise<boolean> => {
    const res = await serverProxyRequest<{ reactions?: ReactionSettings }>(
      '/api/reactions',
      'PUT',
      next
    );
    if (!res.ok) {
      pushToast('error', res.message || res.errorType || 'Reaksiyalarni saqlab bo‘lmadi.');
      appendLog({
        level: 'ERROR',
        module: 'reactions',
        message: `PUT /api/reactions — ${res.errorType || 'Xatolik'}: ${res.message ?? ''}`,
      });
      return false;
    }
    const saved = res.data?.reactions ?? next;
    setState((prev) => ({ ...prev, reactions: saved }));
    appendLog({
      level: 'SUCCESS',
      module: 'reactions',
      message: `Reaksiyalar saqlandi: ${saved.rules.length} ta qoida (${saved.enabled ? 'yoqilgan' : 'o‘chirilgan'}).`,
    });
    if (toastMessage) pushToast('success', toastMessage);
    return true;
  };

  const handleRefreshReactions = async () => {
    setRefreshingReactions(true);
    try {
      const [rxRes, memRes] = await Promise.all([
        serverProxyRequest<{ reactions?: ReactionSettings | null }>(
          '/api/reactions',
          'GET'
        ),
        serverProxyRequest<{ reactionMemory?: ReactionMemoryRecord[] }>(
          '/api/memory',
          'GET'
        ),
      ]);
      if (!rxRes.ok) {
        pushToast('error', rxRes.message || rxRes.errorType || 'Reaksiyalarni yuklab bo‘lmadi.');
        return;
      }
      setState((prev) => ({
        ...prev,
        reactions:
          rxRes.data?.reactions && typeof rxRes.data.reactions === 'object'
            ? rxRes.data.reactions
            : prev.reactions,
        reactionMemory:
          memRes.ok && Array.isArray(memRes.data?.reactionMemory)
            ? memRes.data!.reactionMemory!
            : prev.reactionMemory,
      }));
      pushToast('success', 'Reaksiya qoidalari va hodisalari yangilandi.');
    } finally {
      setRefreshingReactions(false);
    }
  };

  const handleSyncReactionsFromTelegram = async () => {
    setSyncingReactions(true);
    try {
      const res = await serverProxyRequest<{
        reactions?: ReactionSettings;
        reactionMemory?: ReactionMemoryRecord[];
        emojiCount?: number;
      }>('/api/reactions/sync', 'POST');
      if (!res.ok) {
        pushToast('error', res.message || 'Telegramdan reaksiyalarni yuklab bo‘lmadi.');
        return;
      }
      setState((prev) => ({
        ...prev,
        reactions: res.data?.reactions ?? prev.reactions,
        reactionMemory: Array.isArray(res.data?.reactionMemory)
          ? res.data!.reactionMemory!
          : prev.reactionMemory,
      }));
      pushToast(
        'success',
        `Telegramdan ${res.data?.emojiCount ?? res.data?.reactions?.telegramEmojis?.length ?? 0} ta reaksiya emojisi yuklandi.`
      );
    } finally {
      setSyncingReactions(false);
    }
  };

  const handleSaveGroups = async (next: GroupSettings) => {
    const ok = await callApi('/api/groups', 'PUT', next);
    if (!ok) return;
    setState((prev) => ({ ...prev, groups: next }));
    appendLog({
      level: 'SUCCESS',
      module: 'groups',
      message: `Guruh sozlamalari saqlandi (${next.groups.filter((g) => g.enabled).length} ta faol).`,
    });
    pushToast('success', 'Guruh sozlamalari saqlandi.');
  };

  const handleSyncGroupsFromTelegram = async () => {
    setSyncingGroups(true);
    try {
      const res = await serverProxyRequest<{ groups?: GroupSettings }>(
        '/api/groups/sync',
        'POST'
      );
      if (!res.ok) {
        pushToast('error', res.message || res.errorType || 'Guruhlarni yuklab bo‘lmadi.');
        return;
      }
      if (res.data?.groups && typeof res.data.groups === 'object') {
        const normalized = normalizeGroupSettings(res.data.groups, state.groups);
        setState((prev) => ({
          ...prev,
          groups: normalizeGroupSettings(res.data!.groups!, prev.groups),
        }));
        pushToast(
          'success',
          `${normalized.groups.length} ta guruh yangilandi.`
        );
      }
    } finally {
      setSyncingGroups(false);
    }
  };

  const handleRefreshMemory = async () => {
    setRefreshingMemory(true);
    try {
      const res = await serverProxyRequest<{
        conversations?: ConversationRecord[];
        reactionMemory?: ReactionMemoryRecord[];
      }>('/api/memory', 'GET');
      if (!res.ok) {
        pushToast('error', res.message || res.errorType || 'Xotirani yuklab bo‘lmadi.');
        return;
      }
      setState((prev) => ({
        ...prev,
        conversations: Array.isArray(res.data?.conversations)
          ? res.data!.conversations!
          : prev.conversations,
        reactionMemory: Array.isArray(res.data?.reactionMemory)
          ? res.data!.reactionMemory!
          : prev.reactionMemory,
      }));
      pushToast('success', 'Xotira yangilandi.');
    } finally {
      setRefreshingMemory(false);
    }
  };

  const handleDeleteConversation = async (id: string) => {
    const ok = await callApi(
      `/api/memory/conversations/${encodeURIComponent(id)}`,
      'DELETE'
    );
    if (!ok) return;
    setState((prev) => ({
      ...prev,
      conversations: prev.conversations.filter((c) => c.id !== id),
    }));
    pushToast('info', 'Suhbat tarixi o‘chirildi.');
  };

  const handleClearAllConversations = async () => {
    const ok = await callApi('/api/memory/conversations', 'DELETE');
    if (!ok) return;
    setState((prev) => ({ ...prev, conversations: [] }));
    pushToast('info', 'Barcha suhbat tarixi tozalandi.');
  };

  const handleClearReactionMemory = async () => {
    const ok = await callApi('/api/memory/reactions', 'DELETE');
    if (!ok) return;
    setState((prev) => ({ ...prev, reactionMemory: [] }));
    pushToast('info', 'Reaksiya xotirasi tozalandi.');
  };

  const handleClearLogs = async () => {
    const ok = await callApi('/api/logs', 'DELETE');
    if (!ok) return;
    setState((prev) => ({ ...prev, logs: [] }));
    pushToast('info', 'Log oynasi tozalandi.');
  };

  const handleExportMemory = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      conversations: state.conversations,
      reactionMemory: state.reactionMemory,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agent-memory-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('success', 'Xotira JSON formatda yuklab olindi.');
  };

  const activeGroupsCount = state.groups.groups.filter((g) => g.enabled).length;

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
            />
          </RequireAuth>
        }
      >
        <Route
          index
          element={
            <OverviewView
              status={state.status}
              profile={state.profile}
              logs={state.logs}
              activeGroupsCount={activeGroupsCount}
              onToggleBot={handleToggleBot}
            />
          }
        />

        <Route
          path="profil"
          element={
            <ProfileView
              profile={state.profile}
              phoneMasked={state.status.phoneMasked}
              syncing={syncingProfile}
              onSave={handleSaveProfile}
              onSyncTelegram={handleSyncProfileFromTelegram}
            />
          }
        />
        <Route path="profil/:tab" element={<Navigate to="/profil" replace />} />

        <Route path="ai" element={<Navigate to="/sozlamalar/omniroute" replace />} />
        <Route path="ai/prompt" element={<Navigate to="/sozlamalar/prompt" replace />} />
        <Route path="ai/parametrlar" element={<Navigate to="/sozlamalar/prompt" replace />} />
        <Route path="ai/:tab" element={<Navigate to="/sozlamalar/omniroute" replace />} />

        <Route
          path="reaksiyalar"
          element={<Navigate to="/reaksiyalar/qoidalar" replace />}
        />
        <Route
          path="reaksiyalar/:tab"
          element={
            <ReactionsView
              reactions={state.reactions}
              reactionMemory={state.reactionMemory}
              refreshing={refreshingReactions}
              syncingTelegram={syncingReactions}
              onRefresh={handleRefreshReactions}
              onSyncTelegram={handleSyncReactionsFromTelegram}
              onSave={handleSaveReactions}
            />
          }
        />
        <Route
          path="reaksiyalar/:tab/:ruleId"
          element={
            <ReactionsView
              reactions={state.reactions}
              reactionMemory={state.reactionMemory}
              refreshing={refreshingReactions}
              syncingTelegram={syncingReactions}
              onRefresh={handleRefreshReactions}
              onSyncTelegram={handleSyncReactionsFromTelegram}
              onSave={handleSaveReactions}
            />
          }
        />

        <Route
          path="guruhlar"
          element={<Navigate to="/guruhlar/royxat" replace />}
        />
        <Route
          path="guruhlar/:tab"
          element={
            <GroupsView
              groups={state.groups}
              syncing={syncingGroups}
              onSyncTelegram={handleSyncGroupsFromTelegram}
              onSave={handleSaveGroups}
            />
          }
        />

        <Route path="media" element={<Navigate to="/" replace />} />
        <Route path="media/:type" element={<Navigate to="/" replace />} />

        <Route
          path="xotira"
          element={<Navigate to="/xotira/suhbatlar" replace />}
        />
        <Route
          path="xotira/:tab"
          element={
            <MemoryView
              conversations={state.conversations}
              reactionMemory={state.reactionMemory}
              refreshing={refreshingMemory}
              onRefresh={handleRefreshMemory}
              onDeleteConversation={handleDeleteConversation}
              onClearConversations={handleClearAllConversations}
              onClearReactionMemory={handleClearReactionMemory}
              onExport={handleExportMemory}
            />
          }
        />
        <Route
          path="xotira/:tab/:id"
          element={
            <MemoryView
              conversations={state.conversations}
              reactionMemory={state.reactionMemory}
              refreshing={refreshingMemory}
              onRefresh={handleRefreshMemory}
              onDeleteConversation={handleDeleteConversation}
              onClearConversations={handleClearAllConversations}
              onClearReactionMemory={handleClearReactionMemory}
              onExport={handleExportMemory}
            />
          }
        />

        <Route
          path="loglar"
          element={
            <LogsView
              logs={state.logs}
              streaming={logStreaming}
              onToggleStream={() => setLogStreaming((s) => !s)}
              onClear={handleClearLogs}
              onCopySuccess={(msg) => pushToast('success', msg)}
            />
          }
        />
        <Route
          path="loglar/:level"
          element={
            <LogsView
              logs={state.logs}
              streaming={logStreaming}
              onToggleStream={() => setLogStreaming((s) => !s)}
              onClear={handleClearLogs}
              onCopySuccess={(msg) => pushToast('success', msg)}
            />
          }
        />

        <Route
          path="hisobot"
          element={<ReportView onNotify={pushToast} />}
        />

        <Route
          path="agent-chat"
          element={<AgentChatView onNotify={pushToast} />}
        />
        <Route
          path="agent-chat/:agentId"
          element={<AgentChatView onNotify={pushToast} />}
        />

        <Route
          path="database"
          element={<DatabaseView onNotify={pushToast} />}
        />

        <Route
          path="sozlamalar"
          element={<Navigate to="/sozlamalar/omniroute" replace />}
        />
        <Route
          path="sozlamalar/:section"
          element={
            <SettingsView
              ai={state.ai}
              serverConfig={serverConfig}
              onSaveAi={handleSaveAI}
              onConfigUpdated={setServerConfig}
              onNotify={pushToast}
            />
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
