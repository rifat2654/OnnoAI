import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Db } from './db.js';

/**
 * Telegram → Website single sign-on.
 *
 * The bot mints a token ONLY for the Telegram user who pressed the
 * button (their identity comes from Telegram itself, server-side).
 * The token is HMAC-signed with a key derived from BOT_TOKEN (which
 * never leaves the server), lives 5 minutes, and is single-use: its
 * hash is stored in sso_tokens and atomically burned on redemption.
 * The browser never supplies a user id — identity comes only from
 * the verified payload. Redemption mints a normal web session for
 * the user's EXISTING email account; without a verified account the
 * caller falls back to the normal website login page.
 */
const TTL_MS = 5 * 60 * 1000;

function ssoKey(): Buffer {
  return createHash('sha256').update('onno-sso-v1:' + (process.env.BOT_TOKEN ?? '')).digest();
}

export function mintSsoToken(db: Db, userId: number): string {
  const nonce = randomBytes(16).toString('hex');
  const exp = Date.now() + TTL_MS;
  const payload = `${userId}.${exp}.${nonce}`;
  const sig = createHmac('sha256', ssoKey()).update(payload).digest();
  const token = Buffer.from(payload, 'utf8').toString('base64url') + '.' + sig.toString('base64url');
  db.prepare(`INSERT INTO sso_tokens (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+5 minutes'))`)
    .run(createHash('sha256').update(token).digest('hex'), userId);
  return token;
}

/** Returns the user id on success, null on any failure (bad signature,
 *  expired, unknown, or already used). Burns the token on success. */
export function redeemSsoToken(db: Db, token: string): number | null {
  const parts = String(token ?? '').split('.');
  if (parts.length !== 2) return null;
  let payload: string;
  let given: Buffer;
  try {
    payload = Buffer.from(parts[0], 'base64url').toString('utf8');
    given = Buffer.from(parts[1], 'base64url');
  } catch { return null; }
  const expected = createHmac('sha256', ssoKey()).update(payload).digest();
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const [uidStr, expStr] = payload.split('.');
  const userId = Number(uidStr);
  const exp = Number(expStr);
  if (!Number.isInteger(userId) || userId <= 0 || !exp || Date.now() > exp) return null;
  const hash = createHash('sha256').update(token).digest('hex');
  const row = db.prepare('SELECT user_id, used_at FROM sso_tokens WHERE token_hash = ?').get(hash) as { user_id: number; used_at: string | null } | undefined;
  if (!row || row.user_id !== userId || row.used_at) return null;
  const upd = db.prepare(`UPDATE sso_tokens SET used_at = datetime('now') WHERE token_hash = ? AND used_at IS NULL`).run(hash);
  if (Number(upd.changes) !== 1) return null;
  return userId;
}
