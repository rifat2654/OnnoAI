/**
 * Phase 2 — Credits architecture (GRANT-ONLY; payments OFF).
 *
 * Balances live in user_credits; every movement is a credits_ledger row
 * written in the SAME transaction as the balance update, so the ledger
 * always reconciles with balances. Grants are Owner actions only. There
 * is deliberately NO purchase path and NO deduction path in this phase:
 * payments are OFF, and usage deductions arrive with entitlements in a
 * later phase, keyed idempotently on ai_usage.request_id (the partial
 * unique index on (user_id, reason, reference) already enforces that a
 * reference can never be applied twice).
 */
import type { Db } from './db.js';

export function getCreditBalance(db: Db, userId: number): number {
  const row = db.prepare('SELECT balance FROM user_credits WHERE user_id = ?').get(userId) as { balance: number } | undefined;
  return row?.balance ?? 0;
}

export interface GrantResult { balance: number; applied: boolean; ledgerId: number | null }

/** Grant credits (positive) or adjust (negative, never below zero).
 *  Idempotent per (userId, reason, reference): replaying the same grant
 *  returns the current balance with applied=false. */
export function grantCredits(db: Db, input: {
  userId: number; amount: number; reason: string; reference?: string | null; note?: string | null;
}): GrantResult {
  if (!Number.isInteger(input.amount) || input.amount === 0) {
    throw new Error('amount must be a non-zero integer');
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    if (input.reference) {
      const dup = db.prepare('SELECT id FROM credits_ledger WHERE user_id = ? AND reason = ? AND reference = ?')
        .get(input.userId, input.reason, input.reference) as { id: number } | undefined;
      if (dup) {
        const bal = getCreditBalance(db, input.userId);
        db.exec('COMMIT');
        return { balance: bal, applied: false, ledgerId: dup.id };
      }
    }
    const current = getCreditBalance(db, input.userId);
    const next = current + input.amount;
    if (next < 0) throw new Error('balance cannot go below zero');
    db.prepare(`INSERT INTO user_credits (user_id, balance, updated_at) VALUES (?, ?, datetime('now'))
      ON CONFLICT(user_id) DO UPDATE SET balance = excluded.balance, updated_at = datetime('now')`)
      .run(input.userId, next);
    const led = db.prepare(`INSERT INTO credits_ledger (user_id, delta, balance_after, reason, reference, note)
      VALUES (?, ?, ?, ?, ?, ?)`)
      .run(input.userId, input.amount, next, input.reason, input.reference ?? null, input.note ?? null);
    db.exec('COMMIT');
    return { balance: next, applied: true, ledgerId: Number(led.lastInsertRowid) };
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* no transaction open */ }
    throw e;
  }
}

export function listCreditLedger(db: Db, userId: number, limit = 50): Array<Record<string, unknown>> {
  return db.prepare('SELECT * FROM credits_ledger WHERE user_id = ? ORDER BY id DESC LIMIT ?')
    .all(userId, limit) as unknown as Array<Record<string, unknown>>;
}

export function getCreditsTotals(db: Db): { holders: number; totalBalance: number; totalGranted: number } {
  const row = db.prepare(`SELECT
      (SELECT COUNT(*) FROM user_credits WHERE balance > 0) AS holders,
      (SELECT COALESCE(SUM(balance), 0) FROM user_credits) AS total_balance,
      (SELECT COALESCE(SUM(delta), 0) FROM credits_ledger WHERE delta > 0) AS total_granted`)
    .get() as unknown as { holders: number; total_balance: number; total_granted: number };
  return { holders: row.holders, totalBalance: row.total_balance, totalGranted: row.total_granted };
}

/* ================= Phase 8: entitlements + usage deductions =================
 * Plans are DATA (definitions), not a payment system: there is still
 * NO way to buy anything. Premium status derives from entitlements —
 * referral premium_grants (Phase: referral system) plus explicit
 * user_entitlements rows (Owner grants). Usage deductions exist as a
 * mechanism keyed idempotently on ai_usage.request_id, but the price
 * (app_config credits.price_per_1k_tokens) defaults to 0 = charging
 * INERT until the Owner deliberately sets a price; a deduction never
 * blocks a chat and never takes a balance below zero. */

export interface PlanDef { id: string; name: string; priceTaka: number | null; features: string[] }
export const PLAN_CATALOG: PlanDef[] = [
  { id: 'free', name: 'Free', priceTaka: 0, features: ['General AI chat (daily quota applies)', 'Public agents', 'Knowledge Base & Memory', 'Workflows & reminders'] },
  { id: 'premium', name: 'Premium', priceTaka: null, features: ['Everything in Free', 'Higher limits when plans launch', 'Priority models when plans launch'] },
];

export function grantEntitlement(db: Db, userId: number, entitlement: string, days: number | null, source = 'owner_grant'): void {
  const expires = days ? new Date(Date.now() + days * 86_400_000).toISOString() : null;
  db.prepare('INSERT INTO user_entitlements (user_id, entitlement, source, expires_at) VALUES (?, ?, ?, ?)')
    .run(userId, entitlement, source, expires);
}

/** True when the user holds a live 'premium' entitlement from either
 *  source (referral grants or explicit entitlements). */
export function hasPremium(db: Db, userId: number): boolean {
  const now = new Date().toISOString();
  const grant = db.prepare("SELECT id FROM premium_grants WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?) LIMIT 1").get(userId, now);
  if (grant) return true;
  const ent = db.prepare("SELECT id FROM user_entitlements WHERE user_id = ? AND entitlement = 'premium' AND (expires_at IS NULL OR expires_at > ?) LIMIT 1").get(userId, now);
  return !!ent;
}

export function creditsPricePer1k(db: Db): number {
  const row = db.prepare("SELECT value FROM app_config WHERE key = 'credits.price_per_1k_tokens'").get() as { value: string } | undefined;
  const n = row ? Number(row.value) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Deduct credits for one finalized usage row. Idempotent per
 *  request_id (the ledger reference), inert while the price is 0,
 *  capped at the current balance, and never throws into the chat
 *  path. Returns the credits actually deducted. */
export function deductCreditsForUsage(db: Db, input: {
  userId: number; requestId: string; promptTokens: number | null; completionTokens: number | null;
}): number {
  try {
    const price = creditsPricePer1k(db);
    if (price <= 0) return 0;
    const tokens = (input.promptTokens ?? 0) + (input.completionTokens ?? 0);
    if (tokens <= 0) return 0;
    const cost = Math.max(1, Math.ceil((tokens / 1000) * price));
    const balance = getCreditBalance(db, input.userId);
    if (balance <= 0) return 0;
    const amount = Math.min(cost, balance);
    // Written inline (no nested transaction): finalize() calls this
    // from inside its own transaction, recordDirect() outside one —
    // the ledger's partial unique index makes the request_id
    // idempotency hold in both cases.
    const dup = db.prepare("SELECT id FROM credits_ledger WHERE user_id = ? AND reason = 'usage_charge' AND reference = ?")
      .get(input.userId, input.requestId) as { id: number } | undefined;
    if (dup) return 0;
    const next = balance - amount;
    db.prepare(`INSERT INTO user_credits (user_id, balance, updated_at) VALUES (?, ?, datetime('now'))
      ON CONFLICT(user_id) DO UPDATE SET balance = excluded.balance, updated_at = datetime('now')`)
      .run(input.userId, next);
    db.prepare('INSERT INTO credits_ledger (user_id, delta, balance_after, reason, reference, note) VALUES (?, ?, ?, ?, ?, ?)')
      .run(input.userId, -amount, next, 'usage_charge', input.requestId, `${tokens} tokens`);
    return amount;
  } catch {
    return 0; // accounting must never break a completed chat
  }
}
