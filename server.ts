import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiApp } from './src/server/app';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = createApiApp();
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const enableHmr = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
    const disableHmrWsPlugin = {
      name: 'edutech-disable-hmr-ws',
      enforce: 'post' as const,
      transform(code: string, id: string) {
        if (!id.replace(/\\/g, '/').includes('vite/dist/client/client.mjs')) return null;
        if (!code.includes('createWebSocketModuleRunnerTransport')) return null;
        const patched = code.replace(
          /const createWebSocketModuleRunnerTransport\s*=\s*\(options\)\s*=>\s*\{[\s\S]*?\n\};/,
          'const createWebSocketModuleRunnerTransport = () => ({ async connect() {}, disconnect() {}, send() {} });'
        );
        return patched === code ? null : { code: patched, map: null };
      },
    };
    const vite = await createViteServer({
      plugins: enableHmr ? [] : [disableHmrWsPlugin],
      server: {
        middlewareMode: true,
        ws: enableHmr ? { server: httpServer } : false,
        hmr: enableHmr ? { server: httpServer } : false,
        watch: enableHmr ? {} : null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`EduTech Ethiopia server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
