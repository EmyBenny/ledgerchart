import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { handleOrderAlertRequest } from './api/order-alert.ts';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '64kb' }));

app.all('/api/order-alert', async (req, res) => {
  await handleOrderAlertRequest(
    {
      method: req.method,
      headers: req.headers,
      query: req.query as Record<string, string | string[] | undefined>,
      body: req.body,
    },
    res
  );
});

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(currentDir, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LedgerCart server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
