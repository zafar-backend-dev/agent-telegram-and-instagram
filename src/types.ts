export type NavSection =
  | 'overview'
  | 'profile'
  | 'reactions'
  | 'groups'
  | 'memory'
  | 'logs'
  | 'report'
  | 'agent-chat'
  | 'tasks'
  | 'database'
  | 'settings';

export interface AuthUser {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  birthDate?: string | null;
  phoneMasked?: string;
  photoUrl?: string;
  email?: string;
  emailVerified?: boolean;
  profileCompleted?: boolean;
  isAdmin?: boolean;
  provider: 'google' | 'email';
}

export type AuthEventType =
  | 'login_attempt'
  | 'login_success'
  | 'login_failed'
  | 'signup_attempt'
  | 'signup_success'
  | 'signup_failed'
  | 'email_code_sent'
  | 'email_code_verified'
  | 'email_code_failed'
  | 'email_code_expired'
  | 'email_code_resent'
  | 'username_check'
  | 'username_available'
  | 'username_taken'
  | 'google_oauth_start'
  | 'google_oauth_success'
  | 'google_oauth_failed'
  | 'password_reset_request'
  | 'password_reset_code_sent'
  | 'password_reset_code_verified'
  | 'password_reset_code_failed'
  | 'password_reset_success'
  | 'password_reset_failed'
  | 'logout';

export interface AuthLogItem {
  id: number;
  userId: string | null;
  email: string | null;
  eventType: AuthEventType;
  status: 'success' | 'failed' | 'pending';
  errorMessage: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AuthLogsPage {
  logs: AuthLogItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export type LogLevel = 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';

export type MentionRule =
  | 'mention_only'
  | 'mention_or_reply'
  | 'all_messages'
  | 'keywords';

export type AiProviderMode = 'auto' | 'omniroute' | 'gemini_pool';

export type GeminiKeyStatus = 'active' | 'cooldown' | 'invalid';

export interface GeminiKeyItem {
  id: number;
  label: string;
  keyMask: string;
  enabled: boolean;
  status: GeminiKeyStatus;
  cooldownUntil: string | null;
  lastError: string;
  successCount: number;
  errorCount: number;
  lastUsedAt: string | null;
}

export interface PublicServerConfig {
  aiProviderMode: AiProviderMode;
  omniRouteUrl: string;
  omniRouteModel: string;
  omniRouteApiKeyMask: string;
  geminiModel: string;
  geminiKeysCount: number;
  geminiActiveKeysCount: number;
  telegramApiIdConfigured: boolean;
  telegramApiHashConfigured: boolean;
  telegramSessionConfigured: boolean;
  telegramConnected: boolean;
  telegramRuntimeOnline: boolean;
  telegramPhoneMasked: string;
  telegramAccountName: string;
  telegramUsername: string;
  omniRouteApiKeyConfigured: boolean;
  pexelsApiKeyConfigured: boolean;
  pexelsApiKeyMask: string;
  connectedMode: 'cloudsql';
}

export interface ConfigUpdatePayload {
  aiProviderMode?: AiProviderMode;
  telegramApiId?: string;
  telegramApiHash?: string;
  omniRouteUrl?: string;
  omniRouteApiKey?: string;
  omniRouteModel?: string;
  geminiModel?: string;
  pexelsApiKey?: string;
  clearFields?: string[];
}

export interface StatusCheckResult {
  ok: boolean;
  errorType?:
    | 'HTTPS Xatolik'
    | 'Authorization failed'
    | 'Serverga ulanib bo‘lmadi';
  message?: string;
  httpStatus?: number;
  latencyMs?: number;
  data?: {
    ok?: boolean;
    running?: boolean;
    uptimeSeconds?: number;
  };
}

export interface BotStatus {
  running: boolean;
  connectedAccount: string;
  phoneMasked: string;
  uptimeSeconds: number;
  messagesToday: number;
  messagesTotal: number;
  reactionsToday: number;
  reactionsTotal: number;
  activeGroups: number;
  avgResponseMs: number;
  lastActivityAt: string;
  hourlyActivity: Array<{
    hour: string;
    messages: number;
    reactions: number;
  }>;
}

export interface ProfileSettings {
  firstName: string;
  lastName: string;
  username: string;
  bio: string;
  autoAvatarEnabled: boolean;
  pexelsKeywords: string[];
  changeIntervalMinutes: number;
  currentAvatarUrl: string;
  lastChangedAt: string;
  rotationStyle: 'random' | 'sequential' | 'time_of_day';
}

export interface AISettings {
  omniRouteUrl: string;
  apiKey: string;
  modelName: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  contextWindow: number;
  typingSimulation: boolean;
}

export interface ReactionRule {
  id: string;
  enabled: boolean;
  triggerText: string;
  responseType: 'emoji' | 'text' | 'both';
  emoji: string;
  replyText: string;
  delaySeconds: number;
  matchMode: 'contains' | 'exact' | 'regex';
}

export interface ReactionSettings {
  enabled: boolean;
  globalDelaySeconds: number;
  cooldownSeconds: number;
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  telegramEmojis?: string[];
  telegramEmojisSyncedAt?: string;
  rules: ReactionRule[];
}

export interface TelegramGroup {
  id: string;
  title: string;
  username: string;
  enabled: boolean;
  mentionRuleOverride: MentionRule | 'default';
  memberCount: number;
  messagesHandled: number;
  lastMessageAt: string;
}

export interface GroupSettings {
  enabled: boolean;
  replyInPrivateGroups?: boolean;
  defaultMentionRule: MentionRule;
  triggerKeywords: string[];
  ignoreBots: boolean;
  maxReplyPerMinute: number;
  groups: TelegramGroup[];
}

export type MediaTypeKey = 'image' | 'gif' | 'sticker' | 'voice' | 'video';

export interface MediaCapability {
  key: MediaTypeKey;
  title: string;
  description: string;
  enabled: boolean;
  autoTranscribeOrDescribe: boolean;
  maxSizeMb: number;
  maxDurationSec?: number;
  engine: string;
  processedCount: number;
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  time: string;
  mediaTag?: string;
  senderName?: string;
}

export interface ConversationRecord {
  id: string;
  chatTitle: string;
  chatType: 'private' | 'group' | 'channel';
  username: string;
  messageCount: number;
  lastActive: string;
  summary: string;
  messages: ConversationMessage[];
}

export interface ReactionMemoryRecord {
  id: string;
  chatTitle: string;
  senderName: string;
  triggerMessage: string;
  reactionApplied: string;
  replySent?: string;
  delayUsedSec: number;
  timestamp: string;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  module: string;
  message: string;
}

export interface FullReportChatRow {
  id: string;
  chatTitle: string;
  chatType: 'private' | 'group' | 'channel';
  username: string;
  messageCount: number;
  storedMessages: number;
  mediaCount: number;
  lastActive: string;
  summary: string;
}

export interface FullReportData {
  generatedAt: string;
  running: boolean;
  chats: {
    total: number;
    private: number;
    group: number;
    channel: number;
    totalMessages: number;
    storedMessages: number;
    rows: FullReportChatRow[];
  };
  mediaBreakdown: Array<{ label: string; count: number }>;
  reactions: {
    totalEvents: number;
    incomingFromTelegram: number;
    sentByAgent: number;
    activeRules: number;
    totalRules: number;
    topEmojis: Array<{ emoji: string; count: number }>;
  };
  groups: {
    total: number;
    active: number;
    privateTotal: number;
    privateActive: number;
  };
  logs: {
    total: number;
    byLevel: Record<LogLevel, number>;
    recent: LogEntry[];
  };
  aiKeys: {
    total: number;
    active: number;
    cooldown: number;
    invalid: number;
    successCalls: number;
    errorCalls: number;
  };
}

export interface DashboardState {
  status: BotStatus;
  profile: ProfileSettings;
  ai: AISettings;
  reactions: ReactionSettings;
  groups: GroupSettings;
  media: MediaCapability[];
  conversations: ConversationRecord[];
  reactionMemory: ReactionMemoryRecord[];
  logs: LogEntry[];
  uiPrefs?: {
    sidebarCollapsed?: boolean;
  };
}

export type AgentPersonaId = 'commander' | 'analyst' | 'scout' | 'sentinel';

export type AgentChatRequestMode = 'auto' | AgentPersonaId;

export interface AgentSkippedAttempt {
  provider: string;
  label: string;
  reason: string;
}

export interface AgentChatSnapshot {
  generatedAt: string;
  running: boolean;
  telegramOnline: boolean;
  chatsTotal: number;
  messagesTotal: number;
  messagesToday: number;
  reactionsTotal: number;
  reactionsToday: number;
  mediaTotal: number;
  activeGroups: number;
  totalGroups: number;
  logsTotal: number;
  errorLogsCount: number;
  warningLogsCount: number;
  avgResponseMs: number;
  uptimeSeconds: number;
  accountHandle: string;
  accountEmail: string;
  geminiModel: string;
  activeKeysCount: number;
  cooldownKeysCount: number;
  invalidKeysCount: number;
  totalKeysCount: number;
  hourlyActivity: Array<{
    hour: string;
    messages: number;
    reactions: number;
  }>;
  mediaBreakdown: Array<{ label: string; count: number }>;
  topEmojis: Array<{ emoji: string; count: number }>;
  recentTimeline: LogEntry[];
  successCallsTotal: number;
  errorCallsTotal: number;
}

export interface AgentChatMessage {
  id: string;
  cursorId?: number;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  agentId?: AgentPersonaId;
  provider?: 'omniroute' | 'gemini_pool';
  model?: string;
  keyLabel?: string;
  latencyMs?: number;
  skippedAttempts?: AgentSkippedAttempt[];
  isError?: boolean;
}

export interface AgentChatMessagesPage {
  messages: AgentChatMessage[];
  hasMore: boolean;
  nextCursor: number | null;
}

export interface AgentChatResponseData {
  reply: string;
  agentId: AgentPersonaId;
  provider: 'omniroute' | 'gemini_pool';
  model: string;
  keyLabel?: string;
  latencyMs: number;
  skippedAttempts: AgentSkippedAttempt[];
  keys: GeminiKeyItem[];
  snapshot: AgentChatSnapshot;
}

export type DatabaseSslMode = 'auto' | 'require' | 'disable';

export interface DatabaseTableStat {
  name: string;
  rowCount: number;
  rlsEnabled: boolean;
}

export interface DatabaseProbeData {
  ok: boolean;
  message?: string;
  latencyMs: number;
  database?: string;
  user?: string;
  version?: string;
  tableCount?: number;
  tables?: DatabaseTableStat[];
}

export interface DatabaseConfigPublic {
  configured: boolean;
  connected: boolean;
  host: string;
  port: number;
  dbName: string;
  user: string;
  hasPassword: boolean;
  sslMode: DatabaseSslMode;
  supabaseUrl: string;
  latencyMs?: number;
  version?: string;
  tableCount?: number;
  tables: DatabaseTableStat[];
  errorMessage?: string;
}

export type IntegrationPlatform = 'telegram' | 'instagram' | 'youtube';
export type TelegramIntegrationMode = 'session';

export interface UserIntegrationItem {
  platform: IntegrationPlatform;
  status: 'connected' | 'disconnected' | 'coming_soon' | 'error';
  connected: boolean;
  mode?: TelegramIntegrationMode;
  accountName?: string;
  username?: string;
  phoneMasked?: string;
  tokenMask?: string;
  runtimeOnline?: boolean;
  updatedAt: string | null;
}

export interface UserIntegrationsMap {
  telegram: UserIntegrationItem;
  instagram: UserIntegrationItem;
  youtube: UserIntegrationItem;
}

export type OfficeEmployeeSlug = 'javlon' | 'madina' | 'sardor' | 'aziz';

export type UserAgentStatusKind =
  | 'passive'
  | 'listening'
  | 'speaking'
  | 'computer'
  | 'waiting'
  | 'working';

export interface UserAgentRecord {
  agentId: AgentPersonaId;
  employeeId: OfficeEmployeeSlug;
  name: string;
  role: string;
  systemPrompt: string;
  statusKind: UserAgentStatusKind;
  statusLabel: string;
  posture: 'sit' | 'stand';
  updatedAt: string;
}

export interface AgentMemoryRecord {
  agentId: AgentPersonaId;
  employeeId: OfficeEmployeeSlug;
  key: string;
  value: string;
  updatedAt: string;
}

export type UserTaskStatus = 'pending' | 'in_progress' | 'done';
export type UserTaskPriority = 'low' | 'normal' | 'high';

export interface UserTaskRecord {
  id: string;
  agentId: AgentPersonaId;
  employeeId: OfficeEmployeeSlug;
  title: string;
  status: UserTaskStatus;
  priority: UserTaskPriority;
  dueLabel: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentConversationSession {
  id: string;
  agentId: AgentPersonaId;
  employeeId: OfficeEmployeeSlug;
  title: string;
  messageCount: number;
  summary: string;
  startedAt: string;
  lastMessageAt: string | null;
}

export interface VirtualOfficeBootstrap {
  agents: UserAgentRecord[];
  messages: AgentChatMessage[];
  messagesHasMore?: boolean;
  messagesNextCursor?: number | null;
  memory: AgentMemoryRecord[];
  tasks: UserTaskRecord[];
  conversations: AgentConversationSession[];
}

export interface GeminiPoolHealthReport {
  total: number;
  active: number;
  cooldown: number;
  exhausted: number;
  cursor: number;
  keys: Array<{
    label: string;
    keyMask: string;
    source: 'ai_settings' | 'gemini_api_keys' | 'env';
    state: 'active' | 'cooldown' | 'exhausted';
    cooldownRemainingSec: number;
    successCount: number;
    errorCount: number;
    lastError: string;
    lastUsedAt: string | null;
  }>;
}

export interface AdminVirtualOfficeUserSummary {
  uid: string;
  email: string;
  displayName: string;
  agentsCount: number;
  messagesCount: number;
  memoriesCount: number;
  tasksCount: number;
  lastActiveAt: string | null;
}
