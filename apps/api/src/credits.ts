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
