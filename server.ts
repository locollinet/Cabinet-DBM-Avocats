import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createCopilotRouter, isConfiguredGeminiKey } from './server/copilot.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolvePort(): number {
  const args = process.argv.slice(2);
  let candidate: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith('--port=')) {
      candidate = arg.slice('--port='.length);
      break;
    }
    if ((arg === '--port' || arg === '-p') && args[i + 1]) {
      candidate = args[i + 1];
      break;
    }
    if (/^\d+$/.test(arg)) {
      candidate = arg;
      break;
    }
  }

  const parsed = Number.parseInt(candidate || process.env.PORT || '', 10);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : 3000;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const port = resolvePort();
  const isProd = process.env.NODE_ENV === 'production';
  const hmrDisabled = process.env.DISABLE_HMR === 'true';

  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'DBM Avocats — Espace Cabinet',
      geminiConfigured:
        isConfiguredGeminiKey(process.env.GEMINI_API_KEY) ||
        (process.env.AI_BACKEND === 'vertex' &&
          Boolean((process.env.GOOGLE_CLOUD_PROJECT || '').trim())),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/copilot', createCopilotRouter());

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        watch: hmrDisabled ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`[DBM Avocats] Serveur actif sur http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('[DBM Avocats] Erreur démarrage serveur:', err);
  process.exit(1);
});
