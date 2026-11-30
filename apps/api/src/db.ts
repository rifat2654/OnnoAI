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
  referral_code: string | null;
  avatar_file: string | null;
  telegram_photo_file: string | null;
  telegram_photo_uid: string | null;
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
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    section TEXT NOT NULL CHECK (section IN ('market','books')),
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    price_taka INTEGER NOT NULL DEFAULT 0 CHECK (price_taka >= 0),
    discount_price_taka INTEGER CHECK (discount_price_taka IS NULL OR (discount_price_taka >= 0 AND discount_price_taka < price_taka)),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
    cover_file TEXT,
    cover_mime TEXT,
    digital_file TEXT,
    digital_file_name TEXT,
    digital_file_size INTEGER,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_products_public ON products(section, status);
  -- Email/password accounts, LINKED to the Telegram user (Telegram identity stays primary).
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    email_verified_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- One-time codes for email verification + password reset. Only the HASH of a code is stored.
  CREATE TABLE IF NOT EXISTS email_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    purpose TEXT NOT NULL CHECK (purpose IN ('verify','reset')),
    code_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Login sessions (for future website login). Only the HASH of the token is stored.
  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Per-user preferences for My Account settings (theme / notifications / language).
  CREATE TABLE IF NOT EXISTS user_settings (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    theme TEXT NOT NULL DEFAULT 'auto' CHECK (theme IN ('auto','dark','light')),
    notifications INTEGER NOT NULL DEFAULT 1,
    language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en','bn')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Account deletion is a REQUEST the owner reviews (never instant, never silent).
  CREATE TABLE IF NOT EXISTS deletion_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','rejected')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT
  );
  -- "Report a Problem" messages from My Account → Support, reviewed by the owner.
  CREATE TABLE IF NOT EXISTS support_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Referral tracking: one row per referred user (first-touch attribution only).
  -- A referral becomes 'verified' when the referred user verifies their email.
  CREATE TABLE IF NOT EXISTS referrals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    referrer_user_id INTEGER NOT NULL REFERENCES users(id),
    referred_user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
    code TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    verified_at TEXT
  );
  -- Premium time granted by the referral campaign (the reward history).
  CREATE TABLE IF NOT EXISTS premium_grants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    source TEXT NOT NULL DEFAULT 'referral_campaign',
    days INTEGER NOT NULL,
    starts_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Purchase architecture (prepared, NOT activated): orders will record verified
  -- purchases when the payment gateway is switched on later. No rows are created yet.
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    amount_taka INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','refunded')),
    provider TEXT,
    provider_ref TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    paid_at TEXT
  );
  -- Onno Agents: Owner-managed AI agent catalog + per-user chat history.
  -- The catalog starts EMPTY — only the Owner creates agents (Owner Dashboard).
  CREATE TABLE IF NOT EXISTS agents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '🤖',
    category TEXT NOT NULL DEFAULT 'General',
    description TEXT NOT NULL DEFAULT '',
    system_prompt TEXT NOT NULL DEFAULT '',
    model TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
    -- Ownership model (main-chat decision 2026-11-30): owner_user_id NULL =
    -- official Owner-created agent. Users create PRIVATE agents; an agent
    -- becomes public only as visibility='public' AND approval='approved'
    -- (Marketplace publishing requires Owner approval).
    owner_user_id INTEGER REFERENCES users(id),
    visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('private','public')),
    approval TEXT NOT NULL DEFAULT 'approved' CHECK (approval IN ('pending','approved','rejected')),
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_agents_public ON agents(status);
  CREATE TABLE IF NOT EXISTS ai_model_config (
    model_id TEXT PRIMARY KEY,
    enabled INTEGER,
    is_default INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS agent_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    agent_id INTEGER NOT NULL REFERENCES agents(id),
    role TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_agent_messages_pair ON agent_messages(user_id, agent_id, id);
  CREATE TABLE IF NOT EXISTS agent_conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    agent_id INTEGER NOT NULL REFERENCES agents(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_agent_conversations_pair ON agent_conversations(user_id, agent_id, id);
  `);
  // users.referral_code: added after launch, so add + backfill for existing DBs.
  const cols = db.prepare('PRAGMA table_info(users)').all() as unknown as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'referral_code')) {
    db.exec('ALTER TABLE users ADD COLUMN referral_code TEXT');
    db.exec("UPDATE users SET referral_code = 'onno' || id || lower(hex(randomblob(3))) WHERE referral_code IS NULL");
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code ON users(referral_code)');
  }
  // users.avatar_file: custom profile photo filename (null = use Telegram photo).
  if (!cols.some((c) => c.name === 'avatar_file')) {
    db.exec('ALTER TABLE users ADD COLUMN avatar_file TEXT');
  }
  // users.telegram_photo_file/_uid: the user's Telegram profile photo, imported
  // server-side (Mini App initData often carries no photo_url). _uid is
  // Telegram's file_unique_id, used to re-import only when the photo changes.
  if (!cols.some((c) => c.name === 'telegram_photo_file')) {
    db.exec('ALTER TABLE users ADD COLUMN telegram_photo_file TEXT');
    db.exec('ALTER TABLE users ADD COLUMN telegram_photo_uid TEXT');
  }
  // agent_messages.conversation_id: chat sessions (Smart Header upgrade).
  // Nullable + additive: pre-existing messages keep NULL until the lazy
  // backfill in ensureActiveConversation assigns them to a legacy
  // conversation — no message is ever moved between users or agents.
  const mcols = db.prepare('PRAGMA table_info(agent_messages)').all() as unknown as Array<{ name: string }>;
  if (!mcols.some((c) => c.name === 'conversation_id')) {
    db.exec('ALTER TABLE agent_messages ADD COLUMN conversation_id INTEGER REFERENCES agent_conversations(id)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_agent_messages_conv ON agent_messages(conversation_id, id)');
  }
}

export interface Product {
  id: number; section: string; category: string; title: string; description: string;
  price_taka: number; discount_price_taka: number | null; status: 'draft' | 'published';
  cover_file: string | null; cover_mime: string | null;
  digital_file: string | null; digital_file_name: string | null; digital_file_size: number | null;
  created_by: number | null; created_at: string; updated_at: string;
}

export type ProductInput = {
  section: string; category: string; title: string; description?: string;
  priceTaka: number; discountPriceTaka?: number | null;
};

export function createProduct(db: Db, input: ProductInput, createdBy?: number): Product {
  const r = db.prepare(`INSERT INTO products (section, category, title, description, price_taka, discount_price_taka, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(input.section, input.category, input.title, input.description ?? '', input.priceTaka, input.discountPriceTaka ?? null, createdBy ?? null);
  return db.prepare('SELECT * FROM products WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as Product;
}

export function updateProduct(db: Db, id: number, input: ProductInput): Product | undefined {
  db.prepare(`UPDATE products SET section=?, category=?, title=?, description=?, price_taka=?, discount_price_taka=?, updated_at=datetime('now') WHERE id=?`)
    .run(input.section, input.category, input.title, input.description ?? '', input.priceTaka, input.discountPriceTaka ?? null, id);
  return getProduct(db, id);
}

export function getProduct(db: Db, id: number): Product | undefined {
  return db.prepare('SELECT * FROM products WHERE id = ?').get(id) as unknown as Product | undefined;
}

export function setProductStatus(db: Db, id: number, status: 'draft' | 'published'): Product | undefined {
  db.prepare(`UPDATE products SET status=?, updated_at=datetime('now') WHERE id=?`).run(status, id);
  return getProduct(db, id);
}

export function setProductFiles(db: Db, id: number, fields: Partial<Pick<Product, 'cover_file' | 'cover_mime' | 'digital_file' | 'digital_file_name' | 'digital_file_size'>>): Product | undefined {
  const cur = getProduct(db, id); if (!cur) return undefined;
  const next = { ...cur, ...fields };
  db.prepare(`UPDATE products SET cover_file=?, cover_mime=?, digital_file=?, digital_file_name=?, digital_file_size=?, updated_at=datetime('now') WHERE id=?`)
    .run(next.cover_file, next.cover_mime, next.digital_file, next.digital_file_name, next.digital_file_size, id);
  return getProduct(db, id);
}

export function deleteProduct(db: Db, id: number): boolean {
  const r = db.prepare('DELETE FROM products WHERE id = ?').run(id);
  return Number(r.changes) > 0;
}

export function listProducts(db: Db, opts: { publishedOnly?: boolean; section?: string; category?: string; q?: string } = {}): Product[] {
  const where: string[] = []; const args: unknown[] = [];
  if (opts.publishedOnly) { where.push(`status='published'`); }
  if (opts.section) { where.push('section=?'); args.push(opts.section); }
  if (opts.category) { where.push('category=?'); args.push(opts.category); }
  if (opts.q) { where.push('(title LIKE ? OR description LIKE ?)'); args.push(`%${opts.q}%`, `%${opts.q}%`); }
  const sql = `SELECT * FROM products ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY updated_at DESC`;
  return db.prepare(sql).all(...(args as never[])) as unknown as Product[];
}

export function countPublished(db: Db, section?: string): number {
  const row = section
    ? db.prepare(`SELECT COUNT(*) AS c FROM products WHERE status='published' AND section=?`).get(section) as unknown as { c: number }
    : db.prepare(`SELECT COUNT(*) AS c FROM products WHERE status='published'`).get() as unknown as { c: number };
  return row.c;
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
      username=COALESCE(excluded.username, users.username), first_name=excluded.first_name,
      last_name=COALESCE(excluded.last_name, users.last_name), language_code=COALESCE(excluded.language_code, users.language_code),
      role=excluded.role, updated_at=datetime('now'), last_seen_at=datetime('now')
  `).run(input.telegramId, input.username ?? null, input.firstName, input.lastName ?? null, input.languageCode ?? null, role);
  const user = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(input.telegramId) as unknown as User & { referral_code?: string };
  if (!user.referral_code) {
    db.prepare("UPDATE users SET referral_code = 'onno' || id || lower(hex(randomblob(3))) WHERE id = ?").run(user.id);
    return db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(input.telegramId) as unknown as User;
  }
  return user;
}

export function getUser(db: Db, telegramId: number): User | undefined {
  return db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(telegramId) as unknown as User | undefined;
}

export function countUsers(db: Db): number {
  const row = db.prepare('SELECT COUNT(*) AS c FROM users').get() as unknown as { c: number };
  return row.c;
}

/* ---------- Onno Agents ---------- */
export interface Agent {
  id: number; name: string; icon: string; category: string; description: string;
  system_prompt: string; model: string | null; status: 'draft' | 'published';
  owner_user_id: number | null; visibility: 'private' | 'public'; approval: 'pending' | 'approved' | 'rejected';
  created_by: number | null; created_at: string; updated_at: string;
}
export type AgentInput = {
  name: string; icon?: string; category?: string; description?: string;
  systemPrompt: string; model?: string | null;
};

export function createAgent(db: Db, input: AgentInput, createdBy?: number): Agent {
  const r = db.prepare(`INSERT INTO agents (name, icon, category, description, system_prompt, model, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(input.name, input.icon || '🤖', input.category || 'General', input.description ?? '', input.systemPrompt, input.model ?? null, createdBy ?? null);
  return db.prepare('SELECT * FROM agents WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as Agent;
}
/** A user-created agent: private by default; public listing needs Owner approval. */
export function createUserAgent(db: Db, ownerUserId: number, input: AgentInput): Agent {
  const r = db.prepare(`INSERT INTO agents (name, icon, category, description, system_prompt, model, status, owner_user_id, visibility, approval, created_by)
    VALUES (?, ?, ?, ?, ?, ?, 'published', ?, 'private', 'approved', ?)`)
    .run(input.name, input.icon || '🤖', input.category || 'General', input.description ?? '', input.systemPrompt, input.model ?? null, ownerUserId, ownerUserId);
  return db.prepare('SELECT * FROM agents WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as Agent;
}
export function listAgentsByOwner(db: Db, ownerUserId: number): Agent[] {
  return db.prepare('SELECT * FROM agents WHERE owner_user_id = ? ORDER BY updated_at DESC')
    .all(ownerUserId) as unknown as Agent[];
}
/** Sensible abuse cap for user-built agents (Phase 4 wires plan-based limits). */
export const MAX_USER_AGENTS = 20;
export function countAgentsByOwner(db: Db, ownerUserId: number): number {
  const row = db.prepare('SELECT COUNT(*) AS c FROM agents WHERE owner_user_id = ?').get(ownerUserId) as unknown as { c: number };
  return row.c;
}
export function setAgentPublication(db: Db, id: number, visibility: 'private' | 'public', approval: Agent['approval']): Agent | undefined {
  db.prepare(`UPDATE agents SET visibility = ?, approval = ?, updated_at = datetime('now') WHERE id = ?`).run(visibility, approval, id);
  return getAgent(db, id);
}
export interface AgentSubmission extends Agent { owner_name: string | null; owner_username: string | null }
export function listPendingSubmissions(db: Db): AgentSubmission[] {
  return db.prepare(`SELECT a.*, u.first_name AS owner_name, u.username AS owner_username
    FROM agents a LEFT JOIN users u ON u.id = a.owner_user_id
    WHERE a.owner_user_id IS NOT NULL AND a.visibility = 'public' AND a.approval = 'pending'
    ORDER BY a.updated_at ASC`).all() as unknown as AgentSubmission[];
}
/** Who may open/chat with an agent: anyone for public+approved+published;
 *  the creator for their own; official agents are owner_user_id NULL. */
export function canAccessAgent(a: Agent, userId: number | null): boolean {
  if (a.status === 'published' && a.visibility === 'public' && a.approval === 'approved') return true;
  return userId != null && a.owner_user_id === userId;
}
export function updateAgent(db: Db, id: number, input: AgentInput): Agent | undefined {
  db.prepare(`UPDATE agents SET name=?, icon=?, category=?, description=?, system_prompt=?, model=?, updated_at=datetime('now') WHERE id=?`)
    .run(input.name, input.icon || '🤖', input.category || 'General', input.description ?? '', input.systemPrompt, input.model ?? null, id);
  return getAgent(db, id);
}
export function getAgent(db: Db, id: number): Agent | undefined {
  return db.prepare('SELECT * FROM agents WHERE id = ?').get(id) as unknown as Agent | undefined;
}
export function setAgentStatus(db: Db, id: number, status: 'draft' | 'published'): Agent | undefined {
  db.prepare(`UPDATE agents SET status=?, updated_at=datetime('now') WHERE id=?`).run(status, id);
  return getAgent(db, id);
}
export function deleteAgent(db: Db, id: number): boolean {
  db.prepare('DELETE FROM agent_messages WHERE agent_id = ?').run(id);
  const r = db.prepare('DELETE FROM agents WHERE id = ?').run(id);
  return Number(r.changes) > 0;
}
export function listAgents(db: Db, opts: { publishedOnly?: boolean; publicOnly?: boolean; category?: string; q?: string } = {}): Agent[] {
  const where: string[] = []; const args: unknown[] = [];
  if (opts.publishedOnly) where.push(`status='published'`);
  if (opts.publicOnly) where.push(`status='published' AND visibility='public' AND approval='approved'`);
  if (opts.category) { where.push('category=?'); args.push(opts.category); }
  if (opts.q) { where.push('(name LIKE ? OR description LIKE ?)'); args.push(`%${opts.q}%`, `%${opts.q}%`); }
  const sql = `SELECT * FROM agents ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY updated_at DESC`;
  return db.prepare(sql).all(...(args as never[])) as unknown as Agent[];
}
export function countPublishedAgents(db: Db): number {
  const row = db.prepare(`SELECT COUNT(*) AS c FROM agents WHERE status='published' AND visibility='public' AND approval='approved'`).get() as unknown as { c: number };
  return row.c;
}

export interface AgentMessage { id: number; user_id: number; agent_id: number; role: 'user' | 'assistant'; content: string; created_at: string }
export function addAgentMessage(db: Db, userId: number, agentId: number, role: 'user' | 'assistant', content: string, conversationId?: number | null): AgentMessage {
  const r = db.prepare('INSERT INTO agent_messages (user_id, agent_id, role, content, conversation_id) VALUES (?, ?, ?, ?, ?)')
    .run(userId, agentId, role, content, conversationId ?? null);
  if (conversationId) {
    db.prepare("UPDATE agent_conversations SET updated_at = datetime('now') WHERE id = ? AND user_id = ? AND agent_id = ?")
      .run(conversationId, userId, agentId);
  }
  return db.prepare('SELECT * FROM agent_messages WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as AgentMessage;
}
export function listAgentMessages(db: Db, userId: number, agentId: number, limit = 100): AgentMessage[] {
  return db.prepare('SELECT * FROM agent_messages WHERE user_id = ? AND agent_id = ? ORDER BY id DESC LIMIT ?')
    .all(userId, agentId, limit) as unknown as AgentMessage[];
}
export function countAgentMessages(db: Db, userId: number, agentId: number): number {
  const row = db.prepare('SELECT COUNT(*) AS c FROM agent_messages WHERE user_id = ? AND agent_id = ?')
    .get(userId, agentId) as unknown as { c: number };
  return row.c;
}
export function clearAgentMessages(db: Db, userId: number, agentId: number): void {
  // Legacy "clear everything for this agent" semantics (unchanged):
  // all of THIS user's messages AND conversation rows for THIS agent.
  db.prepare('DELETE FROM agent_messages WHERE user_id = ? AND agent_id = ?').run(userId, agentId);
  db.prepare('DELETE FROM agent_conversations WHERE user_id = ? AND agent_id = ?').run(userId, agentId);
}

/* ---------------- chat conversations (sessions) ---------------------------
 * One conversation = one chat session between one user and one agent.
 * Every query is scoped by (user_id, agent_id) so a conversation can
 * never be read, written or deleted across users or agents. */
export interface AgentConversation {
  id: number; user_id: number; agent_id: number; created_at: string; updated_at: string;
  message_count?: number; preview?: string | null;
}
export function createConversation(db: Db, userId: number, agentId: number): AgentConversation {
  const r = db.prepare('INSERT INTO agent_conversations (user_id, agent_id) VALUES (?, ?)').run(userId, agentId);
  return db.prepare('SELECT * FROM agent_conversations WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as AgentConversation;
}
export function getConversation(db: Db, userId: number, agentId: number, conversationId: number): AgentConversation | null {
  return (db.prepare('SELECT * FROM agent_conversations WHERE id = ? AND user_id = ? AND agent_id = ?')
    .get(conversationId, userId, agentId) as unknown as AgentConversation) ?? null;
}
export function listConversations(db: Db, userId: number, agentId: number): AgentConversation[] {
  return db.prepare(`
    SELECT c.*,
      (SELECT COUNT(*) FROM agent_messages m WHERE m.conversation_id = c.id) AS message_count,
      (SELECT m.content FROM agent_messages m WHERE m.conversation_id = c.id AND m.role = 'user' ORDER BY m.id ASC LIMIT 1) AS preview
    FROM agent_conversations c
    WHERE c.user_id = ? AND c.agent_id = ?
    ORDER BY c.id DESC`).all(userId, agentId) as unknown as AgentConversation[];
}
/** The conversation new messages go to: the latest one for (user, agent).
 *  Lazily creates it and backfills pre-session messages (conversation_id
 *  NULL) into the OLDEST conversation, so history from before this
 *  feature existed stays intact and in order. Idempotent. */
export function ensureActiveConversation(db: Db, userId: number, agentId: number): number {
  const rows = db.prepare('SELECT id FROM agent_conversations WHERE user_id = ? AND agent_id = ? ORDER BY id ASC')
    .all(userId, agentId) as unknown as Array<{ id: number }>;
  if (!rows.length) {
    const c = createConversation(db, userId, agentId);
    db.prepare('UPDATE agent_messages SET conversation_id = ? WHERE user_id = ? AND agent_id = ? AND conversation_id IS NULL')
      .run(c.id, userId, agentId);
    return c.id;
  }
  db.prepare('UPDATE agent_messages SET conversation_id = ? WHERE user_id = ? AND agent_id = ? AND conversation_id IS NULL')
    .run(rows[0].id, userId, agentId);
  return rows[rows.length - 1].id;
}
export function listConversationMessages(db: Db, userId: number, agentId: number, conversationId: number, limit = 100): AgentMessage[] {
  return db.prepare('SELECT * FROM agent_messages WHERE user_id = ? AND agent_id = ? AND conversation_id = ? ORDER BY id DESC LIMIT ?')
    .all(userId, agentId, conversationId, limit) as unknown as AgentMessage[];
}
/** Deletes ONLY this conversation's messages and its row — scoped by
 *  (user, agent, conversation). Returns false when it does not exist or
 *  does not belong to this user+agent. Nothing else is touched. */
export function deleteConversation(db: Db, userId: number, agentId: number, conversationId: number): boolean {
  const c = getConversation(db, userId, agentId, conversationId);
  if (!c) return false;
  db.prepare('DELETE FROM agent_messages WHERE user_id = ? AND agent_id = ? AND conversation_id = ?')
    .run(userId, agentId, conversationId);
  db.prepare('DELETE FROM agent_conversations WHERE id = ? AND user_id = ? AND agent_id = ?')
    .run(conversationId, userId, agentId);
  return true;
}


/* ---------------- B1: AI model registry — Owner overrides ------------------
 * Catalog data lives in code (src/ai/registry.ts); this table stores ONLY
 * the Owner's overrides: per-model enable/disable and the chosen default.
 * enabled NULL = no override (catalog default applies). Additive only. */
export type AiModelConfigRow = { model_id: string; enabled: number | null; is_default: number };
export function listAiModelConfig(db: Db): AiModelConfigRow[] {
  return db.prepare('SELECT model_id, enabled, is_default FROM ai_model_config')
    .all() as unknown as AiModelConfigRow[];
}
export function setAiModelEnabled(db: Db, modelId: string, enabled: boolean): void {
  db.prepare(`INSERT INTO ai_model_config (model_id, enabled, is_default) VALUES (?, ?, 0)
    ON CONFLICT(model_id) DO UPDATE SET enabled = excluded.enabled, updated_at = datetime('now')`)
    .run(modelId, enabled ? 1 : 0);
}
export function setAiDefaultModel(db: Db, modelId: string | null): void {
  db.prepare('UPDATE ai_model_config SET is_default = 0').run();
  if (modelId) {
    db.prepare(`INSERT INTO ai_model_config (model_id, enabled, is_default) VALUES (?, NULL, 1)
      ON CONFLICT(model_id) DO UPDATE SET is_default = 1, updated_at = datetime('now')`)
      .run(modelId);
  }
}
export function getAiDefaultModel(db: Db): string | null {
  const row = db.prepare('SELECT model_id FROM ai_model_config WHERE is_default = 1 LIMIT 1')
    .get() as unknown as { model_id: string } | undefined;
  return row?.model_id ?? null;
}
