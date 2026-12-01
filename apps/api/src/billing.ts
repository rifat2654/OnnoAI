import type { Db } from './db.js';

/**
 * Monetization engine: hosting plans, subscriptions, wallet, usage
 * metering, invoices, coupons. All money is integer paisa. All wallet
 * mutations are single transactions with idempotency keys — a replayed
 * operation returns the original result and never double-applies.
 * Nothing here charges anyone: live payments stay OFF at the gateway
 * layer; wallet top-ups only complete through a verified gateway IPN.
 */

export interface PlanQuotas {
  projects: number; storageMb: number; bandwidthGb: number; buildMinutes: number;
  deployments: number; customDomains: number; backend: boolean;
}
export interface HostingPlan {
  id: string; name: string;
  priceMonthlyPaisa: number | null; priceYearlyPaisa: number | null;
  quotas: PlanQuotas; features: string[]; active: boolean;
}

const DEFAULT_PLANS: Array<Omit<HostingPlan, 'active'>> = [
  { id: 'free', name: 'Free', priceMonthlyPaisa: 0, priceYearlyPaisa: 0,
    quotas: { projects: 3, storageMb: 100, bandwidthGb: 5, buildMinutes: 30, deployments: 3, customDomains: 0, backend: false },
    features: ['Limited AI Builder access', 'Static hosting on an Onno AI address', 'HTTPS', 'Basic deployment history', 'ZIP export'] },
  { id: 'pro', name: 'Pro', priceMonthlyPaisa: null, priceYearlyPaisa: null,
    quotas: { projects: 15, storageMb: 1024, bandwidthGb: 50, buildMinutes: 300, deployments: 15, customDomains: 1, backend: false },
    features: ['Advanced AI Builder', 'Custom domains', 'More projects, storage and bandwidth', 'Additional build resources'] },
  { id: 'business', name: 'Business', priceMonthlyPaisa: null, priceYearlyPaisa: null,
    quotas: { projects: 50, storageMb: 10240, bandwidthGb: 250, buildMinutes: 1500, deployments: 50, customDomains: 5, backend: true },
    features: ['Full-stack hosting (when runtime infrastructure is enabled)', 'Backups', 'Monitoring', 'Background jobs and webhooks (runtime)'] },
  { id: 'enterprise', name: 'Enterprise', priceMonthlyPaisa: null, priceYearlyPaisa: null,
    quotas: { projects: 1000, storageMb: 102400, bandwidthGb: 1000, buildMinutes: 10000, deployments: 1000, customDomains: 50, backend: true },
    features: ['Custom resources and limits', 'Advanced support', 'Custom pricing and contracts'] },
];

export function seedHostingPlans(db: Db): void {
  const ins = db.prepare(`INSERT OR IGNORE INTO hosting_plans (id, name, price_monthly_paisa, price_yearly_paisa, quotas_json, features_json)
    VALUES (?, ?, ?, ?, ?, ?)`);
  for (const p of DEFAULT_PLANS) ins.run(p.id, p.name, p.priceMonthlyPaisa, p.priceYearlyPaisa, JSON.stringify(p.quotas), JSON.stringify(p.features));
}
function rowToPlan(r: any): HostingPlan {
  return { id: r.id, name: r.name, priceMonthlyPaisa: r.price_monthly_paisa, priceYearlyPaisa: r.price_yearly_paisa,
    quotas: JSON.parse(r.quotas_json || '{}'), features: JSON.parse(r.features_json || '[]'), active: !!r.active };
}
export function listHostingPlans(db: Db): HostingPlan[] {
  seedHostingPlans(db);
  return (db.prepare('SELECT * FROM hosting_plans ORDER BY rowid').all() as any[]).map(rowToPlan);
}
export function getHostingPlan(db: Db, id: string): HostingPlan | undefined {
  seedHostingPlans(db);
  const r = db.prepare('SELECT * FROM hosting_plans WHERE id = ?').get(id) as any;
  return r ? rowToPlan(r) : undefined;
}
export function updateHostingPlan(db: Db, id: string, patch: Partial<HostingPlan>): HostingPlan {
  const cur = getHostingPlan(db, id);
  if (!cur) throw new Error('plan not found');
  const next = { ...cur, ...patch };
  db.prepare(`UPDATE hosting_plans SET name = ?, price_monthly_paisa = ?, price_yearly_paisa = ?, quotas_json = ?, features_json = ?, active = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(next.name, next.priceMonthlyPaisa, next.priceYearlyPaisa, JSON.stringify(next.quotas), JSON.stringify(next.features), next.active ? 1 : 0, id);
  return getHostingPlan(db, id)!;
}

/* ---------------- subscriptions ---------------- */
export interface Subscription { id: number; userId: number; planId: string; status: string; period: string; startedAt: string; currentPeriodEnd: string | null; graceEnd: string | null; autoRenew: boolean }
export function getSubscription(db: Db, userId: number): Subscription {
  const r = db.prepare('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(userId) as any;
  if (r) return { id: r.id, userId: r.user_id, planId: r.plan_id, status: r.status, period: r.period, startedAt: r.started_at, currentPeriodEnd: r.current_period_end, graceEnd: r.grace_end, autoRenew: !!r.auto_renew };
  // Everyone starts on Free — a real row is created lazily so status is explicit.
  const ins = db.prepare(`INSERT INTO subscriptions (user_id, plan_id, status, period) VALUES (?, 'free', 'active', 'monthly')`).run(userId);
  return { id: Number(ins.lastInsertRowid), userId, planId: 'free', status: 'active', period: 'monthly', startedAt: '', currentPeriodEnd: null, graceEnd: null, autoRenew: false };
}
export function setSubscription(db: Db, userId: number, planId: string, period: 'monthly' | 'yearly', days: number): Subscription {
  const end = new Date(Date.now() + days * 86_400_000).toISOString();
  db.prepare(`INSERT INTO subscriptions (user_id, plan_id, status, period, current_period_end) VALUES (?, ?, 'active', ?, ?)`).run(userId, planId, period, end);
  return getSubscription(db, userId);
}
/** Expiry pass: active past period end -> grace (7 days) -> expired (plan
 *  falls back to Free entitlements; data is NEVER deleted). */
export function refreshSubscriptionStatus(db: Db, userId: number): Subscription {
  const sub = getSubscription(db, userId);
  if (sub.planId === 'free' || !sub.currentPeriodEnd) return sub;
  const now = Date.now();
  if (sub.status === 'active' && now > Date.parse(sub.currentPeriodEnd)) {
    const graceEnd = new Date(Date.parse(sub.currentPeriodEnd) + 7 * 86_400_000).toISOString();
    db.prepare(`UPDATE subscriptions SET status = 'grace', grace_end = ? WHERE id = ?`).run(graceEnd, sub.id);
    return getSubscription(db, userId);
  }
  if (sub.status === 'grace' && sub.graceEnd && now > Date.parse(sub.graceEnd)) {
    db.prepare(`UPDATE subscriptions SET status = 'expired' WHERE id = ?`).run(sub.id);
    return getSubscription(db, userId);
  }
  return sub;
}
export function effectivePlan(db: Db, userId: number): HostingPlan {
  const sub = refreshSubscriptionStatus(db, userId);
  const planId = sub.status === 'expired' || sub.status === 'cancelled' ? 'free' : sub.planId;
  return getHostingPlan(db, planId) ?? getHostingPlan(db, 'free')!;
}

/* ---------------- wallet ---------------- */
export interface Wallet { userId: number; balancePaisa: number; overageOptIn: boolean; spendingCapPaisa: number | null; autoTopupEnabled: boolean; autoTopupThresholdPaisa: number | null; autoTopupAmountPaisa: number | null; autoTopupMonthlyCapPaisa: number | null; postpaidApproved: boolean }
export function getWallet(db: Db, userId: number): Wallet {
  db.prepare('INSERT OR IGNORE INTO wallet_accounts (user_id) VALUES (?)').run(userId);
  const r = db.prepare('SELECT * FROM wallet_accounts WHERE user_id = ?').get(userId) as any;
  return { userId, balancePaisa: r.balance_paisa, overageOptIn: !!r.overage_opt_in, spendingCapPaisa: r.spending_cap_paisa,
    autoTopupEnabled: !!r.auto_topup_enabled, autoTopupThresholdPaisa: r.auto_topup_threshold_paisa,
    autoTopupAmountPaisa: r.auto_topup_amount_paisa, autoTopupMonthlyCapPaisa: r.auto_topup_monthly_cap_paisa, postpaidApproved: !!r.postpaid_approved };
}
export function updateWalletSettings(db: Db, userId: number, patch: Partial<Wallet>): Wallet {
  const cur = getWallet(db, userId);
  const n = { ...cur, ...patch };
  db.prepare(`UPDATE wallet_accounts SET overage_opt_in = ?, spending_cap_paisa = ?, auto_topup_enabled = ?, auto_topup_threshold_paisa = ?,
    auto_topup_amount_paisa = ?, auto_topup_monthly_cap_paisa = ?, updated_at = datetime('now') WHERE user_id = ?`)
    .run(n.overageOptIn ? 1 : 0, n.spendingCapPaisa, n.autoTopupEnabled ? 1 : 0, n.autoTopupThresholdPaisa, n.autoTopupAmountPaisa, n.autoTopupMonthlyCapPaisa, userId);
  return getWallet(db, userId);
}
/** The ONLY way money moves. Atomic; idempotent on idempotencyKey. */
export function walletApply(db: Db, userId: number, kind: 'topup' | 'charge' | 'adjustment' | 'refund', amountPaisa: number, opts: { reference?: string; note?: string; idempotencyKey: string }): { applied: boolean; balancePaisa: number } {
  if (!Number.isInteger(amountPaisa) || amountPaisa === 0) throw new Error('amount must be a non-zero integer (paisa)');
  const existing = db.prepare('SELECT balance_after FROM wallet_ledger WHERE idempotency_key = ?').get(opts.idempotencyKey) as any;
  if (existing) return { applied: false, balancePaisa: existing.balance_after };
  getWallet(db, userId);
  let result = { applied: false, balancePaisa: 0 };
  db.exec('BEGIN IMMEDIATE');
  try {
    const w = db.prepare('SELECT balance_paisa FROM wallet_accounts WHERE user_id = ?').get(userId) as any;
    const next = w.balance_paisa + amountPaisa;
    if (next < 0) throw new Error('insufficient wallet balance');
    db.prepare(`INSERT INTO wallet_ledger (user_id, kind, amount_paisa, balance_after, reference, note, idempotency_key) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(userId, kind, amountPaisa, next, opts.reference ?? null, opts.note ?? null, opts.idempotencyKey);
    db.prepare(`UPDATE wallet_accounts SET balance_paisa = ?, updated_at = datetime('now') WHERE user_id = ?`).run(next, userId);
    db.exec('COMMIT');
    result = { applied: true, balancePaisa: next };
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return result;
}
export function walletHistory(db: Db, userId: number, limit = 50): any[] {
  return db.prepare('SELECT * FROM wallet_ledger WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, limit) as any[];
}

/* ---------------- usage metering ---------------- */
export interface UsageEventInput { userId: number; projectId?: number | null; resource: string; quantity: number; unit?: string; ratePaisaPerUnit?: number; idempotencyKey: string }
export function recordUsage(db: Db, ev: UsageEventInput): { recorded: boolean; amountPaisa: number } {
  const rate = ev.ratePaisaPerUnit ?? 0;
  const amount = Math.round(ev.quantity * rate);
  const plan = effectivePlan(db, ev.userId);
  const status = amount === 0 ? 'included' : 'billed';
  try {
    db.prepare(`INSERT INTO usage_events (user_id, project_id, resource, quantity, unit, rate_paisa_per_unit, amount_paisa, billing_status, idempotency_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(ev.userId, ev.projectId ?? null, ev.resource, ev.quantity, ev.unit ?? '', rate, amount, status, ev.idempotencyKey);
    void plan;
    return { recorded: true, amountPaisa: amount };
  } catch (e: any) {
    if (String(e?.message ?? '').includes('UNIQUE')) return { recorded: false, amountPaisa: amount };
    throw e;
  }
}
export function usageSummary(db: Db, userId: number): { totals: Record<string, number>; monthBilledPaisa: number; alerts: Array<{ resource: string; pct: number }> } {
  const rows = db.prepare(`SELECT resource, SUM(quantity) AS q, SUM(amount_paisa) AS amt FROM usage_events
    WHERE user_id = ? AND created_at >= date('now', 'start of month') GROUP BY resource`).all(userId) as any[];
  const totals: Record<string, number> = {};
  let billed = 0;
  for (const r of rows) { totals[r.resource] = r.q; billed += r.amt ?? 0; }
  const plan = effectivePlan(db, userId);
  const quotaOf: Record<string, number> = { storage_mb: plan.quotas.storageMb, bandwidth_gb: plan.quotas.bandwidthGb, build_minutes: plan.quotas.buildMinutes };
  const alerts: Array<{ resource: string; pct: number }> = [];
  for (const [resource, quota] of Object.entries(quotaOf)) {
    if (!quota) continue;
    const pct = Math.floor(((totals[resource] ?? 0) / quota) * 100);
    if (pct >= 70) alerts.push({ resource, pct: Math.min(pct, 100) });
  }
  return { totals, monthBilledPaisa: billed, alerts };
}

/* ---------------- invoices & coupons ---------------- */
export function createInvoice(db: Db, userId: number, lines: Array<{ label: string; amountPaisa: number }>, discountPaisa = 0): any {
  const subtotal = lines.reduce((a, l) => a + l.amountPaisa, 0);
  const total = Math.max(0, subtotal - discountPaisa);
  const count = (db.prepare('SELECT COUNT(*) AS c FROM invoices').get() as any).c as number;
  const number = `INV-${new Date().getFullYear()}-${String(count + 1).padStart(5, '0')}`;
  const r = db.prepare(`INSERT INTO invoices (user_id, number, subtotal_paisa, discount_paisa, total_paisa, lines_json) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(userId, number, subtotal, discountPaisa, total, JSON.stringify(lines));
  return db.prepare('SELECT * FROM invoices WHERE id = ?').get(Number(r.lastInsertRowid));
}
export function listInvoices(db: Db, userId: number): any[] {
  return db.prepare('SELECT * FROM invoices WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(userId) as any[];
}
export function validateCoupon(db: Db, code: string): { ok: boolean; percentOff?: number; amountOffPaisa?: number; reason?: string } {
  const c = db.prepare('SELECT * FROM coupons WHERE code = ?').get(code.toUpperCase()) as any;
  if (!c || !c.active) return { ok: false, reason: 'Coupon not found or inactive.' };
  if (c.expires_at && Date.now() > Date.parse(c.expires_at)) return { ok: false, reason: 'Coupon expired.' };
  if (c.max_uses != null && c.used_count >= c.max_uses) return { ok: false, reason: 'Coupon usage limit reached.' };
  return { ok: true, percentOff: c.percent_off ?? undefined, amountOffPaisa: c.amount_off_paisa ?? undefined };
}
