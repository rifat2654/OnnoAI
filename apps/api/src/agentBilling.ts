/**
 * Onno Agents — 30-day Free Trial & Subscription Billing
 * (owner authorization 2026-12-02; LIVE PAYMENTS STAY OFF).
 *
 * Design notes (spec §6 — reuse, do not duplicate):
 * - The existing `subscriptions` table is consumed as THE hosting
 *   subscription by billing.effectivePlan() and by the External
 *   Gateway quotas, so agent subscriptions live in their own table
 *   with the same shape/status vocabulary. Wallet, invoices, coupons
 *   and audit_log remain shared; nothing here creates a payment.
 * - Prices are NEVER invented: agent_plans prices start NULL and only
 *   the Owner sets them. While payments are OFF, a subscription can be
 *   activated ONLY by an authorized owner action (source 'owner_grant')
 *   — never by a fake payment success.
 * - The trial starts on first Onno Agents ACTIVATION (first agent
 *   creation, first agent chat, first team run, or an explicit
 *   activation call) — never at account creation. One trial per
 *   account, ever: the agent_trials row is the record and is never
 *   deleted or reset.
 * - All timestamps are UTC ISO strings; day math is UTC.
 * - Owner accounts (OWNER_TELEGRAM_IDS) are not customers: they
 *   bypass customer entitlements (state 'owner', unlimited).
 */
import type { Db } from './db.js';
import { writeAudit, getConfigValue, setConfigValue } from './db.js';
import { config } from './config.js';

export const TRIAL_DAYS = 30;
export const AGENT_PLAN_IDS = ['trial', 'starter', 'pro', 'business'] as const;
export type AgentPlanId = (typeof AGENT_PLAN_IDS)[number];

export interface AgentQuotas {
  agents: number;
  executions_monthly: number;
  kb_docs: number;
  automations: number;
  stores: number;
  team_members: number;
}

export interface AgentPlan {
  id: string;
  name: string;
  priceMonthlyPaisa: number | null;
  priceYearlyPaisa: number | null;
  quotas: AgentQuotas;
  features: string[];
  active: boolean;
}

interface PlanRow {
  id: string; name: string; price_monthly_paisa: number | null;
  price_yearly_paisa: number | null; quotas_json: string;
  features_json: string; active: number;
}

const DEFAULT_PLANS: Array<Omit<AgentPlan, 'active'>> = [
  {
    id: 'trial', name: 'Free Trial',
    priceMonthlyPaisa: null, priceYearlyPaisa: null,
    quotas: { agents: 5, executions_monthly: 300, kb_docs: 10, automations: 3, stores: 0, team_members: 2 },
    features: ['templates.all', 'tools.basic'],
  },
  {
    id: 'starter', name: 'Starter',
    priceMonthlyPaisa: null, priceYearlyPaisa: null,
    quotas: { agents: 5, executions_monthly: 500, kb_docs: 25, automations: 5, stores: 1, team_members: 2 },
    features: ['templates.all', 'tools.basic'],
  },
  {
    id: 'pro', name: 'Pro',
    priceMonthlyPaisa: null, priceYearlyPaisa: null,
    quotas: { agents: 20, executions_monthly: 3000, kb_docs: 200, automations: 25, stores: 3, team_members: 5 },
    features: ['templates.all', 'tools.all', 'tiers.professional'],
  },
  {
    id: 'business', name: 'Business',
    priceMonthlyPaisa: null, priceYearlyPaisa: null,
    quotas: { agents: 50, executions_monthly: 15000, kb_docs: 1000, automations: 100, stores: 10, team_members: 20 },
    features: ['templates.all', 'tools.all', 'tiers.professional', 'tiers.expert'],
  },
];

/** Seed the four plans (prices NULL — the owner sets them). Idempotent. */
export function ensureAgentPlans(db: Db): void {
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO agent_plans (id, name, price_monthly_paisa, price_yearly_paisa, quotas_json, features_json)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const p of DEFAULT_PLANS) {
    stmt.run(p.id, p.name, p.priceMonthlyPaisa, p.priceYearlyPaisa, JSON.stringify(p.quotas), JSON.stringify(p.features));
  }
  // Owner decision (Rifat, 2026-12-03): trial team size = 2 (a
  // team needs at least 2 agents; the seeded 1 made trial teams
  // impossible). One-time, marker-guarded migration: bump ONLY a
  // trial plan still carrying the old seed value, and never fight
  // a later owner edit in the Dashboard.
  try {
    if (!getConfigValue(db, 'trial_team_quota_v2')) {
      const trial = getAgentPlan(db, 'trial');
      if (trial && trial.quotas.team_members === 1) {
        updateAgentPlan(db, 'trial', { quotas: { team_members: 2 } });
      }
      setConfigValue(db, 'trial_team_quota_v2', '1');
    }
  } catch { /* migration is best-effort; the seed default above covers new DBs */ }
}

function rowToPlan(r: PlanRow): AgentPlan {
  let quotas: AgentQuotas = { agents: 0, executions_monthly: 0, kb_docs: 0, automations: 0, stores: 0, team_members: 0 };
  try { quotas = { ...quotas, ...(JSON.parse(r.quotas_json) as Partial<AgentQuotas>) }; } catch { /* keep zeros */ }
  let features: string[] = [];
  try { features = JSON.parse(r.features_json) as string[]; } catch { /* empty */ }
  return {
    id: r.id, name: r.name,
    priceMonthlyPaisa: r.price_monthly_paisa, priceYearlyPaisa: r.price_yearly_paisa,
    quotas, features, active: r.active === 1,
  };
}

export function getAgentPlan(db: Db, id: string): AgentPlan | null {
  const r = db.prepare('SELECT * FROM agent_plans WHERE id = ?').get(id) as unknown as PlanRow | undefined;
  return r ? rowToPlan(r) : null;
}

export function listAgentPlans(db: Db): AgentPlan[] {
  ensureAgentPlans(db);
  const rows = db.prepare('SELECT * FROM agent_plans ORDER BY rowid').all() as unknown as PlanRow[];
  return rows.map(rowToPlan);
}

/** Owner-only plan configuration: limits, features, prices. Prices are
 *  only ever set here, by the owner — never invented by the system. */
export function updateAgentPlan(db: Db, id: string, patch: {
  name?: string; priceMonthlyPaisa?: number | null; priceYearlyPaisa?: number | null;
  quotas?: Partial<AgentQuotas>; features?: string[]; active?: boolean;
}): AgentPlan | null {
  const cur = getAgentPlan(db, id);
  if (!cur) return null;
  const quotas = { ...cur.quotas, ...(patch.quotas ?? {}) };
  for (const k of Object.keys(quotas) as Array<keyof AgentQuotas>) {
    const v = quotas[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new Error(`Invalid quota: ${k}`);
    quotas[k] = Math.floor(v);
  }
  const price = (v: number | null | undefined, cur2: number | null) => {
    if (v === undefined) return cur2;
    if (v === null) return null;
    if (!Number.isInteger(v) || v < 0) throw new Error('Prices must be non-negative integer paisa or null.');
    return v;
  };
  db.prepare(
    `UPDATE agent_plans SET name = ?, price_monthly_paisa = ?, price_yearly_paisa = ?,
     quotas_json = ?, features_json = ?, active = ?, updated_at = datetime('now') WHERE id = ?`,
  ).run(
    patch.name?.trim() || cur.name,
    price(patch.priceMonthlyPaisa, cur.priceMonthlyPaisa),
    price(patch.priceYearlyPaisa, cur.priceYearlyPaisa),
    JSON.stringify(quotas),
    JSON.stringify(patch.features ?? cur.features),
    patch.active === undefined ? (cur.active ? 1 : 0) : (patch.active ? 1 : 0),
    id,
  );
  writeAudit(db, 'owner', 'agent_plan_update', { target: `agent_plan:${id}`, detail: { quotas } });
  return getAgentPlan(db, id);
}

/* ---------------- trials ---------------- */

export interface AgentTrial { userId: number; startedAt: string; expiresAt: string }

function iso(d: Date): string { return d.toISOString(); }

export function getTrial(db: Db, userId: number): AgentTrial | null {
  const r = db.prepare('SELECT user_id, started_at, expires_at FROM agent_trials WHERE user_id = ?')
    .get(userId) as unknown as { user_id: number; started_at: string; expires_at: string } | undefined;
  return r ? { userId: r.user_id, startedAt: r.started_at, expiresAt: r.expires_at } : null;
}

/**
 * Start the one-time 30-day trial if the user is eligible. Returns the
 * trial row (existing or new). A user with an active paid subscription
 * does not need a trial — returns null in that case. NEVER re-grants:
 * an existing row (even long expired) is returned unchanged.
 */
export function startTrialIfEligible(db: Db, userId: number, now = new Date()): AgentTrial | null {
  const existing = getTrial(db, userId);
  if (existing) return existing;
  const sub = getAgentSubscription(db, userId);
  if (sub && subEntitled(sub, now)) return null;
  const expires = new Date(now.getTime() + TRIAL_DAYS * 24 * 3600 * 1000);
  db.prepare('INSERT INTO agent_trials (user_id, started_at, expires_at) VALUES (?, ?, ?)')
    .run(userId, iso(now), iso(expires));
  writeAudit(db, 'system', 'agent_trial_started', {
    actorUserId: userId, target: `user:${userId}`,
    detail: { startedAt: iso(now), expiresAt: iso(expires) },
  });
  return { userId, startedAt: iso(now), expiresAt: iso(expires) };
}

/** Whole days remaining, ceil — a trial with 29.2 days left shows 30
 *  on day one and 1 on the last day. Never negative. */
export function trialDaysRemaining(trial: AgentTrial, now = new Date()): number {
  const ms = new Date(trial.expiresAt).getTime() - now.getTime();
  return Math.max(0, Math.ceil(ms / (24 * 3600 * 1000)));
}

/* ---------------- subscriptions ---------------- */

export interface AgentSubscription {
  id: number; userId: number; planId: string;
  status: 'active' | 'grace' | 'expired' | 'cancelled';
  period: 'monthly' | 'yearly'; source: string;
  startedAt: string; currentPeriodEnd: string | null; graceEnd: string | null;
}

interface SubRow {
  id: number; user_id: number; plan_id: string; status: AgentSubscription['status'];
  period: 'monthly' | 'yearly'; source: string; started_at: string;
  current_period_end: string | null; grace_end: string | null;
}

function rowToSub(r: SubRow): AgentSubscription {
  return {
    id: r.id, userId: r.user_id, planId: r.plan_id, status: r.status,
    period: r.period, source: r.source, startedAt: r.started_at,
    currentPeriodEnd: r.current_period_end, graceEnd: r.grace_end,
  };
}

export function getAgentSubscription(db: Db, userId: number): AgentSubscription | null {
  const r = db.prepare('SELECT * FROM agent_subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT 1')
    .get(userId) as unknown as SubRow | undefined;
  return r ? rowToSub(r) : null;
}

function graceDays(db: Db): number {
  const v = Number(getConfigValue(db, 'agent_billing.grace_days') ?? '7');
  return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 7;
}

function addMonthsUtc(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

/** A subscription entitles the user while active, in grace, or
 *  cancelled-but-still-inside the paid period. */
export function subEntitled(sub: AgentSubscription, now = new Date()): boolean {
  if (sub.status === 'active') return true;
  if (sub.status === 'grace') return sub.graceEnd ? now.getTime() < new Date(sub.graceEnd).getTime() : true;
  if (sub.status === 'cancelled') {
    return sub.currentPeriodEnd ? now.getTime() < new Date(sub.currentPeriodEnd).getTime() : false;
  }
  return false;
}

/** Advance active → grace → expired as time passes. Audited. */
export function refreshAgentSubStatus(db: Db, userId: number, now = new Date()): AgentSubscription | null {
  const sub = getAgentSubscription(db, userId);
  if (!sub) return null;
  if (sub.status === 'active' && sub.currentPeriodEnd && now.getTime() >= new Date(sub.currentPeriodEnd).getTime()) {
    const gEnd = iso(new Date(new Date(sub.currentPeriodEnd).getTime() + graceDays(db) * 24 * 3600 * 1000));
    db.prepare("UPDATE agent_subscriptions SET status = 'grace', grace_end = ? WHERE id = ?").run(gEnd, sub.id);
    writeAudit(db, 'system', 'agent_sub_grace', { actorUserId: userId, target: `user:${userId}`, detail: { planId: sub.planId, graceEnd: gEnd } });
    return getAgentSubscription(db, userId);
  }
  const cur = getAgentSubscription(db, userId);
  if (cur && cur.status === 'grace' && cur.graceEnd && now.getTime() >= new Date(cur.graceEnd).getTime()) {
    db.prepare("UPDATE agent_subscriptions SET status = 'expired' WHERE id = ?").run(cur.id);
    writeAudit(db, 'system', 'agent_sub_expired', { actorUserId: userId, target: `user:${userId}`, detail: { planId: cur.planId } });
    return getAgentSubscription(db, userId);
  }
  if (cur && cur.status === 'cancelled' && cur.currentPeriodEnd && now.getTime() >= new Date(cur.currentPeriodEnd).getTime()) {
    db.prepare("UPDATE agent_subscriptions SET status = 'expired' WHERE id = ?").run(cur.id);
    writeAudit(db, 'system', 'agent_sub_expired', { actorUserId: userId, target: `user:${userId}`, detail: { planId: cur.planId, after: 'cancelled' } });
    return getAgentSubscription(db, userId);
  }
  return cur;
}

/**
 * Activate a subscription by AUTHORIZED OWNER ACTION (the only
 * activation path while live payments are OFF — no payment is claimed
 * or simulated). Replaces any current subscription (the old one is
 * cancelled, audited — upgrade/downgrade path). User data is never
 * touched.
 */
export function grantAgentSubscription(
  db: Db, userId: number, planId: string, period: 'monthly' | 'yearly',
  actor: string, now = new Date(), source = 'owner_grant',
): AgentSubscription {
  if (!AGENT_PLAN_IDS.includes(planId as AgentPlanId) || planId === 'trial') {
    throw new Error('Unknown agent plan.');
  }
  const plan = getAgentPlan(db, planId);
  if (!plan || !plan.active) throw new Error('Unknown agent plan.');
  const prev = getAgentSubscription(db, userId);
  if (prev && (prev.status === 'active' || prev.status === 'grace')) {
    db.prepare("UPDATE agent_subscriptions SET status = 'cancelled' WHERE id = ?").run(prev.id);
    writeAudit(db, actor, 'agent_sub_replaced', { actorUserId: userId, target: `user:${userId}`, detail: { from: prev.planId, to: planId } });
  }
  const end = addMonthsUtc(now, period === 'yearly' ? 12 : 1);
  const info = db.prepare(
    `INSERT INTO agent_subscriptions (user_id, plan_id, status, period, source, started_at, current_period_end)
     VALUES (?, ?, 'active', ?, ?, ?, ?)`,
  ).run(userId, planId, period, source, iso(now), iso(end));
  writeAudit(db, actor, 'agent_sub_activated', {
    actorUserId: userId, target: `user:${userId}`,
    detail: { planId, period, source, endsAt: iso(end) },
  });
  return getAgentSubscription(db, userId) ?? {
    id: Number(info.lastInsertRowid), userId, planId, status: 'active', period,
    source, startedAt: iso(now), currentPeriodEnd: iso(end), graceEnd: null,
  };
}

/** Cancel at period end: access continues until current_period_end,
 *  then the subscription expires. Nothing is deleted. */
export function cancelAgentSubscription(db: Db, userId: number, actor: string): AgentSubscription | null {
  const sub = refreshAgentSubStatus(db, userId);
  if (!sub || (sub.status !== 'active' && sub.status !== 'grace')) return sub;
  db.prepare("UPDATE agent_subscriptions SET status = 'cancelled' WHERE id = ?").run(sub.id);
  writeAudit(db, actor, 'agent_sub_cancelled', { actorUserId: userId, target: `user:${userId}`, detail: { planId: sub.planId, endsAt: sub.currentPeriodEnd } });
  return getAgentSubscription(db, userId);
}

/* ---------------- entitlement ---------------- */

export type AgentEntitlementState = 'owner' | 'subscribed' | 'trial' | 'trial_expired' | 'none';

export interface AgentEntitlement {
  state: AgentEntitlementState;
  plan: AgentPlan | null;
  trial: AgentTrial | null;
  trialDaysRemaining: number | null;
  subscription: AgentSubscription | null;
  /** True when the user may create agents and run executions. */
  canUse: boolean;
}

export function isOwnerUser(user: { telegram_id?: number | null } | null | undefined): boolean {
  if (!user || user.telegram_id == null) return false;
  return config.ownerTelegramIds.includes(Number(user.telegram_id));
}

export function agentEntitlement(
  db: Db, user: { id: number; telegram_id?: number | null }, now = new Date(),
): AgentEntitlement {
  if (isOwnerUser(user)) {
    return { state: 'owner', plan: getAgentPlan(db, 'business'), trial: getTrial(db, user.id), trialDaysRemaining: null, subscription: getAgentSubscription(db, user.id), canUse: true };
  }
  const sub = refreshAgentSubStatus(db, user.id, now);
  if (sub && subEntitled(sub, now)) {
    return { state: 'subscribed', plan: getAgentPlan(db, sub.planId), trial: getTrial(db, user.id), trialDaysRemaining: null, subscription: sub, canUse: true };
  }
  const trial = getTrial(db, user.id);
  if (trial) {
    const active = now.getTime() < new Date(trial.expiresAt).getTime();
    return {
      state: active ? 'trial' : 'trial_expired',
      plan: active ? getAgentPlan(db, 'trial') : null,
      trial, trialDaysRemaining: trialDaysRemaining(trial, now),
      subscription: sub, canUse: active,
    };
  }
  return { state: 'none', plan: null, trial: null, trialDaysRemaining: null, subscription: sub, canUse: false };
}

/** Knowledge-base usage under the Agents plans (Stage 2 step 4):
 *  the number of documents attached across ALL of the user's
 *  agents (agent_kb_documents links). The personal Knowledge Base
 *  itself (Phase 4, also used by Onno Chat) is NOT metered by the
 *  Agents plans — only what the user's agents hold. */
export function agentKbDocsUsed(db: Db, userId: number): number {
  const r = db.prepare(`SELECT COUNT(*) AS c FROM agent_kb_documents l
    JOIN agents a ON a.id = l.agent_id WHERE a.owner_user_id = ?`).get(userId) as unknown as { c: number };
  return r.c;
}

/* ---------------- usage metering ---------------- */

export function agentMonthKey(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function agentExecutionsUsed(db: Db, userId: number, now = new Date()): number {
  const r = db.prepare('SELECT executions FROM agent_usage WHERE user_id = ? AND month_key = ?')
    .get(userId, agentMonthKey(now)) as unknown as { executions: number } | undefined;
  return r?.executions ?? 0;
}

export type ConsumeResult =
  | { ok: true; used: number; limit: number }
  | { ok: false; reason: 'not_entitled' | 'limit'; used: number; limit: number; state: AgentEntitlementState };

/**
 * Atomically check entitlement + monthly execution limit and count
 * one execution. BEGIN IMMEDIATE makes the check-and-increment
 * indivisible, so concurrent requests cannot bypass the limit
 * (spec test 12). Owner accounts bypass metering.
 */
export function consumeAgentExecution(
  db: Db, user: { id: number; telegram_id?: number | null }, now = new Date(),
): ConsumeResult {
  const ent = agentEntitlement(db, user, now);
  if (ent.state === 'owner') return { ok: true, used: 0, limit: Number.MAX_SAFE_INTEGER };
  if (!ent.canUse || !ent.plan) {
    return { ok: false, reason: 'not_entitled', used: agentExecutionsUsed(db, user.id, now), limit: 0, state: ent.state };
  }
  const limit = ent.plan.quotas.executions_monthly;
  const key = agentMonthKey(now);
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = db.prepare('SELECT executions FROM agent_usage WHERE user_id = ? AND month_key = ?')
      .get(user.id, key) as unknown as { executions: number } | undefined;
    const used = r?.executions ?? 0;
    if (used >= limit) {
      db.exec('COMMIT');
      return { ok: false, reason: 'limit', used, limit, state: ent.state };
    }
    db.prepare(
      `INSERT INTO agent_usage (user_id, month_key, executions) VALUES (?, ?, 1)
       ON CONFLICT(user_id, month_key) DO UPDATE SET executions = executions + 1`,
    ).run(user.id, key);
    db.exec('COMMIT');
    return { ok: true, used: used + 1, limit };
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* already closed */ }
    throw e;
  }
}

/** Refund one execution (used when the AI call itself failed, so a
 *  provider error never eats the customer's quota). */
export function releaseAgentExecution(db: Db, userId: number, now = new Date()): void {
  db.prepare(
    'UPDATE agent_usage SET executions = MAX(0, executions - 1) WHERE user_id = ? AND month_key = ?',
  ).run(userId, agentMonthKey(now));
}

/** Public, consistent status payload for Mini App / Website / Bot. */
export function agentBillingStatus(db: Db, user: { id: number; telegram_id?: number | null }, now = new Date()) {
  const ent = agentEntitlement(db, user, now);
  const used = agentExecutionsUsed(db, user.id, now);
  return {
    state: ent.state,
    canUse: ent.canUse,
    plan: ent.plan ? { id: ent.plan.id, name: ent.plan.name, quotas: ent.plan.quotas, features: ent.plan.features } : null,
    trial: ent.trial ? {
      startedAt: ent.trial.startedAt, expiresAt: ent.trial.expiresAt,
      daysRemaining: ent.trialDaysRemaining,
    } : null,
    subscription: ent.subscription ? {
      planId: ent.subscription.planId, status: ent.subscription.status,
      period: ent.subscription.period, startedAt: ent.subscription.startedAt,
      currentPeriodEnd: ent.subscription.currentPeriodEnd, graceEnd: ent.subscription.graceEnd,
      source: ent.subscription.source,
    } : null,
    usage: {
      month: agentMonthKey(now), executionsUsed: used,
      executionsLimit: ent.plan?.quotas.executions_monthly ?? 0,
      kbDocsUsed: agentKbDocsUsed(db, user.id),
      kbDocsLimit: ent.plan?.quotas.kb_docs ?? 0,
    },
    orders: (() => {
      const row = db.prepare(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid, SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending FROM agent_orders WHERE user_id = ?",
      ).get(user.id) as unknown as { total: number; paid: number | null; pending: number | null };
      return { total: row.total, paid: row.paid ?? 0, pending: row.pending ?? 0 };
    })(),
    paymentsEnabled: false,
  };
}
