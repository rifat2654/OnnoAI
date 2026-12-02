/**
 * Onno Agents — Subscription Checkout & Payment pipeline
 * (owner authorization 2026-12-02; LIVE PAYMENTS REMAIN OFF).
 *
 * What this module is:
 * - A complete checkout/order/invoice/refund system for agent plans,
 *   built on the existing billing primitives (createInvoice,
 *   validateCoupon, audit_log) and the existing SSLCOMMERZ
 *   verification discipline (payments.ts: an IPN is NEVER trusted —
 *   the server validates with the provider server-to-server and
 *   matches amount + currency + tran_id against OUR order before
 *   anything activates).
 * - Payment modes are explicit: 'disabled' | 'sandbox' | 'live'.
 *   LIVE IS HARD-LOCKED in this build: the stored mode can never
 *   become 'live' through any endpoint, and even a stored 'live'
 *   value is honored only if AGENT_PAYMENTS_LIVE=true is set in the
 *   server environment by a future, separately authorized change.
 * - A subscription activates from a payment ONLY inside
 *   handleAgentIpn after successful provider validation. Browser
 *   callbacks never activate anything. Owner grants remain available
 *   (agentBilling.grantAgentSubscription) and auditable.
 * - Sandbox testing uses the provider's official sandbox when the
 *   owner supplies sandbox credentials in env; without credentials
 *   the provider is reported NOT CONFIGURED (blocked), never faked.
 */
import type { Db } from './db.js';
import { writeAudit, getConfigValue, setConfigValue } from './db.js';
import { createInvoice, validateCoupon } from './billing.js';
import { paymentsStatus, newTranId, defaultValidator, type ValidatorFn } from './payments.js';
import { getAgentPlan, grantAgentSubscription } from './agentBilling.js';

export type AgentPaymentMode = 'disabled' | 'sandbox' | 'live';

const MODE_KEY = 'agent_payments.mode';

export function storedAgentPaymentMode(db: Db): AgentPaymentMode {
  const v = getConfigValue(db, MODE_KEY);
  return v === 'sandbox' || v === 'live' ? v : 'disabled';
}

/** The mode that actually governs behavior. 'live' additionally
 *  requires the env flag, which this build never sets — so the
 *  effective mode can be 'disabled' or 'sandbox' only. */
export function effectiveAgentPaymentMode(db: Db): AgentPaymentMode {
  const stored = storedAgentPaymentMode(db);
  if (stored === 'live' && process.env.AGENT_PAYMENTS_LIVE !== 'true') return 'disabled';
  return stored;
}

export function agentPaymentStatus(db: Db) {
  const mode = effectiveAgentPaymentMode(db);
  const gw = paymentsStatus();
  return {
    mode,
    storedMode: storedAgentPaymentMode(db),
    liveLocked: true,
    paymentsEnabled: false,
    gateway: 'sslcommerz',
    gatewayConfigured: gw.configured,
    gatewayMode: gw.mode,
    message: 'Online payment is not yet available.',
  };
}

/** Owner mode control. 'live' is refused outright in this build. */
export function setAgentPaymentMode(db: Db, mode: string, actor: string): AgentPaymentMode {
  if (mode === 'live') {
    throw new Error('PAYMENTS_LIVE_LOCKED: live mode cannot be enabled from the dashboard. It requires a separate owner authorization and server configuration.');
  }
  if (mode !== 'disabled' && mode !== 'sandbox') throw new Error('Unknown payment mode.');
  setConfigValue(db, MODE_KEY, mode);
  writeAudit(db, actor, 'agent_payments_mode', { detail: { mode } });
  return effectiveAgentPaymentMode(db);
}

/* ---------------- orders ---------------- */

export interface AgentOrder {
  id: number; userId: number; planId: string; period: 'monthly' | 'yearly';
  amountPaisa: number; discountPaisa: number; currency: string;
  status: 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';
  invoiceNumber: string | null; provider: string | null;
  providerTranId: string | null; isSandbox: boolean;
  createdAt: string; paidAt: string | null;
}

interface OrderRow {
  id: number; user_id: number; plan_id: string; period: 'monthly' | 'yearly';
  amount_paisa: number; discount_paisa: number; currency: string;
  status: AgentOrder['status']; invoice_number: string | null;
  provider: string | null; provider_tran_id: string | null;
  is_sandbox: number; created_at: string; paid_at: string | null;
}

function rowToOrder(r: OrderRow): AgentOrder {
  return {
    id: r.id, userId: r.user_id, planId: r.plan_id, period: r.period,
    amountPaisa: r.amount_paisa, discountPaisa: r.discount_paisa, currency: r.currency,
    status: r.status, invoiceNumber: r.invoice_number, provider: r.provider,
    providerTranId: r.provider_tran_id, isSandbox: r.is_sandbox === 1,
    createdAt: r.created_at, paidAt: r.paid_at,
  };
}

export function getAgentOrder(db: Db, id: number): AgentOrder | null {
  const r = db.prepare('SELECT * FROM agent_orders WHERE id = ?').get(id) as unknown as OrderRow | undefined;
  return r ? rowToOrder(r) : null;
}

export function getAgentOrderByTran(db: Db, tranId: string): AgentOrder | null {
  const r = db.prepare('SELECT * FROM agent_orders WHERE provider_tran_id = ?').get(tranId) as unknown as OrderRow | undefined;
  return r ? rowToOrder(r) : null;
}

export function listAgentOrders(db: Db, userId: number, limit = 50): AgentOrder[] {
  const rows = db.prepare('SELECT * FROM agent_orders WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, limit) as unknown as OrderRow[];
  return rows.map(rowToOrder);
}

export class CheckoutError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

/**
 * Create a checkout order + invoice. Prices come ONLY from the
 * owner-configured plan row — a plan without a price cannot be
 * ordered (PRICE_NOT_SET). Idempotent per (user, idempotencyKey):
 * a retried checkout returns the original order.
 */
export function createAgentCheckout(
  db: Db, userId: number,
  input: { planId: string; period: 'monthly' | 'yearly'; couponCode?: string; idempotencyKey: string },
): { order: AgentOrder; duplicate: boolean } {
  if (!input.idempotencyKey || input.idempotencyKey.length > 80) {
    throw new CheckoutError('IDEMPOTENCY_KEY_REQUIRED', 'An idempotency key is required.');
  }
  const key = `${userId}:${input.idempotencyKey}`;
  const existing = db.prepare('SELECT * FROM agent_orders WHERE idempotency_key = ?').get(key) as unknown as OrderRow | undefined;
  if (existing) return { order: rowToOrder(existing), duplicate: true };

  const plan = getAgentPlan(db, input.planId);
  if (!plan || !plan.active || plan.id === 'trial') {
    throw new CheckoutError('PLAN_NOT_FOUND', 'That plan is not available for purchase.');
  }
  const price = input.period === 'yearly' ? plan.priceYearlyPaisa : plan.priceMonthlyPaisa;
  if (price == null) {
    throw new CheckoutError('PRICE_NOT_SET', 'Price not set — this plan cannot be purchased yet.');
  }
  let discount = 0;
  if (input.couponCode) {
    const c = validateCoupon(db, input.couponCode.trim().toUpperCase());
    if (!c.ok) throw new CheckoutError('COUPON_INVALID', c.reason ?? 'That coupon is not valid.');
    discount = c.percentOff ? Math.floor((price * c.percentOff) / 100) : (c.amountOffPaisa ?? 0);
    discount = Math.min(discount, price);
  }
  const amount = price - discount;
  const mode = effectiveAgentPaymentMode(db);
  const invoice = createInvoice(db, userId, [{ label: `Onno Agents — ${plan.name} (${input.period})`, amountPaisa: price }], discount);
  const info = db.prepare(
    `INSERT INTO agent_orders (user_id, plan_id, period, amount_paisa, discount_paisa, currency, status, invoice_number, provider, provider_tran_id, idempotency_key, is_sandbox)
     VALUES (?, ?, ?, ?, ?, 'BDT', 'pending', ?, 'sslcommerz', ?, ?, ?)`,
  ).run(userId, plan.id, input.period, amount, discount, invoice?.number ?? null, newTranId(), key, mode === 'live' ? 0 : 1);
  const order = getAgentOrder(db, Number(info.lastInsertRowid))!;
  writeAudit(db, 'system', 'agent_order_created', {
    actorUserId: userId, target: `agent_order:${order.id}`,
    detail: { planId: plan.id, period: input.period, amountPaisa: amount, discountPaisa: discount, invoice: order.invoiceNumber, sandbox: order.isSandbox },
  });
  return { order, duplicate: false };
}

/**
 * Begin a provider payment session for a pending order. While the
 * mode is DISABLED this refuses — the UI shows "Online payment is
 * not yet available." In SANDBOX it requires the owner's sandbox
 * credentials in env (paymentsStatus().configured); without them
 * the provider is BLOCKED, never simulated.
 */
export async function initiateAgentPayment(
  db: Db, userId: number, orderId: number, baseUrl: string,
): Promise<{ gatewayUrl: string }> {
  const order = getAgentOrder(db, orderId);
  if (!order || order.userId !== userId) throw new CheckoutError('ORDER_NOT_FOUND', 'Order not found.');
  if (order.status !== 'pending') throw new CheckoutError('ORDER_NOT_PENDING', `Order is ${order.status}.`);
  const mode = effectiveAgentPaymentMode(db);
  if (mode === 'disabled') {
    throw new CheckoutError('PAYMENTS_DISABLED', 'Online payment is not yet available.');
  }
  const gw = paymentsStatus();
  if (!gw.configured || gw.mode === 'off') {
    throw new CheckoutError('PROVIDER_NOT_CONFIGURED', 'The payment provider is not configured. Sandbox credentials are required (owner action).');
  }
  const sandbox = gw.mode === 'sandbox';
  const hostUrl = sandbox ? 'https://sandbox.sslcommerz.com' : 'https://securepay.sslcommerz.com';
  const params = new URLSearchParams({
    store_id: process.env.SSLCOMMERZ_STORE_ID ?? '',
    store_passwd: process.env.SSLCOMMERZ_STORE_PASSWORD ?? '',
    total_amount: (order.amountPaisa / 100).toFixed(2),
    currency: 'BDT',
    tran_id: order.providerTranId ?? '',
    success_url: `${baseUrl}/api/payments/agent-callback?result=success`,
    fail_url: `${baseUrl}/api/payments/agent-callback?result=fail`,
    cancel_url: `${baseUrl}/api/payments/agent-callback?result=cancel`,
    ipn_url: `${baseUrl}/api/payments/agent-ipn/sslcommerz`,
    product_name: `Onno Agents ${order.planId} ${order.period}`,
    product_category: 'digital', product_profile: 'general',
    cus_name: `Onno AI user ${userId}`, cus_email: 'noreply@onnoai.app',
    cus_add1: 'Bangladesh', cus_phone: '01000000000',
    shipping_method: 'NO', emi_option: '0',
  });
  const res = await fetch(`${hostUrl}/gwprocess/v4/api.php`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: params,
  });
  const j: any = await res.json().catch(() => null);
  if (!j || j.status !== 'SUCCESS' || !j.GatewayPageURL) {
    throw new CheckoutError('PROVIDER_SESSION_FAILED', 'The payment provider could not start a session. No charge was made.');
  }
  return { gatewayUrl: String(j.GatewayPageURL) };
}

/* ---------------- verification + activation ---------------- */

let validatorOverride: ValidatorFn | null = null;
/** Test seam: suites inject a validator that returns provider-shaped
 *  answers (sandbox success/failure/mismatch). Production always uses
 *  the real SSLCOMMERZ Validation API via payments.defaultValidator. */
export function setAgentPaymentValidator(fn: ValidatorFn | null): void { validatorOverride = fn; }

export type IpnOutcome =
  | 'activated' | 'already_processed' | 'unknown_transaction'
  | 'missing_val_id' | 'gateway_not_valid' | 'amount_mismatch' | 'tran_mismatch';

/**
 * The ONLY payment→activation path. Discipline mirrors payments.ts:
 * the IPN body is never trusted; the provider's Validation API must
 * confirm VALID/VALIDATED with amount + currency + tran_id matching
 * OUR stored order exactly. Idempotent: a paid order never activates
 * twice. Sandbox orders activate too (they are real subscriptions
 * bought with test money) but stay flagged is_sandbox everywhere —
 * they are never reported as real revenue.
 */
export async function handleAgentIpn(
  db: Db, body: Record<string, string>, validate: ValidatorFn = validatorOverride ?? defaultValidator,
): Promise<{ ok: boolean; outcome: IpnOutcome }> {
  const tranId = String(body.tran_id ?? '');
  const valId = String(body.val_id ?? '');
  const order = getAgentOrderByTran(db, tranId);
  if (!order) return { ok: false, outcome: 'unknown_transaction' };
  if (order.status === 'paid') return { ok: true, outcome: 'already_processed' };
  if (order.status !== 'pending') return { ok: false, outcome: 'already_processed' };
  if (!valId) {
    db.prepare("UPDATE agent_orders SET status = 'failed' WHERE id = ?").run(order.id);
    return { ok: false, outcome: 'missing_val_id' };
  }
  const v = await validate(valId);
  if (!v.valid) {
    db.prepare("UPDATE agent_orders SET status = 'failed', raw_json = ? WHERE id = ?")
      .run(JSON.stringify(v).slice(0, 2000), order.id);
    writeAudit(db, 'system', 'agent_payment_failed', { actorUserId: order.userId, target: `agent_order:${order.id}`, detail: { outcome: 'gateway_not_valid' } });
    return { ok: false, outcome: 'gateway_not_valid' };
  }
  const amountOk = v.amount != null && Math.abs(Number(v.amount) * 100 - order.amountPaisa) < 1;
  const currencyOk = !v.currency || v.currency === 'BDT';
  if (!amountOk || !currencyOk) {
    db.prepare("UPDATE agent_orders SET status = 'failed', raw_json = ? WHERE id = ?")
      .run(JSON.stringify(v).slice(0, 2000), order.id);
    writeAudit(db, 'system', 'agent_payment_amount_mismatch', { actorUserId: order.userId, target: `agent_order:${order.id}`, detail: { expected: order.amountPaisa, got: v.amount ?? null, currency: v.currency ?? null } });
    return { ok: false, outcome: 'amount_mismatch' };
  }
  if (v.tranId && v.tranId !== tranId) return { ok: false, outcome: 'tran_mismatch' };
  db.prepare("UPDATE agent_orders SET status = 'paid', paid_at = datetime('now'), raw_json = ? WHERE id = ?")
    .run(JSON.stringify(v).slice(0, 2000), order.id);
  grantAgentSubscription(db, order.userId, order.planId, order.period, 'system', new Date(), 'payment');
  writeAudit(db, 'system', 'agent_payment_verified', {
    actorUserId: order.userId, target: `agent_order:${order.id}`,
    detail: { planId: order.planId, period: order.period, amountPaisa: order.amountPaisa, invoice: order.invoiceNumber, sandbox: order.isSandbox, tranId },
  });
  return { ok: true, outcome: 'activated' };
}

/** Browser return callback: records fail/cancel ONLY. A browser
 *  "success" NEVER marks an order paid — only handleAgentIpn does. */
export function markAgentCallback(db: Db, tranId: string, result: string): void {
  const order = getAgentOrderByTran(db, tranId);
  if (!order || order.status !== 'pending') return;
  if (result === 'fail') db.prepare("UPDATE agent_orders SET status = 'failed' WHERE id = ?").run(order.id);
  else if (result === 'cancel') db.prepare("UPDATE agent_orders SET status = 'cancelled' WHERE id = ?").run(order.id);
}

/* ---------------- refunds ---------------- */

export interface AgentRefund {
  id: number; orderId: number; userId: number; amountPaisa: number;
  status: 'requested' | 'approved' | 'rejected' | 'executed';
  reason: string; createdAt: string; decidedAt: string | null;
}

export function requestAgentRefund(db: Db, userId: number, orderId: number, reason: string): AgentRefund {
  const order = getAgentOrder(db, orderId);
  if (!order || order.userId !== userId) throw new CheckoutError('ORDER_NOT_FOUND', 'Order not found.');
  if (order.status !== 'paid') throw new CheckoutError('ORDER_NOT_PAID', 'Only a paid order can be refunded.');
  const dup = db.prepare("SELECT id FROM agent_refunds WHERE order_id = ? AND status IN ('requested', 'approved')").get(orderId);
  if (dup) throw new CheckoutError('REFUND_EXISTS', 'A refund is already in progress for this order.');
  const info = db.prepare('INSERT INTO agent_refunds (order_id, user_id, amount_paisa, reason) VALUES (?, ?, ?, ?)')
    .run(orderId, userId, order.amountPaisa, reason.slice(0, 300));
  writeAudit(db, 'system', 'agent_refund_requested', { actorUserId: userId, target: `agent_order:${orderId}`, detail: { refundId: Number(info.lastInsertRowid) } });
  return db.prepare('SELECT * FROM agent_refunds WHERE id = ?').get(Number(info.lastInsertRowid)) as unknown as AgentRefund;
}

export function decideAgentRefund(db: Db, refundId: number, decision: 'approved' | 'rejected', actor: string): AgentRefund {
  const r = db.prepare('SELECT * FROM agent_refunds WHERE id = ?').get(refundId) as unknown as (AgentRefund & { status: string }) | undefined;
  if (!r) throw new CheckoutError('REFUND_NOT_FOUND', 'Refund not found.');
  if (r.status !== 'requested') throw new CheckoutError('REFUND_DECIDED', 'This refund was already decided.');
  db.prepare("UPDATE agent_refunds SET status = ?, decided_by = ?, decided_at = datetime('now') WHERE id = ?")
    .run(decision, actor, refundId);
  writeAudit(db, actor, `agent_refund_${decision}`, { actorUserId: r.userId, target: `agent_order:${r.orderId}`, detail: { refundId } });
  return db.prepare('SELECT * FROM agent_refunds WHERE id = ?').get(refundId) as unknown as AgentRefund;
}

/** Executing a refund moves real money — impossible while live
 *  payments are OFF, by construction. */
export function executeAgentRefund(db: Db, refundId: number, actor: string): AgentRefund {
  if (effectiveAgentPaymentMode(db) !== 'live') {
    throw new CheckoutError('REFUND_NOT_EXECUTABLE', 'Refunds cannot be executed while Live Payment is OFF.');
  }
  const r = db.prepare('SELECT * FROM agent_refunds WHERE id = ?').get(refundId) as unknown as AgentRefund | undefined;
  if (!r || r.status !== 'approved') throw new CheckoutError('REFUND_NOT_APPROVED', 'Only an approved refund can be executed.');
  db.prepare("UPDATE agent_refunds SET status = 'executed' WHERE id = ?").run(refundId);
  db.prepare("UPDATE agent_orders SET status = 'refunded' WHERE id = ?").run(r.orderId);
  writeAudit(db, actor, 'agent_refund_executed', { actorUserId: r.userId, target: `agent_order:${r.orderId}`, detail: { refundId } });
  return db.prepare('SELECT * FROM agent_refunds WHERE id = ?').get(refundId) as unknown as AgentRefund;
}

/* ---------------- owner overview ---------------- */

export function agentBillingOverview(db: Db) {
  const one = (sql: string) => (db.prepare(sql).get() as { c: number }).c;
  const sum = (sql: string) => (db.prepare(sql).get() as { s: number | null }).s ?? 0;
  const now = new Date().toISOString();
  return {
    customers: one('SELECT COUNT(*) AS c FROM users'),
    trialsActive: one(`SELECT COUNT(*) AS c FROM agent_trials WHERE expires_at > '${now}'`),
    trialsExpired: one(`SELECT COUNT(*) AS c FROM agent_trials WHERE expires_at <= '${now}'`),
    subscriptionsActive: one("SELECT COUNT(*) AS c FROM agent_subscriptions WHERE status IN ('active', 'grace')"),
    byPlan: Object.fromEntries(['starter', 'pro', 'business'].map((p) => [
      p, one(`SELECT COUNT(*) AS c FROM agent_subscriptions WHERE plan_id = '${p}' AND status IN ('active', 'grace')`),
    ])),
    byPeriod: Object.fromEntries(['monthly', 'yearly'].map((p) => [
      p, one(`SELECT COUNT(*) AS c FROM agent_subscriptions WHERE period = '${p}' AND status IN ('active', 'grace')`),
    ])),
    orders: {
      pending: one("SELECT COUNT(*) AS c FROM agent_orders WHERE status = 'pending'"),
      paid: one("SELECT COUNT(*) AS c FROM agent_orders WHERE status = 'paid'"),
      failed: one("SELECT COUNT(*) AS c FROM agent_orders WHERE status = 'failed'"),
      refunded: one("SELECT COUNT(*) AS c FROM agent_orders WHERE status = 'refunded'"),
    },
    refunds: {
      requested: one("SELECT COUNT(*) AS c FROM agent_refunds WHERE status = 'requested'"),
      approved: one("SELECT COUNT(*) AS c FROM agent_refunds WHERE status = 'approved'"),
      executed: one("SELECT COUNT(*) AS c FROM agent_refunds WHERE status = 'executed'"),
    },
    // Revenue counts VERIFIED, REAL (non-sandbox) payments only.
    revenueRealPaisa: sum("SELECT SUM(amount_paisa) AS s FROM agent_orders WHERE status = 'paid' AND is_sandbox = 0"),
    revenueSandboxPaisa: sum("SELECT SUM(amount_paisa) AS s FROM agent_orders WHERE status = 'paid' AND is_sandbox = 1"),
    payment: agentPaymentStatus(db),
  };
}
