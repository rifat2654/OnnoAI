import { createHash, randomBytes } from 'node:crypto';
import type { Db } from './db.js';
import { walletApply, createInvoice, getHostingPlan, setSubscription } from './billing.js';
import { enroll, getCourse } from './ecosystem.js';
import { newTranId } from './payments.js';


/**
 * Manual MFS payments (bKash / Nagad / Rocket / Upay) with an Android
 * SMS Companion verification channel — a SEPARATE channel layered on
 * the existing payment_transactions / wallet / invoices / subscriptions
 * / audit infrastructure. SSLCOMMERZ is untouched.
 *
 * Trust model (stated honestly): an SMS forwarded by the owner's own
 * paired phone is evidence, not cryptographic proof. A claim is only
 * AUTO_VERIFIED when an SMS event from a paired, non-revoked device
 * matches provider + transaction ID + amount unambiguously. Everything
 * else stays PENDING_VERIFICATION / UNDER_REVIEW for manual review.
 * User submissions and screenshots NEVER credit anything by themselves.
 */
export const MFS_METHODS = ['bkash', 'nagad', 'rocket', 'upay'] as const;
export type MfsMethod = (typeof MFS_METHODS)[number];
const CLAIM_TTL_MS = 72 * 3_600_000;

/* ---------------- accounts (owner-configured, never hardcoded) ---------------- */
export function listMfsAccounts(db: Db): any[] {
  const rows = db.prepare('SELECT * FROM mfs_accounts').all() as any[];
  const byMethod = new Map(rows.map((r) => [r.method, r]));
  return MFS_METHODS.map((m) => byMethod.get(m) ?? { method: m, display_name: m, number: '', account_type: 'personal', instructions: '', active: 0 });
}
export function upsertMfsAccount(db: Db, method: string, patch: { displayName?: string; number?: string; accountType?: string; instructions?: string; active?: boolean }): any {
  if (!MFS_METHODS.includes(method as MfsMethod)) throw new Error('Unknown method.');
  const cur = listMfsAccounts(db).find((a) => a.method === method);
  const n = {
    display_name: patch.displayName ?? cur.display_name,
    number: patch.number ?? cur.number,
    account_type: patch.accountType ?? cur.account_type,
    instructions: patch.instructions ?? cur.instructions,
    active: patch.active === undefined ? cur.active : patch.active ? 1 : 0,
  };
  db.prepare(`INSERT INTO mfs_accounts (method, display_name, number, account_type, instructions, active, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(method) DO UPDATE SET display_name = excluded.display_name, number = excluded.number,
      account_type = excluded.account_type, instructions = excluded.instructions, active = excluded.active, updated_at = datetime('now')`)
    .run(method, String(n.display_name).slice(0, 60), String(n.number).slice(0, 20), String(n.account_type).slice(0, 20), String(n.instructions).slice(0, 500), n.active);
  return listMfsAccounts(db).find((a) => a.method === method);
}
export function publicMethods(db: Db): any[] {
  return listMfsAccounts(db).filter((a) => a.active && a.number)
    .map((a) => ({ method: a.method, displayName: a.display_name, number: a.number, accountType: a.account_type, instructions: a.instructions }));
}

/* ---------------- SMS parsing (fixtures are labelled samples) ---------------- */
export interface ParsedSms { method: MfsMethod; trxId: string; amountPaisa: number; senderNumber: string | null }
const amountOf = (s: string) => Math.round(parseFloat(s.replace(/,/g, '')) * 100);
const phoneOf = (s: string | undefined) => {
  if (!s) return null;
  const d = s.replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('01')) return d;
  if (d.length === 13 && d.startsWith('8801')) return '0' + d.slice(3);
  return null;
};
const PROVIDER_HINTS: Array<{ method: MfsMethod; senderIds: string[]; keywords: string[] }> = [
  { method: 'bkash', senderIds: ['bkash'], keywords: ['bkash'] },
  { method: 'nagad', senderIds: ['nagad'], keywords: ['nagad'] },
  { method: 'rocket', senderIds: ['rocket', '16216'], keywords: ['rocket', 'dbbl'] },
  { method: 'upay', senderIds: ['upay'], keywords: ['upay'] },
];
const TRX_PATTERNS: Record<MfsMethod, RegExp> = {
  bkash: /TrxID[:\s]*([A-Z0-9]{8,12})/i,
  nagad: /(?:Txn|Transaction)\s*(?:ID|Id)[:\s]*([A-Z0-9]{6,16})/i,
  rocket: /(?:TxnID|TxnId|TrxID)[:\s]*([0-9]{6,16})/i,
  upay: /(?:Trx|Transaction)\s*(?:ID|Id)[:\s]*([A-Z0-9]{6,16})/i,
};
export function parseMfsSms(senderId: string, text: string): ParsedSms | null {
  const sid = String(senderId ?? '').toLowerCase();
  const body = String(text ?? '');
  if (!/received/i.test(body)) return null; // only "money received" notifications
  let method: MfsMethod | null = null;
  for (const h of PROVIDER_HINTS) {
    if (h.senderIds.some((x) => sid.includes(x)) || h.keywords.some((k) => body.toLowerCase().includes(k))) { method = h.method; break; }
  }
  if (!method) return null;
  const trx = body.match(TRX_PATTERNS[method]);
  const amount = body.match(/(?:Tk\.?|BDT)\s*([\d,]+(?:\.\d{1,2})?)/i);
  const sender = body.match(/from\s*(\+?8801\d{9}|01\d{9})/i);
  if (!trx || !amount) return null;
  return { method, trxId: trx[1].toUpperCase(), amountPaisa: amountOf(amount[1]), senderNumber: phoneOf(sender?.[1]) };
}

/* ---------------- status log ---------------- */
function logStatus(db: Db, claimId: number | null, transactionId: number | null, from: string | null, to: string, actor: string, detail?: string): void {
  db.prepare('INSERT INTO payment_status_log (claim_id, transaction_id, from_status, to_status, actor, detail) VALUES (?, ?, ?, ?, ?, ?)')
    .run(claimId, transactionId, from, to, actor, detail ?? null);
}
export function claimStatusLog(db: Db, claimId: number): any[] {
  return db.prepare('SELECT * FROM payment_status_log WHERE claim_id = ? ORDER BY id').all(claimId) as any[];
}

/* ---------------- claims ---------------- */
export interface ClaimInput { method: string; senderNumber: string; providerTrxId: string; amountPaisa?: number; purpose: 'topup' | 'subscription' | 'course'; planId?: string; period?: 'monthly' | 'yearly'; courseId?: number; screenshotFileId?: number | null }
export function normalizeBdPhone(raw: string): string | null { return phoneOf(String(raw ?? '')); }

export function submitClaim(db: Db, userId: number, input: ClaimInput): { ok: boolean; error?: string; code?: string; claim?: any } {
  if (!MFS_METHODS.includes(input.method as MfsMethod)) return { ok: false, error: 'Unknown payment method.' };
  const account = listMfsAccounts(db).find((a) => a.method === input.method);
  if (!account?.active || !account.number) return { ok: false, error: 'This payment method is not enabled yet.' };
  const sender = normalizeBdPhone(input.senderNumber);
  if (!sender) return { ok: false, error: 'Enter your sender number in the form 01XXXXXXXXX.' };
  const trx = String(input.providerTrxId ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6,20}$/.test(trx)) return { ok: false, error: 'Enter the transaction ID from your payment SMS.' };
  let amount = Math.floor(Number(input.amountPaisa ?? 0));
  let planId: string | null = null;
  let period: 'monthly' | 'yearly' | null = null;
  let courseId: number | null = null;
  let courseTitle: string | null = null;
  let forceReview = false;
  if (input.purpose === 'subscription') {
    const plan = input.planId ? getHostingPlan(db, input.planId) : undefined;
    if (!plan || plan.id === 'free') return { ok: false, error: 'Choose a paid plan.' };
    period = input.period === 'yearly' ? 'yearly' : 'monthly';
    const price = period === 'yearly' ? plan.priceYearlyPaisa : plan.priceMonthlyPaisa;
    if (price == null) return { ok: false, error: 'The price for this plan has not been set by the Owner yet.' };
    amount = price; // server-side price — never trust the client's amount
    planId = plan.id;
  } else if (input.purpose === 'course') {
    const course = input.courseId ? getCourse(db, input.courseId) : null;
    if (!course || course.status !== 'published' || !course.price_taka || course.price_taka <= 0) {
      return { ok: false, error: 'This course is not available for payment.' };
    }
    const expected = course.price_taka * 100;
    courseId = course.id;
    courseTitle = course.title;
    if (input.amountPaisa != null && amount !== expected) {
      // Owner's rule: a self-declared amount that differs from the course
      // price is never eligible for auto-verify — the claim is anchored to
      // the server-side price and created straight in UNDER_REVIEW.
      forceReview = true;
    }
    amount = expected; // server-side price — never trust the client's amount
  } else {
    if (!Number.isFinite(amount) || amount < 1000 || amount > 10_000_000) return { ok: false, error: 'Top-up amount must be between 10 and 100,000 Taka.' };
  }
  const dup = db.prepare('SELECT id FROM mfs_claims WHERE method = ? AND provider_trx_id = ?').get(input.method, trx);
  if (dup) return { ok: false, error: 'This transaction ID has already been submitted.', code: 'DUPLICATE_TRX' };
  const label = input.purpose === 'subscription' ? `${planId} plan (${period})`
    : input.purpose === 'course' ? `Course — ${courseTitle}`
    : 'Wallet top-up via ' + input.method;
  const invoice = createInvoice(db, userId, [{ label, amountPaisa: amount }]);
  const tranId = newTranId();
  const tx = db.prepare(`INSERT INTO payment_transactions (user_id, gateway, tran_id, amount_paisa, purpose) VALUES (?, ?, ?, ?, ?)`)
    .run(userId, input.method, tranId, amount, input.purpose);
  const txId = Number(tx.lastInsertRowid);
  const expires = new Date(Date.now() + CLAIM_TTL_MS).toISOString();
  const c = db.prepare(`INSERT INTO mfs_claims (transaction_id, user_id, method, sender_number, provider_trx_id, amount_paisa, invoice_number, purpose, plan_id, plan_period, course_id, screenshot_file_id, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(txId, userId, input.method, sender, trx, amount, invoice.number, input.purpose, planId, period, courseId, input.screenshotFileId ?? null, expires);
  const claimId = Number(c.lastInsertRowid);
  logStatus(db, claimId, txId, null, 'PENDING_VERIFICATION', 'user');
  if (forceReview) {
    // Before the SMS match below: an UNDER_REVIEW claim can never be
    // auto-verified (matchClaimWithEvent only accepts PENDING_VERIFICATION).
    db.prepare(`UPDATE mfs_claims SET status = 'UNDER_REVIEW', updated_at = datetime('now') WHERE id = ?`).run(claimId);
    logStatus(db, claimId, txId, 'PENDING_VERIFICATION', 'UNDER_REVIEW', 'system',
      `Submitted amount ${Math.floor(Number(input.amountPaisa))} != course price ${amount}`);
  }
  // Out-of-order handling: the SMS may already be here.
  const ev = db.prepare('SELECT * FROM mfs_sms_events WHERE method = ? AND provider_trx_id = ? AND matched_claim_id IS NULL').get(input.method, trx) as any;
  if (ev) matchClaimWithEvent(db, claimId, ev, 'system');
  const claim = db.prepare('SELECT * FROM mfs_claims WHERE id = ?').get(claimId);
  return { ok: true, claim };
}

/** The ONLY path that turns a claim into money/entitlement. Idempotent:
 *  the status transition is the lock, and the wallet key is per-transaction. */
export function applyVerified(db: Db, claimId: number, toStatus: 'AUTO_VERIFIED' | 'MANUALLY_APPROVED', actor: string): boolean {
  const claim = db.prepare('SELECT * FROM mfs_claims WHERE id = ?').get(claimId) as any;
  if (!claim || !['PENDING_VERIFICATION', 'UNDER_REVIEW'].includes(claim.status)) return false;
  const upd = db.prepare(`UPDATE mfs_claims SET status = ?, reviewed_by = ?, reviewed_at = datetime('now'), updated_at = datetime('now')
    WHERE id = ? AND status IN ('PENDING_VERIFICATION', 'UNDER_REVIEW')`).run(toStatus, actor, claimId);
  if (Number(upd.changes) !== 1) return false;
  db.prepare(`UPDATE payment_transactions SET status = 'success', updated_at = datetime('now') WHERE id = ?`).run(claim.transaction_id);
  db.prepare(`UPDATE invoices SET status = 'paid' WHERE number = ?`).run(claim.invoice_number);
  const tx = db.prepare('SELECT tran_id FROM payment_transactions WHERE id = ?').get(claim.transaction_id) as any;
  if (claim.purpose === 'subscription' && claim.plan_id) {
    setSubscription(db, claim.user_id, claim.plan_id, claim.plan_period === 'yearly' ? 'yearly' : 'monthly', claim.plan_period === 'yearly' ? 365 : 30);
  } else if (claim.purpose === 'course' && claim.course_id) {
    // Course claims unlock the course — they never credit the wallet.
    enroll(db, claim.user_id, claim.course_id);
  } else {
    walletApply(db, claim.user_id, 'topup', claim.amount_paisa, { reference: tx.tran_id, note: `MFS ${claim.method} ${claim.provider_trx_id}`, idempotencyKey: `mfs:${tx.tran_id}` });
  }
  logStatus(db, claimId, claim.transaction_id, claim.status, toStatus, actor);
  return true;
}

function matchClaimWithEvent(db: Db, claimId: number, ev: any, actor: string): string {
  const claim = db.prepare('SELECT * FROM mfs_claims WHERE id = ?').get(claimId) as any;
  if (!claim || claim.status !== 'PENDING_VERIFICATION') return 'claim_not_pending';
  if (ev.amount_paisa !== claim.amount_paisa) {
    db.prepare(`UPDATE mfs_claims SET status = 'UNDER_REVIEW', sms_event_id = ?, updated_at = datetime('now') WHERE id = ?`).run(ev.id, claimId);
    db.prepare('UPDATE mfs_sms_events SET matched_claim_id = ?, suspicious = 1 WHERE id = ?').run(claimId, ev.id);
    logStatus(db, claimId, claim.transaction_id, claim.status, 'UNDER_REVIEW', 'system', `SMS amount ${ev.amount_paisa} != claimed ${claim.amount_paisa}`);
    return 'amount_mismatch';
  }
  db.prepare('UPDATE mfs_sms_events SET matched_claim_id = ? WHERE id = ?').run(claimId, ev.id);
  db.prepare('UPDATE mfs_claims SET sms_event_id = ? WHERE id = ?').run(ev.id, claimId);
  applyVerified(db, claimId, 'AUTO_VERIFIED', actor);
  return 'auto_verified';
}

export function rejectClaim(db: Db, claimId: number, reason: string, actor: string): boolean {
  const claim = db.prepare('SELECT * FROM mfs_claims WHERE id = ?').get(claimId) as any;
  if (!claim || !['PENDING_VERIFICATION', 'UNDER_REVIEW'].includes(claim.status)) return false;
  db.prepare(`UPDATE mfs_claims SET status = 'REJECTED', rejection_reason = ?, reviewed_by = ?, reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`)
    .run(reason.slice(0, 300), actor, claimId);
  db.prepare(`UPDATE payment_transactions SET status = 'failed', updated_at = datetime('now') WHERE id = ?`).run(claim.transaction_id);
  logStatus(db, claimId, claim.transaction_id, claim.status, 'REJECTED', actor, reason);
  return true;
}
export function refundClaim(db: Db, claimId: number, actor: string): { ok: boolean; error?: string } {
  const claim = db.prepare('SELECT * FROM mfs_claims WHERE id = ?').get(claimId) as any;
  if (!claim || !['AUTO_VERIFIED', 'MANUALLY_APPROVED'].includes(claim.status)) return { ok: false, error: 'Only a verified payment can be refunded.' };
  const tx = db.prepare('SELECT tran_id FROM payment_transactions WHERE id = ?').get(claim.transaction_id) as any;
  try {
    if (claim.purpose === 'course' && claim.course_id) {
      // Course claims never credited the wallet — refund removes the enrollment.
      db.prepare('DELETE FROM enrollments WHERE user_id = ? AND course_id = ?').run(claim.user_id, claim.course_id);
    } else if (claim.purpose !== 'subscription') {
      walletApply(db, claim.user_id, 'refund', -claim.amount_paisa, { reference: tx.tran_id, note: 'MFS refund ' + claim.provider_trx_id, idempotencyKey: `mfs-refund:${tx.tran_id}` });
    }
    db.prepare(`UPDATE mfs_claims SET status = 'REFUNDED', updated_at = datetime('now') WHERE id = ?`).run(claimId);
    db.prepare(`UPDATE payment_transactions SET status = 'refunded', updated_at = datetime('now') WHERE id = ?`).run(claim.transaction_id);
    logStatus(db, claimId, claim.transaction_id, claim.status, 'REFUNDED', actor);
    return { ok: true };
  } catch (e: any) { return { ok: false, error: String(e?.message ?? 'Refund failed.') }; }
}
export function refreshClaimExpiry(db: Db): void {
  const rows = db.prepare(`SELECT id, transaction_id FROM mfs_claims WHERE status = 'PENDING_VERIFICATION' AND expires_at IS NOT NULL AND expires_at < datetime('now')`).all() as any[];
  for (const r of rows) {
    db.prepare(`UPDATE mfs_claims SET status = 'EXPIRED', updated_at = datetime('now') WHERE id = ?`).run(r.id);
    logStatus(db, r.id, r.transaction_id, 'PENDING_VERIFICATION', 'EXPIRED', 'system', 'No matching SMS and no review within 72h');
  }
}
export function listClaims(db: Db, userId: number): any[] {
  refreshClaimExpiry(db);
  return db.prepare('SELECT * FROM mfs_claims WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(userId) as any[];
}

/* ---------------- companion devices ---------------- */
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export function createPairingCode(db: Db): string {
  const code = randomBytes(6).toString('hex').toUpperCase();
  db.prepare(`INSERT INTO sms_pairing_codes (code_hash, expires_at) VALUES (?, datetime('now', '+15 minutes'))`).run(sha(code));
  return code;
}
export function pairDevice(db: Db, code: string, label: string): { ok: boolean; error?: string; token?: string; deviceId?: number } {
  const row = db.prepare('SELECT * FROM sms_pairing_codes WHERE code_hash = ?').get(sha(String(code ?? '').trim().toUpperCase())) as any;
  if (!row || row.used_at) return { ok: false, error: 'Invalid pairing code.' };
  if (Date.parse(String(row.expires_at).replace(' ', 'T') + 'Z') < Date.now()) return { ok: false, error: 'Pairing code expired. Generate a new one.' };
  db.prepare('UPDATE sms_pairing_codes SET used_at = datetime(\'now\') WHERE code_hash = ?').run(row.code_hash);
  const token = 'onno-dev-' + randomBytes(24).toString('hex');
  const r = db.prepare('INSERT INTO sms_devices (label, token_hash) VALUES (?, ?)').run(String(label ?? 'Owner phone').slice(0, 60), sha(token));
  return { ok: true, token, deviceId: Number(r.lastInsertRowid) };
}
export function authenticateDevice(db: Db, token: string): any | null {
  if (!token) return null;
  const d = db.prepare('SELECT * FROM sms_devices WHERE token_hash = ? AND revoked = 0').get(sha(token)) as any;
  if (!d) return null;
  db.prepare(`UPDATE sms_devices SET last_seen_at = datetime('now') WHERE id = ?`).run(d.id);
  return d;
}
export function listDevices(db: Db): any[] {
  return db.prepare('SELECT id, label, last_seen_at, revoked, created_at FROM sms_devices ORDER BY id DESC').all() as any[];
}
export function revokeDevice(db: Db, id: number): boolean {
  const r = db.prepare('UPDATE sms_devices SET revoked = 1 WHERE id = ?').run(id);
  return Number(r.changes) === 1;
}

/* ---------------- SMS ingest + matching ---------------- */
export function ingestSms(db: Db, device: any, input: { senderId: string; text: string; receivedAt?: string }): { outcome: string; eventId?: number } {
  const parsed = parseMfsSms(input.senderId, input.text);
  if (!parsed) {
    const r = db.prepare(`INSERT INTO mfs_sms_events (device_id, sms_sender_id, sms_timestamp, raw_text, parse_status) VALUES (?, ?, ?, ?, 'unknown_format')`)
      .run(device.id, String(input.senderId ?? '').slice(0, 40), input.receivedAt ?? null, String(input.text ?? '').slice(0, 1000));
    return { outcome: 'unknown_format', eventId: Number(r.lastInsertRowid) };
  }
  const existing = db.prepare('SELECT * FROM mfs_sms_events WHERE method = ? AND provider_trx_id = ?').get(parsed.method, parsed.trxId) as any;
  if (existing) return { outcome: 'duplicate', eventId: existing.id };
  const r = db.prepare(`INSERT INTO mfs_sms_events (device_id, method, provider_trx_id, amount_paisa, sender_number, sms_sender_id, sms_timestamp, raw_text, parse_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'recognized')`)
    .run(device.id, parsed.method, parsed.trxId, parsed.amountPaisa, parsed.senderNumber, String(input.senderId ?? '').slice(0, 40), input.receivedAt ?? null, String(input.text ?? '').slice(0, 1000));
  const eventId = Number(r.lastInsertRowid);
  const ev = db.prepare('SELECT * FROM mfs_sms_events WHERE id = ?').get(eventId) as any;
  refreshClaimExpiry(db);
  const claim = db.prepare(`SELECT * FROM mfs_claims WHERE method = ? AND provider_trx_id = ? AND status = 'PENDING_VERIFICATION'`).get(parsed.method, parsed.trxId) as any;
  if (!claim) return { outcome: 'stored_unmatched', eventId };
  const result = matchClaimWithEvent(db, claim.id, ev, 'companion-app');
  return { outcome: result, eventId };
}

/* ---------------- owner stats ---------------- */
export function mfsStats(db: Db): any {
  refreshClaimExpiry(db);
  const byStatus = db.prepare('SELECT status, COUNT(*) AS c, COALESCE(SUM(amount_paisa),0) AS amt FROM mfs_claims GROUP BY status').all() as any[];
  const byMethod = db.prepare(`SELECT method, COUNT(*) AS c, COALESCE(SUM(amount_paisa),0) AS amt FROM mfs_claims WHERE status IN ('AUTO_VERIFIED','MANUALLY_APPROVED') GROUP BY method`).all() as any[];
  const events = db.prepare(`SELECT COUNT(*) AS total, SUM(parse_status = 'unknown_format') AS unknown, SUM(matched_claim_id IS NOT NULL) AS matched, SUM(suspicious) AS suspicious FROM mfs_sms_events`).get() as any;
  const dupes = db.prepare(`SELECT COUNT(*) AS c FROM mfs_sms_events WHERE parse_status = 'recognized'`).get() as any;
  void dupes;
  const devices = listDevices(db);
  const verified = byStatus.filter((s) => ['AUTO_VERIFIED', 'MANUALLY_APPROVED'].includes(s.status));
  return {
    byStatus, byMethod,
    totalCollectedPaisa: verified.reduce((a, s) => a + s.amt, 0),
    pendingCount: (byStatus.find((s) => s.status === 'PENDING_VERIFICATION')?.c ?? 0) + (byStatus.find((s) => s.status === 'UNDER_REVIEW')?.c ?? 0),
    autoVerifiedCount: byStatus.find((s) => s.status === 'AUTO_VERIFIED')?.c ?? 0,
    manuallyApprovedCount: byStatus.find((s) => s.status === 'MANUALLY_APPROVED')?.c ?? 0,
    rejectedCount: byStatus.find((s) => s.status === 'REJECTED')?.c ?? 0,
    smsEvents: { total: events.total ?? 0, unknownFormat: events.unknown ?? 0, matched: events.matched ?? 0, suspicious: events.suspicious ?? 0 },
    devices,
  };
}
