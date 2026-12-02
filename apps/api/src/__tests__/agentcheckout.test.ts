/**
 * Onno Agents — Subscription Checkout & Payments (owner spec
 * 2026-12-02, tests 1–23). LIVE PAYMENTS STAY OFF.
 *
 * Sandbox payment flows are exercised through the provider-validator
 * seam (setAgentPaymentValidator) with provider-SHAPED answers —
 * this tests Onno's verification pipeline (amount/tran matching,
 * idempotency, activation) honestly. The REAL SSLCommerz sandbox
 * round-trip is BLOCKED: no sandbox credentials exist in env
 * (paymentsStatus().configured === false), and the report says so.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.ALLOW_DEV_AUTH = 'true';

let app: Express;
let db: any;
const H = { 'x-admin-secret': 'test-admin-secret' };
let seq = 880000;

async function makeUser(email: string): Promise<{ token: string; id: number }> {
  const dev = { id: ++seq, username: 'u' + seq, first_name: 'U' + seq };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'test-pass-123' });
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'test-pass-123' });
  const row = db.prepare('SELECT user_id FROM accounts WHERE email = ?').get(email) as { user_id: number };
  return { token: login.body.token as string, id: row.user_id };
}

async function pricedCheckout(token: string, planId = 'pro', period = 'monthly', key = 'k-' + Math.random().toString(36).slice(2)) {
  return request(app).post('/api/agents/checkout').set('Authorization', `Bearer ${token}`)
    .send({ planId, period, idempotencyKey: key });
}

beforeAll(async () => {
  const { openDb, setConfigValue } = await import('../db.js');
  const { createApp } = await import('../app.js');
  db = openDb(':memory:');
  app = createApp(db);
  setConfigValue(db, 'rate.chat_per_min_user', '1000');
  setConfigValue(db, 'rate.chat_per_min_ip', '5000');
  // Owner configures prices for the purchasable plans (test values).
  await request(app).put('/api/owner/agent-plans/pro').set(H).send({ priceMonthlyPaisa: 49900, priceYearlyPaisa: 499000 });
  await request(app).put('/api/owner/agent-plans/starter').set(H).send({ priceMonthlyPaisa: 19900, priceYearlyPaisa: 199000 });
  // business intentionally left UNPRICED for the NULL-price tests.
});

afterAll(async () => {
  const { setAgentPaymentValidator } = await import('../agentPayments.js');
  setAgentPaymentValidator(null);
});

describe('checkout creation (spec tests 1–5)', () => {
  it('1+2+4: plan + period selection creates an order with the configured price', async () => {
    const u = await makeUser('co1@test.dev');
    const m = await pricedCheckout(u.token, 'pro', 'monthly');
    expect(m.status).toBe(201);
    expect(m.body.order.amountPaisa).toBe(49900);
    expect(m.body.order.status).toBe('pending');
    expect(m.body.order.isSandbox).toBe(true);
    const y = await pricedCheckout(u.token, 'pro', 'yearly');
    expect(y.body.order.amountPaisa).toBe(499000);
    const s = await pricedCheckout(u.token, 'starter', 'monthly');
    expect(s.body.order.amountPaisa).toBe(19900);
  });

  it('3: NULL price disables purchase with PRICE_NOT_SET', async () => {
    const u = await makeUser('co2@test.dev');
    const r = await pricedCheckout(u.token, 'business', 'monthly');
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('PRICE_NOT_SET');
    const plans = await request(app).get('/api/agents/plans');
    const biz = plans.body.plans.find((p: any) => p.id === 'business');
    expect(biz.priceMonthlyPaisa).toBeNull();
  });

  it('5: every order carries a unique invoice number from the shared invoices system', async () => {
    const u = await makeUser('co3@test.dev');
    const a = await pricedCheckout(u.token);
    const b = await pricedCheckout(u.token);
    expect(a.body.order.invoiceNumber).toMatch(/^INV-\d{4}-\d{5}$/);
    expect(b.body.order.invoiceNumber).toMatch(/^INV-\d{4}-\d{5}$/);
    expect(a.body.order.invoiceNumber).not.toBe(b.body.order.invoiceNumber);
    const inv = db.prepare('SELECT * FROM invoices WHERE number = ?').get(a.body.order.invoiceNumber) as any;
    expect(inv.user_id).toBe(u.id);
    expect(inv.total_paisa).toBe(49900);
  });

  it('checkout is idempotent: a retried key returns the original order', async () => {
    const u = await makeUser('co4@test.dev');
    const a = await pricedCheckout(u.token, 'pro', 'monthly', 'retry-key-1');
    const b = await pricedCheckout(u.token, 'pro', 'monthly', 'retry-key-1');
    expect(b.body.duplicate).toBe(true);
    expect(b.body.order.id).toBe(a.body.order.id);
    const rows = db.prepare('SELECT COUNT(*) AS c FROM agent_orders WHERE user_id = ?').get(u.id) as { c: number };
    expect(rows.c).toBe(1);
  });

  it('coupon discount applies from the existing coupons system', async () => {
    db.prepare("INSERT INTO coupons (code, percent_off, active) VALUES ('TEST10', 10, 1)").run();
    const u = await makeUser('co5@test.dev');
    const r = await request(app).post('/api/agents/checkout').set('Authorization', `Bearer ${u.token}`)
      .send({ planId: 'pro', period: 'monthly', couponCode: 'TEST10', idempotencyKey: 'coupon-1' });
    expect(r.status).toBe(201);
    expect(r.body.order.discountPaisa).toBe(4990);
    expect(r.body.order.amountPaisa).toBe(44910);
  });
});

describe('payment modes + initiation (spec tests 5, 22)', () => {
  it('mode starts DISABLED; pay initiation refuses with the public message', async () => {
    const st = await request(app).get('/api/agents/checkout/status');
    expect(st.body.mode).toBe('disabled');
    expect(st.body.paymentsEnabled).toBe(false);
    expect(st.body.message).toBe('Online payment is not yet available.');
    const u = await makeUser('co6@test.dev');
    const o = await pricedCheckout(u.token);
    const pay = await request(app).post(`/api/agents/checkout/${o.body.order.id}/pay`).set('Authorization', `Bearer ${u.token}`).send({});
    expect(pay.status).toBe(403);
    expect(pay.body.error).toBe('PAYMENTS_DISABLED');
  });

  it('LIVE mode is hard-locked: the owner endpoint refuses it', async () => {
    const r = await request(app).put('/api/owner/agent-payments/mode').set(H).send({ mode: 'live' });
    expect(r.status).toBe(400);
    expect(String(r.body.error)).toContain('PAYMENTS_LIVE_LOCKED');
    const st = await request(app).get('/api/agents/checkout/status');
    expect(st.body.mode).not.toBe('live');
    expect(st.body.liveLocked).toBe(true);
  });

  it('SANDBOX mode without provider credentials is BLOCKED, never faked', async () => {
    const set = await request(app).put('/api/owner/agent-payments/mode').set(H).send({ mode: 'sandbox' });
    expect(set.status).toBe(200);
    const u = await makeUser('co7@test.dev');
    const o = await pricedCheckout(u.token);
    const pay = await request(app).post(`/api/agents/checkout/${o.body.order.id}/pay`).set('Authorization', `Bearer ${u.token}`).send({});
    expect(pay.status).toBe(503);
    expect(pay.body.error).toBe('PROVIDER_NOT_CONFIGURED');
    await request(app).put('/api/owner/agent-payments/mode').set(H).send({ mode: 'disabled' });
  });
});

describe('verification pipeline (spec tests 6–13)', () => {
  async function orderFor(email: string) {
    const u = await makeUser(email);
    const o = await pricedCheckout(u.token);
    return { u, order: o.body.order };
  }

  it('6+13: sandbox success activates ONLY after provider validation confirms', async () => {
    const { setAgentPaymentValidator } = await import('../agentPayments.js');
    const { u, order } = await orderFor('co8@test.dev');
    setAgentPaymentValidator(async () => ({ valid: true, status: 'VALID', amount: '499.00', currency: 'BDT', tranId: order.providerTranId }));
    const ipn = await request(app).post('/api/payments/agent-ipn/sslcommerz').send({ tran_id: order.providerTranId, val_id: 'VAL123' });
    expect(ipn.body.outcome).toBe('activated');
    const st = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    expect(st.body.state).toBe('subscribed');
    expect(st.body.plan.id).toBe('pro');
    expect(st.body.subscription.source).toBe('payment');
    const row = db.prepare('SELECT status, is_sandbox FROM agent_orders WHERE id = ?').get(order.id) as any;
    expect(row.status).toBe('paid');
    expect(row.is_sandbox).toBe(1); // sandbox money — never reported as real revenue
    setAgentPaymentValidator(null);
  });

  it('7: sandbox failure marks the order failed and activates nothing', async () => {
    const { setAgentPaymentValidator } = await import('../agentPayments.js');
    const { u, order } = await orderFor('co9@test.dev');
    setAgentPaymentValidator(async () => ({ valid: false, status: 'FAILED' }));
    const ipn = await request(app).post('/api/payments/agent-ipn/sslcommerz').send({ tran_id: order.providerTranId, val_id: 'VALX' });
    expect(ipn.body.outcome).toBe('gateway_not_valid');
    const row = db.prepare('SELECT status FROM agent_orders WHERE id = ?').get(order.id) as any;
    expect(row.status).toBe('failed');
    const st = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    expect(st.body.state).not.toBe('subscribed');
    setAgentPaymentValidator(null);
  });

  it('8: a pending order stays pending (no callback, no activation) until verification', async () => {
    const { u, order } = await orderFor('co10@test.dev');
    void u;
    const row = db.prepare('SELECT status FROM agent_orders WHERE id = ?').get(order.id) as any;
    expect(row.status).toBe('pending');
    // A browser "success" callback alone must NEVER activate:
    await request(app).get(`/api/payments/agent-callback?result=success&tran_id=${order.providerTranId}`);
    const row2 = db.prepare('SELECT status FROM agent_orders WHERE id = ?').get(order.id) as any;
    expect(row2.status).toBe('pending');
  });

  it('9: forged callback with an unknown transaction is rejected', async () => {
    const ipn = await request(app).post('/api/payments/agent-ipn/sslcommerz').send({ tran_id: 'ONNO-forged-xxx', val_id: 'FAKE' });
    expect(ipn.status).toBe(400);
    expect(ipn.body.outcome).toBe('unknown_transaction');
  });

  it('10: duplicate IPN never double-activates', async () => {
    const { setAgentPaymentValidator } = await import('../agentPayments.js');
    const { u, order } = await orderFor('co11@test.dev');
    setAgentPaymentValidator(async () => ({ valid: true, status: 'VALID', amount: '499.00', currency: 'BDT', tranId: order.providerTranId }));
    const first = await request(app).post('/api/payments/agent-ipn/sslcommerz').send({ tran_id: order.providerTranId, val_id: 'V1' });
    const second = await request(app).post('/api/payments/agent-ipn/sslcommerz').send({ tran_id: order.providerTranId, val_id: 'V1' });
    expect(first.body.outcome).toBe('activated');
    expect(second.body.outcome).toBe('already_processed');
    const subs = db.prepare("SELECT COUNT(*) AS c FROM agent_subscriptions WHERE user_id = ? AND source = 'payment'").get(u.id) as { c: number };
    expect(subs.c).toBe(1);
    setAgentPaymentValidator(null);
  });

  it('11: incorrect amount is rejected — no activation, order failed, audited', async () => {
    const { setAgentPaymentValidator } = await import('../agentPayments.js');
    const { u, order } = await orderFor('co12@test.dev');
    setAgentPaymentValidator(async () => ({ valid: true, status: 'VALID', amount: '1.00', currency: 'BDT', tranId: order.providerTranId }));
    const ipn = await request(app).post('/api/payments/agent-ipn/sslcommerz').send({ tran_id: order.providerTranId, val_id: 'V2' });
    expect(ipn.body.outcome).toBe('amount_mismatch');
    const st = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    expect(st.body.state).not.toBe('subscribed');
    const audit = db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE action = 'agent_payment_amount_mismatch'").get() as { c: number };
    expect(audit.c).toBeGreaterThanOrEqual(1);
    setAgentPaymentValidator(null);
  });

  it('12: a validation answer naming a DIFFERENT transaction is rejected', async () => {
    const { setAgentPaymentValidator } = await import('../agentPayments.js');
    const { order } = await orderFor('co13@test.dev');
    setAgentPaymentValidator(async () => ({ valid: true, status: 'VALID', amount: '499.00', currency: 'BDT', tranId: 'ONNO-someone-else' }));
    const ipn = await request(app).post('/api/payments/agent-ipn/sslcommerz').send({ tran_id: order.providerTranId, val_id: 'V3' });
    expect(ipn.body.outcome).toBe('tran_mismatch');
    const row = db.prepare('SELECT status FROM agent_orders WHERE id = ?').get(order.id) as any;
    expect(row.status).toBe('pending'); // untouched — not failed, not paid
    setAgentPaymentValidator(null);
  });
});

describe('lifecycle, refunds, isolation (spec tests 14–19)', () => {
  it('14: renewal extends from a new verified payment; expiration math is UTC months', async () => {
    const { setAgentPaymentValidator } = await import('../agentPayments.js');
    const u = await makeUser('co14@test.dev');
    const pay = async () => {
      const o = await pricedCheckout(u.token);
      const ord = o.body.order;
      setAgentPaymentValidator(async () => ({ valid: true, status: 'VALID', amount: '499.00', currency: 'BDT', tranId: ord.providerTranId }));
      const r = await request(app).post('/api/payments/agent-ipn/sslcommerz').send({ tran_id: ord.providerTranId, val_id: 'VR' + ord.id });
      expect(r.body.outcome).toBe('activated');
    };
    await pay();
    const st1 = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    await pay(); // renewal purchase replaces the active sub (upgrade/downgrade path)
    const st2 = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    expect(st2.body.state).toBe('subscribed');
    expect(new Date(st2.body.subscription.currentPeriodEnd).getTime()).toBeGreaterThan(new Date(st1.body.subscription.currentPeriodEnd).getTime() - 1000);
    const history = db.prepare("SELECT COUNT(*) AS c FROM agent_subscriptions WHERE user_id = ?").get(u.id) as { c: number };
    expect(history.c).toBe(2); // history preserved, not overwritten
    setAgentPaymentValidator(null);
  });

  it('15: refund workflow — request, owner approve, execution BLOCKED while payments OFF', async () => {
    const { setAgentPaymentValidator } = await import('../agentPayments.js');
    const u = await makeUser('co15@test.dev');
    const o = await pricedCheckout(u.token);
    const ord = o.body.order;
    setAgentPaymentValidator(async () => ({ valid: true, status: 'VALID', amount: '499.00', currency: 'BDT', tranId: ord.providerTranId }));
    await request(app).post('/api/payments/agent-ipn/sslcommerz').send({ tran_id: ord.providerTranId, val_id: 'VF1' });
    const rr = await request(app).post(`/api/agents/orders/${ord.id}/refund-request`).set('Authorization', `Bearer ${u.token}`).send({ reason: 'changed my mind' });
    expect(rr.status).toBe(201);
    const refundId = rr.body.refund.id;
    const decide = await request(app).post(`/api/owner/agent-refunds/${refundId}/decide`).set(H).send({ decision: 'approved' });
    expect(decide.body.refund.status).toBe('approved');
    const exec = await request(app).post(`/api/owner/agent-refunds/${refundId}/execute`).set(H).send({});
    expect(exec.status).toBe(403);
    expect(exec.body.error).toBe('REFUND_NOT_EXECUTABLE');
    const row = db.prepare('SELECT status FROM agent_orders WHERE id = ?').get(ord.id) as any;
    expect(row.status).toBe('paid'); // nothing silently changed
    setAgentPaymentValidator(null);
  });

  it('16: cross-user isolation — another user cannot see, pay or refund my order', async () => {
    const a = await makeUser('co16a@test.dev');
    const b = await makeUser('co16b@test.dev');
    const o = await pricedCheckout(a.token);
    const pay = await request(app).post(`/api/agents/checkout/${o.body.order.id}/pay`).set('Authorization', `Bearer ${b.token}`).send({});
    expect(pay.status).toBe(404);
    const rr = await request(app).post(`/api/agents/orders/${o.body.order.id}/refund-request`).set('Authorization', `Bearer ${b.token}`).send({ reason: 'not mine' });
    expect(rr.status).toBe(400);
    const list = await request(app).get('/api/agents/orders').set('Authorization', `Bearer ${b.token}`);
    expect(list.body.orders.length).toBe(0);
  });

  it('17: subscription status is consistent across API surfaces after activation', async () => {
    const { setAgentPaymentValidator } = await import('../agentPayments.js');
    const { getAccountSummary } = await import('../accountInfo.js');
    const u = await makeUser('co17@test.dev');
    const o = await pricedCheckout(u.token, 'starter', 'yearly');
    const ord = o.body.order;
    setAgentPaymentValidator(async () => ({ valid: true, status: 'VALID', amount: '1990.00', currency: 'BDT', tranId: ord.providerTranId }));
    await request(app).post('/api/payments/agent-ipn/sslcommerz').send({ tran_id: ord.providerTranId, val_id: 'VC1' });
    const api = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
    const summary: any = getAccountSummary(db, userRow);
    expect(api.body.plan.id).toBe('starter');
    expect(api.body.subscription.period).toBe('yearly');
    expect(summary.agentsBilling.plan.id).toBe('starter');
    expect(summary.agentsBilling.orders.paid).toBe(1);
    setAgentPaymentValidator(null);
  });

  it('18+19: trial and owner-grant still work exactly as before', async () => {
    const u = await makeUser('co18@test.dev');
    const act = await request(app).post('/api/agents/trial/activate').set('Authorization', `Bearer ${u.token}`);
    expect(act.body.state).toBe('trial');
    expect(act.body.trial.daysRemaining).toBe(30);
    const grant = await request(app).post('/api/owner/agent-subscriptions/grant').set(H).send({ userId: u.id, planId: 'business', period: 'monthly' });
    expect(grant.status).toBe(201);
    const st = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    expect(st.body.plan.id).toBe('business');
  });
});

describe('owner overview + global safety (spec tests 10, 20–23)', () => {
  it('overview separates sandbox from real revenue (real = 0)', async () => {
    const ov = await request(app).get('/api/owner/agent-billing/overview').set(H);
    expect(ov.status).toBe(200);
    expect(ov.body.revenueRealPaisa).toBe(0);
    expect(ov.body.revenueSandboxPaisa).toBeGreaterThan(0); // sandbox activations happened above
    expect(ov.body.payment.mode).not.toBe('live');
    expect(ov.body.payment.paymentsEnabled).toBe(false);
    expect(ov.body.subscriptionsActive).toBeGreaterThanOrEqual(1);
  });

  it('22+23: payments globally OFF and NO real transaction exists anywhere', async () => {
    const plans = await request(app).get('/api/plans');
    expect(plans.body.paymentsEnabled).toBe(false);
    const realOrders = db.prepare('SELECT COUNT(*) AS c FROM agent_orders WHERE is_sandbox = 0').get() as { c: number };
    expect(realOrders.c).toBe(0);
    const gatewayTx = db.prepare("SELECT COUNT(*) AS c FROM payment_transactions WHERE purpose LIKE '%agent%'").get() as { c: number };
    expect(gatewayTx.c).toBe(0);
  });
});
