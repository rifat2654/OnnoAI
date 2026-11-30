import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { isOwner } from './config.js';

export type Db = DatabaseSync;

export interface User {
  id: number;
  telegram_id: number;
  username: string | null;
  first_name: string;
  last_name: string | null;
  language_code: string | null;
  role: 'owner' | 'customer';
  is_banned: number;
  created_at: string;
  updated_at: string;
  last_seen_at: string;
}

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  migrate(db);
  return db;
}

export function migrate(db: Db): void {
  db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id INTEGER NOT NULL UNIQUE,
    username TEXT,
    first_name TEXT NOT NULL DEFAULT '',
    last_name TEXT,
    language_code TEXT,
    role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('owner','customer')),
    is_banned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Future-ready: generic key/value config so products/payments/website
  -- settings can be added later WITHOUT a schema rewrite.
  CREATE TABLE IF NOT EXISTS app_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- NOTE (foundation scope): no products / orders / payments tables yet —
  -- they will be added as new migrations when sales features are approved.
  `);
}

/** Basic customer registration: upsert on /start. Owner role is derived from env, never self-claimed. */
export function registerUser(db: Db, input: {
  telegramId: number; username?: string; firstName: string; lastName?: string; languageCode?: string;
}): User {
  const role = isOwner(input.telegramId) ? 'owner' : 'customer';
  db.prepare(`
    INSERT INTO users (telegram_id, username, first_name, last_name, language_code, role)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(telegram_id) DO UPDATE SET
      username=excluded.username, first_name=excluded.first_name,
      last_name=excluded.last_name, language_code=excluded.language_code,
      role=excluded.role, updated_at=datetime('now'), last_seen_at=datetime('now')
  `).run(input.telegramId, input.username ?? null, input.firstName, input.lastName ?? null, input.languageCode ?? null, role);
  return db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(input.telegramId) as unknown as User;
}

export function getUser(db: Db, telegramId: number): User | undefined {
  return db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(telegramId) as unknown as User | undefined;
}

export function countUsers(db: Db): number {
  const row = db.prepare('SELECT COUNT(*) AS c FROM users').get() as unknown as { c: number };
  return row.c;
}
