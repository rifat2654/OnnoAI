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
  // Email sending (verification + password recovery) via the owner's Gmail SMTP
  // (owner's decision 2026-11-30). He only needs to set SMTP_USER (his Gmail) and
  // SMTP_PASS (a Gmail App Password) in Railway — host/port/from default to Gmail.
  // Until both are set, the mailer honestly reports not-configured.
  smtp: {
    host: process.env.SMTP_HOST ?? 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT ?? 465),
    user: process.env.SMTP_USER ?? '',
    pass: process.env.SMTP_PASS ?? '',
    from: process.env.SMTP_FROM ?? process.env.SMTP_USER ?? '',
  },
  mailFromName: process.env.MAIL_FROM_NAME ?? 'ONNO AI',
  // Brevo HTTPS email API — REQUIRED on Railway Trial/Hobby, because Railway blocks
  // ALL outbound SMTP below the Pro plan (their docs; symptom is ETIMEDOUT to Gmail).
  // Rifat verifies his Gmail as the sender in Brevo and puts only the API key in Railway.
  brevoApiKey: process.env.BREVO_API_KEY ?? '',
  brevoSenderEmail: process.env.BREVO_SENDER_EMAIL ?? process.env.SMTP_USER ?? '',
  // Secure Owner identification: numeric Telegram IDs from env ONLY. Never hardcode in code/chat.
  ownerTelegramIds: (process.env.OWNER_TELEGRAM_IDS ?? '')
    .split(',').map((s) => s.trim()).filter(Boolean).map(Number).filter((n) => Number.isFinite(n)),
  adminSecret: process.env.ADMIN_SECRET ?? '',
  allowDevAuth: bool(process.env.ALLOW_DEV_AUTH, false),
};

export function isOwner(telegramId: number | null | undefined): boolean {
  return telegramId != null && config.ownerTelegramIds.includes(telegramId);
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
