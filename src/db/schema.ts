import {
  bigserial,
  boolean,
  date,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  photoUrl: text('photo_url').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const agentSettings = pgTable('agent_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  aiProviderMode: text('ai_provider_mode').notNull().default('gemini_pool'),
  omniRouteUrl: text('omni_route_url').notNull().default(''),
  omniRouteModel: text('omni_route_model').notNull().default('smart-coder'),
  omniRouteApiKeyEnc: text('omni_route_api_key_enc').notNull().default(''),
  omniRouteApiKeyMask: text('omni_route_api_key_mask').notNull().default(''),
  geminiModel: text('gemini_model').notNull().default('gemini-helium'),
  telegramApiIdEnc: text('telegram_api_id_enc').notNull().default(''),
  telegramApiHashEnc: text('telegram_api_hash_enc').notNull().default(''),
  telegramSessionEnc: text('telegram_session_enc').notNull().default(''),
  telegramPhoneMasked: text('telegram_phone_masked').notNull().default(''),
  telegramAccountName: text('telegram_account_name').notNull().default(''),
  telegramUsername: text('telegram_username').notNull().default(''),
  telegramConnected: boolean('telegram_connected').notNull().default(false),
  pexelsApiKeyEnc: text('pexels_api_key_enc').notNull().default(''),
  pexelsApiKeyMask: text('pexels_api_key_mask').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const aiSettings = pgTable('ai_settings', {
  id: serial('id').primaryKey(),
  userId: text('user_id').notNull().unique(),
  providerMode: text('provider_mode').notNull().default('gemini_pool'),
  omniRouteUrl: text('omni_route_url').notNull().default(''),
  omniRouteApiKey: text('omni_route_api_key').notNull().default(''),
  omniRouteApiKeyMask: text('omni_route_api_key_mask').notNull().default(''),
  omniRouteModel: text('omni_route_model').notNull().default('smart-coder'),
  geminiModel: text('gemini_model').notNull().default('gemini-helium'),
  geminiApiKeys: jsonb('gemini_api_keys')
    .$type<Array<Record<string, unknown> | string>>()
    .notNull()
    .default([]),
  ttsConfig: jsonb('tts_config')
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  telegramSession: jsonb('telegram_session')
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const userIntegrations = pgTable(
  'user_integrations',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id').notNull(),
    platform: text('platform').notNull(), // 'telegram' | 'instagram' | 'youtube'
    credentialsEncrypted: text('credentials_encrypted').notNull().default(''),
    status: text('status').notNull().default('disconnected'), // 'connected' | 'disconnected' | 'coming_soon' | 'error'
    metaJson: jsonb('meta_json').$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('user_integrations_user_platform_idx').on(t.userId, t.platform)]
);

export const geminiApiKeys = pgTable('gemini_api_keys', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  label: text('label').notNull().default(''),
  apiKeyEnc: text('api_key_enc').notNull(),
  keyMask: text('key_mask').notNull().default(''),
  enabled: boolean('enabled').notNull().default(true),
  status: text('status').notNull().default('active'), // active | cooldown | invalid
  cooldownUntil: timestamp('cooldown_until'),
  lastError: text('last_error').notNull().default(''),
  successCount: integer('success_count').notNull().default(0),
  errorCount: integer('error_count').notNull().default(0),
  lastUsedAt: timestamp('last_used_at'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const dashboardConfigs = pgTable('dashboard_configs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  running: boolean('running').notNull().default(true),
  statusJson: jsonb('status_json').$type<Record<string, unknown>>().notNull(),
  profileJson: jsonb('profile_json').$type<Record<string, unknown>>().notNull(),
  aiJson: jsonb('ai_json').$type<Record<string, unknown>>().notNull(),
  reactionsMetaJson: jsonb('reactions_meta_json').$type<Record<string, unknown>>().notNull(),
  groupsMetaJson: jsonb('groups_meta_json').$type<Record<string, unknown>>().notNull(),
  mediaJson: jsonb('media_json').$type<Array<Record<string, unknown>>>().notNull(),
  uiPrefsJson: jsonb('ui_prefs_json').$type<Record<string, unknown>>().notNull().default({ sidebarCollapsed: false }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const reactionRules = pgTable(
  'reaction_rules',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    externalId: text('external_id').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    triggerText: text('trigger_text').notNull().default(''),
    responseType: text('response_type').notNull().default('both'),
    emoji: text('emoji').notNull().default(''),
    replyText: text('reply_text').notNull().default(''),
    delaySeconds: doublePrecision('delay_seconds').notNull().default(1.5),
    matchMode: text('match_mode').notNull().default('contains'),
    sortOrder: integer('sort_order').notNull().default(0),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('reaction_rules_user_ext_idx').on(t.userId, t.externalId)]
);

export const telegramGroups = pgTable(
  'telegram_groups',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    externalId: text('external_id').notNull(),
    title: text('title').notNull().default(''),
    username: text('username').notNull().default(''),
    enabled: boolean('enabled').notNull().default(true),
    mentionRuleOverride: text('mention_rule_override').notNull().default('default'),
    memberCount: integer('member_count').notNull().default(0),
    messagesHandled: integer('messages_handled').notNull().default(0),
    lastMessageAt: text('last_message_at').notNull().default('—'),
    sortOrder: integer('sort_order').notNull().default(0),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('telegram_groups_user_ext_idx').on(t.userId, t.externalId)]
);

export const conversations = pgTable(
  'conversations',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    externalId: text('external_id').notNull(),
    agentId: text('agent_id'),
    chatTitle: text('chat_title').notNull().default(''),
    chatType: text('chat_type').notNull().default('private'),
    username: text('username').notNull().default(''),
    messageCount: integer('message_count').notNull().default(0),
    lastActive: text('last_active').notNull().default(''),
    summary: text('summary').notNull().default(''),
    messagesJson: jsonb('messages_json').$type<Array<Record<string, unknown>>>().notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow(),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('conversations_user_ext_idx').on(t.userId, t.externalId)]
);

export const reactionMemory = pgTable(
  'reaction_memory',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    externalId: text('external_id').notNull(),
    chatTitle: text('chat_title').notNull().default(''),
    senderName: text('sender_name').notNull().default(''),
    triggerMessage: text('trigger_message').notNull().default(''),
    reactionApplied: text('reaction_applied').notNull().default(''),
    replySent: text('reply_sent'),
    delayUsedSec: doublePrecision('delay_used_sec').notNull().default(0),
    timestampLabel: text('timestamp_label').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('reaction_memory_user_ext_idx').on(t.userId, t.externalId)]
);

export const appLogs = pgTable(
  'app_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    externalId: text('external_id').notNull(),
    timestampLabel: text('timestamp_label').notNull().default(''),
    level: text('level').notNull().default('INFO'),
    module: text('module').notNull().default('system'),
    message: text('message').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('app_logs_user_ext_idx').on(t.userId, t.externalId)]
);

export const agentChatMessages = pgTable(
  'agent_chat_messages',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    externalId: text('external_id').notNull(),
    role: text('role').notNull(), // 'user' | 'assistant'
    text: text('text').notNull().default(''),
    timestampLabel: text('timestamp_label').notNull().default(''),
    agentId: text('agent_id'),
    provider: text('provider'),
    model: text('model'),
    keyLabel: text('key_label'),
    latencyMs: integer('latency_ms'),
    skippedAttemptsJson: jsonb('skipped_attempts_json').$type<Array<Record<string, unknown>>>(),
    isError: boolean('is_error').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('agent_chat_messages_user_ext_idx').on(t.userId, t.externalId)]
);

export const userAgents = pgTable(
  'user_agents',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    agentId: text('agent_id').notNull(), // 'commander' | 'analyst' | 'sentinel' | 'scout'
    name: text('name').notNull(),
    role: text('role').notNull(),
    systemPrompt: text('system_prompt').notNull().default(''),
    statusKind: text('status_kind').notNull().default('passive'), // 'passive' | 'listening' | 'speaking' | 'computer' | 'waiting' | 'working'
    statusLabel: text('status_label').notNull().default('Passiv'),
    posture: text('posture').notNull().default('sit'), // 'sit' | 'stand'
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('user_agents_user_agent_idx').on(t.userId, t.agentId)]
);

export const agentMemory = pgTable(
  'agent_memory',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    agentId: text('agent_id').notNull(), // 'commander' | 'analyst' | 'sentinel' | 'scout'
    key: text('key').notNull(),
    value: text('value').notNull().default(''),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('agent_memory_user_agent_key_idx').on(t.userId, t.agentId, t.key)]
);

export const userTasks = pgTable(
  'user_tasks',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    externalId: text('external_id').notNull(),
    agentId: text('agent_id').notNull().default('commander'),
    title: text('title').notNull(),
    status: text('status').notNull().default('pending'), // 'pending' | 'in_progress' | 'done'
    priority: text('priority').notNull().default('normal'), // 'low' | 'normal' | 'high'
    dueLabel: text('due_label').notNull().default('Bugun'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('user_tasks_user_ext_idx').on(t.userId, t.externalId)]
);

export const userProfiles = pgTable('user_profiles', {
  id: text('id').primaryKey(),
  firstName: text('first_name').notNull().default(''),
  lastName: text('last_name').notNull().default(''),
  username: text('username').notNull().unique(),
  birthDate: date('birth_date'),
  email: text('email').unique(),
  avatarUrl: text('avatar_url').notNull().default(''),
  emailVerified: boolean('email_verified').notNull().default(false),
  provider: text('provider').notNull().default('email'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const emailVerificationCodes = pgTable('email_verification_codes', {
  id: serial('id').primaryKey(),
  email: text('email').notNull(),
  code: text('code').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  used: boolean('used').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const passwordResetCodes = pgTable('password_reset_codes', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  email: text('email').notNull(),
  code: text('code').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  used: boolean('used').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const authLogs = pgTable('auth_logs', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: uuid('user_id'),
  email: text('email'),
  eventType: text('event_type').notNull(),
  status: text('status').notNull(), // 'success' | 'failed' | 'pending'
  errorMessage: text('error_message'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const enviromentVariables = pgTable('enviroment_variables', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: text('value').notNull().default(''),
  isSecret: boolean('is_secret').notNull().default(true),
  description: text('description').notNull().default(''),
  category: text('category').notNull().default('general'),
  updatedBy: text('updated_by').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
