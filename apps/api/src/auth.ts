import { scryptSync, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import type { Db } from './db.js';

export interface Account {
  id: number; user_id: number; email: string; password_hash: string;
  email_verified_at: string | null; created_at: string; updated_at: string;
}

/* Passwords: scrypt with per-password random salt. Plaintext is never stored or logged. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}
export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [, saltHex, hashHex] = stored.split(':');
    const expected = Buffer.from(hashHex, 'hex');
    const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch { return false; }
}
export function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254;
}
export function validPassword(pw: string): boolean { return typeof pw === 'string' && pw.length >= 8 && pw.length <= 128; }

export function getAccountByEmail(db: Db, email: string): Account | undefined {
  return db.prepare('SELECT * FROM accounts WHERE email = ?').get(email.toLowerCase()) as unknown as Account | undefined;
}
export function getAccountByUserId(db: Db, userId: number): Account | undefined {
  return db.prepare('SELECT * FROM accounts WHERE user_id = ?').get(userId) as unknown as Account | undefined;
}
export function createAccount(db: Db, userId: number, email: string, password: string): Account {
  const r = db.prepare('INSERT INTO accounts (user_id, email, password_hash) VALUES (?, ?, ?)')
    .run(userId, email.toLowerCase(), hashPassword(password));
  return db.prepare('SELECT * FROM accounts WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as Account;
}
export function publicAccount(a: Account) {
  return { email: a.email, emailVerified: !!a.email_verified_at, createdAt: a.created_at };
}

/* 6-digit one-time codes, 15-minute expiry, stored hashed; a new code invalidates older ones. */
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export function issueCode(db: Db, accountId: number, purpose: 'verify' | 'reset'): string {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  db.prepare(`UPDATE email_tokens SET used_at = datetime('now') WHERE account_id = ? AND purpose = ? AND used_at IS NULL`).run(accountId, purpose);
  db.prepare(`INSERT INTO email_tokens (account_id, purpose, code_hash, expires_at) VALUES (?, ?, ?, datetime('now', '+15 minutes'))`)
    .run(accountId, purpose, sha256(code));
  return code;
}
export function consumeCode(db: Db, accountId: number, purpose: 'verify' | 'reset', code: string): boolean {
  const row = db.prepare(`SELECT * FROM email_tokens WHERE account_id = ? AND purpose = ? AND used_at IS NULL AND expires_at > datetime('now') ORDER BY id DESC LIMIT 1`)
    .get(accountId, purpose) as unknown as { id: number; code_hash: string } | undefined;
  if (!row) return false;
  const a = Buffer.from(row.code_hash); const b = Buffer.from(sha256(String(code).trim()));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  db.prepare(`UPDATE email_tokens SET used_at = datetime('now') WHERE id = ?`).run(row.id);
  return true;
}

/* Sessions: raw token is returned to the client once; only its hash is stored. */
export function createSession(db: Db, accountId: number): string {
  const token = randomBytes(32).toString('hex');
  db.prepare(`INSERT INTO sessions (account_id, token_hash, expires_at) VALUES (?, ?, datetime('now', '+30 days'))`).run(accountId, sha256(token));
  return token;
}
export function deleteSession(db: Db, token: string): void {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}
export function deleteAllSessions(db: Db, accountId: number): number {
  const r = db.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId);
  return Number(r.changes ?? 0);
}
export function getSessionAccount(db: Db, token: string): Account | undefined {
  if (!token) return undefined;
  const row = db.prepare(`SELECT a.* FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND s.expires_at > datetime('now')`)
    .get(sha256(token)) as unknown as Account | undefined;
  return row;
}
export function setPassword(db: Db, accountId: number, newPassword: string): void {
  db.prepare(`UPDATE accounts SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(hashPassword(newPassword), accountId);
  db.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId);
}
export function updateProfileName(db: Db, userId: number, firstName: string, lastName: string | null): void {
  db.prepare(`UPDATE users SET first_name = ?, last_name = ?, updated_at = datetime('now') WHERE id = ?`).run(firstName, lastName, userId);
}
export function markEmailVerified(db: Db, accountId: number): void {
  db.prepare(`UPDATE accounts SET email_verified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(accountId);
}
