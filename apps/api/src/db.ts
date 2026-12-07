import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { isOwner } from './config.js';
import { createHash } from 'node:crypto';

export type Db = DatabaseSync;

export interface User {
  id: number;
  telegram_id: number | null;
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
    telegram_id INTEGER UNIQUE,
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
  -- Telegram -> Website SSO: hashes of minted one-time login tokens
  -- (single-use, 5-minute life; the raw token is never stored).
  CREATE TABLE IF NOT EXISTS sso_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- ===== Studio Pro + Hosting + Monetization (2026-12-02, all additive) =====
  -- Multi-file Studio projects: v1 projects keep their single html column;
  -- Pro files live here ('index.html' is the entry page).
  CREATE TABLE IF NOT EXISTS studio_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES studio_projects(id),
    path TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(project_id, path)
  );
  CREATE TABLE IF NOT EXISTS studio_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES studio_projects(id),
    label TEXT NOT NULL DEFAULT '',
    snapshot_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Studio workspace Phase 1 (2026-12-02): PERSISTED generation jobs +
  -- their build-log events. Jobs used to live in an in-memory Map (a
  -- restart silently deleted them); now a job row survives restarts and
  -- an interrupted job is marked honestly on boot. Events are the real
  -- stage log the workspace's Build Logs view renders — nothing is
  -- written here that did not happen.
  CREATE TABLE IF NOT EXISTS studio_jobs (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    project_id INTEGER,
    kind TEXT NOT NULL DEFAULT 'generate_multi',
    status TEXT NOT NULL DEFAULT 'planning' CHECK (status IN ('planning', 'generating', 'done', 'failed', 'cancelled')),
    prompt TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    project_kind TEXT NOT NULL DEFAULT 'website',
    project_type TEXT NOT NULL DEFAULT '',
    done_files_json TEXT NOT NULL DEFAULT '[]',
    pending_files_json TEXT NOT NULL DEFAULT '[]',
    missing_json TEXT NOT NULL DEFAULT '[]',
    summary TEXT NOT NULL DEFAULT '',
    error TEXT,
    error_kind TEXT,
    cancel_requested INTEGER NOT NULL DEFAULT 0,
    retry_of TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    finished_at TEXT
  );
  CREATE TABLE IF NOT EXISTS studio_job_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id TEXT NOT NULL REFERENCES studio_jobs(id),
    stage TEXT NOT NULL DEFAULT '',
    level TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warn', 'error')),
    message TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Studio workspace Phase 4 (2026-12-02): per-project AI chat history
  -- and uploaded project assets. Assets live on disk under the uploads
  -- volume; the row records the safe display name used as assets/<name>
  -- inside generated pages.
  CREATE TABLE IF NOT EXISTS studio_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES studio_projects(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS studio_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES studio_projects(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    mime TEXT NOT NULL DEFAULT 'application/octet-stream',
    size INTEGER NOT NULL DEFAULT 0,
    stored_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(project_id, name)
  );
  -- Phase 5: unsaved editor drafts (autosaved while typing; cleared when
  -- the file is really saved) and AI Edit proposals (a proposed file set
  -- is stored, shown as a diff, and applied ONLY on explicit confirm —
  -- deletions are listed and need their own confirmation).
  CREATE TABLE IF NOT EXISTS studio_editor_drafts (
    project_id INTEGER NOT NULL REFERENCES studio_projects(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    path TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (project_id, user_id, path)
  );
  CREATE TABLE IF NOT EXISTS studio_edit_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES studio_projects(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    instruction TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    files_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'rejected')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT
  );
  CREATE TABLE IF NOT EXISTS deployments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    project_id INTEGER NOT NULL REFERENCES studio_projects(id),
    kind TEXT NOT NULL CHECK (kind IN ('native', 'external')),
    provider TEXT,
    version_id INTEGER,
    slug TEXT UNIQUE,
    url TEXT,
    status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'stopped', 'failed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Hosting plans: prices are NULL until the owner sets them (never invented).
  CREATE TABLE IF NOT EXISTS hosting_plans (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    price_monthly_paisa INTEGER,
    price_yearly_paisa INTEGER,
    quotas_json TEXT NOT NULL DEFAULT '{}',
    features_json TEXT NOT NULL DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    plan_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'grace', 'expired', 'cancelled')),
    period TEXT NOT NULL DEFAULT 'monthly' CHECK (period IN ('monthly', 'yearly')),
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    current_period_end TEXT,
    grace_end TEXT,
    auto_renew INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Onno Agents plans / trials / subscriptions (2026-12-02). Separate
  -- from hosting plans/subscriptions on purpose: the subscriptions
  -- table is consumed as THE hosting subscription by effectivePlan()
  -- and the External Gateway quotas; overloading it with agent plans
  -- would corrupt both. Same shapes, status vocabulary and patterns;
  -- wallet, invoices, coupons and audit_log stay shared.
  CREATE TABLE IF NOT EXISTS agent_plans (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    price_monthly_paisa INTEGER,
    price_yearly_paisa INTEGER,
    quotas_json TEXT NOT NULL DEFAULT '{}',
    features_json TEXT NOT NULL DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS agent_trials (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    started_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS agent_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    plan_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'grace', 'expired', 'cancelled')),
    period TEXT NOT NULL DEFAULT 'monthly' CHECK (period IN ('monthly', 'yearly')),
    source TEXT NOT NULL DEFAULT 'owner_grant',
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    current_period_end TEXT,
    grace_end TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_agent_subs_user ON agent_subscriptions(user_id, id);
  CREATE TABLE IF NOT EXISTS agent_usage (
    user_id INTEGER NOT NULL REFERENCES users(id),
    month_key TEXT NOT NULL,
    executions INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, month_key)
  );
  -- Secure Credential Vault (Agents Stage 2, step 1 — 2026-12-03).
  -- Per-user connector credentials (WooCommerce keys, Meta/Shopify/
  -- TikTok tokens) stored ONLY as envelope-encrypted ciphertext:
  -- a random per-record DEK encrypts the JSON payload (AES-256-GCM);
  -- the DEK itself is wrapped by the env-held master key
  -- (VAULT_MASTER_KEY, never in the DB). No plaintext secret is ever
  -- stored in any column; secret_hint holds only the last 4 chars of
  -- the provider's primary secret for display ("…ab12").
  CREATE TABLE IF NOT EXISTS vault_credentials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    provider TEXT NOT NULL CHECK (provider IN ('woocommerce', 'meta', 'shopify', 'tiktok', 'steadfast', 'whatsapp')),
    label TEXT NOT NULL DEFAULT '',
    secret_hint TEXT NOT NULL DEFAULT '',
    payload_ct TEXT NOT NULL,
    payload_nonce TEXT NOT NULL,
    payload_tag TEXT NOT NULL,
    dek_wrapped TEXT NOT NULL,
    dek_nonce TEXT NOT NULL,
    dek_tag TEXT NOT NULL,
    key_version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_used_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_vault_user ON vault_credentials(user_id, id);
  -- Agent subscription checkout orders + refunds (2026-12-02). An
  -- order is a checkout record with an invoice; it becomes 'paid'
  -- ONLY through the server-to-server verification pipeline in
  -- agentPayments.ts. is_sandbox distinguishes test transactions
  -- from real ones in every report. Live payment stays OFF.
  CREATE TABLE IF NOT EXISTS agent_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    plan_id TEXT NOT NULL,
    period TEXT NOT NULL CHECK (period IN ('monthly', 'yearly')),
    amount_paisa INTEGER NOT NULL,
    discount_paisa INTEGER NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'BDT',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'cancelled', 'refunded')),
    invoice_number TEXT,
    provider TEXT,
    provider_tran_id TEXT UNIQUE,
    idempotency_key TEXT UNIQUE,
    is_sandbox INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    paid_at TEXT,
    raw_json TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_agent_orders_user ON agent_orders(user_id, id);
  CREATE TABLE IF NOT EXISTS agent_refunds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES agent_orders(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    amount_paisa INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'rejected', 'executed')),
    reason TEXT NOT NULL DEFAULT '',
    decided_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    decided_at TEXT
  );
  CREATE TABLE IF NOT EXISTS wallet_accounts (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    balance_paisa INTEGER NOT NULL DEFAULT 0,
    overage_opt_in INTEGER NOT NULL DEFAULT 0,
    spending_cap_paisa INTEGER,
    auto_topup_enabled INTEGER NOT NULL DEFAULT 0,
    auto_topup_threshold_paisa INTEGER,
    auto_topup_amount_paisa INTEGER,
    auto_topup_monthly_cap_paisa INTEGER,
    postpaid_approved INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS wallet_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('topup', 'charge', 'adjustment', 'refund')),
    amount_paisa INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    reference TEXT,
    note TEXT,
    idempotency_key TEXT UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS usage_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    project_id INTEGER,
    resource TEXT NOT NULL,
    quantity REAL NOT NULL,
    unit TEXT NOT NULL DEFAULT '',
    rate_paisa_per_unit REAL NOT NULL DEFAULT 0,
    amount_paisa INTEGER NOT NULL DEFAULT 0,
    billing_status TEXT NOT NULL DEFAULT 'included' CHECK (billing_status IN ('included', 'billed', 'waived')),
    idempotency_key TEXT UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    number TEXT NOT NULL UNIQUE,
    period_start TEXT, period_end TEXT,
    subtotal_paisa INTEGER NOT NULL DEFAULT 0,
    discount_paisa INTEGER NOT NULL DEFAULT 0,
    total_paisa INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('draft', 'issued', 'paid', 'void')),
    lines_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS coupons (
    code TEXT PRIMARY KEY,
    percent_off INTEGER,
    amount_off_paisa INTEGER,
    active INTEGER NOT NULL DEFAULT 1,
    expires_at TEXT,
    max_uses INTEGER,
    used_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS payment_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    gateway TEXT NOT NULL,
    tran_id TEXT NOT NULL UNIQUE,
    amount_paisa INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'BDT',
    status TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated', 'success', 'failed', 'cancelled', 'refunded')),
    purpose TEXT NOT NULL DEFAULT 'topup',
    val_id TEXT,
    raw_json TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- ===== Manual MFS payments + SMS Companion (2026-12-02, additive) =====
  -- Owner-configured receiving accounts. Numbers are NEVER hardcoded.
  CREATE TABLE IF NOT EXISTS mfs_accounts (
    method TEXT PRIMARY KEY CHECK (method IN ('bkash', 'nagad', 'rocket', 'upay')),
    display_name TEXT NOT NULL DEFAULT '',
    number TEXT NOT NULL DEFAULT '',
    account_type TEXT NOT NULL DEFAULT 'personal',
    instructions TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Rich payment lifecycle (spec statuses) layered over payment_transactions,
  -- which keeps its original coarse statuses untouched.
  CREATE TABLE IF NOT EXISTS mfs_claims (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id INTEGER NOT NULL UNIQUE REFERENCES payment_transactions(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    method TEXT NOT NULL CHECK (method IN ('bkash', 'nagad', 'rocket', 'upay')),
    sender_number TEXT NOT NULL,
    provider_trx_id TEXT NOT NULL,
    amount_paisa INTEGER NOT NULL,
    invoice_number TEXT,
    purpose TEXT NOT NULL DEFAULT 'topup',
    plan_id TEXT, plan_period TEXT,
    course_id INTEGER,
    status TEXT NOT NULL DEFAULT 'PENDING_VERIFICATION' CHECK (status IN
      ('PENDING_VERIFICATION', 'AUTO_VERIFIED', 'MANUALLY_APPROVED', 'REJECTED', 'EXPIRED', 'UNDER_REVIEW', 'REFUNDED')),
    sms_event_id INTEGER,
    screenshot_file_id INTEGER,
    rejection_reason TEXT,
    reviewed_by TEXT, reviewed_at TEXT,
    expires_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(method, provider_trx_id)
  );
  CREATE TABLE IF NOT EXISTS mfs_sms_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id INTEGER,
    method TEXT,
    provider_trx_id TEXT,
    amount_paisa INTEGER,
    sender_number TEXT,
    sms_sender_id TEXT,
    sms_timestamp TEXT,
    raw_text TEXT,
    parse_status TEXT NOT NULL DEFAULT 'recognized' CHECK (parse_status IN ('recognized', 'unknown_format')),
    matched_claim_id INTEGER,
    suspicious INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(method, provider_trx_id)
  );
  CREATE TABLE IF NOT EXISTS sms_devices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL DEFAULT '',
    token_hash TEXT NOT NULL UNIQUE,
    last_seen_at TEXT,
    revoked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sms_pairing_codes (
    code_hash TEXT PRIMARY KEY,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS payment_status_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_id INTEGER,
    transaction_id INTEGER,
    from_status TEXT, to_status TEXT NOT NULL,
    actor TEXT NOT NULL,
    detail TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Universal Workspace: synced tool favorites + recents (one account
  -- across bot, Mini App and website — never a duplicate data system).
  CREATE TABLE IF NOT EXISTS user_tool_prefs (
    user_id INTEGER NOT NULL REFERENCES users(id),
    tool_id TEXT NOT NULL,
    favorite INTEGER NOT NULL DEFAULT 0,
    last_used_at TEXT,
    PRIMARY KEY (user_id, tool_id)
  );
  -- External AI Tool Gateway: one row per counted launch. The UNIQUE
  -- idempotency key makes duplicate clicks/retries free; counting a
  -- user's rows for a UTC day_key IS the shared daily quota counter
  -- (and the audit trail) — no separate counter can drift from it.
  CREATE TABLE IF NOT EXISTS ext_launches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    tool_id TEXT NOT NULL,
    idem_key TEXT NOT NULL UNIQUE,
    day_key TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_ext_launches_user_day ON ext_launches(user_id, day_key);
  -- Per-user preferences for My Account settings (theme / notifications / language).
  CREATE TABLE IF NOT EXISTS user_settings (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    theme TEXT NOT NULL DEFAULT 'auto' CHECK (theme IN ('auto','dark','light')),
    notifications INTEGER NOT NULL DEFAULT 1,
    language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en','bn','hi','ar')),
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
  /* ---- Phase 1 (General AI Chat) — ALL additive, guarded, idempotent ----
   * ai_usage / ai_usage_attempts: the persistent usage ledger (Phase 0 §B1).
   * One ai_usage row per LOGICAL user AI request: created at admission with
   * status 'in_progress', finalized exactly once per generation cycle to
   * 'ok' | 'error' | 'cancelled'. request_id is PERMANENT for the life of a
   * send (correction C-1): retries re-open the same row. The UNIQUE
   * (user_id, conversation_id, client_message_id) constraint is the durable
   * send→request mapping (§B8). Attempt rows preserve every provider try. */
  db.exec(`
  CREATE TABLE IF NOT EXISTS ai_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id TEXT NOT NULL UNIQUE,
    client_message_id TEXT,
    user_id INTEGER REFERENCES users(id),
    agent_id INTEGER REFERENCES agents(id),
    conversation_id INTEGER REFERENCES agent_conversations(id),
    task_type TEXT NOT NULL DEFAULT 'chat' CHECK (task_type IN ('chat','summarization','owner_test','image_generation','research','code','automation')),
    status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','ok','error','cancelled')),
    final_provider TEXT,
    final_model TEXT,
    prompt_tokens INTEGER,
    completion_tokens INTEGER,
    cost_microusd INTEGER,
    routing_reason TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    completed_at TEXT
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_usage_send ON ai_usage(user_id, conversation_id, client_message_id);
  CREATE INDEX IF NOT EXISTS idx_ai_usage_user_time ON ai_usage(user_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_ai_usage_model_time ON ai_usage(final_model, created_at);
  CREATE TABLE IF NOT EXISTS ai_usage_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id TEXT NOT NULL,
    attempt_no INTEGER NOT NULL,
    provider TEXT NOT NULL DEFAULT 'gemini',
    model TEXT NOT NULL,
    key_index INTEGER,
    http_status INTEGER,
    error_kind TEXT,
    latency_ms INTEGER,
    prompt_tokens INTEGER,
    completion_tokens INTEGER,
    decision TEXT NOT NULL DEFAULT 'primary',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(request_id, attempt_no)
  );
  CREATE INDEX IF NOT EXISTS idx_ai_attempts_request ON ai_usage_attempts(request_id);
  `);
  // vault_credentials provider CHECK: widened for the Steadfast
  // courier provider (Product Delivery #4). SQLite cannot alter
  // a CHECK in place, so an older table is rebuilt in a
  // transaction — every encrypted row is copied verbatim; no
  // credential is decrypted or changed by this migration.
  const vaultSql = (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'vault_credentials'").get() as any)?.sql ?? '';
  if (vaultSql && (!vaultSql.includes("'steadfast'") || !vaultSql.includes("'whatsapp'"))) {
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec(`BEGIN;
      CREATE TABLE vault_credentials_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id),
        provider TEXT NOT NULL CHECK (provider IN ('woocommerce', 'meta', 'shopify', 'tiktok', 'steadfast', 'whatsapp')),
        label TEXT NOT NULL DEFAULT '',
        secret_hint TEXT NOT NULL DEFAULT '',
        payload_ct TEXT NOT NULL,
        payload_nonce TEXT NOT NULL,
        payload_tag TEXT NOT NULL,
        dek_wrapped TEXT NOT NULL,
        dek_nonce TEXT NOT NULL,
        dek_tag TEXT NOT NULL,
        key_version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_used_at TEXT
      );
      INSERT INTO vault_credentials_new SELECT * FROM vault_credentials;
      DROP TABLE vault_credentials;
      ALTER TABLE vault_credentials_new RENAME TO vault_credentials;
      CREATE INDEX IF NOT EXISTS idx_vault_user ON vault_credentials(user_id, id);
    COMMIT;`);
    db.exec('PRAGMA foreign_keys = ON');
  }
  // social_conversations: WhatsApp channel + consent/window
  // columns (WhatsApp program). A table whose channel CHECK
  // predates 'whatsapp' is rebuilt in a transaction with every
  // row copied; newer tables just gain the columns.
  const convSql = (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'social_conversations'").get() as any)?.sql ?? '';
  if (convSql && !convSql.includes("'whatsapp'")) {
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec(`BEGIN;
      CREATE TABLE social_conversations_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id),
        credential_id INTEGER NOT NULL,
        channel TEXT NOT NULL CHECK (channel IN ('messenger','instagram','fb_comment','ig_comment','whatsapp')),
        thread_key TEXT NOT NULL,
        peer_id TEXT NOT NULL DEFAULT '',
        peer_name TEXT NOT NULL DEFAULT '',
        post_id TEXT,
        mode TEXT NOT NULL DEFAULT 'ai' CHECK (mode IN ('ai','human')),
        follow_up INTEGER NOT NULL DEFAULT 0,
        unread_count INTEGER NOT NULL DEFAULT 0,
        last_message_at TEXT,
        last_inbound_at TEXT,
        opted_out INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (user_id, channel, thread_key)
      );
      INSERT INTO social_conversations_new (id, user_id, credential_id, channel, thread_key, peer_id, peer_name, post_id, mode, follow_up, unread_count, last_message_at, created_at)
        SELECT id, user_id, credential_id, channel, thread_key, peer_id, peer_name, post_id, mode, follow_up, unread_count, last_message_at, created_at FROM social_conversations;
      DROP TABLE social_conversations;
      ALTER TABLE social_conversations_new RENAME TO social_conversations;
      CREATE INDEX IF NOT EXISTS idx_social_conv_user ON social_conversations(user_id, last_message_at DESC);
    COMMIT;`);
    db.exec('PRAGMA foreign_keys = ON');
  } else if (convSql) {
    const ccols2 = db.prepare('PRAGMA table_info(social_conversations)').all() as unknown as Array<{ name: string }>;
    if (!ccols2.some((c) => c.name === 'last_inbound_at')) db.exec('ALTER TABLE social_conversations ADD COLUMN last_inbound_at TEXT');
    if (!ccols2.some((c) => c.name === 'opted_out')) db.exec('ALTER TABLE social_conversations ADD COLUMN opted_out INTEGER NOT NULL DEFAULT 0');
  }
  // agents.slug: reserved marker for system agents (Onno Chat = slug 'onno').
  const acols = db.prepare('PRAGMA table_info(agents)').all() as unknown as Array<{ name: string }>;
  if (!acols.some((c) => c.name === 'slug')) {
    db.exec('ALTER TABLE agents ADD COLUMN slug TEXT');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_slug ON agents(slug)');
  }
  // agent_messages: kind (chat|summary), token_count, covers_until (summary
  // rows only), client_message_id (the persisted half of the §B8 mapping).
  const mcols2 = db.prepare('PRAGMA table_info(agent_messages)').all() as unknown as Array<{ name: string }>;
  if (!mcols2.some((c) => c.name === 'kind')) {
    db.exec("ALTER TABLE agent_messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'chat'");
  }
  if (!mcols2.some((c) => c.name === 'token_count')) {
    db.exec('ALTER TABLE agent_messages ADD COLUMN token_count INTEGER');
  }
  if (!mcols2.some((c) => c.name === 'covers_until')) {
    db.exec('ALTER TABLE agent_messages ADD COLUMN covers_until INTEGER');
  }
  if (!mcols2.some((c) => c.name === 'client_message_id')) {
    db.exec('ALTER TABLE agent_messages ADD COLUMN client_message_id TEXT');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_messages_client ON agent_messages(conversation_id, client_message_id)');
  }
  // agent_conversations.model: the user's per-conversation model choice.
  const ccols = db.prepare('PRAGMA table_info(agent_conversations)').all() as unknown as Array<{ name: string }>;
  if (!ccols.some((c) => c.name === 'model')) {
    db.exec('ALTER TABLE agent_conversations ADD COLUMN model TEXT');
  }
  // mfs_claims.course_id: set on purpose='course' claims (Academy manual
  // MFS payment); NULL for topup/subscription claims.
  const mfcols = db.prepare('PRAGMA table_info(mfs_claims)').all() as unknown as Array<{ name: string }>;
  if (!mfcols.some((c) => c.name === 'course_id')) {
    db.exec('ALTER TABLE mfs_claims ADD COLUMN course_id INTEGER');
  }
  // courses cover + highlights (Academy presentation, mirrors products'
  // cover_file/cover_mime): cover image served at /api/courses/:id/cover;
  // highlights_json is a JSON array of short strings shown as chips.
  // NOTE: the courses CREATE TABLE lives in a later schema block, so on a
  // fresh DB the table may not exist at this point in migrate() — the
  // length guard skips the ALTERs then (the CREATE already has the columns).
  const crscols = db.prepare('PRAGMA table_info(courses)').all() as unknown as Array<{ name: string }>;
  if (crscols.length > 0 && !crscols.some((c) => c.name === 'cover_file')) {
    db.exec('ALTER TABLE courses ADD COLUMN cover_file TEXT');
  }
  if (crscols.length > 0 && !crscols.some((c) => c.name === 'cover_mime')) {
    db.exec('ALTER TABLE courses ADD COLUMN cover_mime TEXT');
  }
  if (crscols.length > 0 && !crscols.some((c) => c.name === 'highlights_json')) {
    db.exec('ALTER TABLE courses ADD COLUMN highlights_json TEXT');
  }
  // title_en: the course's English title, shown on certificates
  // (certificates are English-only documents — owner decision 2026-12-07).
  if (crscols.length > 0 && !crscols.some((c) => c.name === 'title_en')) {
    db.exec('ALTER TABLE courses ADD COLUMN title_en TEXT');
  }
  // Universal Workspace (Stage 2): user-given conversation title + pin.
  if (!ccols.some((c) => c.name === 'title')) {
    db.exec('ALTER TABLE agent_conversations ADD COLUMN title TEXT');
  }
  if (!ccols.some((c) => c.name === 'pinned')) {
    db.exec('ALTER TABLE agent_conversations ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0');
  }
  // Advanced Workspace upgrade (2026-12-02): archive flag + per-
  // conversation generation settings (all additive, nullable = unset).
  if (!ccols.some((c) => c.name === 'archived')) {
    db.exec('ALTER TABLE agent_conversations ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
  }
  if (!ccols.some((c) => c.name === 'temperature')) {
    db.exec('ALTER TABLE agent_conversations ADD COLUMN temperature REAL');
  }
  if (!ccols.some((c) => c.name === 'max_tokens')) {
    db.exec('ALTER TABLE agent_conversations ADD COLUMN max_tokens INTEGER');
  }
  if (!ccols.some((c) => c.name === 'system_instruction')) {
    db.exec('ALTER TABLE agent_conversations ADD COLUMN system_instruction TEXT');
  }
  db.exec(`
  CREATE TABLE IF NOT EXISTS user_prompts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_user_prompts_user ON user_prompts(user_id, id);
  `);
  // user_settings.response_language: independent AI response language
  // ('auto' = mirror the user's message language; 'bn' / 'en' force one).
  const scols = db.prepare('PRAGMA table_info(user_settings)').all() as unknown as Array<{ name: string }>;
  if (!scols.some((c) => c.name === 'response_language')) {
    db.exec("ALTER TABLE user_settings ADD COLUMN response_language TEXT NOT NULL DEFAULT 'auto'");
  }
  /* ---- Phase 2 + program fixes (all additive / data-preserving) ---- */
  // (a) user_settings language CHECK: databases created before the 4-language
  // UI shipped carry CHECK (language IN ('en','bn')), which makes saving
  // 'hi'/'ar' fail. Production's table predates the constraint entirely.
  // Detect the restrictive CHECK in the table's SQL and rebuild the table
  // with the widened CHECK, copying every row verbatim. Idempotent: once
  // the SQL contains 'hi', this never runs again.
  const usRow = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'user_settings'")
    .get() as { sql: string } | undefined;
  if (usRow?.sql && /language[^,]*CHECK\s*\(\s*language IN \('en','bn'\)\s*\)/i.test(usRow.sql)) {
    const newSql = usRow.sql
      .replace(/CHECK\s*\(\s*language IN \('en','bn'\)\s*\)/i, "CHECK (language IN ('en','bn','hi','ar'))")
      .replace(/CREATE TABLE\s+(IF NOT EXISTS\s+)?"?user_settings"?/i, 'CREATE TABLE user_settings_new');
    const cols = (db.prepare('PRAGMA table_info(user_settings)').all() as unknown as Array<{ name: string }>)
      .map((c) => c.name).join(', ');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(newSql);
      db.exec(`INSERT INTO user_settings_new (${cols}) SELECT ${cols} FROM user_settings`);
      db.exec('DROP TABLE user_settings');
      db.exec('ALTER TABLE user_settings_new RENAME TO user_settings');
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* no transaction open */ }
      throw e;
    }
  }
  // (b) ai_usage.route_mode: 'manual' | 'auto' (Phase 2 Router).
  const ucols = db.prepare('PRAGMA table_info(ai_usage)').all() as unknown as Array<{ name: string }>;
  if (ucols.length && !ucols.some((c) => c.name === 'route_mode')) {
    db.exec("ALTER TABLE ai_usage ADD COLUMN route_mode TEXT NOT NULL DEFAULT 'manual'");
  }
  db.exec(`
  -- Provider fallback transitions observed during generation (Phase 2).
  CREATE TABLE IF NOT EXISTS fallback_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id TEXT,
    user_id INTEGER,
    from_model TEXT,
    to_model TEXT,
    reason TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_fallback_events_created ON fallback_events(created_at);
  -- Per-provider runtime verification state (Phase 2): a provider becomes
  -- routable only after a REAL generation through its adapter succeeded
  -- with the server-side key. No key material is ever stored here.
  CREATE TABLE IF NOT EXISTS ai_provider_state (
    provider TEXT PRIMARY KEY,
    verified_at TEXT,
    verified_model TEXT,
    last_status TEXT,
    last_error TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Credits (Phase 2 architecture, GRANT-ONLY; payments OFF — no purchase
  -- path exists; deductions arrive with entitlements in a later phase,
  -- keyed idempotently on ai_usage.request_id).
  CREATE TABLE IF NOT EXISTS user_credits (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS credits_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    delta INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    reason TEXT NOT NULL,
    reference TEXT,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_credits_ledger_ref
    ON credits_ledger(user_id, reason, reference) WHERE reference IS NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_credits_ledger_user ON credits_ledger(user_id, id);
  -- Owner/system audit trail (Phase 2 Control Center v1).
  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor TEXT NOT NULL,
    actor_user_id INTEGER,
    action TEXT NOT NULL,
    target TEXT,
    detail TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at);
  `);
  /* ---- Phase 3: multimodal files ---- */
  // ai_usage.task_type CHECK widening for 'image_generation': databases
  // created in Phase 1/2 carry the 3-value CHECK. Same data-preserving
  // rebuild pattern as user_settings; the table's indexes are recreated
  // explicitly (DROP removes them). Nothing references ai_usage by FK
  // (attempts link by request_id text), so the rebuild is safe.
  const auRow = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'ai_usage'")
    .get() as { sql: string } | undefined;
  if (auRow?.sql && /task_type[^,]*CHECK\s*\(\s*task_type IN \([^)]*\)\s*\)/i.test(auRow.sql) && (!auRow.sql.includes('research') || !auRow.sql.includes('code') || !auRow.sql.includes('automation'))) {
    const newSql = auRow.sql
      .replace(/CHECK\s*\(\s*task_type IN \([^)]*\)\s*\)/i, "CHECK (task_type IN ('chat','summarization','owner_test','image_generation','research','code','automation'))")
      .replace(/CREATE TABLE\s+(IF NOT EXISTS\s+)?"?ai_usage"?/i, 'CREATE TABLE ai_usage_new');
    const cols = (db.prepare('PRAGMA table_info(ai_usage)').all() as unknown as Array<{ name: string }>)
      .map((c) => c.name).join(', ');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(newSql);
      db.exec(`INSERT INTO ai_usage_new (${cols}) SELECT ${cols} FROM ai_usage`);
      db.exec('DROP TABLE ai_usage');
      db.exec('ALTER TABLE ai_usage_new RENAME TO ai_usage');
      db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_usage_send ON ai_usage(user_id, conversation_id, client_message_id);
        CREATE INDEX IF NOT EXISTS idx_ai_usage_user_time ON ai_usage(user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_ai_usage_model_time ON ai_usage(final_model, created_at);`);
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* no transaction open */ }
      throw e;
    }
  }
  db.exec(`
  CREATE TABLE IF NOT EXISTS files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('image','document','audio','generated')),
    original_name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    storage_name TEXT NOT NULL,
    extracted_text TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_files_user ON files(user_id, id);
  `);
  const fmcols = db.prepare('PRAGMA table_info(agent_messages)').all() as unknown as Array<{ name: string }>;
  if (!fmcols.some((c) => c.name === 'file_id')) {
    db.exec('ALTER TABLE agent_messages ADD COLUMN file_id INTEGER');
  }
  /* ---- Phase 4: Knowledge Base, Memory Engine, Research ---- */
  db.exec(`
  CREATE TABLE IF NOT EXISTS kb_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    file_id INTEGER NOT NULL REFERENCES files(id),
    title TEXT NOT NULL,
    chunk_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, file_id)
  );
  CREATE TABLE IF NOT EXISTS kb_chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kb_document_id INTEGER NOT NULL REFERENCES kb_documents(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    chunk_index INTEGER NOT NULL,
    text TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_kb_chunks_user ON kb_chunks(user_id, kb_document_id);
  -- Per-Agent Knowledge Base links (Agents Stage 2, step 3): an
  -- agent reads ONLY the KB documents linked here. The documents
  -- stay owned by the agent's owner in kb_documents.
  CREATE TABLE IF NOT EXISTS agent_kb_documents (
    agent_id INTEGER NOT NULL REFERENCES agents(id),
    kb_document_id INTEGER NOT NULL REFERENCES kb_documents(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (agent_id, kb_document_id)
  );
  CREATE INDEX IF NOT EXISTS idx_agent_kb_agent ON agent_kb_documents(agent_id);
  -- Social Commerce automation (Step 6 extension): webhook
  -- routing map + stored conversations/messages for the Unified
  -- Inbox. external_id is UNIQUE so Meta webhook retries can
  -- never duplicate a stored message (dedupe).
  CREATE TABLE IF NOT EXISTS social_pages (
    page_id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    credential_id INTEGER NOT NULL,
    ig_user_id TEXT,
    page_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_social_pages_user ON social_pages(user_id);
  CREATE INDEX IF NOT EXISTS idx_social_pages_ig ON social_pages(ig_user_id);
  CREATE TABLE IF NOT EXISTS social_conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    credential_id INTEGER NOT NULL,
    channel TEXT NOT NULL CHECK (channel IN ('messenger','instagram','fb_comment','ig_comment','whatsapp')),
    thread_key TEXT NOT NULL,
    peer_id TEXT NOT NULL DEFAULT '',
    peer_name TEXT NOT NULL DEFAULT '',
    post_id TEXT,
    mode TEXT NOT NULL DEFAULT 'ai' CHECK (mode IN ('ai','human')),
    follow_up INTEGER NOT NULL DEFAULT 0,
    unread_count INTEGER NOT NULL DEFAULT 0,
    last_message_at TEXT,
    last_inbound_at TEXT,
    opted_out INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (user_id, channel, thread_key)
  );
  -- WhatsApp Business routing (WhatsApp program Phase A):
  -- which business owns which phone_number_id. Mirrors
  -- social_pages for the WhatsApp Cloud API.
  CREATE TABLE IF NOT EXISTS whatsapp_numbers (
    phone_number_id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    credential_id INTEGER NOT NULL,
    waba_id TEXT,
    display_phone TEXT NOT NULL DEFAULT '',
    business_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_wa_numbers_user ON whatsapp_numbers(user_id);
  CREATE INDEX IF NOT EXISTS idx_social_conv_user ON social_conversations(user_id, last_message_at DESC);
  CREATE TABLE IF NOT EXISTS social_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL REFERENCES social_conversations(id),
    direction TEXT NOT NULL CHECK (direction IN ('in','out')),
    origin TEXT NOT NULL CHECK (origin IN ('customer','ai','human','page')),
    body TEXT NOT NULL DEFAULT '',
    external_id TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'sent',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_social_msg_conv ON social_messages(conversation_id, id);
  -- Per-agent Social Commerce configuration (Phase B): ONE agent
  -- answers ONE Meta connection. This is a fixed pipeline's
  -- settings — NOT a second automation system (Flow remains the
  -- automation center, per the owner's standing decision).
  -- Business analytics (Product Delivery build #1): the owner's
  -- own expense log. Revenue comes from the connected stores;
  -- profit is computed per currency, never mixing currencies.
  CREATE TABLE IF NOT EXISTS business_expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    amount REAL NOT NULL,
    currency TEXT NOT NULL DEFAULT 'BDT',
    spent_at TEXT NOT NULL DEFAULT (date('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_expenses_user ON business_expenses(user_id, spent_at DESC);
  CREATE TABLE IF NOT EXISTS agent_social_config (
    agent_id INTEGER PRIMARY KEY REFERENCES agents(id),
    credential_id INTEGER NOT NULL,
    auto_messages INTEGER NOT NULL DEFAULT 0,
    auto_comments INTEGER NOT NULL DEFAULT 0,
    hide_spam INTEGER NOT NULL DEFAULT 0,
    handover_keywords TEXT NOT NULL DEFAULT '',
    tone TEXT NOT NULL DEFAULT 'friendly',
    language TEXT NOT NULL DEFAULT 'auto',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS user_memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    content TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user','chat')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_memories_user ON user_memories(user_id, id);
  CREATE TABLE IF NOT EXISTS research_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    question TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'kb' CHECK (mode IN ('kb','web')),
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','error')),
    report_text TEXT,
    sources_json TEXT,
    error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    completed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_research_user ON research_jobs(user_id, id);
  CREATE TABLE IF NOT EXISTS code_projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS code_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES code_projects(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    path TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(project_id, path)
  );
  CREATE INDEX IF NOT EXISTS idx_code_files_project ON code_files(project_id);
  CREATE TABLE IF NOT EXISTS agent_tool_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id INTEGER, user_id INTEGER NOT NULL,
    tool TEXT NOT NULL, args_json TEXT, ok INTEGER NOT NULL DEFAULT 1,
    result_preview TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_tool_runs_agent ON agent_tool_runs(agent_id, id);
  CREATE TABLE IF NOT EXISTS workflows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    trigger_type TEXT NOT NULL DEFAULT 'manual' CHECK (trigger_type IN ('manual','schedule','webhook')),
    trigger_config TEXT NOT NULL DEFAULT '{}',
    steps_json TEXT NOT NULL DEFAULT '[]',
    enabled INTEGER NOT NULL DEFAULT 1,
    next_run_at TEXT,
    token_hash TEXT,
    quota_exempt INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS workflow_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workflow_id INTEGER NOT NULL REFERENCES workflows(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'running',
    trigger TEXT NOT NULL DEFAULT 'manual',
    step_index INTEGER NOT NULL DEFAULT 0,
    context_json TEXT NOT NULL DEFAULT '{}',
    error TEXT,
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    finished_at TEXT,
    wake_at TEXT,
    idempotency_key TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_wf_runs_user ON workflow_runs(user_id, id);
  CREATE INDEX IF NOT EXISTS idx_workflows_next_run ON workflows(next_run_at);
  CREATE TABLE IF NOT EXISTS workflow_run_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL REFERENCES workflow_runs(id),
    workflow_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    step_index INTEGER NOT NULL,
    step_path TEXT NOT NULL DEFAULT '',
    step_type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'running',
    output TEXT,
    error TEXT,
    attempts INTEGER NOT NULL DEFAULT 1,
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    finished_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_wf_run_steps_run ON workflow_run_steps(run_id, id);
  -- Daily News v2 (2026-12-07): sent-story memory for the web_search
  -- tool's opt-in dedupe. One row per (workflow, story URL) already
  -- delivered, so a daily news workflow never re-sends the same story
  -- unless its headline changes (a developing story). Brand-new
  -- table: CREATE TABLE IF NOT EXISTS creates it on old databases
  -- too, and the index below is on THIS table only.
  CREATE TABLE IF NOT EXISTS flow_news_sent (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workflow_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    url_fingerprint TEXT NOT NULL,
    url TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    sent_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(workflow_id, url_fingerprint)
  );
  CREATE INDEX IF NOT EXISTS idx_flow_news_sent_wf ON flow_news_sent(workflow_id, sent_at);
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL DEFAULT 'general',
    title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, id);
  CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    text TEXT NOT NULL, due_at TEXT NOT NULL,
    done_at TEXT, notified_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- Goal Planning & Productivity (2026-12-03 program): the
  -- user's own goals, broken into tasks + milestones, and the
  -- Create Things productivity items. Strictly per-user.
  -- Task reminders are rows in the reminders table above
  -- (Flow's machinery fires them) — reminder_id links back.
  CREATE TABLE IF NOT EXISTS planner_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'general',
    target_date TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_planner_goals_user ON planner_goals(user_id, status, id);
  CREATE TABLE IF NOT EXISTS planner_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    goal_id INTEGER NOT NULL REFERENCES planner_goals(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    due_date TEXT,
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done')),
    completed_at TEXT,
    remind_at TEXT,
    reminder_id INTEGER,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_planner_tasks_goal ON planner_tasks(goal_id, position, id);
  CREATE INDEX IF NOT EXISTS idx_planner_tasks_user ON planner_tasks(user_id, status);
  CREATE TABLE IF NOT EXISTS planner_milestones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    goal_id INTEGER NOT NULL REFERENCES planner_goals(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    target_date TEXT,
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_planner_ms_goal ON planner_milestones(goal_id, id);
  CREATE TABLE IF NOT EXISTS planner_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    type TEXT NOT NULL CHECK (type IN ('presentation', 'document', 'project', 'task_tracker', 'budget', 'goal_tracker', 'business_dashboard', 'learning_plan', 'custom')),
    title TEXT NOT NULL,
    data_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_planner_items_user ON planner_items(user_id, id DESC);
  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    target_type TEXT NOT NULL CHECK (target_type IN ('product','agent','course')),
    target_id INTEGER NOT NULL,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, target_type, target_id)
  );
  CREATE TABLE IF NOT EXISTS courses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    price_taka INTEGER,
    cover_file TEXT, cover_mime TEXT,
    highlights_json TEXT,
    title_en TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL REFERENCES courses(id),
    title TEXT NOT NULL, content TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS enrollments (
    user_id INTEGER NOT NULL REFERENCES users(id),
    course_id INTEGER NOT NULL REFERENCES courses(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, course_id)
  );
  CREATE TABLE IF NOT EXISTS lesson_progress (
    user_id INTEGER NOT NULL REFERENCES users(id),
    lesson_id INTEGER NOT NULL REFERENCES lessons(id),
    done_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, lesson_id)
  );
  CREATE TABLE IF NOT EXISTS certificates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    course_id INTEGER NOT NULL REFERENCES courses(id),
    code TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, course_id)
  );
  -- Academy referral-unlock: permanent free unlocks of the tracked course,
  -- earned with verified referrals (see courseUnlock.ts). One row per win.
  CREATE TABLE IF NOT EXISTS course_unlocks (
    user_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    unlocked_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, course_id)
  );
  CREATE TABLE IF NOT EXISTS studio_projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    name TEXT NOT NULL, prompt TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'website' CHECK (kind IN ('website','app')),
    html TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS user_entitlements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    entitlement TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'owner_grant',
    expires_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS eval_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id INTEGER NOT NULL,
    cases_json TEXT NOT NULL, results_json TEXT NOT NULL,
    passed INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `);
  // Academy referral-unlock: course 1 is the owner's AI Automation course —
  // the course the referral-unlock challenge tracks by default (10 verified
  // referrals inside a 10-day window unlock it free; see courseUnlock.ts).
  // INSERT OR IGNORE: an owner-changed value is never overwritten.
  db.exec("INSERT OR IGNORE INTO app_config (key, value) VALUES ('referral_unlock_course_id', '1')");
  // Social Commerce upgrades (2026-12-03): reply tone/language on
  // the agent social config, a send status on social messages
  // (sent/failed — reply status visibility), and a follow-up
  // flag on conversations.
  const sccols = db.prepare('PRAGMA table_info(agent_social_config)').all() as unknown as Array<{ name: string }>;
  if (sccols.length && !sccols.some((c) => c.name === 'tone')) {
    db.exec("ALTER TABLE agent_social_config ADD COLUMN tone TEXT NOT NULL DEFAULT 'friendly'");
    db.exec("ALTER TABLE agent_social_config ADD COLUMN language TEXT NOT NULL DEFAULT 'auto'");
  }
  const smcols = db.prepare('PRAGMA table_info(social_messages)').all() as unknown as Array<{ name: string }>;
  if (smcols.length && !smcols.some((c) => c.name === 'status')) {
    db.exec("ALTER TABLE social_messages ADD COLUMN status TEXT NOT NULL DEFAULT 'sent'");
  }
  const svcols = db.prepare('PRAGMA table_info(social_conversations)').all() as unknown as Array<{ name: string }>;
  if (svcols.length && !svcols.some((c) => c.name === 'follow_up')) {
    db.exec('ALTER TABLE social_conversations ADD COLUMN follow_up INTEGER NOT NULL DEFAULT 0');
  }
  const agcols = db.prepare('PRAGMA table_info(agents)').all() as unknown as Array<{ name: string }>;
  if (!agcols.some((c) => c.name === 'tier')) {
    db.exec("ALTER TABLE agents ADD COLUMN tier TEXT NOT NULL DEFAULT 'starter'");
  }
  if (!agcols.some((c) => c.name === 'tools_json')) {
    db.exec('ALTER TABLE agents ADD COLUMN tools_json TEXT');
  }
  // Phase 9 (G1): website-only accounts need users.telegram_id to be
  // NULLABLE. SQLite cannot drop NOT NULL in place, so the users table
  // is rebuilt from its own stored CREATE statement (only the
  // telegram_id clause changes), copying every column of every row.
  // Foreign keys are suspended for the swap and restored after; row
  // ids are copied explicitly, so all references stay valid.
  const uRow = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get() as { sql: string } | undefined;
  if (uRow && /telegram_id\s+INTEGER\s+NOT\s+NULL/i.test(uRow.sql)) {
    const ucols = (db.prepare('PRAGMA table_info(users)').all() as unknown as Array<{ name: string }>).map((c) => c.name);
    const colList = ucols.join(', ');
    const newSql = uRow.sql
      .replace(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?users/i, 'CREATE TABLE users_g1')
      .replace(/telegram_id\s+INTEGER\s+NOT\s+NULL\s+UNIQUE/i, 'telegram_id INTEGER UNIQUE');
    db.exec('PRAGMA foreign_keys = OFF');
    try {
      db.exec('BEGIN IMMEDIATE');
      db.exec(newSql);
      db.exec(`INSERT INTO users_g1 (${colList}) SELECT ${colList} FROM users`);
      db.exec('DROP TABLE users');
      db.exec('ALTER TABLE users_g1 RENAME TO users');
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* noop */ }
      throw e;
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
  }
  const p4cols = db.prepare('PRAGMA table_info(user_settings)').all() as unknown as Array<{ name: string }>;
  if (!p4cols.some((c) => c.name === 'kb_chat_enabled')) {
    db.exec('ALTER TABLE user_settings ADD COLUMN kb_chat_enabled INTEGER NOT NULL DEFAULT 0');
  }
  if (!p4cols.some((c) => c.name === 'memory_enabled')) {
    db.exec('ALTER TABLE user_settings ADD COLUMN memory_enabled INTEGER NOT NULL DEFAULT 1');
  }
  // Onno Flow Step A (engine core): webhook token-hash lookup, quota
  // grandfathering, run wake times (delay/approval deadlines), run
  // idempotency. Guarded like the blocks above; the backfills run ONLY
  // when a column is first added, i.e. once, on a pre-Step-A database.
  const wfcols = db.prepare('PRAGMA table_info(workflows)').all() as unknown as Array<{ name: string }>;
  if (wfcols.length > 0 && !wfcols.some((c) => c.name === 'token_hash')) {
    db.exec('ALTER TABLE workflows ADD COLUMN token_hash TEXT');
    // Backfill: hash every existing webhook token so the indexed lookup
    // works for workflows created before token_hash existed. The
    // plaintext token stays in trigger_config (the owner needs their
    // hook URL); the hash is a lookup index, not a storage change.
    const rows = db.prepare("SELECT id, trigger_config FROM workflows WHERE trigger_type = 'webhook'").all() as unknown as Array<{ id: number; trigger_config: string }>;
    const upd = db.prepare('UPDATE workflows SET token_hash = ? WHERE id = ?');
    for (const r of rows) {
      try {
        const token = (JSON.parse(r.trigger_config) as { token?: unknown }).token;
        if (typeof token === 'string' && token) upd.run(createHash('sha256').update(token).digest('hex'), r.id);
      } catch { /* unparseable config: the legacy scan in flow.ts still finds it */ }
    }
  }
  if (wfcols.length > 0 && !wfcols.some((c) => c.name === 'quota_exempt')) {
    db.exec('ALTER TABLE workflows ADD COLUMN quota_exempt INTEGER NOT NULL DEFAULT 0');
    // Grandfather rule: every workflow that already exists when the
    // automations quota first ships is exempt from run-time quota
    // blocking (creation/enabling caps still apply to new work).
    db.exec('UPDATE workflows SET quota_exempt = 1');
  }
  const wrcols = db.prepare('PRAGMA table_info(workflow_runs)').all() as unknown as Array<{ name: string }>;
  if (wrcols.length > 0 && !wrcols.some((c) => c.name === 'wake_at')) {
    db.exec('ALTER TABLE workflow_runs ADD COLUMN wake_at TEXT');
  }
  if (wrcols.length > 0 && !wrcols.some((c) => c.name === 'idempotency_key')) {
    db.exec('ALTER TABLE workflow_runs ADD COLUMN idempotency_key TEXT');
  }
  // Indexes on the Step A columns are created HERE, after every guarded
  // ALTER above has run — on a pre-Step-A database the columns do not
  // exist until this point, and an index in the schema block above would
  // crash the boot (this exact bug took production down on 2026-12-07).
  db.exec('CREATE INDEX IF NOT EXISTS idx_workflows_token_hash ON workflows(token_hash)');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_wf_runs_idem ON workflow_runs(workflow_id, idempotency_key) WHERE idempotency_key IS NOT NULL');
  seedSystemAgent(db);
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

/** Phase 9 (G1): a website-only user — no Telegram identity (yet).
 *  telegram_id stays NULL (SQLite UNIQUE permits many NULLs); the user
 *  can link Telegram later from the Mini App. */
export function createWebUser(db: Db, firstName: string): User {
  const r = db.prepare("INSERT INTO users (telegram_id, username, first_name, role) VALUES (NULL, NULL, ?, 'customer')")
    .run(firstName.slice(0, 80) || 'Onno User');
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as User & { referral_code?: string };
  if (!user.referral_code) {
    db.prepare("UPDATE users SET referral_code = 'onno' || id || lower(hex(randomblob(3))) WHERE id = ?").run(user.id);
    return db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as unknown as User;
  }
  return user;
}

/** Post-launch P1: how much REAL data hangs off a users row. Used by
 *  Telegram linking to distinguish an untouched shell row (created
 *  automatically when someone opens the bot/Mini App) from an account
 *  with genuine history. Only a zero-activity, account-less shell may
 *  ever be resolved during linking — anything else is a hard 409. */
export function countUserActivity(db: Db, userId: number): number {
  const singles: Array<[string, string]> = [
    ['accounts', 'user_id'], ['agent_conversations', 'user_id'], ['ai_usage', 'user_id'],
    ['agents', 'owner_user_id'], ['files', 'user_id'], ['workflows', 'user_id'],
    ['enrollments', 'user_id'], ['studio_projects', 'user_id'], ['code_projects', 'user_id'],
    ['user_memories', 'user_id'], ['premium_grants', 'user_id'], ['user_credits', 'user_id'],
    ['orders', 'user_id'], ['research_jobs', 'user_id'], ['notifications', 'user_id'],
    ['reminders', 'user_id'], ['kb_documents', 'user_id'], ['certificates', 'user_id'],
    ['credits_ledger', 'user_id'],
  ];
  let total = 0;
  for (const [table, col] of singles) {
    const r = db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE ${col} = ?`).get(userId) as unknown as { c: number };
    total += r.c;
  }
  const refs = db.prepare('SELECT COUNT(*) AS c FROM referrals WHERE referrer_user_id = ? OR referred_user_id = ?')
    .get(userId, userId) as unknown as { c: number };
  return total + refs.c;
}

/** True when the user has no settings row, or the row holds only the
 *  built-in defaults (nothing the user actually chose). */
export function settingsAreDefault(db: Db, userId: number): boolean {
  const row = db.prepare('SELECT theme, notifications, language, response_language, kb_chat_enabled, memory_enabled FROM user_settings WHERE user_id = ?')
    .get(userId) as { theme: string; notifications: number; language: string; response_language?: string | null; kb_chat_enabled?: number; memory_enabled?: number } | undefined;
  if (!row) return true;
  return row.theme === 'auto' && row.notifications === 1 && row.language === 'en'
    && (row.response_language == null || row.response_language === 'auto')
    && !row.kb_chat_enabled && (row.memory_enabled == null || row.memory_enabled === 1);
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
  slug?: string | null;
  tier?: 'starter' | 'professional' | 'expert';
  tools_json?: string | null;
  created_by: number | null; created_at: string; updated_at: string;
}

/** The reserved system agent behind Onno Chat (Phase 1). It is a real
 *  agents row (slug 'onno') so general chat reuses the entire conversation
 *  stack — but it is NOT a catalog agent: never listed, never editable or
 *  deletable through owner/user agent routes (guards live in app.ts). */
export const SYSTEM_AGENT_SLUG = 'onno';
export const ONNO_CHAT_PROMPT = `You are Onno, the general AI assistant of Onno AI — a friendly, capable assistant for everyone, especially users in Bangladesh. Answer questions, explain topics, write and translate, help with study, work, business and everyday problems. Be clear, practical and honest: if you are unsure, say so instead of inventing facts. Keep answers as short as the question allows, and use simple formatting that reads well in a chat. You are fluent in Bengali (বাংলা), English and Banglish (Bengali written in Latin letters, and Bengali-English mixing) — understand all three naturally.

FACTS ABOUT ONNO AI (use these exactly; never invent buttons, menus or steps that are not listed here):
- Onno AI has six sections: Onno Agents, Onno Flow, Onno AI Chat (which contains the Website & App Builder), Market, Books and Academy. Users open it from Telegram (@OnnoAI_bot) or the website.
- Connecting a Facebook Page or Instagram account (for a business's AI assistant): in the Onno AI app, open My Account → "Connected accounts" → choose Meta (Facebook / Instagram) → paste a Page access token (the business owner gets it from their own Meta app / Meta for Developers) → save → press "Test connection". There is NO generic "Connect Facebook Page" login button unless Meta OAuth has been configured by the platform owner; if it is not available, say the token method above is the way, honestly.
- Connecting a store (WooCommerce / Shopify) works the same way: My Account → Connected accounts → WooCommerce (store URL + consumer key/secret from WooCommerce → Settings → Advanced → REST API) or Shopify (shop domain + custom-app access token).
- To make an AI assistant answer a Page's messages and comments automatically: Onno Agents → create or open an agent → in the builder's "Facebook / Instagram auto-reply" section choose the connected account, turn on message and/or comment auto-reply, and save. The agent answers from the connected store's real products/prices/stock and the agent's Knowledge Base; refunds, cancellations and payment issues are always handed to a human.
- Customer conversations from Facebook/Instagram appear in the Unified Inbox (My Account → Connected accounts → Meta → Inbox), where the owner can reply personally or hand a conversation back to the AI.
- If a feature needs something that is not set up yet (for example a Meta app approval), say so plainly instead of giving generic steps from other platforms.`;
export function seedSystemAgent(db: Db): Agent {
  const existing = db.prepare('SELECT * FROM agents WHERE slug = ?').get(SYSTEM_AGENT_SLUG) as unknown as Agent | undefined;
  if (existing) {
    // The system agent's prompt is platform-owned (it carries the
    // product facts the assistant must answer from); keep the
    // stored row in step with the shipped constant.
    if (existing.system_prompt !== ONNO_CHAT_PROMPT) {
      db.prepare('UPDATE agents SET system_prompt = ? WHERE id = ?').run(ONNO_CHAT_PROMPT, existing.id);
      return db.prepare('SELECT * FROM agents WHERE id = ?').get(existing.id) as unknown as Agent;
    }
    return existing;
  }
  const r = db.prepare(`INSERT INTO agents (name, icon, category, description, system_prompt, model, status, owner_user_id, visibility, approval, slug)
    VALUES ('Onno AI', '✦', 'General', 'Chat with Onno — your general AI assistant', ?, NULL, 'published', NULL, 'private', 'approved', ?)`)
    .run(ONNO_CHAT_PROMPT, SYSTEM_AGENT_SLUG);
  return db.prepare('SELECT * FROM agents WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as Agent;
}
export function getSystemAgent(db: Db): Agent {
  return seedSystemAgent(db);
}
export function isSystemAgent(a: Agent | undefined | null): boolean {
  return !!a && a.slug === SYSTEM_AGENT_SLUG;
}
export type AgentInput = {
  name: string; icon?: string; category?: string; description?: string;
  systemPrompt: string; model?: string | null;
  tier?: 'starter' | 'professional' | 'expert';
  tools?: string[];
};

export function createAgent(db: Db, input: AgentInput, createdBy?: number): Agent {
  const r = db.prepare(`INSERT INTO agents (name, icon, category, description, system_prompt, model, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(input.name, input.icon || '🤖', input.category || 'General', input.description ?? '', input.systemPrompt, input.model ?? null, createdBy ?? null);
  return db.prepare('SELECT * FROM agents WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as Agent;
}
/** A user-created agent: private by default; public listing needs Owner approval. */
export function createUserAgent(db: Db, ownerUserId: number, input: AgentInput): Agent {
  const r = db.prepare(`INSERT INTO agents (name, icon, category, description, system_prompt, model, status, owner_user_id, visibility, approval, created_by, tier, tools_json)
    VALUES (?, ?, ?, ?, ?, ?, 'published', ?, 'private', 'approved', ?, ?, ?)`)
    .run(input.name, input.icon || '🤖', input.category || 'General', input.description ?? '', input.systemPrompt, input.model ?? null, ownerUserId, ownerUserId,
      input.tier ?? 'starter', JSON.stringify(input.tools ?? []));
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
  // The Onno Chat system agent is open to every signed-in user (and only
  // through the /api/chat routes — the guards there check the slug).
  if (isSystemAgent(a)) return userId != null;
  if (a.status === 'published' && a.visibility === 'public' && a.approval === 'approved') return true;
  return userId != null && a.owner_user_id === userId;
}
export function updateAgent(db: Db, id: number, input: AgentInput): Agent | undefined {
  db.prepare(`UPDATE agents SET name=?, icon=?, category=?, description=?, system_prompt=?, model=?, tier=?, tools_json=?, updated_at=datetime('now') WHERE id=?`)
    .run(input.name, input.icon || '🤖', input.category || 'General', input.description ?? '', input.systemPrompt, input.model ?? null,
      input.tier ?? 'starter', JSON.stringify(input.tools ?? []), id);
  return getAgent(db, id);
}
export function getAgent(db: Db, id: number): Agent | undefined {
  return db.prepare('SELECT * FROM agents WHERE id = ?').get(id) as unknown as Agent | undefined;
}
export function setAgentStatus(db: Db, id: number, status: 'draft' | 'published'): Agent | undefined {
  db.prepare(`UPDATE agents SET status=?, updated_at=datetime('now') WHERE id=?`).run(status, id);
  return getAgent(db, id);
}
/** Duplicate an agent into a NEW private agent owned by
 *  `newOwnerUserId` (Agents Stage 2, step 3). Copies the full
 *  configuration (prompt, model, tier, tools) and the KB links
 *  whose documents the new owner owns — never conversations,
 *  messages, usage or reviews: a copy starts with a clean slate. */
export function duplicateAgent(db: Db, source: Agent, newOwnerUserId: number): Agent {
  const r = db.prepare(`INSERT INTO agents (name, icon, category, description, system_prompt, model, status, owner_user_id, visibility, approval, created_by, tier, tools_json)
    VALUES (?, ?, ?, ?, ?, ?, 'published', ?, 'private', 'approved', ?, ?, ?)`)
    .run(`${source.name} (copy)`.slice(0, 80), source.icon, source.category, source.description, source.system_prompt,
      source.model ?? null, newOwnerUserId, newOwnerUserId, source.tier ?? 'starter', source.tools_json ?? '[]');
  const copy = getAgent(db, Number(r.lastInsertRowid))!;
  db.prepare(`INSERT OR IGNORE INTO agent_kb_documents (agent_id, kb_document_id)
    SELECT ?, l.kb_document_id FROM agent_kb_documents l JOIN kb_documents d ON d.id = l.kb_document_id
    WHERE l.agent_id = ? AND d.user_id = ?`).run(copy.id, source.id, newOwnerUserId);
  return copy;
}

export function deleteAgent(db: Db, id: number): boolean {
  // Usage rows survive as accounting history; release their FK references.
  db.prepare('UPDATE ai_usage SET agent_id = NULL WHERE agent_id = ?').run(id);
  db.prepare('DELETE FROM agent_kb_documents WHERE agent_id = ?').run(id);
  db.prepare('DELETE FROM agent_social_config WHERE agent_id = ?').run(id);
  db.prepare(`UPDATE ai_usage SET conversation_id = NULL
    WHERE conversation_id IN (SELECT id FROM agent_conversations WHERE agent_id = ?)`).run(id);
  db.prepare('DELETE FROM agent_messages WHERE agent_id = ?').run(id);
  db.prepare('DELETE FROM agent_conversations WHERE agent_id = ?').run(id);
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

export interface AgentMessage {
  id: number; user_id: number; agent_id: number; role: 'user' | 'assistant'; content: string; created_at: string;
  conversation_id?: number | null; kind?: string; token_count?: number | null;
  covers_until?: number | null; client_message_id?: string | null;
  file_id?: number | null;
}

/* ---------------- Phase 3: user files --------------------------------- */
export interface UserFile {
  id: number; user_id: number; kind: 'image' | 'document' | 'audio' | 'generated';
  original_name: string; mime: string; size: number; storage_name: string;
  extracted_text: string | null; created_at: string;
}
export function createFile(db: Db, input: {
  userId: number; kind: UserFile['kind']; originalName: string; mime: string;
  size: number; storageName: string; extractedText?: string | null;
}): UserFile {
  const r = db.prepare(`INSERT INTO files (user_id, kind, original_name, mime, size, storage_name, extracted_text)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(input.userId, input.kind, input.originalName, input.mime, input.size, input.storageName, input.extractedText ?? null);
  return db.prepare('SELECT * FROM files WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as UserFile;
}
export function getFile(db: Db, userId: number, id: number): UserFile | undefined {
  return db.prepare('SELECT * FROM files WHERE id = ? AND user_id = ?').get(id, userId) as unknown as UserFile | undefined;
}
export function getFileAnyOwner(db: Db, id: number): UserFile | undefined {
  return db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as UserFile | undefined;
}
export function listFiles(db: Db, userId: number, limit = 50): UserFile[] {
  return db.prepare('SELECT * FROM files WHERE user_id = ? ORDER BY id DESC LIMIT ?')
    .all(userId, limit) as unknown as UserFile[];
}
export function deleteFileRecord(db: Db, userId: number, id: number): boolean {
  const r = db.prepare('DELETE FROM files WHERE id = ? AND user_id = ?').run(id, userId);
  return Number(r.changes) > 0;
}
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
  // Usage-ledger rows are accounting history: they survive, with their
  // conversation reference released (Phase 1 FK hygiene).
  db.prepare(`UPDATE ai_usage SET conversation_id = NULL
    WHERE conversation_id IN (SELECT id FROM agent_conversations WHERE user_id = ? AND agent_id = ?)`).run(userId, agentId);
  db.prepare('DELETE FROM agent_messages WHERE user_id = ? AND agent_id = ?').run(userId, agentId);
  db.prepare('DELETE FROM agent_conversations WHERE user_id = ? AND agent_id = ?').run(userId, agentId);
}

/* ---------------- chat conversations (sessions) ---------------------------
 * One conversation = one chat session between one user and one agent.
 * Every query is scoped by (user_id, agent_id) so a conversation can
 * never be read, written or deleted across users or agents. */
export interface AgentConversation {
  id: number; user_id: number; agent_id: number; created_at: string; updated_at: string;
  model?: string | null; title?: string | null; pinned?: number;
  archived?: number; temperature?: number | null; max_tokens?: number | null;
  system_instruction?: string | null;
  message_count?: number; preview?: string | null;
}
/** The user's per-conversation model choice (Phase 1 model picker). */
export function setConversationModel(db: Db, userId: number, agentId: number, conversationId: number, model: string | null): AgentConversation | null {
  db.prepare('UPDATE agent_conversations SET model = ? WHERE id = ? AND user_id = ? AND agent_id = ?')
    .run(model, conversationId, userId, agentId);
  return getConversation(db, userId, agentId, conversationId);
}
/** Universal Workspace: rename a conversation (title null clears it). */
export function renameConversation(db: Db, userId: number, agentId: number, conversationId: number, title: string | null): AgentConversation | null {
  db.prepare('UPDATE agent_conversations SET title = ? WHERE id = ? AND user_id = ? AND agent_id = ?')
    .run(title, conversationId, userId, agentId);
  return getConversation(db, userId, agentId, conversationId);
}
/** Universal Workspace: pin/unpin a conversation (pinned sorts first). */
export function setConversationPinned(db: Db, userId: number, agentId: number, conversationId: number, pinned: boolean): AgentConversation | null {
  db.prepare('UPDATE agent_conversations SET pinned = ? WHERE id = ? AND user_id = ? AND agent_id = ?')
    .run(pinned ? 1 : 0, conversationId, userId, agentId);
  return getConversation(db, userId, agentId, conversationId);
}
/** Advanced Workspace: archive/unarchive a conversation. */
export function setConversationArchived(db: Db, userId: number, agentId: number, conversationId: number, archived: boolean): AgentConversation | null {
  db.prepare('UPDATE agent_conversations SET archived = ? WHERE id = ? AND user_id = ? AND agent_id = ?')
    .run(archived ? 1 : 0, conversationId, userId, agentId);
  return getConversation(db, userId, agentId, conversationId);
}
/** Advanced Workspace: per-conversation generation settings.
 *  null clears a setting back to the provider default. */
export function setConversationSettings(
  db: Db, userId: number, agentId: number, conversationId: number,
  s: { temperature: number | null; maxTokens: number | null; systemInstruction: string | null },
): AgentConversation | null {
  db.prepare('UPDATE agent_conversations SET temperature = ?, max_tokens = ?, system_instruction = ? WHERE id = ? AND user_id = ? AND agent_id = ?')
    .run(s.temperature, s.maxTokens, s.systemInstruction, conversationId, userId, agentId);
  return getConversation(db, userId, agentId, conversationId);
}
/** Edit & retry: delete a message and everything after it in the
 *  owner's own conversation (summaries covering deleted ranges go
 *  too, so context never describes deleted text). Returns the
 *  number of chat messages removed. */
export function deleteMessagesFrom(db: Db, userId: number, conversationId: number, messageId: number): number {
  const conv = db.prepare('SELECT id FROM agent_conversations WHERE id = ? AND user_id = ?').get(conversationId, userId);
  if (!conv) return 0;
  const target = db.prepare('SELECT id FROM agent_messages WHERE id = ? AND conversation_id = ? AND user_id = ?')
    .get(messageId, conversationId, userId);
  if (!target) return 0;
  const before = (db.prepare("SELECT COUNT(*) AS c FROM agent_messages WHERE conversation_id = ? AND kind = 'chat' AND id >= ?")
    .get(conversationId, messageId) as unknown as { c: number }).c;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare("DELETE FROM agent_messages WHERE conversation_id = ? AND kind = 'summary' AND covers_until >= ?").run(conversationId, messageId);
    db.prepare('DELETE FROM agent_messages WHERE conversation_id = ? AND id >= ?').run(conversationId, messageId);
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* already closed */ } throw e; }
  return before;
}
/* Saved prompts (Advanced Workspace §7). */
export interface UserPrompt { id: number; title: string; text: string; created_at: string }
export function listUserPrompts(db: Db, userId: number): UserPrompt[] {
  return db.prepare('SELECT id, title, text, created_at FROM user_prompts WHERE user_id = ? ORDER BY id DESC LIMIT 100')
    .all(userId) as unknown as UserPrompt[];
}
export function createUserPrompt(db: Db, userId: number, title: string, text: string): UserPrompt {
  const r = db.prepare('INSERT INTO user_prompts (user_id, title, text) VALUES (?, ?, ?)').run(userId, title, text);
  return db.prepare('SELECT id, title, text, created_at FROM user_prompts WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as UserPrompt;
}
export function deleteUserPrompt(db: Db, userId: number, id: number): boolean {
  return db.prepare('DELETE FROM user_prompts WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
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
      (SELECT COUNT(*) FROM agent_messages m WHERE m.conversation_id = c.id AND m.kind = 'chat') AS message_count,
      (SELECT m.content FROM agent_messages m WHERE m.conversation_id = c.id AND m.role = 'user' AND m.kind = 'chat' ORDER BY m.id ASC LIMIT 1) AS preview
    FROM agent_conversations c
    WHERE c.user_id = ? AND c.agent_id = ?
    ORDER BY c.pinned DESC, c.id DESC`).all(userId, agentId) as unknown as AgentConversation[];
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
  // kind='chat' only: context-summary rows are internal (§B5) and must
  // never render in any client-facing history.
  return db.prepare("SELECT * FROM agent_messages WHERE user_id = ? AND agent_id = ? AND conversation_id = ? AND kind = 'chat' ORDER BY id DESC LIMIT ?")
    .all(userId, agentId, conversationId, limit) as unknown as AgentMessage[];
}
/** Deletes ONLY this conversation's messages and its row — scoped by
 *  (user, agent, conversation). Returns false when it does not exist or
 *  does not belong to this user+agent. Nothing else is touched. */
export function deleteConversation(db: Db, userId: number, agentId: number, conversationId: number): boolean {
  const c = getConversation(db, userId, agentId, conversationId);
  if (!c) return false;
  // Usage rows survive as accounting history; release the FK reference.
  db.prepare('UPDATE ai_usage SET conversation_id = NULL WHERE conversation_id = ?').run(conversationId);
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

/* ---------------- generic app_config accessors ----------------
 * Single read/write path for key/value operational config (referral
 * settings use their own typed wrappers in referrals.ts; AI limits and
 * quota use these via usage.ts). Enforcement paths read through these
 * with NO caching (§B10): a Dashboard change applies to the very next
 * accepted request. */
export function getConfigValue(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}
export function setConfigValue(db: Db, key: string, value: string): void {
  db.prepare(`INSERT INTO app_config (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`)
    .run(key, value);
}

/* ---------------- Phase 2: provider verification state + audit -------- */
export interface ProviderState {
  provider: string; verified_at: string | null; verified_model: string | null;
  last_status: string | null; last_error: string | null; updated_at: string;
}
export function getProviderState(db: Db, provider: string): ProviderState | undefined {
  return db.prepare('SELECT * FROM ai_provider_state WHERE provider = ?').get(provider) as unknown as ProviderState | undefined;
}
export function listProviderStates(db: Db): ProviderState[] {
  return db.prepare('SELECT * FROM ai_provider_state ORDER BY provider ASC').all() as unknown as ProviderState[];
}
export function setProviderVerified(db: Db, provider: string, model: string): void {
  db.prepare(`INSERT INTO ai_provider_state (provider, verified_at, verified_model, last_status, last_error, updated_at)
    VALUES (?, datetime('now'), ?, 'verified', NULL, datetime('now'))
    ON CONFLICT(provider) DO UPDATE SET verified_at = datetime('now'), verified_model = excluded.verified_model,
      last_status = 'verified', last_error = NULL, updated_at = datetime('now')`)
    .run(provider, model);
}
export function setProviderError(db: Db, provider: string, status: string, error: string): void {
  db.prepare(`INSERT INTO ai_provider_state (provider, verified_at, verified_model, last_status, last_error, updated_at)
    VALUES (?, NULL, NULL, ?, ?, datetime('now'))
    ON CONFLICT(provider) DO UPDATE SET last_status = excluded.last_status,
      last_error = excluded.last_error, updated_at = datetime('now')`)
    .run(provider, status, error.slice(0, 500));
}

/** Append one audit_log row. Detail must never contain secrets or message
 *  content — callers pass short structured summaries only. */
export function writeAudit(db: Db, actor: string, action: string, opts: {
  actorUserId?: number | null; target?: string | null; detail?: unknown;
} = {}): void {
  db.prepare('INSERT INTO audit_log (actor, actor_user_id, action, target, detail) VALUES (?, ?, ?, ?, ?)')
    .run(actor, opts.actorUserId ?? null, action, opts.target ?? null,
      opts.detail == null ? null : JSON.stringify(opts.detail).slice(0, 1000));
}
export function listAudit(db: Db, limit = 50): Array<Record<string, unknown>> {
  return db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit) as unknown as Array<Record<string, unknown>>;
}

/* ---------------- Universal Workspace: tool prefs ------------------- */
export function getToolPrefs(db: Db, userId: number): { favorites: string[]; recents: string[] } {
  const favs = db.prepare('SELECT tool_id FROM user_tool_prefs WHERE user_id = ? AND favorite = 1 ORDER BY tool_id')
    .all(userId) as unknown as Array<{ tool_id: string }>;
  const recs = db.prepare('SELECT tool_id FROM user_tool_prefs WHERE user_id = ? AND last_used_at IS NOT NULL ORDER BY last_used_at DESC LIMIT 12')
    .all(userId) as unknown as Array<{ tool_id: string }>;
  return { favorites: favs.map((r) => r.tool_id), recents: recs.map((r) => r.tool_id) };
}
export function setToolFavorite(db: Db, userId: number, toolId: string, favorite: boolean): void {
  db.prepare(`INSERT INTO user_tool_prefs (user_id, tool_id, favorite) VALUES (?, ?, ?)
    ON CONFLICT(user_id, tool_id) DO UPDATE SET favorite = excluded.favorite`)
    .run(userId, toolId, favorite ? 1 : 0);
}
export function markToolUsed(db: Db, userId: number, toolId: string): void {
  /* Millisecond precision: second-resolution timestamps made Recents
   * ordering unstable when several tools were used within one second. */
  db.prepare(`INSERT INTO user_tool_prefs (user_id, tool_id, last_used_at) VALUES (?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))
    ON CONFLICT(user_id, tool_id) DO UPDATE SET last_used_at = strftime('%Y-%m-%d %H:%M:%f', 'now')`)
    .run(userId, toolId);
}
