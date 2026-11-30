import 'dotenv/config';
import { dirname, join } from 'node:path';

const dbPath = process.env.DATABASE_PATH ?? './data/onno.db';

function bool(v: string | undefined, fallback: boolean): boolean {
  if (v === undefined) return fallback;
  return v.toLowerCase() === 'true';
}

export const config = {
  botToken: process.env.BOT_TOKEN ?? '',
  botUsername: process.env.BOT_USERNAME ?? 'OnnoAI_bot',
  webAppUrl: process.env.WEBAPP_URL ?? '',
  // Railway injects PORT — it must win, otherwise health-check fails.
  port: Number(process.env.PORT ?? process.env.API_PORT ?? 8080),
  databasePath: dbPath,
  // Uploaded covers + digital files live beside the DB (on Railway: inside /data, so they survive redeploys).
  uploadsDir: process.env.UPLOADS_DIR ?? (dbPath === ':memory:' ? '/tmp/onno-uploads' : join(dirname(dbPath), 'uploads')),
  // Selling is NOT activated yet (owner's rule). When true later, paid downloads unlock via verified orders.
  paymentsEnabled: (process.env.PAYMENTS_ENABLED ?? 'false').toLowerCase() === 'true',
  // Email sending (verification + password recovery). Set these in Railway when the
  // owner chooses an email service. Until then the mailer honestly reports not-configured.
  smtp: {
    host: process.env.SMTP_HOST ?? '',
    port: Number(process.env.SMTP_PORT ?? 587),
    user: process.env.SMTP_USER ?? '',
    pass: process.env.SMTP_PASS ?? '',
    from: process.env.SMTP_FROM ?? '',
  },
  // Secure Owner identification: numeric Telegram IDs from env ONLY. Never hardcode in code/chat.
  ownerTelegramIds: (process.env.OWNER_TELEGRAM_IDS ?? '')
    .split(',').map((s) => s.trim()).filter(Boolean).map(Number).filter((n) => Number.isFinite(n)),
  adminSecret: process.env.ADMIN_SECRET ?? '',
  allowDevAuth: bool(process.env.ALLOW_DEV_AUTH, false),
};

export function isOwner(telegramId: number): boolean {
  return config.ownerTelegramIds.includes(telegramId);
}

export function assertProductionSafety(): void {
  if (process.env.NODE_ENV === 'production') {
    if (!config.botToken) throw new Error('BOT_TOKEN is required in production');
    if (config.ownerTelegramIds.length === 0) throw new Error('OWNER_TELEGRAM_IDS is required in production');
    if (config.allowDevAuth) throw new Error('ALLOW_DEV_AUTH must be false in production');
    if (!config.adminSecret || config.adminSecret.length < 16)
      throw new Error('ADMIN_SECRET must be set (16+ chars) in production');
  }
}
