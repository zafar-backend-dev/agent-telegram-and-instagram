import { and, asc, desc, eq, lt, sql } from 'drizzle-orm';
import { getServerConfig } from '../../const.js';
import { db, isDatabaseConfigured } from './index.ts';
import {
  memEnsureSettings,
  memEnsureState,
  memGetAgentChatMessages,
  memGetGeminiKeys,
  memGetOrCreateUser,
} from './memoryFallback.ts';
import {
  agentChatMessages,
  agentSettings,
  appLogs,
  conversations,
  dashboardConfigs,
  geminiApiKeys,
  reactionMemory,
  reactionRules,
  telegramGroups,
  users,
} from './schema.ts';
import { INITIAL_STATE } from '../data/defaults.ts';
import type {
  AgentChatMessage,
  AgentChatMessagesPage,
  AgentPersonaId,
  AgentSkippedAttempt,
  AISettings,
  ConversationMessage,
  ConversationRecord,
  DashboardState,
  FullReportChatRow,
  FullReportData,
  GroupSettings,
  LogEntry,
  LogLevel,
  MediaCapability,
  MentionRule,
  ProfileSettings,
  ReactionMemoryRecord,
  ReactionRule,
  ReactionSettings,
  TelegramGroup,
} from '../types.ts';

function dbError(label: string, error: unknown): Error {
  console.error(`[CloudSQL] ${label}:`, error);
  return new Error('Ma’lumotlar bazasi so‘rovi bajarilmadi. Keyinroq qayta urinib ko‘ring.', {
    cause: error,
  });
}

function sanitizeAi(raw: Partial<AISettings> | Record<string, unknown> | undefined): AISettings {
  const base = INITIAL_STATE.ai;
  const obj = (raw ?? {}) as Partial<AISettings>;
  return {
    omniRouteUrl: typeof obj.omniRouteUrl === 'string' ? obj.omniRouteUrl.trim() : base.omniRouteUrl,
    apiKey: '',
    modelName: typeof obj.modelName === 'string' && obj.modelName.trim() ? obj.modelName.trim() : base.modelName,
    systemPrompt: typeof obj.systemPrompt === 'string' ? obj.systemPrompt : base.systemPrompt,
    temperature: typeof obj.temperature === 'number' && Number.isFinite(obj.temperature) ? obj.temperature : base.temperature,
    maxTokens: typeof obj.maxTokens === 'number' && Number.isFinite(obj.maxTokens) ? obj.maxTokens : base.maxTokens,
    contextWindow: typeof obj.contextWindow === 'number' && Number.isFinite(obj.contextWindow) ? obj.contextWindow : base.contextWindow,
    typingSimulation: typeof obj.typingSimulation === 'boolean' ? obj.typingSimulation : base.typingSimulation,
  };
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName = '',
  photoUrl = ''
) {
  if (!isDatabaseConfigured) {
    return memGetOrCreateUser(uid, email, displayName, photoUrl);
  }
  try {
    const safeName = displayName.trim().slice(0, 120);
    const safePhoto =
      photoUrl.startsWith('https://') || photoUrl.startsWith('http://')
        ? photoUrl.slice(0, 500)
        : '';
    const rows = await db
      .insert(users)
      .values({
        uid,
        email: email || '',
        displayName: safeName,
        photoUrl: safePhoto,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: sql`COALESCE(NULLIF(EXCLUDED.email, ''), ${users.email})`,
          displayName: sql`COALESCE(NULLIF(EXCLUDED.display_name, ''), ${users.displayName})`,
          photoUrl: sql`COALESCE(NULLIF(EXCLUDED.photo_url, ''), ${users.photoUrl})`,
          updatedAt: new Date(),
        },
      })
      .returning();
    return rows[0];
  } catch (error) {
    throw dbError('getOrCreateUser', error);
  }
}

async function ensureUserSeeded(userId: number): Promise<void> {
  const existing = await db
    .select({ id: dashboardConfigs.id })
    .from(dashboardConfigs)
    .where(eq(dashboardConfigs.userId, userId))
    .limit(1);

  if (existing.length > 0) return;

  const init = INITIAL_STATE;
  await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(dashboardConfigs)
      .values({
        userId,
        running: init.status.running,
        statusJson: { ...init.status },
        profileJson: { ...init.profile },
        aiJson: { ...sanitizeAi(init.ai) },
        reactionsMetaJson: {
          enabled: init.reactions.enabled,
          globalDelaySeconds: init.reactions.globalDelaySeconds,
          cooldownSeconds: init.reactions.cooldownSeconds,
          quietHoursEnabled: init.reactions.quietHoursEnabled,
          quietStart: init.reactions.quietStart,
          quietEnd: init.reactions.quietEnd,
        },
        groupsMetaJson: {
          enabled: init.groups.enabled,
          defaultMentionRule: init.groups.defaultMentionRule,
          triggerKeywords: init.groups.triggerKeywords,
          ignoreBots: init.groups.ignoreBots,
          maxReplyPerMinute: init.groups.maxReplyPerMinute,
        },
        mediaJson: init.media.map((m) => ({ ...m })),
        updatedAt: new Date(),
      })
      .onConflictDoNothing({ target: dashboardConfigs.userId })
      .returning({ id: dashboardConfigs.id });

    if (inserted.length === 0) return;

    const omni = getServerConfig().omniRoute;
    await tx
      .insert(agentSettings)
      .values({
        userId,
        omniRouteUrl: omni.url,
        omniRouteModel: omni.model || init.ai.modelName,
        updatedAt: new Date(),
      })
      .onConflictDoNothing({ target: agentSettings.userId });

    if (init.reactions.rules.length > 0) {
      await tx
        .insert(reactionRules)
        .values(
          init.reactions.rules.map((r, idx) => ({
            userId,
            externalId: r.id,
            enabled: r.enabled,
            triggerText: r.triggerText,
            responseType: r.responseType,
            emoji: r.emoji,
            replyText: r.replyText,
            delaySeconds: r.delaySeconds,
            matchMode: r.matchMode,
            sortOrder: idx,
          }))
        )
        .onConflictDoNothing();
    }

    if (init.groups.groups.length > 0) {
      await tx
        .insert(telegramGroups)
        .values(
          init.groups.groups.map((g, idx) => ({
            userId,
            externalId: g.id,
            title: g.title,
            username: g.username,
            enabled: g.enabled,
            mentionRuleOverride: g.mentionRuleOverride,
            memberCount: g.memberCount,
            messagesHandled: g.messagesHandled,
            lastMessageAt: g.lastMessageAt,
            sortOrder: idx,
          }))
        )
        .onConflictDoNothing();
    }

    if (init.conversations.length > 0) {
      await tx
        .insert(conversations)
        .values(
          init.conversations.map((c, idx) => ({
            userId,
            externalId: c.id,
            chatTitle: c.chatTitle,
            chatType: c.chatType,
            username: c.username,
            messageCount: c.messageCount,
            lastActive: c.lastActive,
            summary: c.summary,
            messagesJson: c.messages.map((m) => ({ ...m })),
            sortOrder: idx,
          }))
        )
        .onConflictDoNothing();
    }

    if (init.reactionMemory.length > 0) {
      await tx
        .insert(reactionMemory)
        .values(
          init.reactionMemory.map((rm) => ({
            userId,
            externalId: rm.id,
            chatTitle: rm.chatTitle,
            senderName: rm.senderName,
            triggerMessage: rm.triggerMessage,
            reactionApplied: rm.reactionApplied,
            replySent: rm.replySent ?? null,
            delayUsedSec: rm.delayUsedSec,
            timestampLabel: rm.timestamp,
          }))
        )
        .onConflictDoNothing();
    }

    if (init.logs.length > 0) {
      await tx
        .insert(appLogs)
        .values(
          init.logs.map((l) => ({
            userId,
            externalId: l.id,
            timestampLabel: l.timestamp,
            level: l.level,
            module: l.module,
            message: l.message,
          }))
        )
        .onConflictDoNothing();
    }
  });
}

async function resolveUserId(
  uid: string,
  email = '',
  displayName = '',
  photoUrl = ''
): Promise<number> {
  const user = await getOrCreateUser(uid, email, displayName, photoUrl);
  await ensureUserSeeded(user.id);
  return user.id;
}

export async function getDashboardStateForUser(
  uid: string,
  email = '',
  displayName = '',
  photoUrl = ''
): Promise<DashboardState> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, email, displayName, photoUrl);
    const state = memEnsureState(user.id);
    const settings = memEnsureSettings(user.id);
    return {
      ...structuredClone(state),
      status: {
        ...state.status,
        activeGroups: state.groups.groups.filter((g) => g.enabled).length,
      },
      ai: sanitizeAi({
        ...state.ai,
        omniRouteUrl: state.ai.omniRouteUrl || settings.omniRouteUrl || '',
        modelName: state.ai.modelName || settings.omniRouteModel || INITIAL_STATE.ai.modelName,
      }),
    };
  }
  try {
    const userId = await resolveUserId(uid, email, displayName, photoUrl);
    const [cfgRows, ruleRows, groupRows, convRows, rmRows, logRows, settingsRows] =
      await Promise.all([
        db
          .select()
          .from(dashboardConfigs)
          .where(eq(dashboardConfigs.userId, userId))
          .limit(1),
        db
          .select()
          .from(reactionRules)
          .where(eq(reactionRules.userId, userId))
          .orderBy(asc(reactionRules.sortOrder), asc(reactionRules.id)),
        db
          .select()
          .from(telegramGroups)
          .where(eq(telegramGroups.userId, userId))
          .orderBy(asc(telegramGroups.sortOrder), asc(telegramGroups.id)),
        db
          .select({
            id: conversations.id,
            userId: conversations.userId,
            externalId: conversations.externalId,
            chatTitle: conversations.chatTitle,
            chatType: conversations.chatType,
            username: conversations.username,
            messageCount: conversations.messageCount,
            lastActive: conversations.lastActive,
            summary: conversations.summary,
            messagesJson: conversations.messagesJson,
            sortOrder: conversations.sortOrder,
            updatedAt: conversations.updatedAt,
          })
          .from(conversations)
          .where(eq(conversations.userId, userId))
          .orderBy(asc(conversations.sortOrder), asc(conversations.id)),
        db
          .select()
          .from(reactionMemory)
          .where(eq(reactionMemory.userId, userId))
          .orderBy(desc(reactionMemory.id)),
        db
          .select()
          .from(appLogs)
          .where(eq(appLogs.userId, userId))
          .orderBy(asc(appLogs.id)),
        db
          .select()
          .from(agentSettings)
          .where(eq(agentSettings.userId, userId))
          .limit(1),
      ]);

    const cfg = cfgRows[0];
    const settings = settingsRows[0];
    const status = {
      ...INITIAL_STATE.status,
      ...(cfg?.statusJson ?? {}),
      running: cfg ? cfg.running : INITIAL_STATE.status.running,
      activeGroups: groupRows.filter((g) => g.enabled).length,
    };
    const profile: ProfileSettings = {
      ...INITIAL_STATE.profile,
      ...(cfg?.profileJson as Partial<ProfileSettings> | undefined),
    };
    const ai = sanitizeAi({
      ...(cfg?.aiJson as Partial<AISettings> | undefined),
      omniRouteUrl:
        (cfg?.aiJson as Partial<AISettings> | undefined)?.omniRouteUrl ||
        settings?.omniRouteUrl ||
        '',
      modelName:
        (cfg?.aiJson as Partial<AISettings> | undefined)?.modelName ||
        settings?.omniRouteModel ||
        INITIAL_STATE.ai.modelName,
    });
    const rMeta = (cfg?.reactionsMetaJson ?? {}) as Partial<ReactionSettings>;
    const reactions: ReactionSettings = {
      enabled: typeof rMeta.enabled === 'boolean' ? rMeta.enabled : INITIAL_STATE.reactions.enabled,
      globalDelaySeconds:
        typeof rMeta.globalDelaySeconds === 'number'
          ? rMeta.globalDelaySeconds
          : INITIAL_STATE.reactions.globalDelaySeconds,
      cooldownSeconds:
        typeof rMeta.cooldownSeconds === 'number'
          ? rMeta.cooldownSeconds
          : INITIAL_STATE.reactions.cooldownSeconds,
      quietHoursEnabled:
        typeof rMeta.quietHoursEnabled === 'boolean'
          ? rMeta.quietHoursEnabled
          : INITIAL_STATE.reactions.quietHoursEnabled,
      quietStart: typeof rMeta.quietStart === 'string' ? rMeta.quietStart : INITIAL_STATE.reactions.quietStart,
      quietEnd: typeof rMeta.quietEnd === 'string' ? rMeta.quietEnd : INITIAL_STATE.reactions.quietEnd,
      telegramEmojis: Array.isArray(rMeta.telegramEmojis)
        ? rMeta.telegramEmojis.map((e) => String(e)).filter(Boolean)
        : [],
      telegramEmojisSyncedAt:
        typeof rMeta.telegramEmojisSyncedAt === 'string' ? rMeta.telegramEmojisSyncedAt : undefined,
      rules: ruleRows.map((r) => ({
        id: r.externalId,
        enabled: r.enabled,
        triggerText: r.triggerText,
        responseType: (r.responseType as ReactionRule['responseType']) || 'both',
        emoji: r.emoji,
        replyText: r.replyText,
        delaySeconds: r.delaySeconds,
        matchMode: (r.matchMode as ReactionRule['matchMode']) || 'contains',
      })),
    };

    const gMeta = (cfg?.groupsMetaJson ?? {}) as Partial<GroupSettings>;
    const groups: GroupSettings = {
      enabled: typeof gMeta.enabled === 'boolean' ? gMeta.enabled : INITIAL_STATE.groups.enabled,
      replyInPrivateGroups:
        typeof gMeta.replyInPrivateGroups === 'boolean' ? gMeta.replyInPrivateGroups : true,
      defaultMentionRule:
        (gMeta.defaultMentionRule as MentionRule) || INITIAL_STATE.groups.defaultMentionRule,
      triggerKeywords: Array.isArray(gMeta.triggerKeywords)
        ? gMeta.triggerKeywords.map((k) => String(k))
        : INITIAL_STATE.groups.triggerKeywords,
      ignoreBots:
        typeof gMeta.ignoreBots === 'boolean' ? gMeta.ignoreBots : INITIAL_STATE.groups.ignoreBots,
      maxReplyPerMinute:
        typeof gMeta.maxReplyPerMinute === 'number'
          ? gMeta.maxReplyPerMinute
          : INITIAL_STATE.groups.maxReplyPerMinute,
      groups: groupRows.map((g) => ({
        id: g.externalId,
        title: g.title,
        username: g.username,
        enabled: g.enabled,
        mentionRuleOverride: (g.mentionRuleOverride as MentionRule | 'default') || 'default',
        memberCount: g.memberCount,
        messagesHandled: g.messagesHandled,
        lastMessageAt: g.lastMessageAt,
      })),
    };

    const media: MediaCapability[] =
      Array.isArray(cfg?.mediaJson) && cfg.mediaJson.length > 0
        ? (cfg.mediaJson as unknown as MediaCapability[])
        : INITIAL_STATE.media;

    const convs: ConversationRecord[] = convRows
      .filter((c) => !c.externalId.startsWith('vo:'))
      .map((c) => ({
      id: c.externalId,
      chatTitle: c.chatTitle,
      chatType:
        c.chatType === 'group' ? 'group' : c.chatType === 'channel' ? 'channel' : 'private',
      username: c.username,
      messageCount: c.messageCount,
      lastActive: c.lastActive,
      summary: c.summary,
      messages: Array.isArray(c.messagesJson)
        ? (c.messagesJson as unknown as ConversationMessage[])
        : [],
    }));

    const rm: ReactionMemoryRecord[] = rmRows.map((item) => ({
      id: item.externalId,
      chatTitle: item.chatTitle,
      senderName: item.senderName,
      triggerMessage: item.triggerMessage,
      reactionApplied: item.reactionApplied,
      replySent: item.replySent ?? undefined,
      delayUsedSec: item.delayUsedSec,
      timestamp: item.timestampLabel,
    }));

    const logs: LogEntry[] = logRows.map((l) => ({
      id: l.externalId,
      timestamp: l.timestampLabel,
      level: (['INFO', 'SUCCESS', 'WARNING', 'ERROR'].includes(l.level)
        ? l.level
        : 'INFO') as LogLevel,
      module: l.module,
      message: l.message,
    }));

    const rawUiPrefs = (cfg?.uiPrefsJson ?? {}) as Record<string, unknown>;
    const uiPrefs = {
      sidebarCollapsed: Boolean(rawUiPrefs.sidebarCollapsed),
    };

    return {
      status,
      profile,
      ai,
      reactions,
      groups,
      media,
      conversations: convs,
      reactionMemory: rm,
      logs,
      uiPrefs,
    };
  } catch (error) {
    throw dbError('getDashboardStateForUser', error);
  }
}

export async function saveDashboardStateForUser(
  uid: string,
  incoming: Partial<DashboardState>
): Promise<void> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, '');
    const current = memEnsureState(user.id);
    const mergedAi = sanitizeAi({ ...current.ai, ...(incoming.ai ?? {}) });
    const next: DashboardState = {
      ...current,
      status: { ...current.status, ...(incoming.status ?? {}) },
      profile: { ...current.profile, ...(incoming.profile ?? {}) },
      ai: mergedAi,
      reactions: { ...current.reactions, ...(incoming.reactions ?? {}) },
      groups: { ...current.groups, ...(incoming.groups ?? {}) },
      media: Array.isArray(incoming.media) ? incoming.media : current.media,
      logs: Array.isArray(incoming.logs) ? incoming.logs.slice(-200) : current.logs,
    };
    Object.assign(current, next);
    const settings = memEnsureSettings(user.id);
    settings.omniRouteUrl = mergedAi.omniRouteUrl;
    settings.omniRouteModel = mergedAi.modelName;
    settings.updatedAt = new Date();
    return;
  }
  try {
    const userId = await resolveUserId(uid);
    const current = await getDashboardStateForUser(uid);
    const mergedStatus = { ...current.status, ...(incoming.status ?? {}) };
    const mergedProfile = { ...current.profile, ...(incoming.profile ?? {}) };
    const mergedAi = sanitizeAi({ ...current.ai, ...(incoming.ai ?? {}) });
    const mergedReactions = { ...current.reactions, ...(incoming.reactions ?? {}) };
    const mergedGroups = { ...current.groups, ...(incoming.groups ?? {}) };
    const mergedMedia = Array.isArray(incoming.media) ? incoming.media : current.media;

    await db.transaction(async (tx) => {
      await tx
        .update(dashboardConfigs)
        .set({
          running: Boolean(mergedStatus.running),
          statusJson: { ...mergedStatus },
          profileJson: { ...mergedProfile },
          aiJson: { ...mergedAi },
          reactionsMetaJson: {
            enabled: mergedReactions.enabled,
            globalDelaySeconds: mergedReactions.globalDelaySeconds,
            cooldownSeconds: mergedReactions.cooldownSeconds,
            quietHoursEnabled: mergedReactions.quietHoursEnabled,
            quietStart: mergedReactions.quietStart,
            quietEnd: mergedReactions.quietEnd,
          },
          groupsMetaJson: {
            enabled: mergedGroups.enabled,
            defaultMentionRule: mergedGroups.defaultMentionRule,
            triggerKeywords: mergedGroups.triggerKeywords,
            ignoreBots: mergedGroups.ignoreBots,
            maxReplyPerMinute: mergedGroups.maxReplyPerMinute,
          },
          mediaJson: mergedMedia.map((m) => ({ ...m })),
          updatedAt: new Date(),
        })
        .where(eq(dashboardConfigs.userId, userId));

      await tx
        .insert(agentSettings)
        .values({
          userId,
          omniRouteUrl: mergedAi.omniRouteUrl,
          omniRouteModel: mergedAi.modelName,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: agentSettings.userId,
          set: {
            omniRouteUrl: mergedAi.omniRouteUrl,
            omniRouteModel: mergedAi.modelName,
            updatedAt: new Date(),
          },
        });

      if (Array.isArray(incoming.reactions?.rules)) {
        await tx.delete(reactionRules).where(eq(reactionRules.userId, userId));
        if (incoming.reactions.rules.length > 0) {
          await tx.insert(reactionRules).values(
            incoming.reactions.rules.map((r, idx) => ({
              userId,
              externalId: String(r.id || `rx-${idx}`),
              enabled: Boolean(r.enabled),
              triggerText: String(r.triggerText || ''),
              responseType: String(r.responseType || 'both'),
              emoji: String(r.emoji || ''),
              replyText: String(r.replyText || ''),
              delaySeconds: Number.isFinite(Number(r.delaySeconds)) ? Number(r.delaySeconds) : 1.5,
              matchMode: String(r.matchMode || 'contains'),
              sortOrder: idx,
              updatedAt: new Date(),
            }))
          );
        }
      }

      if (Array.isArray(incoming.groups?.groups)) {
        await tx.delete(telegramGroups).where(eq(telegramGroups.userId, userId));
        if (incoming.groups.groups.length > 0) {
          await tx.insert(telegramGroups).values(
            incoming.groups.groups.map((g, idx) => ({
              userId,
              externalId: String(g.id || `grp-${idx}`),
              title: String(g.title || ''),
              username: String(g.username || ''),
              enabled: Boolean(g.enabled),
              mentionRuleOverride: String(g.mentionRuleOverride || 'default'),
              memberCount: Number.isFinite(Number(g.memberCount)) ? Math.max(0, Math.round(Number(g.memberCount))) : 0,
              messagesHandled: Number.isFinite(Number(g.messagesHandled)) ? Math.max(0, Math.round(Number(g.messagesHandled))) : 0,
              lastMessageAt: String(g.lastMessageAt || '—'),
              sortOrder: idx,
              updatedAt: new Date(),
            }))
          );
        }
      }

      if (Array.isArray(incoming.logs)) {
        await tx.delete(appLogs).where(eq(appLogs.userId, userId));
        const trimmedLogs = incoming.logs.slice(-200);
        if (trimmedLogs.length > 0) {
          await tx.insert(appLogs).values(
            trimmedLogs.map((l, idx) => ({
              userId,
              externalId: String(l.id || `log-${Date.now()}-${idx}`),
              timestampLabel: String(l.timestamp || ''),
              level: String(l.level || 'INFO'),
              module: String(l.module || 'system'),
              message: String(l.message || '').slice(0, 1000),
            }))
          );
        }
      }
    });
  } catch (error) {
    throw dbError('saveDashboardStateForUser', error);
  }
}

export async function toggleBotStatusForUser(
  uid: string,
  nextRunning?: boolean
): Promise<boolean> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, '');
    const state = memEnsureState(user.id);
    const target = typeof nextRunning === 'boolean' ? nextRunning : !state.status.running;
    state.status.running = target;
    return target;
  }
  try {
    const userId = await resolveUserId(uid);
    const rows = await db
      .select({ running: dashboardConfigs.running, statusJson: dashboardConfigs.statusJson })
      .from(dashboardConfigs)
      .where(eq(dashboardConfigs.userId, userId))
      .limit(1);
    const current = rows[0]?.running ?? true;
    const target = typeof nextRunning === 'boolean' ? nextRunning : !current;
    const nextStatus = { ...(rows[0]?.statusJson ?? {}), running: target };
    await db
      .update(dashboardConfigs)
      .set({ running: target, statusJson: nextStatus, updatedAt: new Date() })
      .where(eq(dashboardConfigs.userId, userId));
    return target;
  } catch (error) {
    throw dbError('toggleBotStatusForUser', error);
  }
}

export async function saveProfileForUser(
  uid: string,
  profile: Partial<ProfileSettings>
): Promise<ProfileSettings> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, '');
    const state = memEnsureState(user.id);
    state.profile = { ...INITIAL_STATE.profile, ...state.profile, ...profile };
    return structuredClone(state.profile);
  }
  try {
    const userId = await resolveUserId(uid);
    const rows = await db
      .select({ profileJson: dashboardConfigs.profileJson })
      .from(dashboardConfigs)
      .where(eq(dashboardConfigs.userId, userId))
      .limit(1);
    const merged: ProfileSettings = {
      ...INITIAL_STATE.profile,
      ...(rows[0]?.profileJson as Partial<ProfileSettings> | undefined),
      ...profile,
    };
    await db
      .update(dashboardConfigs)
      .set({ profileJson: { ...merged }, updatedAt: new Date() })
      .where(eq(dashboardConfigs.userId, userId));
    return merged;
  } catch (error) {
    throw dbError('saveProfileForUser', error);
  }
}

export async function saveAiForUser(
  uid: string,
  ai: Partial<AISettings>
): Promise<AISettings> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, '');
    const state = memEnsureState(user.id);
    const merged = sanitizeAi({ ...state.ai, ...ai });
    state.ai = merged;
    const settings = memEnsureSettings(user.id);
    settings.omniRouteUrl = merged.omniRouteUrl;
    settings.omniRouteModel = merged.modelName;
    settings.updatedAt = new Date();
    return structuredClone(merged);
  }
  try {
    const userId = await resolveUserId(uid);
    const rows = await db
      .select({ aiJson: dashboardConfigs.aiJson })
      .from(dashboardConfigs)
      .where(eq(dashboardConfigs.userId, userId))
      .limit(1);
    const merged = sanitizeAi({
      ...(rows[0]?.aiJson as Partial<AISettings> | undefined),
      ...ai,
    });
    await db.transaction(async (tx) => {
      await tx
        .update(dashboardConfigs)
        .set({ aiJson: { ...merged }, updatedAt: new Date() })
        .where(eq(dashboardConfigs.userId, userId));
      await tx
        .insert(agentSettings)
        .values({
          userId,
          omniRouteUrl: merged.omniRouteUrl,
          omniRouteModel: merged.modelName,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: agentSettings.userId,
          set: {
            omniRouteUrl: merged.omniRouteUrl,
            omniRouteModel: merged.modelName,
            updatedAt: new Date(),
          },
        });
    });
    return merged;
  } catch (error) {
    throw dbError('saveAiForUser', error);
  }
}

function sanitizeTimeHHMM(val: unknown, fallback: string): string {
  const s = typeof val === 'string' ? val.trim() : '';
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return fallback;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return fallback;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export async function saveReactionsForUser(
  uid: string,
  reactions: ReactionSettings
): Promise<ReactionSettings> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, '');
    const state = memEnsureState(user.id);
    const globalDelaySeconds = clampNum(reactions?.globalDelaySeconds, 0, 15, 2);
    const rawRules = Array.isArray(reactions?.rules) ? reactions.rules : [];
    const safeRules: ReactionRule[] = rawRules
      .filter((r): r is ReactionRule => Boolean(r && typeof r === 'object'))
      .map((r, idx): ReactionRule => {
        const responseType: ReactionRule['responseType'] =
          r.responseType === 'emoji' || r.responseType === 'text' ? r.responseType : 'both';
        const matchMode: ReactionRule['matchMode'] =
          r.matchMode === 'exact' || r.matchMode === 'regex' ? r.matchMode : 'contains';
        return {
          id: String(r.id || `rx-${Date.now()}-${idx}`).slice(0, 80),
          enabled: Boolean(r.enabled),
          triggerText: String(r.triggerText || '').trim().slice(0, 200),
          responseType,
          emoji: String(r.emoji || '').trim().slice(0, 16),
          replyText: String(r.replyText || '').trim().slice(0, 1000),
          delaySeconds: clampNum(r.delaySeconds, 0, 15, globalDelaySeconds),
          matchMode,
        };
      })
      .filter((r) => r.triggerText.length > 0);
    const saved: ReactionSettings = {
      enabled: Boolean(reactions?.enabled),
      globalDelaySeconds,
      cooldownSeconds: Math.round(clampNum(reactions?.cooldownSeconds, 0, 60, 8)),
      quietHoursEnabled: Boolean(reactions?.quietHoursEnabled),
      quietStart: sanitizeTimeHHMM(reactions?.quietStart, '01:00'),
      quietEnd: sanitizeTimeHHMM(reactions?.quietEnd, '07:00'),
      telegramEmojis: Array.isArray(reactions?.telegramEmojis)
        ? reactions.telegramEmojis
        : state.reactions.telegramEmojis ?? [],
      telegramEmojisSyncedAt:
        reactions?.telegramEmojisSyncedAt ?? state.reactions.telegramEmojisSyncedAt,
      rules: safeRules,
    };
    state.reactions = saved;
    return structuredClone(saved);
  }
  try {
    const userId = await resolveUserId(uid);
    const enabled = Boolean(reactions?.enabled);
    const globalDelaySeconds = clampNum(reactions?.globalDelaySeconds, 0, 15, 2);
    const cooldownSeconds = Math.round(clampNum(reactions?.cooldownSeconds, 0, 60, 8));
    const quietHoursEnabled = Boolean(reactions?.quietHoursEnabled);
    const quietStart = sanitizeTimeHHMM(reactions?.quietStart, '01:00');
    const quietEnd = sanitizeTimeHHMM(reactions?.quietEnd, '07:00');

    const rawRules = Array.isArray(reactions?.rules) ? reactions.rules : [];
    const safeRules: ReactionRule[] = rawRules
      .filter((r): r is ReactionRule => Boolean(r && typeof r === 'object'))
      .map((r, idx) => {
        const responseType: ReactionRule['responseType'] =
          r.responseType === 'emoji' || r.responseType === 'text' ? r.responseType : 'both';
        const matchMode: ReactionRule['matchMode'] =
          r.matchMode === 'exact' || r.matchMode === 'regex' ? r.matchMode : 'contains';
        return {
          id: String(r.id || `rx-${Date.now()}-${idx}`).slice(0, 80),
          enabled: Boolean(r.enabled),
          triggerText: String(r.triggerText || '').trim().slice(0, 200),
          responseType,
          emoji: String(r.emoji || '').trim().slice(0, 16),
          replyText: String(r.replyText || '').trim().slice(0, 1000),
          delaySeconds: clampNum(r.delaySeconds, 0, 15, globalDelaySeconds),
          matchMode,
        };
      })
      .filter((r) => r.triggerText.length > 0);

    const existingRows = await db
      .select({ reactionsMetaJson: dashboardConfigs.reactionsMetaJson })
      .from(dashboardConfigs)
      .where(eq(dashboardConfigs.userId, userId))
      .limit(1);
    const prevMeta = (existingRows[0]?.reactionsMetaJson ?? {}) as Record<string, unknown>;
    const telegramEmojis = Array.isArray(reactions?.telegramEmojis)
      ? reactions.telegramEmojis.map((e) => String(e).trim()).filter(Boolean).slice(0, 120)
      : Array.isArray(prevMeta.telegramEmojis)
      ? prevMeta.telegramEmojis.map((e) => String(e).trim()).filter(Boolean).slice(0, 120)
      : [];
    const telegramEmojisSyncedAt =
      typeof reactions?.telegramEmojisSyncedAt === 'string'
        ? reactions.telegramEmojisSyncedAt
        : typeof prevMeta.telegramEmojisSyncedAt === 'string'
        ? prevMeta.telegramEmojisSyncedAt
        : undefined;

    await db.transaction(async (tx) => {
      await tx
        .update(dashboardConfigs)
        .set({
          reactionsMetaJson: {
            enabled,
            globalDelaySeconds,
            cooldownSeconds,
            quietHoursEnabled,
            quietStart,
            quietEnd,
            telegramEmojis,
            ...(telegramEmojisSyncedAt ? { telegramEmojisSyncedAt } : {}),
          },
          updatedAt: new Date(),
        })
        .where(eq(dashboardConfigs.userId, userId));
      await tx.delete(reactionRules).where(eq(reactionRules.userId, userId));
      if (safeRules.length > 0) {
        await tx.insert(reactionRules).values(
          safeRules.map((r, idx) => ({
            userId,
            externalId: r.id,
            enabled: r.enabled,
            triggerText: r.triggerText,
            responseType: r.responseType,
            emoji: r.emoji,
            replyText: r.replyText,
            delaySeconds: r.delaySeconds,
            matchMode: r.matchMode,
            sortOrder: idx,
            updatedAt: new Date(),
          }))
        );
      }
    });
    return {
      enabled,
      globalDelaySeconds,
      cooldownSeconds,
      quietHoursEnabled,
      quietStart,
      quietEnd,
      telegramEmojis,
      ...(telegramEmojisSyncedAt ? { telegramEmojisSyncedAt } : {}),
      rules: safeRules,
    };
  } catch (error) {
    throw dbError('saveReactionsForUser', error);
  }
}

export async function saveGroupsForUser(
  uid: string,
  groups: GroupSettings
): Promise<GroupSettings> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, '');
    const state = memEnsureState(user.id);
    const safeList = Array.isArray(groups.groups) ? groups.groups : [];
    const saved: GroupSettings = {
      enabled: Boolean(groups.enabled),
      replyInPrivateGroups:
        typeof groups.replyInPrivateGroups === 'boolean' ? groups.replyInPrivateGroups : true,
      defaultMentionRule: groups.defaultMentionRule || 'mention_or_reply',
      triggerKeywords: Array.isArray(groups.triggerKeywords)
        ? groups.triggerKeywords.map((k) => String(k))
        : [],
      ignoreBots: Boolean(groups.ignoreBots),
      maxReplyPerMinute: Number(groups.maxReplyPerMinute) || 6,
      groups: safeList,
    };
    state.groups = saved;
    return structuredClone(saved);
  }
  try {
    const userId = await resolveUserId(uid);
    const safeList = Array.isArray(groups.groups) ? groups.groups : [];
    await db.transaction(async (tx) => {
      await tx
        .update(dashboardConfigs)
        .set({
          groupsMetaJson: {
            enabled: Boolean(groups.enabled),
            replyInPrivateGroups:
              typeof groups.replyInPrivateGroups === 'boolean'
                ? groups.replyInPrivateGroups
                : true,
            defaultMentionRule: groups.defaultMentionRule || 'mention_or_reply',
            triggerKeywords: Array.isArray(groups.triggerKeywords)
              ? groups.triggerKeywords.map((k) => String(k))
              : [],
            ignoreBots: Boolean(groups.ignoreBots),
            maxReplyPerMinute: Number(groups.maxReplyPerMinute) || 6,
          },
          updatedAt: new Date(),
        })
        .where(eq(dashboardConfigs.userId, userId));
      await tx.delete(telegramGroups).where(eq(telegramGroups.userId, userId));
      if (safeList.length > 0) {
        await tx.insert(telegramGroups).values(
          safeList.map((g, idx) => ({
            userId,
            externalId: String(g.id || `grp-${Date.now()}-${idx}`),
            title: String(g.title || ''),
            username: String(g.username || ''),
            enabled: Boolean(g.enabled),
            mentionRuleOverride: String(g.mentionRuleOverride || 'default'),
            memberCount: Number.isFinite(Number(g.memberCount))
              ? Math.max(0, Math.round(Number(g.memberCount)))
              : 0,
            messagesHandled: Number.isFinite(Number(g.messagesHandled))
              ? Math.max(0, Math.round(Number(g.messagesHandled)))
              : 0,
            lastMessageAt: String(g.lastMessageAt || '—'),
            sortOrder: idx,
            updatedAt: new Date(),
          }))
        );
      }
    });
    return { ...groups, groups: safeList };
  } catch (error) {
    throw dbError('saveGroupsForUser', error);
  }
}

export async function saveMediaForUser(
  uid: string,
  media: MediaCapability[]
): Promise<MediaCapability[]> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, '');
    const state = memEnsureState(user.id);
    const safeList = Array.isArray(media) ? media : INITIAL_STATE.media;
    state.media = safeList.map((m) => ({ ...m }));
    return structuredClone(state.media);
  }
  try {
    const userId = await resolveUserId(uid);
    const safeList = Array.isArray(media) ? media : INITIAL_STATE.media;
    await db
      .update(dashboardConfigs)
      .set({
        mediaJson: safeList.map((m) => ({ ...m })),
        updatedAt: new Date(),
      })
      .where(eq(dashboardConfigs.userId, userId));
    return safeList;
  } catch (error) {
    throw dbError('saveMediaForUser', error);
  }
}

export async function deleteConversationForUser(
  uid: string,
  externalId: string
): Promise<void> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, '');
    const state = memEnsureState(user.id);
    state.conversations = state.conversations.filter((c) => c.id !== externalId);
    return;
  }
  try {
    const userId = await resolveUserId(uid);
    await db
      .delete(conversations)
      .where(
        and(
          eq(conversations.userId, userId),
          eq(conversations.externalId, externalId)
        )
      );
  } catch (error) {
    throw dbError('deleteConversationForUser', error);
  }
}

export async function clearConversationsForUser(uid: string): Promise<void> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, '');
    memEnsureState(user.id).conversations = [];
    return;
  }
  try {
    const userId = await resolveUserId(uid);
    await db.delete(conversations).where(eq(conversations.userId, userId));
  } catch (error) {
    throw dbError('clearConversationsForUser', error);
  }
}

export async function clearReactionMemoryForUser(uid: string): Promise<void> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, '');
    memEnsureState(user.id).reactionMemory = [];
    return;
  }
  try {
    const userId = await resolveUserId(uid);
    await db.delete(reactionMemory).where(eq(reactionMemory.userId, userId));
  } catch (error) {
    throw dbError('clearReactionMemoryForUser', error);
  }
}

export async function clearLogsForUser(uid: string): Promise<void> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, '');
    memEnsureState(user.id).logs = [];
    return;
  }
  try {
    const userId = await resolveUserId(uid);
    await db.delete(appLogs).where(eq(appLogs.userId, userId));
  } catch (error) {
    throw dbError('clearLogsForUser', error);
  }
}

export async function getFullReportForUser(uid: string): Promise<FullReportData> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, '');
    const state = memEnsureState(user.id);
    const keyRows = memGetGeminiKeys(user.id);
    const mediaCounts: Record<string, number> = {
      Matn: 0,
      'Ovozli xabar': 0,
      'Video xabar': 0,
      Video: 0,
      Stiker: 0,
      GIF: 0,
      Rasm: 0,
    };
    let privateChats = 0;
    let groupChats = 0;
    let channelChats = 0;
    let totalMessages = 0;
    let storedMessages = 0;
    const chatRows: FullReportChatRow[] = state.conversations.map((c) => {
      if (c.chatType === 'private') privateChats += 1;
      else if (c.chatType === 'group') groupChats += 1;
      else channelChats += 1;
      totalMessages += Number(c.messageCount || 0);
      storedMessages += c.messages.length;
      let mediaCount = 0;
      for (const m of c.messages) {
        const tag = (m.mediaTag || '').toLowerCase();
        if (!tag) mediaCounts.Matn += 1;
        else {
          mediaCount += 1;
          if (tag.includes('ovozli') || tag.includes('audio')) mediaCounts['Ovozli xabar'] += 1;
          else if (tag.includes('video xabar')) mediaCounts['Video xabar'] += 1;
          else if (tag.includes('stiker')) mediaCounts.Stiker += 1;
          else if (tag.includes('gif')) mediaCounts.GIF += 1;
          else if (tag.includes('rasm')) mediaCounts.Rasm += 1;
          else mediaCounts.Video += 1;
        }
      }
      return {
        id: c.id,
        chatTitle: c.chatTitle,
        chatType: c.chatType,
        username: c.username,
        messageCount: c.messageCount,
        storedMessages: c.messages.length,
        mediaCount,
        lastActive: c.lastActive,
        summary: c.summary,
      };
    });
    const emojiCounts = new Map<string, number>();
    let incomingFromTelegram = 0;
    let sentByAgent = 0;
    for (const r of state.reactionMemory) {
      if (r.replySent === 'Telegramdan kelgan reaksiya') incomingFromTelegram += 1;
      else sentByAgent += 1;
      const em = (r.reactionApplied || '').trim();
      if (em && em !== 'Javob') emojiCounts.set(em, (emojiCounts.get(em) ?? 0) + 1);
    }
    const byLevel: Record<LogLevel, number> = { INFO: 0, SUCCESS: 0, WARNING: 0, ERROR: 0 };
    for (const l of state.logs) byLevel[l.level] += 1;
    const privateGroups = state.groups.groups.filter((g) => !g.username || g.username === 'Maxfiy guruh');
    const nowParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Tashkent',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date());
    return {
      generatedAt: nowParts,
      running: Boolean(state.status.running),
      chats: {
        total: state.conversations.length,
        private: privateChats,
        group: groupChats,
        channel: channelChats,
        totalMessages,
        storedMessages,
        rows: chatRows,
      },
      mediaBreakdown: Object.entries(mediaCounts)
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count),
      reactions: {
        totalEvents: state.reactionMemory.length,
        incomingFromTelegram,
        sentByAgent,
        activeRules: state.reactions.rules.filter((r) => r.enabled).length,
        totalRules: state.reactions.rules.length,
        topEmojis: Array.from(emojiCounts.entries())
          .map(([emoji, count]) => ({ emoji, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 12),
      },
      groups: {
        total: state.groups.groups.length,
        active: state.groups.groups.filter((g) => g.enabled).length,
        privateTotal: privateGroups.length,
        privateActive: privateGroups.filter((g) => g.enabled).length,
      },
      logs: {
        total: state.logs.length,
        byLevel,
        recent: state.logs.slice(-12).reverse(),
      },
      aiKeys: {
        total: keyRows.length,
        active: keyRows.filter((k) => k.enabled && k.status === 'active').length,
        cooldown: keyRows.filter((k) => k.status === 'cooldown').length,
        invalid: keyRows.filter((k) => k.status === 'invalid').length,
        successCalls: keyRows.reduce((s, k) => s + k.successCount, 0),
        errorCalls: keyRows.reduce((s, k) => s + k.errorCount, 0),
      },
    };
  }
  try {
    const userId = await resolveUserId(uid);
    const [cfgRows, convRows, rmRows, groupRows, ruleRows, logRows, keyRows] =
      await Promise.all([
        db
          .select({ running: dashboardConfigs.running })
          .from(dashboardConfigs)
          .where(eq(dashboardConfigs.userId, userId))
          .limit(1),
        db
          .select({
            id: conversations.id,
            userId: conversations.userId,
            externalId: conversations.externalId,
            chatTitle: conversations.chatTitle,
            chatType: conversations.chatType,
            username: conversations.username,
            messageCount: conversations.messageCount,
            lastActive: conversations.lastActive,
            summary: conversations.summary,
            messagesJson: conversations.messagesJson,
            sortOrder: conversations.sortOrder,
            updatedAt: conversations.updatedAt,
          })
          .from(conversations)
          .where(eq(conversations.userId, userId))
          .orderBy(desc(conversations.updatedAt)),
        db
          .select()
          .from(reactionMemory)
          .where(eq(reactionMemory.userId, userId))
          .orderBy(desc(reactionMemory.id)),
        db
          .select()
          .from(telegramGroups)
          .where(eq(telegramGroups.userId, userId)),
        db
          .select()
          .from(reactionRules)
          .where(eq(reactionRules.userId, userId)),
        db
          .select()
          .from(appLogs)
          .where(eq(appLogs.userId, userId))
          .orderBy(desc(appLogs.id)),
        db
          .select()
          .from(geminiApiKeys)
          .where(eq(geminiApiKeys.userId, userId)),
      ]);

    const mediaCounts: Record<string, number> = {
      Matn: 0,
      'Ovozli xabar': 0,
      'Video xabar': 0,
      Video: 0,
      Stiker: 0,
      GIF: 0,
      Rasm: 0,
    };

    let privateChats = 0;
    let groupChats = 0;
    let channelChats = 0;
    let totalMessages = 0;
    let storedMessages = 0;

    const chatRows: FullReportChatRow[] = convRows
      .filter((c) => !c.externalId.startsWith('vo:'))
      .map((c) => {
      const chatType: 'private' | 'group' | 'channel' =
        c.chatType === 'group' ? 'group' : c.chatType === 'channel' ? 'channel' : 'private';
      if (chatType === 'private') privateChats += 1;
      else if (chatType === 'group') groupChats += 1;
      else channelChats += 1;

      totalMessages += Number(c.messageCount || 0);
      const msgs = Array.isArray(c.messagesJson)
        ? (c.messagesJson as unknown as ConversationMessage[])
        : [];
      storedMessages += msgs.length;

      let mediaCount = 0;
      for (const m of msgs) {
        const tag = (m.mediaTag || '').toLowerCase();
        if (!tag) {
          mediaCounts.Matn += 1;
        } else {
          mediaCount += 1;
          if (tag.includes('ovozli') || tag.includes('audio')) mediaCounts['Ovozli xabar'] += 1;
          else if (tag.includes('video xabar')) mediaCounts['Video xabar'] += 1;
          else if (tag.includes('stiker')) mediaCounts.Stiker += 1;
          else if (tag.includes('gif')) mediaCounts.GIF += 1;
          else if (tag.includes('rasm')) mediaCounts.Rasm += 1;
          else mediaCounts.Video += 1;
        }
      }

      return {
        id: c.externalId,
        chatTitle: c.chatTitle,
        chatType,
        username: c.username,
        messageCount: Number(c.messageCount || 0),
        storedMessages: msgs.length,
        mediaCount,
        lastActive: c.lastActive,
        summary: c.summary,
      };
    });

    const emojiCounts = new Map<string, number>();
    let incomingFromTelegram = 0;
    let sentByAgent = 0;
    for (const r of rmRows) {
      if (r.replySent === 'Telegramdan kelgan reaksiya') incomingFromTelegram += 1;
      else sentByAgent += 1;
      const em = (r.reactionApplied || '').trim();
      if (em && em !== 'Javob') {
        emojiCounts.set(em, (emojiCounts.get(em) ?? 0) + 1);
      }
    }

    const byLevel: Record<LogLevel, number> = {
      INFO: 0,
      SUCCESS: 0,
      WARNING: 0,
      ERROR: 0,
    };
    for (const l of logRows) {
      const lvl = (['INFO', 'SUCCESS', 'WARNING', 'ERROR'].includes(l.level)
        ? l.level
        : 'INFO') as LogLevel;
      byLevel[lvl] += 1;
    }

    const recentLogs: LogEntry[] = logRows.slice(0, 12).map((l) => ({
      id: l.externalId,
      timestamp: l.timestampLabel,
      level: (['INFO', 'SUCCESS', 'WARNING', 'ERROR'].includes(l.level)
        ? l.level
        : 'INFO') as LogLevel,
      module: l.module,
      message: l.message,
    }));

    const privateGroupRows = groupRows.filter(
      (g) => !g.username || g.username === 'Maxfiy guruh'
    );

    const nowParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Tashkent',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date());

    return {
      generatedAt: nowParts,
      running: Boolean(cfgRows[0]?.running),
      chats: {
        total: convRows.length,
        private: privateChats,
        group: groupChats,
        channel: channelChats,
        totalMessages,
        storedMessages,
        rows: chatRows,
      },
      mediaBreakdown: Object.entries(mediaCounts)
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count),
      reactions: {
        totalEvents: rmRows.length,
        incomingFromTelegram,
        sentByAgent,
        activeRules: ruleRows.filter((r) => r.enabled).length,
        totalRules: ruleRows.length,
        topEmojis: Array.from(emojiCounts.entries())
          .map(([emoji, count]) => ({ emoji, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 12),
      },
      groups: {
        total: groupRows.length,
        active: groupRows.filter((g) => g.enabled).length,
        privateTotal: privateGroupRows.length,
        privateActive: privateGroupRows.filter((g) => g.enabled).length,
      },
      logs: {
        total: logRows.length,
        byLevel,
        recent: recentLogs,
      },
      aiKeys: {
        total: keyRows.length,
        active: keyRows.filter((k) => k.enabled && k.status === 'active').length,
        cooldown: keyRows.filter((k) => k.status === 'cooldown').length,
        invalid: keyRows.filter((k) => k.status === 'invalid').length,
        successCalls: keyRows.reduce((s, k) => s + Number(k.successCount || 0), 0),
        errorCalls: keyRows.reduce((s, k) => s + Number(k.errorCount || 0), 0),
      },
    };
  } catch (error) {
    throw dbError('getFullReportForUser', error);
  }
}

export async function saveUiPrefsForUser(
  uid: string,
  patch: { sidebarCollapsed?: boolean }
): Promise<{ sidebarCollapsed: boolean }> {
  if (!isDatabaseConfigured) {
    const user = memGetOrCreateUser(uid, '');
    const state = memEnsureState(user.id);
    const next = {
      sidebarCollapsed:
        typeof patch.sidebarCollapsed === 'boolean'
          ? patch.sidebarCollapsed
          : Boolean(state.uiPrefs?.sidebarCollapsed),
    };
    state.uiPrefs = next;
    return next;
  }
  try {
    const userId = await resolveUserId(uid);
    const existing = await db
      .select({ uiPrefsJson: dashboardConfigs.uiPrefsJson })
      .from(dashboardConfigs)
      .where(eq(dashboardConfigs.userId, userId))
      .limit(1);
    const current = (existing[0]?.uiPrefsJson ?? {}) as Record<string, unknown>;
    const next = {
      sidebarCollapsed:
        typeof patch.sidebarCollapsed === 'boolean'
          ? patch.sidebarCollapsed
          : Boolean(current.sidebarCollapsed),
    };
    await db
      .update(dashboardConfigs)
      .set({ uiPrefsJson: next, updatedAt: new Date() })
      .where(eq(dashboardConfigs.userId, userId));
    return next;
  } catch (error) {
    throw dbError('saveUiPrefsForUser', error);
  }
}

export async function listAgentChatMessagesPageForUser(
  userId: number,
  options: {
    limit?: number;
    agentId?: AgentPersonaId;
    beforeId?: number | null;
  } = {}
): Promise<AgentChatMessagesPage> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(Number(options.limit) || 40)));
  const agentId = options.agentId;
  const beforeId =
    typeof options.beforeId === 'number' && Number.isFinite(options.beforeId) && options.beforeId > 0
      ? Math.floor(options.beforeId)
      : null;

  if (!isDatabaseConfigured) {
    const all = memGetAgentChatMessages(userId).map((m, idx) => ({
      ...m,
      cursorId: typeof m.cursorId === 'number' ? m.cursorId : idx + 1,
    }));
    const filtered = agentId ? all.filter((m) => m.agentId === agentId) : all;
    const beforeFiltered = beforeId !== null ? filtered.filter((m) => (m.cursorId ?? 0) < beforeId) : filtered;
    const hasMore = beforeFiltered.length > safeLimit;
    const page = beforeFiltered.slice(-safeLimit);
    return {
      messages: page,
      hasMore,
      nextCursor: hasMore && page.length > 0 ? (page[0].cursorId ?? null) : null,
    };
  }

  try {
    const conditions = [eq(agentChatMessages.userId, userId)];
    if (agentId) {
      conditions.push(eq(agentChatMessages.agentId, agentId));
    }
    if (beforeId !== null) {
      conditions.push(lt(agentChatMessages.id, beforeId));
    }
    const whereClause = conditions.length === 1 ? conditions[0] : and(...conditions);

    const rowsDesc = await db
      .select()
      .from(agentChatMessages)
      .where(whereClause)
      .orderBy(desc(agentChatMessages.id))
      .limit(safeLimit + 1);

    const hasMore = rowsDesc.length > safeLimit;
    const slicedDesc = hasMore ? rowsDesc.slice(0, safeLimit) : rowsDesc;
    const rows = slicedDesc.reverse();
    const messages: AgentChatMessage[] = rows.map((r) => ({
      id: r.externalId,
      cursorId: r.id,
      role: r.role === 'assistant' ? 'assistant' : 'user',
      text: r.text,
      timestamp: r.timestampLabel,
      agentId:
        r.agentId === 'commander' ||
        r.agentId === 'analyst' ||
        r.agentId === 'scout' ||
        r.agentId === 'sentinel'
          ? (r.agentId as AgentPersonaId)
          : undefined,
      provider:
        r.provider === 'gemini_pool' || r.provider === 'omniroute'
          ? r.provider
          : undefined,
      model: r.model ?? undefined,
      keyLabel: r.keyLabel ?? undefined,
      latencyMs: typeof r.latencyMs === 'number' ? r.latencyMs : undefined,
      skippedAttempts: Array.isArray(r.skippedAttemptsJson)
        ? (r.skippedAttemptsJson as unknown as AgentSkippedAttempt[])
        : undefined,
      isError: Boolean(r.isError),
    }));

    return {
      messages,
      hasMore,
      nextCursor: hasMore && messages.length > 0 ? (messages[0].cursorId ?? null) : null,
    };
  } catch (error) {
    throw dbError('listAgentChatMessagesPageForUser', error);
  }
}

export async function listAgentChatMessagesForUser(
  userId: number,
  maxItems = 40,
  agentId?: AgentPersonaId
): Promise<AgentChatMessage[]> {
  const page = await listAgentChatMessagesPageForUser(userId, { limit: maxItems, agentId });
  return page.messages;
}

export async function appendAgentChatMessageForUser(
  userId: number,
  msg: AgentChatMessage
): Promise<void> {
  if (!isDatabaseConfigured) {
    const list = memGetAgentChatMessages(userId);
    list.push({ ...msg });
    if (list.length > 600) {
      list.splice(0, list.length - 600);
    }
    return;
  }
  try {
    await db
      .insert(agentChatMessages)
      .values({
        userId,
        externalId: msg.id.slice(0, 120),
        role: msg.role === 'assistant' ? 'assistant' : 'user',
        text: msg.text.slice(0, 16000),
        timestampLabel: (msg.timestamp || '').slice(0, 32),
        agentId: msg.agentId ?? null,
        provider: msg.provider ?? null,
        model: msg.model ? msg.model.slice(0, 120) : null,
        keyLabel: msg.keyLabel ? msg.keyLabel.slice(0, 120) : null,
        latencyMs: typeof msg.latencyMs === 'number' ? Math.round(msg.latencyMs) : null,
        skippedAttemptsJson: Array.isArray(msg.skippedAttempts)
          ? (msg.skippedAttempts as unknown as Array<Record<string, unknown>>)
          : null,
        isError: Boolean(msg.isError),
      })
      .onConflictDoNothing();
  } catch (error) {
    throw dbError('appendAgentChatMessageForUser', error);
  }
}

export async function clearAgentChatMessagesForUser(
  userId: number,
  agentId?: AgentPersonaId
): Promise<void> {
  if (!isDatabaseConfigured) {
    const list = memGetAgentChatMessages(userId);
    if (!agentId) {
      list.length = 0;
    } else {
      const kept = list.filter((m) => m.agentId !== agentId);
      list.splice(0, list.length, ...kept);
    }
    return;
  }
  try {
    const whereClause = agentId
      ? and(eq(agentChatMessages.userId, userId), eq(agentChatMessages.agentId, agentId))
      : eq(agentChatMessages.userId, userId);
    await db.delete(agentChatMessages).where(whereClause);
  } catch (error) {
    throw dbError('clearAgentChatMessagesForUser', error);
  }
}

