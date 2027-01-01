import { createHash, timingSafeEqual } from 'node:crypto';
import type { Express, NextFunction, Response } from 'express';
import { getServerConfig } from '../../const.js';
import {
  deleteEnvVariable,
  getGlobalEnvValueSync,
  isAllowedDbEnvKey,
  listEnvVariablesPublic,
  loadEnvVariablesFromDb,
  upsertEnvVariable,
} from '../db/envVariablesStore.ts';
import { appendDiagnosticLog } from '../db/agentSecrets.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  getElevenLabsSttStatus,
  saveElevenLabsSttSettings,
  testElevenLabsApiKey,
} from './elevenLabsStt.ts';

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function requireAdminAccess(req: AuthRequest, res: Response, next: NextFunction): void {
  const configuredToken = (
    getGlobalEnvValueSync('ADMIN_API_TOKEN') ||
    getServerConfig().admin?.apiToken ||
    ''
  ).trim();
  const headerToken =
    typeof req.headers['x-admin-token'] === 'string'
      ? req.headers['x-admin-token'].trim()
      : '';
  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
  const suppliedToken = headerToken || bearerToken;

  if (
    configuredToken &&
    suppliedToken &&
    timingSafeEqual(sha256Digest(suppliedToken), sha256Digest(configuredToken))
  ) {
    next();
    return;
  }

  res.status(403).json({
    ok: false,
    message: 'Bu bo‘limga faqat admin panel tokeni bilan kirish mumkin.',
  });
}

function getActorLabel(req: AuthRequest): string {
  return req.user?.email || 'admin-api-token';
}

export function registerEnvRoutes(app: Express): void {
  // List all managed env variables (masked for secrets)
  app.get('/api/admin/env-variables', requireAdminAccess, async (_req: AuthRequest, res: Response) => {
    try {
      const data = await listEnvVariablesPublic();
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Env o‘zgaruvchilarni yuklab bo‘lmadi.',
      });
    }
  });

  // Create or update a single env variable
  app.put('/api/admin/env-variables', requireAdminAccess, async (req: AuthRequest, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const key = String(body.key || '').trim().toUpperCase();
    const value = String(body.value ?? '');
    const isSecret = typeof body.isSecret === 'boolean' ? body.isSecret : undefined;
    const description = typeof body.description === 'string' ? body.description : undefined;
    const category = typeof body.category === 'string' ? body.category : undefined;

    if (!key || !isAllowedDbEnvKey(key)) {
      res.status(400).json({
        ok: false,
        message: 'Ruxsat etilmagan yoki noto‘g‘ri env kalit nomi (DB bootstrap kalitlari faqat .env da saqlanadi).',
      });
      return;
    }

    try {
      const actor = getActorLabel(req);
      const item = await upsertEnvVariable({
        key,
        value,
        isSecret,
        description,
        category,
        updatedBy: actor,
      });
      void appendDiagnosticLog(
        null,
        'INFO',
        'env',
        `enviroment_variables yangilandi: key=${key} configured=${item.configured} by=${actor}`
      );
      res.json({ ok: true, item, message: `${key} muvaffaqiyatli saqlandi.` });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Env o‘zgaruvchini saqlab bo‘lmadi.',
      });
    }
  });

  // Bulk upsert env variables (for external admin panels)
  app.post('/api/admin/env-variables/bulk', requireAdminAccess, async (req: AuthRequest, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const rawItems = Array.isArray(body.items) ? body.items : null;
    if (!rawItems || rawItems.length === 0 || rawItems.length > 50) {
      res.status(400).json({
        ok: false,
        message: 'items massivi (1–50 ta element) kiritilishi shart.',
      });
      return;
    }

    const actor = getActorLabel(req);
    const saved: string[] = [];
    const errors: Array<{ key: string; message: string }> = [];

    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') continue;
      const obj = raw as Record<string, unknown>;
      const key = String(obj.key || '').trim().toUpperCase();
      if (!isAllowedDbEnvKey(key)) {
        errors.push({ key, message: 'Ruxsat etilmagan kalit' });
        continue;
      }
      try {
        await upsertEnvVariable({
          key,
          value: String(obj.value ?? ''),
          isSecret: typeof obj.isSecret === 'boolean' ? obj.isSecret : undefined,
          description: typeof obj.description === 'string' ? obj.description : undefined,
          category: typeof obj.category === 'string' ? obj.category : undefined,
          updatedBy: actor,
        });
        saved.push(key);
      } catch (err) {
        errors.push({
          key,
          message: err instanceof Error ? err.message : 'Saqlab bo‘lmadi',
        });
      }
    }

    void appendDiagnosticLog(
      null,
      'INFO',
      'env',
      `enviroment_variables bulk yangilandi: saved=${saved.length} errors=${errors.length} by=${actor}`
    );

    res.json({ ok: true, saved, errors });
  });

  // Delete a single env variable
  app.delete('/api/admin/env-variables/:key', requireAdminAccess, async (req: AuthRequest, res: Response) => {
    const key = String(req.params.key || '').trim().toUpperCase();
    if (!isAllowedDbEnvKey(key)) {
      res.status(400).json({ ok: false, message: 'Ruxsat etilmagan env kalit nomi.' });
      return;
    }
    try {
      const deleted = await deleteEnvVariable(key);
      void appendDiagnosticLog(
        null,
        'INFO',
        'env',
        `enviroment_variables o‘chirildi: key=${key} deleted=${deleted} by=${getActorLabel(req)}`
      );
      res.json({ ok: true, deleted, message: `${key} o‘chirildi.` });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'O‘chirib bo‘lmadi.',
      });
    }
  });

  // Force reload from DB immediately
  app.post('/api/admin/env-variables/reload', requireAdminAccess, async (req: AuthRequest, res: Response) => {
    try {
      const result = await loadEnvVariablesFromDb(true);
      void appendDiagnosticLog(
        null,
        'INFO',
        'env',
        `enviroment_variables qayta yuklandi: count=${result.loadedCount} source=${result.source} by=${getActorLabel(req)}`
      );
      res.json({ ...result, ok: true, message: `${result.loadedCount} ta o‘zgaruvchi bazadan yangilandi.` });
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Qayta yuklab bo‘lmadi.',
      });
    }
  });

  // Allow either external Admin Panel Bearer/X-Admin-Token OR logged-in Settings UI session
  const requireAdminOrSession = (req: AuthRequest, res: Response, next: NextFunction): void => {
    const configuredToken = (
      getGlobalEnvValueSync('ADMIN_API_TOKEN') ||
      getServerConfig().admin?.apiToken ||
      ''
    ).trim();
    const headerToken =
      typeof req.headers['x-admin-token'] === 'string'
        ? req.headers['x-admin-token'].trim()
        : '';
    const authHeader = req.headers.authorization;
    const bearerToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';
    const suppliedToken = headerToken || bearerToken;
    if (
      configuredToken &&
      suppliedToken &&
      timingSafeEqual(sha256Digest(suppliedToken), sha256Digest(configuredToken))
    ) {
      next();
      return;
    }
    void requireAuth(req, res, next);
  };

  // --- ElevenLabs Speech-to-Text (scribe_v1) Admin Settings ---
  app.get('/api/admin/settings/elevenlabs', requireAdminOrSession, async (_req: AuthRequest, res: Response) => {
    try {
      const status = await getElevenLabsSttStatus();
      res.json({ ok: true, ...status });
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'ElevenLabs sozlamalarini yuklab bo‘lmadi.',
      });
    }
  });

  app.put('/api/admin/settings/elevenlabs', requireAdminOrSession, async (req: AuthRequest, res: Response) => {
    const body = (req.body || {}) as { apiKey?: unknown; sttModel?: unknown };
    const apiKey = typeof body.apiKey === 'string' ? body.apiKey : undefined;
    const sttModel = typeof body.sttModel === 'string' ? body.sttModel : undefined;

    if (apiKey === undefined && sttModel === undefined) {
      res.status(400).json({ ok: false, message: 'Saqlash uchun apiKey yoki sttModel yuboring.' });
      return;
    }

    try {
      const actor = getActorLabel(req);
      const saved = await saveElevenLabsSttSettings({
        apiKey,
        sttModel,
        updatedBy: actor,
      });
      void appendDiagnosticLog(
        null,
        'INFO',
        'stt',
        `ElevenLabs STT sozlamalari yangilandi: configured=${saved.isConfigured} model=${saved.sttModel} by=${actor}`
      );
      res.json({
        ok: true,
        ...saved,
        message: saved.isConfigured
          ? `ElevenLabs STT kaliti saqlandi (${saved.maskedKey}, model: ${saved.sttModel}).`
          : 'ElevenLabs API kaliti o‘chirildi.',
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'ElevenLabs sozlamalarini saqlab bo‘lmadi.',
      });
    }
  });

  app.post('/api/admin/settings/elevenlabs/test', requireAdminOrSession, async (req: AuthRequest, res: Response) => {
    const body = (req.body || {}) as { apiKey?: unknown };
    const apiKey = typeof body.apiKey === 'string' ? body.apiKey : undefined;
    try {
      const result = await testElevenLabsApiKey(apiKey);
      res.status(result.ok ? 200 : result.status >= 400 ? result.status : 400).json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        status: 500,
        message: err instanceof Error ? err.message : 'ElevenLabs kalitini tekshirib bo‘lmadi.',
      });
    }
  });
}
