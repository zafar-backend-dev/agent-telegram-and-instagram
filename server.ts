import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './src/server/app.ts';
import { ensureDatabaseSchemaReady, isDatabaseConfigured } from './src/db/index.ts';
import { appendDiagnosticLog } from './src/db/agentSecrets.ts';
import { autostartConnectedUserbots } from './src/server/telegramAgent.ts';
import { startAuthLogCleanupSchedule } from './src/server/authRoutes.ts';
import {
  loadEnvVariablesFromDb,
  startEnvVariablesRefreshSchedule,
} from './src/db/envVariablesStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  // Ensure new tables/columns (user_agents, agent_memory, user_tasks, conversations.agent_id, etc.) exist
  await ensureDatabaseSchemaReady().catch((err) => {
    console.warn('[DB] Startup migration warning:', err instanceof Error ? err.message : err);
  });

  const envLoad = await loadEnvVariablesFromDb(true).catch((err) => {
    console.warn('[enviroment_variables] Startup load warning:', err instanceof Error ? err.message : err);
    return { ok: false, loadedCount: 0, source: 'memory' as const };
  });
  console.log(`[ENV] Loaded ${envLoad.loadedCount} variable(s) from ${envLoad.source}.`);

  const app = createApiApp();

  // --- Frontend Dev Middleware or Static Production Build ---
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // Prevent @vite/client from opening HMR/ping WebSockets in proxied iframe when HMR is disabled
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const noopSocket =
          '({ readyState: 3, addEventListener() {}, removeEventListener() {}, send() {}, close() {} })';
        const patched = result.code
          .replace(
            /new WebSocket\(`\$\{socketProtocol\}:\/\/\$\{socketHost\}\?token=\$\{wsToken\}`[^)]*\)/g,
            noopSocket
          )
          .replace(
            /new WebSocket\(`\$\{socketProtocol\}:\/\/\$\{directSocketHost\}\?token=\$\{wsToken\}`[^)]*\)/g,
            noopSocket
          )
          .replace(/async connect\(handlers\)\s*\{/, 'async connect(handlers) { return;')
          .replace(/new WebSocket\(socketUrl,\s*["']vite-ping["']\)/g, noopSocket);
        res.type('application/javascript').send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      const agentsDir = path.join(distDir, 'agents');
      if (fs.existsSync(agentsDir)) {
        app.use('/agents', express.static(agentsDir, { maxAge: '7d', immutable: true }));
      }
      const dracoDir = path.join(distDir, 'draco');
      if (fs.existsSync(dracoDir)) {
        app.use('/draco', express.static(dracoDir, { maxAge: '30d', immutable: true }));
      }
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
    const encKey = (process.env.SECRETS_ENCRYPTION_KEY || '').trim();
    const envGemKey = (process.env.GEMINI_API_KEY || '').trim();
    void appendDiagnosticLog(
      null,
      'INFO',
      'system',
      `Server ishga tushdi: port=${PORT} env=${process.env.NODE_ENV || 'development'} ` +
        `dbConfigured=${isDatabaseConfigured} secretsKeyPresent=${Boolean(encKey)} ` +
        `secretsKeyLen=${encKey.length} secretsKeyIs64Hex=${/^[0-9a-fA-F]{64}$/.test(encKey)} ` +
        `envGeminiKeyPresent=${Boolean(envGemKey)}`
    );
    setTimeout(() => {
      void autostartConnectedUserbots();
    }, 1500);
    startAuthLogCleanupSchedule();
    startEnvVariablesRefreshSchedule();
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
