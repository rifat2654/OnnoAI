import express from 'express';
import cors from 'cors';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { config, isOwner } from './config.js';
import { SECTIONS } from './sections.js';
import { getUser, registerUser, countUsers, type Db } from './db.js';
import { verifyInitData } from './telegramVerify.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export function createApp(db: Db) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get('/health', (_req, res) => res.json({ ok: true, brand: 'ONNO AI', sections: SECTIONS.length }));

  // Public config for Mini App / future website — no secrets here.
  app.get('/api/config', (_req, res) => res.json({
    brand: 'ONNO AI', appVersion: '0.1.0', botUsername: config.botUsername, sections: SECTIONS,
  }));

  // Mini App auth: verified Telegram initData -> session info (foundation only, no sales).
  app.post('/api/auth/telegram', (req, res) => {
    const initData: string = req.body?.initData ?? '';
    if (config.allowDevAuth && req.body?.devUser) {
      const u = registerUser(db, { telegramId: Number(req.body.devUser.id), username: req.body.devUser.username, firstName: req.body.devUser.first_name ?? 'Dev' });
      return res.json({ user: u, isOwner: isOwner(u.telegram_id) });
    }
    const verified = verifyInitData(initData, config.botToken);
    if (!verified) return res.status(401).json({ error: 'Invalid Telegram auth' });
    const u = registerUser(db, { telegramId: verified.id, username: verified.username, firstName: verified.first_name });
    return res.json({ user: u, isOwner: isOwner(u.telegram_id) });
  });

  app.get('/api/me', (req, res) => {
    const id = Number(req.header('x-telegram-id'));
    if (!id) return res.status(401).json({ error: 'Not authenticated' });
    const u = getUser(db, id);
    if (!u) return res.status(404).json({ error: 'Not registered — open the bot and tap /start' });
    return res.json({ user: u, isOwner: isOwner(id) });
  });

  // Owner-only stats (requires verified owner Telegram id header set by auth flow / admin secret).
  app.get('/api/owner/stats', (req, res) => {
    const secretOk = config.adminSecret && req.header('x-admin-secret') === config.adminSecret;
    const id = Number(req.header('x-telegram-id'));
    if (!secretOk && !isOwner(id)) return res.status(403).json({ error: 'Owner only' });
    return res.json({ totalUsers: countUsers(db), sections: SECTIONS });
  });

  // Mini App (static, mobile-friendly placeholder) served from same service at /app
  app.use('/app', express.static(join(__dirname, '../public/miniapp')));
  app.use('/admin', (_req, res) => res.status(404).json({ error: 'No admin web panel in foundation — use /owner in the bot' }));

  return app;
}
