import 'dotenv/config';
import express, { type Request, type Response } from 'express';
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
  saveAiForUser,
  saveGroupsForUser,
  saveMediaForUser,
  saveProfileForUser,
  saveReactionsForUser,
  saveUiPrefsForUser,
  toggleBotStatusForUser,
} from '../db/agentStore.ts';
import {
  buildPoolFromInput,
  createPool,
  ensureDatabaseSchemaOnPool,
  isDatabaseConfigured,
  probeDatabasePool,
  reconfigureDatabasePool,
  testDatabaseConnection,
} from '../db/index.ts';
import { isReadOnlyRuntime, upsertEnvFile } from './envManager.ts';
import {
  addGeminiKeysForUser,
  buildEnhancedPublicConfig,
  deleteGeminiKeyForUser,
  getDecryptedSecretsForUser,
  listGeminiKeysDecrypted,
  listGeminiKeysPublic,
  markGeminiKeyFailure,
  markGeminiKeySuccess,
  updateAgentSecretsForUser,
  updateGeminiKeyForUser,
} from '../db/agentSecrets.ts';
import {
  callSingleGeminiKey,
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
import { isLocalBackendAllowed, validateExternalUrl } from './urlSafety.ts';
import { AVATAR_GALLERY } from '../data/defaults.ts';
import type {
  AISettings,
  AgentChatRequestMode,
  AgentChatSnapshot,
  AgentPersonaId,
  AiProviderMode,
  ConversationMessage,
  GeminiKeyItem,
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
  const message =
    error instanceof Error && error.message
      ? error.message
      : 'So‘rovni bajarishda xatolik yuz berdi.';
  res.status(500).json({ ok: false, message });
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

  // --- Config (encrypted secrets stored in Cloud SQL; masked on return) ---
  app.get('/api/config', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId } = await resolveAuthUser(req);
      const cfg = await buildEnhancedPublicConfig(userId, isUserbotOnline(userId));
      res.json(cfg);
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.put('/api/config', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId } = await resolveAuthUser(req);
      const allowLocal = isLocalBackendAllowed(req);
      const body = (req.body || {}) as Record<string, unknown>;

      let omniRouteUrl: string | undefined;
      if (typeof body.omniRouteUrl === 'string') {
        const trimmed = body.omniRouteUrl.trim();
        if (trimmed) {
          const check = validateExternalUrl(trimmed, 'OmniRoute URL', allowLocal);
          if (!check.ok) {
            res.status(400).json({
              ok: false,
              errorType:
                check.errorCode === 'HTTPS_ERROR'
                  ? 'HTTPS Xatolik'
                  : 'Serverga ulanib bo‘lmadi',
              message: check.message,
            });
            return;
          }
          omniRouteUrl = check.url;
        } else {
          omniRouteUrl = '';
        }
      }

      const rawApiId =
        typeof body.telegramApiId === 'string' ? body.telegramApiId.trim() : undefined;
      if (rawApiId && !/^\d{4,12}$/.test(rawApiId)) {
        res.status(400).json({
          ok: false,
          message: 'Telegram API ID faqat raqamlardan iborat bo‘lishi kerak (my.telegram.org).',
        });
        return;
      }

      const aiProviderMode: AiProviderMode | undefined =
        body.aiProviderMode === 'auto' ||
        body.aiProviderMode === 'omniroute' ||
        body.aiProviderMode === 'gemini_pool'
          ? body.aiProviderMode
          : undefined;

      await updateAgentSecretsForUser(userId, {
        aiProviderMode,
        omniRouteUrl,
        omniRouteModel:
          typeof body.omniRouteModel === 'string' ? body.omniRouteModel : undefined,
        omniRouteApiKey:
          typeof body.omniRouteApiKey === 'string' ? body.omniRouteApiKey : undefined,
        geminiModel:
          typeof body.geminiModel === 'string' ? body.geminiModel : undefined,
        telegramApiId: rawApiId,
        telegramApiHash:
          typeof body.telegramApiHash === 'string' ? body.telegramApiHash : undefined,
        pexelsApiKey:
          typeof body.pexelsApiKey === 'string' ? body.pexelsApiKey : undefined,
        clearFields: Array.isArray(body.clearFields)
          ? body.clearFields.filter((x): x is string => typeof x === 'string')
          : undefined,
      });

      const config = await buildEnhancedPublicConfig(userId, isUserbotOnline(userId));
      res.json({ ok: true, config, syncResult: null, statusCheck: null });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  // --- Gemini API Key Rotation Pool ---
  app.get('/api/ai/gemini-keys', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId } = await resolveAuthUser(req);
      const keys = await listGeminiKeysPublic(userId);
      res.json({ ok: true, keys });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/ai/gemini-keys', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId } = await resolveAuthUser(req);
      const body = (req.body || {}) as {
        label?: string;
        apiKey?: string;
        bulkKeys?: string;
        keys?: Array<{ label?: string; apiKey: string }>;
      };

      const entries: Array<{ label?: string; apiKey: string }> = [];
      if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
        entries.push({ label: body.label, apiKey: body.apiKey.trim() });
      }
      if (typeof body.bulkKeys === 'string' && body.bulkKeys.trim()) {
        const lines = body.bulkKeys
          .split(/[\r\n,]+/)
          .map((l) => l.trim())
          .filter((l) => l.length >= 16);
        for (const line of lines) {
          entries.push({ apiKey: line });
        }
      }
      if (Array.isArray(body.keys)) {
        for (const k of body.keys) {
          if (k && typeof k.apiKey === 'string' && k.apiKey.trim().length >= 16) {
            entries.push({ label: k.label, apiKey: k.apiKey.trim() });
          }
        }
      }

      if (entries.length === 0) {
        res.status(400).json({
          ok: false,
          message: 'Kamida 1 ta to‘g‘ri Gemini API kalitini kiriting.',
        });
        return;
      }

      const keys = await addGeminiKeysForUser(userId, entries.slice(0, 50));
      const config = await buildEnhancedPublicConfig(userId, isUserbotOnline(userId));
      res.json({ ok: true, keys, config, added: entries.slice(0, 50).length });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.patch('/api/ai/gemini-keys/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId } = await resolveAuthUser(req);
      const keyId = Number(req.params.id);
      if (!Number.isInteger(keyId) || keyId <= 0) {
        res.status(400).json({ ok: false, message: 'Kalit ID noto‘g‘ri.' });
        return;
      }
      const body = (req.body || {}) as {
        label?: string;
        enabled?: boolean;
        resetStatus?: boolean;
      };
      const updated = await updateGeminiKeyForUser(userId, keyId, body);
      if (!updated) {
        res.status(404).json({ ok: false, message: 'Kalit topilmadi.' });
        return;
      }
      const keys = await listGeminiKeysPublic(userId);
      const config = await buildEnhancedPublicConfig(userId, isUserbotOnline(userId));
      res.json({ ok: true, keys, config });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.delete('/api/ai/gemini-keys/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId } = await resolveAuthUser(req);
      const keyId = Number(req.params.id);
      if (!Number.isInteger(keyId) || keyId <= 0) {
        res.status(400).json({ ok: false, message: 'Kalit ID noto‘g‘ri.' });
        return;
      }
      await deleteGeminiKeyForUser(userId, keyId);
      const keys = await listGeminiKeysPublic(userId);
      const config = await buildEnhancedPublicConfig(userId, isUserbotOnline(userId));
      res.json({ ok: true, keys, config });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/ai/gemini-keys/:id/test', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const keyId = Number(req.params.id);
      const allKeys = await listGeminiKeysDecrypted(userId);
      const target = allKeys.find((k) => k.id === keyId);
      if (!target) {
        res.status(404).json({ ok: false, message: 'Kalit topilmadi.' });
        return;
      }
      const secrets = await getDecryptedSecretsForUser(userId, uid);
      const result = await callSingleGeminiKey({
        apiKey: target.apiKey,
        model: secrets.geminiModel || 'gemini-helium',
        systemPrompt: 'Javobing 1 ta so‘z bo‘lsin.',
        history: [],
        userMessage: 'Salom deb javob ber.',
      });
      if (result.ok) {
        await markGeminiKeySuccess(target.id);
      } else {
        const isQuota =
          result.status === 429 ||
          result.message.toLowerCase().includes('resource_exhausted') ||
          result.message.toLowerCase().includes('quota');
        await markGeminiKeyFailure(
          target.id,
          isQuota ? 'cooldown' : 'invalid',
          result.message,
          isQuota ? 60 : 0
        );
      }
      const keys = await listGeminiKeysPublic(userId);
      const config = await buildEnhancedPublicConfig(userId, isUserbotOnline(userId));
      res.status(result.ok ? 200 : 502).json({
        ok: result.ok,
        latencyMs: result.ok ? result.latencyMs : undefined,
        reply: result.ok ? result.text : undefined,
        message: result.ok ? `Kalit ishlayapti (${result.latencyMs} ms).` : result.message,
        keys,
        config,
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

  // --- AI Settings & Live Failover Test ---
  app.get('/api/ai', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { uid, email, displayName, picture } = await resolveAuthUser(req);
      const state = await getDashboardStateForUser(uid, email, displayName, picture);
      res.json({ ok: true, data: { ai: state.ai } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.put('/api/ai', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const allowLocal = isLocalBackendAllowed(req);
      const body = (req.body || {}) as Partial<AISettings>;
      if (typeof body.omniRouteUrl === 'string' && body.omniRouteUrl.trim()) {
        const check = validateExternalUrl(body.omniRouteUrl.trim(), 'OmniRoute URL', allowLocal);
        if (!check.ok) {
          res.status(400).json({ ok: false, message: check.message });
          return;
        }
        body.omniRouteUrl = check.url;
      }
      if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
        await updateAgentSecretsForUser(userId, { omniRouteApiKey: body.apiKey.trim() });
      }
      const ai = await saveAiForUser(uid, { ...body, apiKey: '' });
      res.json({ ok: true, data: { ai } });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/ai/test', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { userId, uid } = await resolveAuthUser(req);
      const allowLocal = isLocalBackendAllowed(req);
      const body = (req.body || {}) as {
        prompt?: string;
        omniRouteUrl?: string;
        modelName?: string;
        apiKey?: string;
      };
      if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
        await updateAgentSecretsForUser(userId, { omniRouteApiKey: body.apiKey.trim() });
      }

      const result = await generateAiReplyWithFailover({
        userId,
        uid,
        systemPrompt: 'Qisqa va aniq o‘zbek tilida javob ber.',
        history: [],
        userMessage: (body.prompt || 'Salom! O‘zingni 1 jumlada tanishtir.').trim().slice(0, 500),
        allowLocal,
        overrideOmniUrl: body.omniRouteUrl || undefined,
        overrideOmniModel: body.modelName || undefined,
      });

      const keys = await listGeminiKeysPublic(userId);
      const config = await buildEnhancedPublicConfig(userId, isUserbotOnline(userId));

      if (!result.ok) {
        res.status(502).json({
          ok: false,
          message: result.message,
          skippedAttempts: result.skippedAttempts,
          keys,
          config,
        });
        return;
      }

      res.json({
        ok: true,
        latencyMs: result.latencyMs,
        data: {
          reply: result.text,
          provider: result.provider,
          model: result.model,
          keyLabel: result.keyLabel,
          latencyMs: result.latencyMs,
          skippedAttempts: result.skippedAttempts,
          keys,
          config,
        },
      });
    } catch (error) {
      sendDbError(res, error);
    }
  });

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
        'Sen "Tizim & Kalitlar Qo‘riqchisi" (Sentinel) — loglar, xatoliklar, ogohlantirishlar, Telegram ulanishi va Gemini API kalitlar pooli salomatligi bo‘yicha agentsan. Muammolar va amaliy yechimlarni darhol aytasan.',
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
    keys: GeminiKeyItem[],
    geminiModel: string,
    telegramOnline: boolean,
    email: string,
    telegramUsername: string
  ): AgentChatSnapshot {
    const activeKeysCount = keys.filter((k) => k.enabled && k.status === 'active').length;
    const cooldownKeysCount = keys.filter((k) => k.enabled && k.status === 'cooldown').length;
    const invalidKeysCount = keys.filter((k) => k.status === 'invalid').length;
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
      geminiModel,
      activeKeysCount,
      cooldownKeysCount,
      invalidKeysCount,
      totalKeysCount: keys.length,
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
    const [report, state, keys, config] = await Promise.all([
      getFullReportForUser(params.uid),
      getDashboardStateForUser(params.uid, params.email, params.displayName, params.picture),
      listGeminiKeysPublic(params.userId),
      buildEnhancedPublicConfig(params.userId, isUserbotOnline(params.userId)),
    ]);

    const snapshot = buildSnapshotFromReport(
      report,
      state,
      keys,
      config.geminiModel || 'gemini-helium',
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

    const keyLines = keys.map(
      (k) =>
        `- ${k.label} (${k.keyMask}): holat=${k.status}, yoqilgan=${k.enabled ? 'ha' : 'yo‘q'}, muvaffaqiyat=${k.successCount}, xato=${k.errorCount}${k.lastError ? `, oxirgi xato: ${k.lastError.slice(0, 90)}` : ''}${k.lastUsedAt ? `, oxirgi ishlatilgan: ${k.lastUsedAt}` : ''}`
    );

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
      '',
      `Gemini API kalitlar pooli (model: ${config.geminiModel || 'gemini-helium'}, jami ${keys.length} ta, faol ${snapshot.activeKeysCount} ta, kutishda ${snapshot.cooldownKeysCount} ta, yaroqsiz ${snapshot.invalidKeysCount} ta):`,
      keyLines.length > 0 ? keyLines.join('\n') : '- foydalanuvchi kalit qo‘shmagan (server GEMINI_API_KEY fallback ishlatiladi)',
    ].join('\n');

    return { contextText, keys, snapshot };
  }

  function readPublicSslMode(): 'auto' | 'require' | 'disable' {
    const raw = (process.env['SQL_SSL'] || '').trim().toLowerCase();
    if (raw === 'true' || raw === '1' || raw === 'require') return 'require';
    if (raw === 'false' || raw === '0' || raw === 'disable') return 'disable';
    return 'auto';
  }

  function parseDatabaseInputFromBody(body: Record<string, unknown>) {
    const rawConnectionString =
      typeof body.connectionString === 'string' ? body.connectionString.trim() : '';

    let host = typeof body.host === 'string' ? body.host.trim() : '';
    let port = Number(body.port || 5432);
    let database = typeof body.dbName === 'string' ? body.dbName.trim() : '';
    let user = typeof body.user === 'string' ? body.user.trim() : '';
    let password = typeof body.password === 'string' ? body.password : '';
    const rawSsl = typeof body.sslMode === 'string' ? body.sslMode : 'auto';
    let sslMode: 'auto' | 'require' | 'disable' =
      rawSsl === 'require' || rawSsl === 'disable' ? rawSsl : 'auto';
    const supabaseUrl =
      typeof body.supabaseUrl === 'string' ? body.supabaseUrl.trim().slice(0, 300) : '';

    if (rawConnectionString) {
      let parsed: URL | null = null;
      try {
        parsed = new URL(rawConnectionString);
      } catch {
        // Fallback parser for passwords containing unencoded characters like $()_
        const m = rawConnectionString.match(
          /^postgres(?:ql)?:\/\/([^:@/]+):(.*)@([^:@/?]+)(?::(\d+))?\/([^?]+)/i
        );
        if (m) {
          user = decodeURIComponent(m[1]);
          password = m[2];
          host = m[3];
          port = m[4] ? Number(m[4]) : 5432;
          database = m[5];
          if (sslMode === 'auto' && /sslmode=require/i.test(rawConnectionString)) {
            sslMode = 'require';
          }
        }
      }
      if (parsed) {
        if (!/^postgres(ql)?:$/i.test(parsed.protocol)) {
          return { error: 'Connection string postgresql:// bilan boshlanishi kerak.' };
        }
        host = parsed.hostname;
        port = parsed.port ? Number(parsed.port) : 5432;
        database = parsed.pathname.replace(/^\/+/, '') || 'postgres';
        user = decodeURIComponent(parsed.username || 'postgres');
        if (parsed.password) {
          password = decodeURIComponent(parsed.password);
        }
        if (sslMode === 'auto') {
          const uriSsl = (parsed.searchParams.get('sslmode') || '').toLowerCase();
          if (
            uriSsl === 'require' ||
            uriSsl === 'verify-ca' ||
            uriSsl === 'verify-full' ||
            host.toLowerCase().includes('.pooler.supabase.com') ||
            host.toLowerCase().includes('.supabase.co') ||
            host.toLowerCase().includes('.neon.tech')
          ) {
            sslMode = 'require';
          } else if (uriSsl === 'disable') {
            sslMode = 'disable';
          }
        }
      }
    }

    if (!password && host) {
      const dbCfg = getServerConfig().db;
      if (host === dbCfg.host) {
        password = dbCfg.password;
      } else if (dbCfg.databaseUrl) {
        try {
          const envUrl = new URL(dbCfg.databaseUrl);
          if (host === envUrl.hostname && envUrl.password) {
            password = decodeURIComponent(envUrl.password);
          }
        } catch {
          // ignore unparseable env DATABASE_URL
        }
      }
    }

    if (!host || !database || !user) {
      return { error: 'Host, Database nomi va Foydalanuvchi maydonlari majburiy.' };
    }
    if (/[\r\n\0\s]/.test(host) || host.length > 255) {
      return { error: 'Host manzili noto‘g‘ri.' };
    }
    if (!Number.isFinite(port) || port < 1 || port > 65535) {
      return { error: 'Port 1 dan 65535 gacha bo‘lishi kerak.' };
    }
    if (/[\r\n\0]/.test(database) || database.length > 128) {
      return { error: 'Database nomi noto‘g‘ri.' };
    }
    if (/[\r\n\0]/.test(user) || user.length > 128) {
      return { error: 'Foydalanuvchi nomi noto‘g‘ri.' };
    }
    if (/[\r\n\0]/.test(password) || password.length > 512) {
      return { error: 'Parol formati noto‘g‘ri.' };
    }
    if (supabaseUrl && !/^https:\/\/[a-z0-9.-]+\/?$/i.test(supabaseUrl)) {
      return { error: 'Supabase URL https:// bilan boshlanishi kerak.' };
    }

    return {
      input: { host, port, database, user, password, sslMode },
      supabaseUrl,
    };
  }

  async function buildDatabaseConfigPublic() {
    const serverCfg = getServerConfig();
    let host = serverCfg.db.host;
    let port = serverCfg.db.port;
    let dbName = serverCfg.db.database;
    let user = serverCfg.db.user;
    let hasPassword = Boolean(serverCfg.db.password);
    const rawDatabaseUrl = serverCfg.db.databaseUrl;
    if (rawDatabaseUrl) {
      try {
        const parsed = new URL(rawDatabaseUrl);
        if (!process.env['SQL_HOST'] && parsed.hostname) host = parsed.hostname;
        if (!process.env['SQL_PORT'] && parsed.port) port = Number(parsed.port);
        if (!process.env['SQL_DB_NAME'] && parsed.pathname.length > 1) {
          dbName = decodeURIComponent(parsed.pathname.slice(1));
        }
        if (!process.env['SQL_USER'] && parsed.username) user = decodeURIComponent(parsed.username);
        if (!hasPassword && parsed.password) hasPassword = true;
      } catch {
        // ignore unparseable URL when extracting display metadata
      }
    }
    const sslMode = readPublicSslMode();
    const supabaseUrl = serverCfg.supabase.url;

    if (!isDatabaseConfigured) {
      return {
        configured: false,
        connected: false,
        host,
        port: Number.isFinite(port) && port > 0 ? port : 5432,
        dbName,
        user,
        hasPassword,
        sslMode,
        supabaseUrl,
        tables: [],
      };
    }

    const pool = createPool();
    if (!pool) {
      return {
        configured: false,
        connected: false,
        host,
        port: Number.isFinite(port) && port > 0 ? port : 5432,
        dbName,
        user,
        hasPassword,
        sslMode,
        supabaseUrl,
        tables: [],
      };
    }

    const probe = await probeDatabasePool(pool);
    return {
      configured: true,
      connected: probe.ok,
      host,
      port: Number.isFinite(port) && port > 0 ? port : 5432,
      dbName: probe.database || dbName,
      user: probe.user || user,
      hasPassword,
      sslMode,
      supabaseUrl,
      latencyMs: probe.latencyMs,
      version: probe.version,
      tableCount: probe.tableCount ?? 0,
      tables: probe.tables ?? [],
      errorMessage: probe.ok ? undefined : probe.message,
    };
  }

  app.get('/api/database/config', requireAuth, async (_req: AuthRequest, res: Response) => {
    try {
      const data = await buildDatabaseConfigPublic();
      res.json({ ok: true, data });
    } catch (error) {
      sendDbError(res, error);
    }
  });

  app.post('/api/database/test', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const parsed = parseDatabaseInputFromBody(body);
      if ('error' in parsed) {
        res.status(400).json({ ok: false, message: parsed.error });
        return;
      }
      const probe = await testDatabaseConnection(parsed.input);
      res.json({ ok: true, data: probe });
    } catch (error) {
      res.status(500).json({
        ok: false,
        message: error instanceof Error ? error.message : 'Ulanishni tekshirib bo‘lmadi.',
      });
    }
  });

  app.post('/api/database/save', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const parsed = parseDatabaseInputFromBody(body);
      if ('error' in parsed) {
        res.status(400).json({ ok: false, message: parsed.error });
        return;
      }

      const { input, supabaseUrl } = parsed;
      const tempPool = buildPoolFromInput(input);
      try {
        const probe = await probeDatabasePool(tempPool);
        if (!probe.ok) {
          res.status(400).json({
            ok: false,
            message: `Bazaga ulanib bo‘lmadi: ${probe.message || 'Noma’lum xato'}`,
          });
          return;
        }
        await ensureDatabaseSchemaOnPool(tempPool);
      } finally {
        try {
          await tempPool.end();
        } catch {
          // ignore close error
        }
      }

      const sslValue =
        input.sslMode === 'require'
          ? 'true'
          : input.sslMode === 'disable'
            ? 'false'
            : '';

      if (isReadOnlyRuntime()) {
        res.status(400).json({
          ok: false,
          message: 'Serverless muhitida .env fayliga yozib bo‘lmaydi. O‘zgaruvchilarni Vercel Dashboard → Settings → Environment Variables bo‘limiga kiriting.',
        });
        return;
      }

      upsertEnvFile({
        DATABASE_URL: '',
        SQL_HOST: input.host,
        SQL_PORT: String(input.port),
        SQL_DB_NAME: input.database,
        SQL_USER: input.user,
        SQL_PASSWORD: input.password,
        SQL_SSL: sslValue,
        SQL_ADMIN_USER: input.user,
        SQL_ADMIN_PASSWORD: input.password,
        ...(supabaseUrl ? { SUPABASE_URL: supabaseUrl } : {}),
      });

      await reconfigureDatabasePool();
      const data = await buildDatabaseConfigPublic();
      res.json({
        ok: true,
        message: 'Database muvaffaqiyatli ulandi va barcha jadvallar tayyorlandi.',
        data,
      });
    } catch (error) {
      res.status(500).json({
        ok: false,
        message:
          error instanceof Error ? error.message : 'Database sozlamalarini saqlab bo‘lmadi.',
      });
    }
  });

  app.post('/api/database/init-schema', requireAuth, async (_req: AuthRequest, res: Response) => {
    try {
      const pool = createPool();
      if (!pool) {
        res.status(400).json({
          ok: false,
          message: 'Avval Database ulanishini sozlang va saqlang.',
        });
        return;
      }
      await ensureDatabaseSchemaOnPool(pool);
      const data = await buildDatabaseConfigPublic();
      res.json({
        ok: true,
        message: 'Barcha 10 ta jadval va RLS qoidalari tekshirildi hamda tayyorlandi.',
        data,
      });
    } catch (error) {
      res.status(500).json({
        ok: false,
        message:
          error instanceof Error ? error.message : 'Jadvallarni yaratib bo‘lmadi.',
      });
    }
  });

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
      const { keys, snapshot } = await buildLiveAgentContext({
        userId,
        uid,
        email,
        displayName,
        picture,
      });
      res.json({ ok: true, data: { keys, snapshot } });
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

      const [updatedKeys, updatedReport, updatedState, updatedConfig] = await Promise.all([
        listGeminiKeysPublic(userId),
        getFullReportForUser(uid),
        getDashboardStateForUser(uid, email, displayName, picture),
        buildEnhancedPublicConfig(userId, isUserbotOnline(userId)),
      ]);
      const updatedSnapshot = buildSnapshotFromReport(
        updatedReport,
        updatedState,
        updatedKeys,
        updatedConfig.geminiModel || 'gemini-helium',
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
          skippedAttempts: aiResult.skippedAttempts,
          isError: true,
        });
        res.status(502).json({
          ok: false,
          message: aiResult.message,
          agentId: activeAgent,
          skippedAttempts: aiResult.skippedAttempts,
          keys: updatedKeys,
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
        provider: aiResult.provider,
        model: aiResult.model,
        keyLabel: aiResult.keyLabel,
        latencyMs: aiResult.latencyMs,
        skippedAttempts: aiResult.skippedAttempts,
      });

      res.json({
        ok: true,
        latencyMs: aiResult.latencyMs,
        data: {
          reply: aiResult.text,
          agentId: activeAgent,
          provider: aiResult.provider,
          model: aiResult.model,
          keyLabel: aiResult.keyLabel,
          latencyMs: aiResult.latencyMs,
          skippedAttempts: aiResult.skippedAttempts,
          keys: updatedKeys,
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
        provider: aiResult.provider,
        model: aiResult.model,
        keyLabel: aiResult.keyLabel,
        latencyMs: aiResult.latencyMs,
        skippedAttempts: aiResult.skippedAttempts,
      }).catch(() => {});

      sendEvent('done', {
        reply: aiResult.text,
        agentId: activeAgent,
        latencyMs: aiResult.latencyMs,
        model: aiResult.model,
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
        sendEvent('error', { message: streamRes.message });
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
          model: result.model,
          normalizedText: result.normalizedText,
        });
        return;
      }

      res.json({
        ok: true,
        data: {
          audioBase64: result.audioBase64,
          mimeType: result.mimeType,
          model: result.model,
          voice: result.voice,
          normalizedText: result.normalizedText,
          style: result.style,
          keyLabel: result.keyLabel,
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
            model: result.model,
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
            model: result.model,
            normalizedText: result.normalizedText,
          });
          return;
        }

        res.json({
          ok: true,
          data: {
            audioBase64: result.audioBase64,
            mimeType: result.mimeType,
            model: result.model,
            voice: result.voice,
            normalizedText: result.normalizedText,
            style: result.style,
            keyLabel: result.keyLabel,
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
