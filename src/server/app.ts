import 'dotenv/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getServerConfig, sanitizeApiRequestPath } from '../../const.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  appendAgentChatMessageForUser,
  clearAgentChatMessagesForUser,
  clearConversationsForUser,
  clearLogsForUser,
  clearReactionMemoryForUser,
  deleteConversationForUser,
  getDashboardStateForUser,
  getFullReportForUser,
  getOrCreateUser,
  listAgentChatMessagesForUser,
  saveGroupsForUser,
  saveMediaForUser,
  saveProfileForUser,
  saveReactionsForUser,
  saveUiPrefsForUser,
  toggleBotStatusForUser,
} from '../db/agentStore.ts';
import {
  buildEnhancedPublicConfig,
  getDecryptedSecretsForUser,
} from '../db/agentSecrets.ts';
import { getGlobalSettingsForAdminApi } from '../db/globalSettings.ts';
import {
  disconnectUserTelegramIntegration,
  getUserTelegramIntegrationDecrypted,
  listUserIntegrationsPublic,
  upsertUserTelegramIntegration,
} from '../db/userIntegrations.ts';
import {
  generateAiReplyWithFailover,
  streamAiReplyWithFailover,
} from './aiRouter.ts';
import {
  ALLOWED_TTS_VOICES,
  planUzbekSpeech,
  streamUzbekSpeechPcm,
  synthesizeUzbekSpeechChunk,
  synthesizeUzbekSpeechWithFailover,
} from './uzbekTts.ts';
import { TTS_LIMITS } from './uzbekTtsChunker.ts';
import {
  connectWithStringSession,
  disconnectTelegramAccount,
  fetchTelegramAvailableReactions,
  isUserbotOnline,
  sendTelegramLoginCode,
  startUserbot,
  stopUserbot,
  syncTelegramGroupsLive,
  syncTelegramProfileLive,
  updateTelegramProfileLive,
  verifyTelegramLoginCode,
  verifyTelegramLoginPassword,
} from './telegramAgent.ts';
import {
  isTelegramBotWorkerOnline,
  startTelegramBotWorker,
  stopTelegramBotWorker,
  verifyTelegramBotToken,
} from './telegramBotWorker.ts';
import { isLocalBackendAllowed } from './urlSafety.ts';
import { AVATAR_GALLERY } from '../data/defaults.ts';
import type {
  AgentChatRequestMode,
  AgentChatSnapshot,
  AgentPersonaId,
  ConversationMessage,
  GroupSettings,
  MediaCapability,
  ProfileSettings,
  ReactionSettings,
} from '../types.ts';


async function resolveAuthUser(req: AuthRequest) {
  const token = req.user;
  if (!token) {
    throw new Error('Avtorizatsiya ma’lumotlari topilmadi.');
  }
  const email = typeof token.email === 'string' ? token.email : '';
  const rawName = typeof token.name === 'string' ? token.name.trim() : '';
  const displayName = rawName || (email ? email.split('@')[0] : 'Foydalanuvchi');
  const picture =
    typeof token.picture === 'string' && token.picture.startsWith('https://')
      ? token.picture
      : '';
  const dbUser = await getOrCreateUser(token.uid, email, displayName, picture);
  return { userId: dbUser.id, uid: dbUser.uid, email, displayName, picture, dbUser };
}

function sendDbError(res: Response, error: unknown): void {
  const rawMessage =
    error instanceof Error && error.message
      ? error.message
      : 'So‘rovni bajarishda xatolik yuz berdi.';
  const looksLikeDbError =
    /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|password authentication|ssl|relation .* does not exist|column .* does not exist|database|postgres|supabase|pool/i.test(
      rawMessage
    );
  const message = looksLikeDbError
    ? `DB ulanish xatosi: ${rawMessage}`
    : rawMessage;
  console.error('[DB Error]', rawMessage);
  res.status(500).json({ ok: false, message });
}

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function requireAdminToken(req: Request, res: Response, next: NextFunction): void {
  const configuredToken = (getServerConfig().admin?.apiToken || '').trim();
  if (!configuredToken) {
    res.status(503).json({
      ok: false,
      message: 'Admin API tokeni server muhitida sozlanmagan.',
    });
    return;
  }

  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
  const headerToken =
    typeof req.headers['x-admin-token'] === 'string'
      ? req.headers['x-admin-token'].trim()
      : '';
  const provided = bearerToken || headerToken;

  if (!provided || !timingSafeEqual(sha256Digest(provided), sha256Digest(configuredToken))) {
    res.status(401).json({
      ok: false,
      message: 'Admin autentifikatsiyasi talab qilinadi.',
    });
    return;
  }

  next();
}

export function createApiApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  // Normalize accidental duplicate `/api/*/api/...` or `/api/api/...` prefixes
  app.use((req: Request, _res: Response, next) => {
    if (req.url && /^\/api(?:\/\*+|\/api)(?:\/|$|\?)/i.test(req.url)) {
      req.url = sanitizeApiRequestPath(req.url);
    }
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use((req: Request, res: Response, next) => {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.startsWith('https://')) {
      const allowed = getServerConfig().app.corsOrigins;
      if (allowed.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        if (req.method === 'OPTIONS') {
          res.status(204).end();
          return;
        }
      }
    }
    next();
  });

  // --- Authenticated User Profile ---
  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { dbUser, displayName } = await resolveAuthUser(req);
      const nameParts = (dbUser.displayName || displayName).split(/\s+/);
      const firstName = nameParts[0] || 'Foydalanuvchi';
      const lastName = nameParts.slice(1).join(' ');
      res.json({
        ok: true,
        user: {
          id: dbUser.uid,
          firstName,
          lastName,
          username: dbUser.email || '',
          email: dbUser.email || '',
          photoUrl: dbUser.photoUrl || undefined,
          provider: 'google',
        },
        localBackendAllowed: isLocalBackendAllowed(req),
      });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // --- User-Scoped Public Config (Zero admin keys/URLs/masks exposed) ---
  app.get('/api/config', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const online = isUserbotOnline(userId) || isTelegramBotWorkerOnline(uid);
      const cfg = await buildEnhancedPublicConfig(userId, online);
      res.json(cfg);
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // --- Read-Only Global Settings Endpoint (External Admin Panel; requires ADMIN_API_TOKEN) ---
  app.get('/api/settings', requireAdminToken, async (_req: Request, res: Response) => {
    try {
      const settings = await getGlobalSettingsForAdminApi();
      res.json({ ok: true, readOnly: true, settings });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // --- Per-User Integrations (Telegram active; Instagram & YouTube coming soon) ---
  app.get('/api/user-integrations/me', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const runtimeOnline = isUserbotOnline(userId) || isTelegramBotWorkerOnline(uid);
      const integrations = await listUserIntegrationsPublic(uid, runtimeOnline);
      res.json({ ok: true, integrations });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/user-integrations/me', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const platform =
        typeof body.platform === 'string' ? body.platform.trim().toLowerCase() : 'telegram';

      if (platform === 'instagram' || platform === 'youtube') {
        res.status(400).json({ ok: false, message: 'Tez orada.' });
        return;
      }
      if (platform !== 'telegram') {
        res.status(400).json({ ok: false, message: 'Noto‘g‘ri platforma.' });
        return;
      }

      const action =
        typeof body.action === 'string' ? body.action.trim().toLowerCase() : 'connect';

      if (action === 'disconnect') {
        stopTelegramBotWorker(uid);
        await disconnectTelegramAccount(userId).catch(() => {});
        await disconnectUserTelegramIntegration(uid);
        const integrations = await listUserIntegrationsPublic(uid, false);
        res.json({ ok: true, message: 'Telegram uzildi.', integrations });
        return;
      }

      if (action === 'stop') {
        stopTelegramBotWorker(uid);
        await stopUserbot(userId).catch(() => {});
        const integrations = await listUserIntegrationsPublic(uid, false);
        res.json({ ok: true, message: 'Javlon Telegramda to‘xtatildi.', integrations });
        return;
      }

      if (action === 'start') {
        const stored = await getUserTelegramIntegrationDecrypted(uid);
        if (!stored || stored.status !== 'connected') {
          res.status(400).json({
            ok: false,
            message: 'Avval Telegram bot tokeni yoki sessiyasini ulang.',
          });
          return;
        }
        if (stored.mode === 'bot_token' && stored.botToken) {
          const check = await verifyTelegramBotToken(stored.botToken);
          if (!check.ok) {
            res.status(400).json({ ok: false, message: check.message });
            return;
          }
          await stopUserbot(userId).catch(() => {});
          await startTelegramBotWorker({
            uid,
            botToken: stored.botToken,
            botId: check.id,
            botUsername: check.username,
            botName: check.firstName,
          });
        } else {
          stopTelegramBotWorker(uid);
          const started = await startUserbot(userId, uid);
          if (!started.ok) {
            res.status(400).json({ ok: false, message: started.message });
            return;
          }
        }
        const integrations = await listUserIntegrationsPublic(
          uid,
          isUserbotOnline(userId) || isTelegramBotWorkerOnline(uid)
        );
        res.json({ ok: true, message: 'Javlon Telegramda ishga tushirildi.', integrations });
        return;
      }

      const mode =
        typeof body.mode === 'string' && body.mode.trim() === 'session'
          ? 'session'
          : 'bot_token';

      if (mode === 'bot_token') {
        const botToken = typeof body.botToken === 'string' ? body.botToken.trim() : '';
        if (!botToken) {
          res.status(400).json({ ok: false, message: 'Telegram bot tokenini kiriting.' });
          return;
        }
        const check = await verifyTelegramBotToken(botToken);
        if (!check.ok) {
          res.status(400).json({ ok: false, message: check.message });
          return;
        }
        await stopUserbot(userId).catch(() => {});
        await upsertUserTelegramIntegration({
          uid,
          credentials: { mode: 'bot_token', botToken },
          accountName: check.firstName,
          username: check.username,
        });
        await startTelegramBotWorker({
          uid,
          botToken,
          botId: check.id,
          botUsername: check.username,
          botName: check.firstName,
        });
        const integrations = await listUserIntegrationsPublic(uid, true);
        res.json({
          ok: true,
          message: `Telegram bot (${check.username || check.firstName}) ulandi. Javlon endi xabarlarga javob beradi.`,
          integrations,
        });
        return;
      }

      const sessionString =
        typeof body.sessionString === 'string' ? body.sessionString.trim() : '';
      const apiId = typeof body.apiId === 'string' ? body.apiId.trim() : undefined;
      const apiHash = typeof body.apiHash === 'string' ? body.apiHash.trim() : undefined;
      if (!sessionString) {
        res.status(400).json({ ok: false, message: 'Telegram StringSession matnini kiriting.' });
        return;
      }
      if (apiId && !/^\d{4,12}$/.test(apiId)) {
        res.status(400).json({
          ok: false,
          message: 'Telegram API ID faqat raqamlardan iborat bo‘lishi kerak.',
        });
        return;
      }

      stopTelegramBotWorker(uid);
      const result = await connectWithStringSession({
        userId,
        uid,
        sessionString,
        apiId,
        apiHash,
      });
      if (!result.ok) {
        res.status(400).json({ ok: false, message: result.message });
        return;
      }

      const profileState = await syncTelegramProfileLive(userId, uid).catch(() => null);
      const accountName =
        profileState && profileState.ok
          ? `${profileState.profile.firstName} ${profileState.profile.lastName}`.trim()
          : 'Telegram akkaunt';
      const username =
        profileState && profileState.ok ? profileState.profile.username : '';
      const phoneMasked =
        profileState && profileState.ok ? profileState.profile.phoneMasked : '';

      await upsertUserTelegramIntegration({
        uid,
        credentials: {
          mode: 'session',
          sessionString,
          apiId: apiId || undefined,
          apiHash: apiHash || undefined,
        },
        accountName,
        username,
        phoneMasked,
      });

      const integrations = await listUserIntegrationsPublic(
        uid,
        isUserbotOnline(userId) || isTelegramBotWorkerOnline(uid)
      );
      res.json({
        ok: true,
        message: 'Telegram akkaunt ulandi. Javlon endi xabarlarga javob beradi.',
        integrations,
      });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // --- Live Real Telegram MTProto Login & Lifecycle ---
  app.post('/api/telegram/send-code', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const body = (req.body || {}) as {
        phone?: string;
        apiId?: string;
        apiHash?: string;
      };
      const result = await sendTelegramLoginCode({
        userId,
        uid,
        phone: String(body.phone || ''),
        apiId: typeof body.apiId === 'string' ? body.apiId : undefined,
        apiHash: typeof body.apiHash === 'string' ? body.apiHash : undefined,
      });
      const config = await buildEnhancedPublicConfig(userId, isUserbotOnline(userId));
      res.status(result.ok ? 200 : 400).json({ ...result, config });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/telegram/verify-code', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const body = (req.body || {}) as { authSessionId?: string; code?: string };
      const result = await verifyTelegramLoginCode({
        userId,
        uid,
        authSessionId: String(body.authSessionId || ''),
        code: String(body.code || ''),
      });
      const config = await buildEnhancedPublicConfig(userId, isUserbotOnline(userId));
      res.status(result.ok ? 200 : 400).json({ ...result, config });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/telegram/verify-password', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const body = (req.body || {}) as { authSessionId?: string; password?: string };
      const result = await verifyTelegramLoginPassword({
        userId,
        uid,
        authSessionId: String(body.authSessionId || ''),
        password: String(body.password || ''),
      });
      const config = await buildEnhancedPublicConfig(userId, isUserbotOnline(userId));
      res.status(result.ok ? 200 : 400).json({ ...result, config });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/telegram/connect-session', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const body = (req.body || {}) as {
        sessionString?: string;
        apiId?: string;
        apiHash?: string;
      };
      const result = await connectWithStringSession({
        userId,
        uid,
        sessionString: String(body.sessionString || ''),
        apiId: typeof body.apiId === 'string' ? body.apiId : undefined,
        apiHash: typeof body.apiHash === 'string' ? body.apiHash : undefined,
      });
      const config = await buildEnhancedPublicConfig(userId, isUserbotOnline(userId));
      res.status(result.ok ? 200 : 400).json({ ...result, config });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/telegram/start', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const result = await startUserbot(userId, uid);
      const config = await buildEnhancedPublicConfig(userId, isUserbotOnline(userId));
      res.status(result.ok ? 200 : 400).json({ ...result, config });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/telegram/stop', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId } = await resolveAuthUser(req);
      await stopUserbot(userId);
      const config = await buildEnhancedPublicConfig(userId, false);
      res.json({ ok: true, config });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/telegram/disconnect', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId } = await resolveAuthUser(req);
      await disconnectTelegramAccount(userId);
      const config = await buildEnhancedPublicConfig(userId, false);
      res.json({ ok: true, config });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // --- Full Dashboard State ---
  app.get('/api/dashboard-state', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid, email, displayName, picture } = await resolveAuthUser(req);
      const state = await getDashboardStateForUser(uid, email, displayName, picture);
      res.json({ ok: true, state });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // --- Bot Status & Toggle (actually starts/stops live GramJS userbot!) ---
  app.get('/api/status', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid, email, displayName, picture } = await resolveAuthUser(req);
      const state = await getDashboardStateForUser(uid, email, displayName, picture);
      res.json({
        ok: true,
        latencyMs: 0,
        data: {
          running: state.status.running,
          online: isUserbotOnline(userId),
          uptimeSeconds: state.status.uptimeSeconds,
          stats: {
            messagesToday: state.status.messagesToday,
            messagesTotal: state.status.messagesTotal,
            reactionsToday: state.status.reactionsToday,
            reactionsTotal: state.status.reactionsTotal,
            avgResponseMs: state.status.avgResponseMs,
          },
        },
      });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/status/test', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const start = performance.now();
      const state = await getDashboardStateForUser(uid);
      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      res.json({
        ok: true,
        latencyMs,
        data: {
          ok: true,
          running: state.status.running,
          online: isUserbotOnline(userId),
          uptimeSeconds: state.status.uptimeSeconds,
        },
      });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/bot/toggle', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const desired =
        typeof req.body?.running === 'boolean' ? (req.body.running as boolean) : undefined;
      const running = await toggleBotStatusForUser(uid, desired);
      if (running) {
        const secrets = await getDecryptedSecretsForUser(userId, uid);
        if (secrets.telegramConnected && secrets.telegramSession && !isUserbotOnline(userId)) {
          void startUserbot(userId, uid).catch(() => {});
        }
      } else {
        await stopUserbot(userId);
      }
      res.json({ ok: true, data: { running, online: isUserbotOnline(userId) } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // --- Profile ---
  app.get('/api/profile', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid, email, displayName, picture } = await resolveAuthUser(req);
      const secrets = await getDecryptedSecretsForUser(userId, uid);
      if (secrets.telegramConnected && secrets.telegramSession) {
        const live = await syncTelegramProfileLive(userId, uid);
        if (live.ok) {
          const saved = await saveProfileForUser(uid, {
            firstName: live.profile.firstName,
            lastName: live.profile.lastName,
            username: live.profile.username,
            bio: live.profile.bio,
          });
          res.json({
            ok: true,
            data: { profile: { ...saved, phoneMasked: live.profile.phoneMasked } },
          });
          return;
        }
      }
      const state = await getDashboardStateForUser(uid, email, displayName, picture);
      res.json({ ok: true, data: { profile: state.profile } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.put('/api/profile', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const payload = (req.body || {}) as Partial<ProfileSettings>;
      const profile = await saveProfileForUser(uid, payload);
      if (isUserbotOnline(userId)) {
        void updateTelegramProfileLive(userId, {
          firstName: profile.firstName,
          lastName: profile.lastName,
          bio: profile.bio,
        }).catch(() => {});
      }
      res.json({ ok: true, data: { profile } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/profile/rotate-avatar', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid } = await resolveAuthUser(req);
      const state = await getDashboardStateForUser(uid);
      const currIdx = AVATAR_GALLERY.findIndex(
        (a) => a.url === state.profile.currentAvatarUrl
      );
      const nextItem = AVATAR_GALLERY[(currIdx + 1) % AVATAR_GALLERY.length];
      const profile = await saveProfileForUser(uid, {
        currentAvatarUrl: nextItem.url,
        lastChangedAt: 'Hozirgina',
      });
      res.json({ ok: true, data: { profile } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // Global AI configuration routes removed: admin writes directly to Supabase ai_settings.

  // --- Reactions ---
  app.get('/api/reactions', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid, email, displayName, picture } = await resolveAuthUser(req);
      const state = await getDashboardStateForUser(uid, email, displayName, picture);
      res.json({ ok: true, data: { reactions: state.reactions } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.put('/api/reactions', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid } = await resolveAuthUser(req);
      const reactions = await saveReactionsForUser(uid, req.body as ReactionSettings);
      res.json({ ok: true, data: { reactions } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/reactions/sync', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid, email, displayName, picture } = await resolveAuthUser(req);
      const syncRes = await fetchTelegramAvailableReactions(userId, uid);
      if (!syncRes.ok) {
        res.status(400).json({ ok: false, message: syncRes.message });
        return;
      }
      const state = await getDashboardStateForUser(uid, email, displayName, picture);
      res.json({
        ok: true,
        data: {
          reactions: state.reactions,
          reactionMemory: state.reactionMemory,
          emojiCount: syncRes.emojis.length,
        },
      });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // --- Groups ---
  app.get('/api/groups', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid, email, displayName, picture } = await resolveAuthUser(req);
      const state = await getDashboardStateForUser(uid, email, displayName, picture);
      res.json({ ok: true, data: { groups: state.groups } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.put('/api/groups', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid } = await resolveAuthUser(req);
      const groups = await saveGroupsForUser(uid, req.body as GroupSettings);
      res.json({ ok: true, data: { groups } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/groups/sync', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const secrets = await getDecryptedSecretsForUser(userId, uid);
      if (secrets.telegramConnected && secrets.telegramSession) {
        const live = await syncTelegramGroupsLive(userId, uid);
        if (!live.ok) {
          res.status(400).json({ ok: false, message: live.message });
          return;
        }
        const state = await getDashboardStateForUser(uid);
        res.json({ ok: true, data: { groups: { ...state.groups, groups: live.groups } } });
        return;
      }
      const state = await getDashboardStateForUser(uid);
      res.json({ ok: true, data: { groups: state.groups } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // --- Media ---
  app.get('/api/media', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid, email, displayName, picture } = await resolveAuthUser(req);
      const state = await getDashboardStateForUser(uid, email, displayName, picture);
      res.json({ ok: true, data: { media: state.media } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.put('/api/media', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid } = await resolveAuthUser(req);
      const media = await saveMediaForUser(uid, req.body as MediaCapability[]);
      res.json({ ok: true, data: { media } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // --- Memory ---
  app.get('/api/memory', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid, email, displayName, picture } = await resolveAuthUser(req);
      const state = await getDashboardStateForUser(uid, email, displayName, picture);
      res.json({
        ok: true,
        data: {
          conversations: state.conversations,
          reactionMemory: state.reactionMemory,
        },
      });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // --- Full Report ---
  app.get('/api/reports', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid } = await resolveAuthUser(req);
      const report = await getFullReportForUser(uid);
      res.json({ ok: true, data: { report } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // --- Multi-Agent Interactive Report Chat (Gemini Key Rotation Pool) ---
  function resolveSpecialistAgent(
    mode: AgentChatRequestMode,
    message: string
  ): AgentPersonaId {
    if (
      mode === 'commander' ||
      mode === 'analyst' ||
      mode === 'scout' ||
      mode === 'sentinel'
    ) {
      return mode;
    }
    const q = message.toLowerCase();
    if (
      /xato|error|ogohlantirish|warning|log|kalit|key|limit|429|quota|cooldown|telegram|online|ulan|ishlayapti|nosoz|status|holat|tizim|server|api/.test(
        q
      )
    ) {
      return 'sentinel';
    }
    if (
      /reaksiya|emoji|stiker|sticker|gif|rasm|image|foto|video|ovoz|voice|audio|media|kulgi|yurak|olov/.test(
        q
      )
    ) {
      return 'scout';
    }
    if (
      /chat|suhbat|xabar|message|guruh|group|kanal|channel|kim|yozdi|gaplash|mazmun|mavzu|eng ko‘p|eng kop|top/.test(
        q
      )
    ) {
      return 'analyst';
    }
    return 'commander';
  }

  function buildAgentPersonaPrompt(agentId: AgentPersonaId, contextText: string): string {
    const personas: Record<AgentPersonaId, string> = {
      commander:
        'Sen "Bosh Hisobotchi" (Commander) — Telegram Agent boshqaruv panelining bosh koordinatorsan. Foydalanuvchiga barcha jarayonlar bo‘yicha aniq, tushunarli va lo‘nda umumiy hisobot berasan.',
      analyst:
        'Sen "Suhbat Tahlilchisi" (Analyst) — shaxsiy chatlar, guruhlar, kanallar va yozishma xotirasi bo‘yicha ixtisoslashgan agentsan. Aniq chat nomlari, xabar sonlari va oxirgi mazmunlar bilan tahlil qilasan.',
      scout:
        'Sen "Reaksiya & Media Skauti" (Scout) — emoji reaksiyalar, qoidalar, rasm/GIF/stiker/ovoz/video media statistikasi bo‘yicha agentsan. Qiziqarli raqamlar va tendensiyalarni ko‘rsatasan.',
      sentinel:
        'Sen "Tizim Qo‘riqchisi" (Sentinel) — loglar, xatoliklar, ogohlantirishlar va Telegram ulanishi holati bo‘yicha agentsan. Muammolar va amaliy yechimlarni darhol aytasan.',
    };
    return [
      personas[agentId],
      'Qoidalar:',
      '- Faqat quyidagi REAL tizim holatiga asoslanib javob ber. Ma’lumot yo‘q bo‘lsa yoki bo‘sh bo‘lsa, to‘qima — halol ravishda "hozircha qayd etilmagan" deb ayt.',
      '- Faqat o‘zbek tilida (lotin alifbosida), do‘stona, aqlli va professional uslubda javob ber.',
      '- Muhim raqamlar va nomlarni **qalin** yozuvda, ro‘yxatlarni qisqa bandlar bilan ko‘rsat.',
      '- Hech qachon maxfiy API kalitlarni to‘liq yozma (faqat yashirilgan label/maskadan foydalan).',
      '',
      '=== REAL TIZIM MA’LUMOTLARI (HOZIRGI LAHZA) ===',
      contextText,
    ].join('\n');
  }

  function buildSnapshotFromReport(
    report: Awaited<ReturnType<typeof getFullReportForUser>>,
    state: Awaited<ReturnType<typeof getDashboardStateForUser>>,
    telegramOnline: boolean,
    email: string,
    telegramUsername: string
  ): AgentChatSnapshot {
    const mediaTotal = report.mediaBreakdown.reduce((sum, item) => sum + item.count, 0);
    const rawHandle = (telegramUsername || state.profile.username || '').trim();
    const accountHandle = rawHandle
      ? rawHandle.startsWith('@')
        ? rawHandle
        : `@${rawHandle}`
      : state.status.connectedAccount || 'Telegram Agent';

    return {
      generatedAt: report.generatedAt,
      running: report.running,
      telegramOnline,
      chatsTotal: report.chats.total,
      messagesTotal: report.chats.totalMessages,
      messagesToday: state.status.messagesToday,
      reactionsTotal: report.reactions.totalEvents,
      reactionsToday: state.status.reactionsToday,
      mediaTotal,
      activeGroups: report.groups.active,
      totalGroups: report.groups.total,
      logsTotal: report.logs.total,
      errorLogsCount: report.logs.byLevel.ERROR,
      warningLogsCount: report.logs.byLevel.WARNING,
      avgResponseMs: state.status.avgResponseMs,
      uptimeSeconds: state.status.uptimeSeconds,
      accountHandle,
      accountEmail: email,
      geminiModel: '',
      activeKeysCount: 0,
      cooldownKeysCount: 0,
      invalidKeysCount: 0,
      totalKeysCount: 0,
      hourlyActivity: state.status.hourlyActivity.slice(-12),
      mediaBreakdown: report.mediaBreakdown.slice(0, 8),
      topEmojis: report.reactions.topEmojis.slice(0, 8),
      recentTimeline: report.logs.recent.slice(0, 6),
      successCallsTotal: report.aiKeys.successCalls,
      errorCallsTotal: report.aiKeys.errorCalls,
    };
  }

  async function buildLiveAgentContext(params: {
    userId: number;
    uid: string;
    email: string;
    displayName: string;
    picture: string;
  }) {
    const [report, state, config] = await Promise.all([
      getFullReportForUser(params.uid),
      getDashboardStateForUser(params.uid, params.email, params.displayName, params.picture),
      buildEnhancedPublicConfig(
        params.userId,
        isUserbotOnline(params.userId) || isTelegramBotWorkerOnline(params.uid)
      ),
    ]);

    const snapshot = buildSnapshotFromReport(
      report,
      state,
      config.telegramRuntimeOnline,
      params.email,
      config.telegramUsername
    );

    const topChats = report.chats.rows.slice(0, 12).map((row) =>
      `- ${row.chatTitle} (${row.chatType}${row.username ? `, ${row.username}` : ''}): ${row.messageCount} jami xabar (${row.storedMessages} xotirada), ${row.mediaCount} media, oxirgi faollik: ${row.lastActive}${row.summary ? ` | mazmun: ${row.summary.slice(0, 140)}` : ''}`
    );

    const recentMessages = state.conversations
      .slice(0, 8)
      .map((conv) => {
        const tail = conv.messages
          .slice(-4)
          .map(
            (m) =>
              `  [${m.time || '—'} | ${m.role === 'assistant' ? 'Agent' : m.senderName || 'Foydalanuvchi'}${m.mediaTag ? ` | ${m.mediaTag}` : ''}]: ${m.text.slice(0, 140)}`
          )
          .join('\n');
        return `Chat: ${conv.chatTitle} (${conv.chatType})\n${tail || '  (saqlangan xabarlar yo‘q)'}`;
      });

    const activeGroupLines = state.groups.groups
      .slice(0, 15)
      .map(
        (g) =>
          `- ${g.title} (${g.enabled ? 'faol' : 'o‘chirilgan'}, a’zolar: ${g.memberCount}, javoblar: ${g.messagesHandled}, oxirgi: ${g.lastMessageAt})`
      );

    const recentReactions = state.reactionMemory
      .slice(-15)
      .reverse()
      .map(
        (r) =>
          `- [${r.timestamp}] ${r.chatTitle} | ${r.senderName}: "${r.triggerMessage.slice(0, 70)}" -> ${r.reactionApplied}${r.replySent ? ` (javob: "${r.replySent.slice(0, 50)}")` : ''}`
      );

    const importantLogs = state.logs
      .filter((l) => l.level === 'ERROR' || l.level === 'WARNING')
      .slice(-12)
      .reverse()
      .map((l) => `- [${l.timestamp}] ${l.level} (${l.module}): ${l.message.slice(0, 180)}`);

    const latestLogs = state.logs
      .slice(-18)
      .reverse()
      .map((l) => `- [${l.timestamp}] ${l.level} (${l.module}): ${l.message.slice(0, 160)}`);

    const mediaLines = report.mediaBreakdown.map((m) => `- ${m.label}: ${m.count}`);
    const topEmojiLines = report.reactions.topEmojis.map((e) => `${e.emoji} (${e.count})`);

    const contextText = [
      `Vaqt: ${report.generatedAt} (Toshkent vaqti)`,
      `Bot holati: ${report.running ? 'ISHLAMOQDA' : 'TO‘XTATILGAN'} | Telegram ulangan: ${config.telegramConnected ? 'ha' : 'yo‘q'} | Telegram runtime online: ${config.telegramRuntimeOnline ? 'ha' : 'yo‘q'}`,
      `Akkaunt: ${state.profile.firstName} ${state.profile.lastName} (${state.profile.username || config.telegramUsername || '—'})`,
      `Asosiy raqamlar: bugun ${state.status.messagesToday} xabar (jami ${state.status.messagesTotal}), bugun ${state.status.reactionsToday} reaksiya (jami ${state.status.reactionsTotal}), o‘rtacha javob: ${state.status.avgResponseMs} ms`,
      `Chatlar: jami ${report.chats.total} (shaxsiy: ${report.chats.private}, guruh: ${report.chats.group}, kanal: ${report.chats.channel}), saqlangan xabarlar: ${report.chats.storedMessages}`,
      `Guruhlar: ${report.groups.active}/${report.groups.total} faol (maxfiy: ${report.groups.privateActive}/${report.groups.privateTotal})`,
      `Reaksiyalar: jami hodisa ${report.reactions.totalEvents} (Telegramdan kelgan: ${report.reactions.incomingFromTelegram}, Agent qo‘ygan: ${report.reactions.sentByAgent}), faol qoidalar: ${report.reactions.activeRules}/${report.reactions.totalRules}`,
      `Top emojilar: ${topEmojiLines.length > 0 ? topEmojiLines.join(', ') : 'yo‘q'}`,
      '',
      'Media taqsimoti:',
      mediaLines.length > 0 ? mediaLines.join('\n') : '- hozircha yo‘q',
      '',
      'Eng faol chatlar:',
      topChats.length > 0 ? topChats.join('\n') : '- hozircha chatlar qayd etilmagan',
      '',
      'Oxirgi yozishmalardan parchalar:',
      recentMessages.length > 0 ? recentMessages.join('\n') : '- hozircha saqlangan yozishmalar yo‘q',
      '',
      'Guruhlar ro‘yxati:',
      activeGroupLines.length > 0 ? activeGroupLines.join('\n') : '- hozircha guruhlar yo‘q',
      '',
      'Oxirgi reaksiya hodisalari:',
      recentReactions.length > 0 ? recentReactions.join('\n') : '- hozircha reaksiya hodisalari yo‘q',
      '',
      `Loglar xulosasi: jami ${report.logs.total} (SUCCESS: ${report.logs.byLevel.SUCCESS}, INFO: ${report.logs.byLevel.INFO}, WARNING: ${report.logs.byLevel.WARNING}, ERROR: ${report.logs.byLevel.ERROR})`,
      'Muhim xato va ogohlantirishlar:',
      importantLogs.length > 0 ? importantLogs.join('\n') : '- xato yoki ogohlantirish yo‘q',
      '',
      'So‘nggi log yozuvlari:',
      latestLogs.length > 0 ? latestLogs.join('\n') : '- loglar bo‘sh',
    ].join('\n');

    return { contextText, snapshot };
  }

  // Database admin routes removed: external admin panel manages Supabase PostgreSQL directly.

  app.put('/api/ui-prefs', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid } = await resolveAuthUser(req);
      const body = (req.body || {}) as { sidebarCollapsed?: unknown };
      const saved = await saveUiPrefsForUser(uid, {
        sidebarCollapsed:
          typeof body.sidebarCollapsed === 'boolean'
            ? body.sidebarCollapsed
            : undefined,
      });
      res.json({ ok: true, data: saved });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.get('/api/agent-chat/messages', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId } = await resolveAuthUser(req);
      const rawAgent = typeof req.query.agentId === 'string' ? req.query.agentId : '';
      const agentId: AgentPersonaId | undefined =
        rawAgent === 'commander' ||
        rawAgent === 'analyst' ||
        rawAgent === 'scout' ||
        rawAgent === 'sentinel'
          ? rawAgent
          : undefined;
      const messages = await listAgentChatMessagesForUser(userId, 300, agentId);
      res.json({ ok: true, messages });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.delete('/api/agent-chat/messages', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId } = await resolveAuthUser(req);
      const rawAgent = typeof req.query.agentId === 'string' ? req.query.agentId : '';
      const agentId: AgentPersonaId | undefined =
        rawAgent === 'commander' ||
        rawAgent === 'analyst' ||
        rawAgent === 'scout' ||
        rawAgent === 'sentinel'
          ? rawAgent
          : undefined;
      await clearAgentChatMessagesForUser(userId, agentId);
      res.json({ ok: true });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.get('/api/agent-chat/context', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid, email, displayName, picture } = await resolveAuthUser(req);
      const { snapshot } = await buildLiveAgentContext({
        userId,
        uid,
        email,
        displayName,
        picture,
      });
      res.json({ ok: true, data: { keys: [], snapshot } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/agent-chat', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid, email, displayName, picture } = await resolveAuthUser(req);
      const body = (req.body || {}) as {
        message?: unknown;
        agentMode?: unknown;
        history?: unknown;
        customEmployee?: {
          name?: unknown;
          role?: unknown;
          systemPrompt?: unknown;
          tasksSummary?: unknown;
          colleaguesSummary?: unknown;
          language?: unknown;
        };
      };

      const message = typeof body.message === 'string' ? body.message.trim().slice(0, 1500) : '';
      if (!message) {
        res.status(400).json({ ok: false, message: 'Savol matnini kiriting.' });
        return;
      }

      const rawMode = typeof body.agentMode === 'string' ? body.agentMode : 'auto';
      const agentMode: AgentChatRequestMode =
        rawMode === 'commander' ||
        rawMode === 'analyst' ||
        rawMode === 'scout' ||
        rawMode === 'sentinel'
          ? rawMode
          : 'auto';

      const history: ConversationMessage[] = Array.isArray(body.history)
        ? body.history
            .filter(
              (item): item is { role?: unknown; text?: unknown; time?: unknown } =>
                Boolean(item && typeof item === 'object')
            )
            .slice(-16)
            .map((item, idx): ConversationMessage => ({
              id: `hist-${idx}`,
              role: item.role === 'assistant' ? 'assistant' : 'user',
              text: typeof item.text === 'string' ? item.text.trim().slice(0, 1000) : '',
              time: typeof item.time === 'string' ? item.time.slice(0, 20) : '',
            }))
            .filter((item) => Boolean(item.text))
        : [];

      const activeAgent = resolveSpecialistAgent(agentMode, message);
      const { contextText } = await buildLiveAgentContext({
        userId,
        uid,
        email,
        displayName,
        picture,
      });

      const baseSystemPrompt = buildAgentPersonaPrompt(activeAgent, contextText);
      const customEmp = body.customEmployee;
      let systemPrompt = baseSystemPrompt;
      if (customEmp && typeof customEmp === 'object') {
        const empName = typeof customEmp.name === 'string' ? customEmp.name.trim().slice(0, 60) : '';
        const empRole = typeof customEmp.role === 'string' ? customEmp.role.trim().slice(0, 80) : '';
        const empPrompt =
          typeof customEmp.systemPrompt === 'string' ? customEmp.systemPrompt.trim().slice(0, 900) : '';
        const empTasks =
          typeof customEmp.tasksSummary === 'string' ? customEmp.tasksSummary.trim().slice(0, 900) : '';
        const empColleagues =
          typeof customEmp.colleaguesSummary === 'string' ? customEmp.colleaguesSummary.trim().slice(0, 300) : '';
        const empLang = typeof customEmp.language === 'string' ? customEmp.language.trim().slice(0, 8) : 'uz';
        const langName =
          empLang === 'tr' ? 'Turkish' : empLang === 'ru' ? 'Russian' : empLang === 'en' ? 'English' : 'Uzbek (Latin)';
        if (empName) {
          systemPrompt = [
            `SEN HOZIR AGENT AI VIRTUAL OFISIDAGI XODIMSAN:`,
            `Ism: ${empName}`,
            empRole ? `Lavozim: ${empRole}` : '',
            empPrompt ? `Rol ko‘rsatmasi: ${empPrompt}` : '',
            empColleagues ? `Jamoadoshlar: ${empColleagues}` : '',
            empTasks ? `Bugungi ofis vazifalari:\n${empTasks}` : '',
            empLang === 'uz'
              ? `Til va uslub: faqat sof, adabiy o‘zbek tilida (lotin yozuvida) tabiiy va hurmatli ohangda javob ber ("Labbay, xo‘jayin!", "Albatta, xo‘jayin.", "Xo‘p bo‘ladi.", "Sizning topshirig‘ingizni tushundim.", "Hozir tekshirib chiqaman.", "Hisobot tayyor, xo‘jayin.", "Yana qanday yordam bera olaman?" kabi iboralardan vaziyatga qarab foydalan). Ruscha yoki turkcha so‘zlar va ortiqcha markdown belgilarsiz, ovozli o‘qishga qulay 1-3 ravon jumla yoz.`
              : `Javob tili: ${langName}. Qisqa, tabiiy, insoniy, ovozli o‘qishga qulay 1-3 jumla yoz (ortiqcha markdown belgilarisiz).`,
            `\n--- Tizim holati (ma’lumot uchun) ---\n${contextText}`,
          ]
            .filter(Boolean)
            .join('\n');
        }
      }

      // Strictly use the rotating Gemini API key pool from Settings for reporting
      const aiResult = await generateAiReplyWithFailover({
        userId,
        uid,
        systemPrompt,
        history,
        userMessage: message,
        forceProvider: 'gemini_pool',
        maxTokens: 1500,
      });

      const [updatedReport, updatedState, updatedConfig] = await Promise.all([
        getFullReportForUser(uid),
        getDashboardStateForUser(uid, email, displayName, picture),
        buildEnhancedPublicConfig(
          userId,
          isUserbotOnline(userId) || isTelegramBotWorkerOnline(uid)
        ),
      ]);
      const updatedSnapshot = buildSnapshotFromReport(
        updatedReport,
        updatedState,
        updatedConfig.telegramRuntimeOnline,
        email,
        updatedConfig.telegramUsername
      );

      const nowLabel = new Intl.DateTimeFormat('uz-UZ', {
        timeZone: 'Asia/Tashkent',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(new Date());

      await appendAgentChatMessageForUser(userId, {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role: 'user',
        text: message,
        timestamp: nowLabel,
        agentId: activeAgent,
      });

      if (!aiResult.ok) {
        await appendAgentChatMessageForUser(userId, {
          id: `e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          role: 'assistant',
          text: aiResult.message,
          timestamp: nowLabel,
          agentId: activeAgent,
          isError: true,
        });
        res.status(502).json({
          ok: false,
          message: aiResult.message,
          agentId: activeAgent,
          keys: [],
          snapshot: updatedSnapshot,
        });
        return;
      }

      await appendAgentChatMessageForUser(userId, {
        id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role: 'assistant',
        text: aiResult.text,
        timestamp: nowLabel,
        agentId: activeAgent,
        latencyMs: aiResult.latencyMs,
      });

      res.json({
        ok: true,
        latencyMs: aiResult.latencyMs,
        data: {
          reply: aiResult.text,
          agentId: activeAgent,
          latencyMs: aiResult.latencyMs,
          keys: [],
          snapshot: updatedSnapshot,
        },
      });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // Real-time SSE streaming chat endpoint (near-zero first-token latency, human conversational tone)
  app.post('/api/agent-chat/stream', requireAuth, async (req: AuthRequest, res: Response) => {
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.on('close', onClose);

    try {
      const { userId, uid, email, displayName, picture } = await resolveAuthUser(req);
      const body = (req.body || {}) as {
        message?: unknown;
        agentMode?: unknown;
        history?: unknown;
        customEmployee?: {
          name?: unknown;
          role?: unknown;
          systemPrompt?: unknown;
          tasksSummary?: unknown;
          colleaguesSummary?: unknown;
          language?: unknown;
        };
      };

      const message = typeof body.message === 'string' ? body.message.trim().slice(0, 1500) : '';
      if (!message) {
        res.status(400).json({ ok: false, message: 'Savol matnini kiriting.' });
        return;
      }

      const rawMode = typeof body.agentMode === 'string' ? body.agentMode : 'auto';
      const agentMode: AgentChatRequestMode =
        rawMode === 'commander' ||
        rawMode === 'analyst' ||
        rawMode === 'scout' ||
        rawMode === 'sentinel'
          ? rawMode
          : 'auto';

      const history: ConversationMessage[] = Array.isArray(body.history)
        ? body.history
            .filter(
              (item): item is { role?: unknown; text?: unknown; time?: unknown } =>
                Boolean(item && typeof item === 'object')
            )
            .slice(-12)
            .map((item, idx): ConversationMessage => ({
              id: `hist-${idx}`,
              role: item.role === 'assistant' ? 'assistant' : 'user',
              text: typeof item.text === 'string' ? item.text.trim().slice(0, 800) : '',
              time: typeof item.time === 'string' ? item.time.slice(0, 20) : '',
            }))
            .filter((item) => Boolean(item.text))
        : [];

      const activeAgent = resolveSpecialistAgent(agentMode, message);
      const { contextText } = await buildLiveAgentContext({
        userId,
        uid,
        email,
        displayName,
        picture,
      });

      const customEmp = body.customEmployee;
      const empName =
        customEmp && typeof customEmp.name === 'string'
          ? customEmp.name.trim().slice(0, 60)
          : 'Javlon';
      const empRole =
        customEmp && typeof customEmp.role === 'string'
          ? customEmp.role.trim().slice(0, 80)
          : 'Rahbar';
      const empPrompt =
        customEmp && typeof customEmp.systemPrompt === 'string'
          ? customEmp.systemPrompt.trim().slice(0, 900)
          : '';
      const empTasks =
        customEmp && typeof customEmp.tasksSummary === 'string'
          ? customEmp.tasksSummary.trim().slice(0, 600)
          : '';
      const empLang =
        customEmp && typeof customEmp.language === 'string'
          ? customEmp.language.trim().slice(0, 8)
          : 'uz';
      const isJavlon = empName.toLowerCase().includes('javlon') || activeAgent === 'commander';

      const systemPrompt = [
        `Sen AGENT AI virtual ofisidagi haqiqiy xodimsan. Isming: ${empName}. Lavoziming: ${empRole}.`,
        empPrompt ? `Shaxsiyating va vazifang: ${empPrompt}` : '',
        isJavlon
          ? `Muhim: hozircha Telegram xabarlariga to‘liq javob beradigan YAGONA faol agent sensan (Javlon).`
          : `Muhim: hozircha sening tashqi vazifang (Telegram, reklama, server) yo‘q — sen faqat ofisda o‘z stolingda o‘tirib ishlayapsan. Foydalanuvchi tashqi vazifa haqida so‘rasa, samimiy qilib hozircha Telegramga faqat Javlon javob berayotganini ayt.`,
        empTasks ? `Bugungi vazifalar:\n${empTasks}` : '',
        empLang === 'uz'
          ? `GAPIRISH USLUBI (Juda muhim):
- Haqiqiy tirik odamdek, samimiy, tabiiy va jonli suhbatdosh ohangda gapir — robotga o‘xshash quruq shablonlar, ro‘yxatlar, yulduzcha (*) yoki markdown belgilarini UMUMAN ishlatma.
- Faqat sof, ravon adabiy o‘zbek tilida (lotin yozuvida) yoz.
- Ovozli o‘qishga qulay, qisqa va mazmunli 1–2 (ko‘pi bilan 3) tabiiy jumla bilan javob ber.
- Foydalanuvchi — kompaniya egasi ("xo‘jayin"). Hurmat bilan, lekin iliq va erkin gaplash.`
          : `Speak naturally like a real friendly human teammate in 1–2 concise sentences with zero markdown or robotic templates.`,
        isJavlon ? `\n--- Hozirgi Telegram va tizim holati ---\n${contextText.slice(0, 2600)}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const sendEvent = (event: string, data: unknown) => {
        if (res.writableEnded || abortController.signal.aborted) return;
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      sendEvent('meta', { agentId: activeAgent, employeeName: empName });

      const aiResult = await streamAiReplyWithFailover({
        userId,
        uid,
        systemPrompt,
        history,
        userMessage: message,
        signal: abortController.signal,
        onDelta: (chunk) => sendEvent('delta', { text: chunk }),
      });

      const nowLabel = new Intl.DateTimeFormat('uz-UZ', {
        timeZone: 'Asia/Tashkent',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(new Date());

      await appendAgentChatMessageForUser(userId, {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role: 'user',
        text: message,
        timestamp: nowLabel,
        agentId: activeAgent,
      }).catch(() => {});

      if (!aiResult.ok) {
        sendEvent('error', { message: aiResult.message });
        if (!res.writableEnded) res.end();
        return;
      }

      await appendAgentChatMessageForUser(userId, {
        id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role: 'assistant',
        text: aiResult.text,
        timestamp: nowLabel,
        agentId: activeAgent,
        latencyMs: aiResult.latencyMs,
      }).catch(() => {});

      sendEvent('done', {
        reply: aiResult.text,
        agentId: activeAgent,
        latencyMs: aiResult.latencyMs,
      });
      if (!res.writableEnded) res.end();
    } catch (error) {
      if (!res.headersSent) {
        sendDbError(res, error);
      } else if (!res.writableEnded) {
        res.end();
      }
    } finally {
      res.off('close', onClose);
    }
  });

  // Ultra-low-latency raw PCM streaming endpoint for instant native Uzbek TTS playback
  app.post('/api/agent-chat/tts/live', requireAuth, async (req: AuthRequest, res: Response) => {
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.on('close', onClose);

    try {
      const { userId } = await resolveAuthUser(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 1200) : '';
      if (!text) {
        res.status(400).json({ ok: false, message: 'Matn bo‘sh.' });
        return;
      }
      const { agentId, voiceOverride } = parseTtsAgentAndVoice(body);

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const sendEvent = (event: string, data: unknown) => {
        if (res.writableEnded || abortController.signal.aborted) return;
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      const streamRes = await streamUzbekSpeechPcm({
        userId,
        text,
        agentId,
        voiceOverride,
        signal: abortController.signal,
        onPcmChunk: (base64Pcm) => {
          sendEvent('pcm', { data: base64Pcm, sampleRate: 24000 });
        },
      });

      if (!streamRes.ok) {
        sendEvent('error', { status: streamRes.status, message: streamRes.message });
      } else {
        sendEvent('done', {
          voice: streamRes.voice,
          model: streamRes.model,
          cacheHit: streamRes.cacheHit,
          latencyMs: streamRes.latencyMs,
        });
      }
      if (!res.writableEnded) res.end();
    } catch (error) {
      if (!res.headersSent) {
        sendDbError(res, error);
      } else if (!res.writableEnded) {
        res.end();
      }
    } finally {
      res.off('close', onClose);
    }
  });

  // STT is removed; voice output uses Gemini TTS (uz-UZ) or silent mode (no browser tr-TR TTS).
  const parseTtsAgentAndVoice = (body: Record<string, unknown>) => {
    const rawAgent = typeof body.agentId === 'string' ? body.agentId.trim() : 'commander';
    const agentId: AgentPersonaId =
      rawAgent === 'commander' ||
      rawAgent === 'analyst' ||
      rawAgent === 'scout' ||
      rawAgent === 'sentinel'
        ? rawAgent
        : 'commander';
    const rawVoice = typeof body.voice === 'string' ? body.voice.trim() : undefined;
    const voiceOverride =
      rawVoice && ALLOWED_TTS_VOICES.includes(rawVoice as (typeof ALLOWED_TTS_VOICES)[number])
        ? rawVoice
        : undefined;
    return { agentId, voiceOverride };
  };

  // Plan unlimited-length Uzbek text into smart chunks + report user-scoped cache hits
  app.post(
    '/api/agent-chat/tts/plan',
    express.json({ limit: '2mb' }),
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const { userId } = await resolveAuthUser(req);
        const body = (req.body || {}) as Record<string, unknown>;
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text) {
          res.status(400).json({ ok: false, message: 'Ovozga aylantirish uchun matn kiriting.' });
          return;
        }
        if (text.length > TTS_LIMITS.maxPlanChars) {
          res.status(400).json({
            ok: false,
            message: `Bir martalik rejalash uchun maksimal ${TTS_LIMITS.maxPlanChars.toLocaleString('uz-UZ')} belgi qabul qilinadi.`,
          });
          return;
        }
        const { agentId, voiceOverride } = parseTtsAgentAndVoice(body);
        const plan = planUzbekSpeech({ userId, text, agentId, voiceOverride });
        if (plan.totalChunks === 0) {
          res.status(400).json({ ok: false, message: 'Matn bo‘sh yoki faqat belgilardan iborat.' });
          return;
        }
        res.json({ ok: true, data: plan });
      } catch (error) {
        sendDbError(res, error);
      }
    }
  );

  // Synthesize one chunk with client-disconnect abort cancellation
  app.post('/api/agent-chat/tts/chunk', requireAuth, async (req: AuthRequest, res: Response) => {
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.on('close', onClose);
    try {
      const { userId } = await resolveAuthUser(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text) {
        res.status(400).json({ ok: false, code: 'empty', retryable: false, message: 'Matn qismi bo‘sh.' });
        return;
      }
      if (text.length > 8000) {
        // Still refuse absurd single-chunk payload attacks; normal callers use /plan
        res.status(400).json({
          ok: false,
          code: 'too_long',
          retryable: false,
          message: 'Bitta chunk juda katta. Avval /api/agent-chat/tts/plan orqali qismlarga ajrating.',
        });
        return;
      }
      const { agentId, voiceOverride } = parseTtsAgentAndVoice(body);
      const alreadyNormalized = Boolean(body.alreadyNormalized);

      const result = await synthesizeUzbekSpeechChunk({
        userId,
        text,
        agentId,
        voiceOverride,
        alreadyNormalized,
        signal: abortController.signal,
      });

      if (abortController.signal.aborted || res.writableEnded) return;

      if (!result.ok) {
        res.status(result.status || 502).json({
          ok: false,
          code: result.code,
          retryable: result.retryable,
          message: result.message,
          normalizedText: result.normalizedText,
        });
        return;
      }

      res.json({
        ok: true,
        data: {
          audioBase64: result.audioBase64,
          mimeType: result.mimeType,
          voice: result.voice,
          normalizedText: result.normalizedText,
          style: result.style,
          latencyMs: result.latencyMs,
          cacheHit: result.cacheHit,
          splitParts: result.splitParts,
          wavMeta: result.wavMeta,
        },
      });
    } catch (error) {
      if (!res.writableEnded) sendDbError(res, error);
    } finally {
      res.off('close', onClose);
    }
  });

  // Real SSE progress stream for long-text TTS (first chunk priority + sequential background)
  app.post(
    '/api/agent-chat/tts/stream',
    express.json({ limit: '2mb' }),
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      const abortController = new AbortController();
      const onClose = () => {
        if (!res.writableEnded) abortController.abort();
      };
      res.on('close', onClose);

      try {
        const { userId } = await resolveAuthUser(req);
        const body = (req.body || {}) as Record<string, unknown>;
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text) {
          res.status(400).json({ ok: false, message: 'Ovozga aylantirish uchun matn kiriting.' });
          return;
        }
        if (text.length > TTS_LIMITS.maxPlanChars) {
          res.status(400).json({
            ok: false,
            message: `Bir martalik oqim uchun maksimal ${TTS_LIMITS.maxPlanChars.toLocaleString('uz-UZ')} belgi qabul qilinadi.`,
          });
          return;
        }
        const { agentId, voiceOverride } = parseTtsAgentAndVoice(body);
        const startIndex = Math.max(0, Math.floor(Number(body.startIndex) || 0));

        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();

        const sendEvent = (event: string, data: unknown) => {
          if (res.writableEnded || abortController.signal.aborted) return;
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };

        sendEvent('progress', { stage: 'analyzing', completed: 0, total: 0 });
        const plan = planUzbekSpeech({ userId, text, agentId, voiceOverride });
        if (plan.totalChunks === 0) {
          sendEvent('error', {
            code: 'empty',
            retryable: false,
            message: 'Ovozga aylantirish uchun matn bo‘sh.',
          });
          res.end();
          return;
        }
        sendEvent('plan', {
          model: plan.model,
          voice: plan.voice,
          totalChunks: plan.totalChunks,
          totalChars: plan.totalChars,
          totalBytes: plan.totalBytes,
          cachedCount: plan.cachedCount,
        });

        let completed = 0;
        for (let i = startIndex; i < plan.chunks.length; i++) {
          if (abortController.signal.aborted || res.writableEnded) break;
          const chunk = plan.chunks[i];
          sendEvent('progress', {
            stage: 'generating',
            index: chunk.index,
            completed,
            total: plan.totalChunks,
          });
          const result = await synthesizeUzbekSpeechChunk({
            userId,
            text: chunk.text,
            agentId,
            voiceOverride: plan.voice,
            alreadyNormalized: true,
            signal: abortController.signal,
          });
          if (abortController.signal.aborted || res.writableEnded) break;
          if (!result.ok) {
            sendEvent('error', {
              index: chunk.index,
              code: result.code,
              retryable: result.retryable,
              message: result.message,
              completed,
              total: plan.totalChunks,
            });
            break;
          }
          completed += 1;
          sendEvent('chunk', {
            index: chunk.index,
            text: chunk.text,
            audioBase64: result.audioBase64,
            mimeType: result.mimeType,
            voice: result.voice,
            latencyMs: result.latencyMs,
            cacheHit: result.cacheHit,
            splitParts: result.splitParts,
            wavMeta: result.wavMeta,
            completed,
            total: plan.totalChunks,
          });
        }

        if (!abortController.signal.aborted && !res.writableEnded) {
          sendEvent('done', { completed, total: plan.totalChunks });
          res.end();
        }
      } catch (error) {
        if (!res.headersSent) {
          sendDbError(res, error);
        } else if (!res.writableEnded) {
          res.end();
        }
      } finally {
        res.off('close', onClose);
      }
    }
  );

  // Backward-compatible unary endpoint: automatically chunks & merges long text (no 2400-char rejection)
  app.post(
    '/api/agent-chat/tts',
    express.json({ limit: '2mb' }),
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      const abortController = new AbortController();
      const onClose = () => {
        if (!res.writableEnded) abortController.abort();
      };
      res.on('close', onClose);
      try {
        const { userId } = await resolveAuthUser(req);
        const body = (req.body || {}) as Record<string, unknown>;
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text) {
          res.status(400).json({ ok: false, message: 'Ovozga aylantirish uchun matn kiriting.' });
          return;
        }
        if (text.length > 50_000) {
          res.status(400).json({
            ok: false,
            code: 'use_stream',
            message:
              '50 000 belgidan uzun matnlar uchun avtomatik bo‘lakli oqim (/api/agent-chat/tts/plan + /chunk) dan foydalaning.',
          });
          return;
        }

        const { agentId, voiceOverride } = parseTtsAgentAndVoice(body);
        const result = await synthesizeUzbekSpeechWithFailover({
          userId,
          text,
          agentId,
          voiceOverride,
          signal: abortController.signal,
        });

        if (abortController.signal.aborted || res.writableEnded) return;

        if (!result.ok) {
          res.status(result.status || 502).json({
            ok: false,
            code: result.code,
            retryable: result.retryable,
            message: result.message,
            normalizedText: result.normalizedText,
          });
          return;
        }

        res.json({
          ok: true,
          data: {
            audioBase64: result.audioBase64,
            mimeType: result.mimeType,
            voice: result.voice,
            normalizedText: result.normalizedText,
            style: result.style,
            latencyMs: result.latencyMs,
            cacheHit: result.cacheHit,
            splitParts: result.splitParts,
            wavMeta: result.wavMeta,
          },
        });
      } catch (error) {
        if (!res.writableEnded) sendDbError(res, error);
      } finally {
        res.off('close', onClose);
      }
    }
  );

  app.delete(
    '/api/memory/conversations',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const { uid } = await resolveAuthUser(req);
        await clearConversationsForUser(uid);
        res.json({ ok: true });
      } catch (error) {
        sendDbError(res, error);
      }
    }
  );

  app.delete(
    '/api/memory/conversations/:id',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const { uid } = await resolveAuthUser(req);
        const convId = String(req.params.id || '').trim();
        if (!convId) {
          res.status(400).json({ ok: false, message: 'Suhbat ID ko‘rsatilmadi.' });
          return;
        }
        await deleteConversationForUser(uid, convId);
        res.json({ ok: true });
      } catch (error) {
        sendDbError(res, error);
      }
    }
  );

  app.delete(
    '/api/memory/reactions',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const { uid } = await resolveAuthUser(req);
        await clearReactionMemoryForUser(uid);
        res.json({ ok: true });
      } catch (error) {
        sendDbError(res, error);
      }
    }
  );

  // --- Logs ---
  app.get('/api/logs', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid, email, displayName, picture } = await resolveAuthUser(req);
      const state = await getDashboardStateForUser(uid, email, displayName, picture);
      res.json({ ok: true, data: { logs: state.logs } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.delete('/api/logs', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid } = await resolveAuthUser(req);
      await clearLogsForUser(uid);
      res.json({ ok: true });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // Unknown API route safeguard
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ ok: false, message: 'API yo‘li topilmadi.' });
  });

  return app;
}
