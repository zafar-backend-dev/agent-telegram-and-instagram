import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './src/server/app.ts';
import { autostartConnectedUserbots } from './src/server/telegramAgent.ts';
import { autostartConnectedTelegramBots } from './src/server/telegramBotWorker.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = createApiApp();

  // --- Frontend Dev Middleware or Static Production Build ---
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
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
    setTimeout(() => {
      void autostartConnectedUserbots();
      void autostartConnectedTelegramBots();
    }, 1500);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
