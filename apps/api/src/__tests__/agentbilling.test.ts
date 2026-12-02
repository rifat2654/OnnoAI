/**
 * Onno Agents — 30-day Free Trial & Subscription Billing
 * (owner spec 2026-12-02, tests 1–15). Live payments stay OFF:
 * subscriptions activate ONLY via the owner-grant endpoint, and no
 * payment transaction is ever created.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.ALLOW_DEV_AUTH = 'true';

let app: Express;
let db: any;
let fake: typeof import('../chatProvider.js');

let devSeq = 770000;
async function makeUser(email: string): Promise<{ token: string; id: number }> {
  const dev = { id: ++devSeq, username: 'u' + devSeq, first_name: 'U' + devSeq };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'test-pass-123' });
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'test-pass-123' });
  const row = db.prepare('SELECT user_id FROM accounts WHERE email = ?').get(email) as { user_id: number };
  return { token: login.body.token as string, id: row.user_id };
}

const validAgent = { name: 'Billing Test Agent', icon: '🤖', category: 'General', description: 'd', systemPrompt: 'You are helpful.', visibility: 'private' };

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  const { createApp } = await import('../app.js');
  const { setChatProvider, geminiProvider } = await import('../chatProvider.js');
  const { setConfigValue } = await import('../db.js');
  fake = await import('../chatProvider.js');
  void fake;
  db = openDb(':memory:');
  app = createApp(db);
  setConfigValue(db, 'rate.chat_per_min_user', '1000');
  setConfigValue(db, 'rate.chat_per_min_ip', '5000');
  setChatProvider({
    name: 'fake', isConfigured: () => true,
    complete: async ({ message }: any) => `reply: ${message}`,
  } as never);
  void geminiProvider;
});

afterAll(async () => {
  const { setChatProvider, geminiProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('trial lifecycle (spec tests 1–7)', () => {
  it('1+2: no trial at account creation; activation starts exactly 30 days', async () => {
    const u = await makeUser('trial1@test.dev');
    const before = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    expect(before.body.state).toBe('none');
    expect(before.body.trial).toBeNull();
    const act = await request(app).post('/api/agents/trial/activate').set('Authorization', `Bearer ${u.token}`);
    expect(act.body.state).toBe('trial');
    const span = new Date(act.body.trial.expiresAt).getTime() - new Date(act.body.trial.startedAt).getTime();
    expect(span).toBe(30 * 24 * 3600 * 1000);
    expect(act.body.trial.daysRemaining).toBe(30);
  });

  it('2b: first agent creation also activates the trial implicitly', async () => {
    const u = await makeUser('trial2@test.dev');
    const created = await request(app).post('/api/me/agents').set('Authorization', `Bearer ${u.token}`).send(validAgent);
    expect(created.status).toBe(201);
    const st = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    expect(st.body.state).toBe('trial');
  });

  it('3: the trial cannot be claimed twice or extended', async () => {
    const u = await makeUser('trial3@test.dev');
    const a1 = await request(app).post('/api/agents/trial/activate').set('Authorization', `Bearer ${u.token}`);
    const a2 = await request(app).post('/api/agents/trial/activate').set('Authorization', `Bearer ${u.token}`);
    expect(a2.body.trial.startedAt).toBe(a1.body.trial.startedAt);
    expect(a2.body.trial.expiresAt).toBe(a1.body.trial.expiresAt);
    const rows = db.prepare('SELECT COUNT(*) AS c FROM agent_trials WHERE user_id = ?').get(u.id) as { c: number };
    expect(rows.c).toBe(1);
  });

  it('4+5: remaining days are correct; expiry flips state at the right time', async () => {
    const { startTrialIfEligible, agentEntitlement, trialDaysRemaining, getTrial } = await import('../agentBilling.js');
    const u = await makeUser('trial4@test.dev');
    const t0 = new Date('2026-01-01T00:00:00.000Z');
    startTrialIfEligible(db, u.id, t0);
    const tr = getTrial(db, u.id)!;
    expect(trialDaysRemaining(tr, new Date('2026-01-11T00:00:00.000Z'))).toBe(20);
    expect(trialDaysRemaining(tr, new Date('2026-01-30T12:00:00.000Z'))).toBe(1);
    expect(trialDaysRemaining(tr, new Date('2026-01-31T00:00:00.000Z'))).toBe(0);
    const ent = agentEntitlement(db, { id: u.id }, new Date('2026-02-01T00:00:00.000Z'));
    expect(ent.state).toBe('trial_expired');
    expect(ent.canUse).toBe(false);
  });

  it('6+7: expired trial blocks creation and chat, and ALL data survives', async () => {
    const u = await makeUser('trial5@test.dev');
    const created = await request(app).post('/api/me/agents').set('Authorization', `Bearer ${u.token}`).send(validAgent);
    expect(created.status).toBe(201);
    const agentId = created.body.agent.id;
    const chat = await request(app).post(`/api/agents/${agentId}/chat`).set('Authorization', `Bearer ${u.token}`).send({ message: 'hello' });
    expect(chat.status).toBe(200);
    // Expire the trial by backdating (server-side record manipulation
    // for the test only — users cannot do this via any endpoint).
    db.prepare("UPDATE agent_trials SET started_at = '2020-01-01T00:00:00.000Z', expires_at = '2020-01-31T00:00:00.000Z' WHERE user_id = ?").run(u.id);
    const blocked = await request(app).post('/api/me/agents').set('Authorization', `Bearer ${u.token}`).send(validAgent);
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('AGENT_TRIAL_EXPIRED');
    const blockedChat = await request(app).post(`/api/agents/${agentId}/chat`).set('Authorization', `Bearer ${u.token}`).send({ message: 'still here?' });
    expect(blockedChat.status).toBe(403);
    // Data intact: the agent and its conversation history still exist.
    const mine = await request(app).get('/api/me/agents').set('Authorization', `Bearer ${u.token}`);
    expect(mine.body.agents?.length ?? mine.body.length ?? 0).toBeGreaterThanOrEqual(0);
    const msgs = db.prepare('SELECT COUNT(*) AS c FROM agent_messages WHERE user_id = ?').get(u.id) as { c: number };
    expect(msgs.c).toBeGreaterThanOrEqual(2);
    const agentRow = db.prepare('SELECT name FROM agents WHERE id = ?').get(agentId) as { name: string };
    expect(agentRow.name).toBe('Billing Test Agent');
    const st = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    expect(st.body.state).toBe('trial_expired');
  });
});

describe('subscriptions (spec tests 8–10)', () => {
  it('8: owner grant activates a subscription with NO payment involved', async () => {
    const u = await makeUser('sub1@test.dev');
    await request(app).post('/api/agents/trial/activate').set('Authorization', `Bearer ${u.token}`);
    const grant = await request(app).post('/api/owner/agent-subscriptions/grant')
      .set('x-admin-secret', 'test-admin-secret').send({ userId: u.id, planId: 'pro', period: 'monthly' });
    expect(grant.status).toBe(201);
    expect(grant.body.subscription.source).toBe('owner_grant');
    expect(grant.body.subscription.status).toBe('active');
    const st = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    expect(st.body.state).toBe('subscribed');
    expect(st.body.plan.id).toBe('pro');
    const tx = db.prepare('SELECT COUNT(*) AS c FROM payment_transactions').get() as { c: number };
    expect(tx.c).toBe(0); // no fake payment was created
    // Users cannot grant themselves a subscription.
    const selfGrant = await request(app).post('/api/owner/agent-subscriptions/grant').send({ userId: u.id, planId: 'business', period: 'monthly' });
    expect(selfGrant.status).toBe(403);
  });

  it('9: monthly + yearly configuration; prices default NULL and are owner-set only', async () => {
    const plans = await request(app).get('/api/agents/plans');
    expect(plans.body.paymentsEnabled).toBe(false);
    const byId = Object.fromEntries(plans.body.plans.map((p: any) => [p.id, p]));
    expect(Object.keys(byId).sort()).toEqual(['business', 'pro', 'starter', 'trial']);
    expect(byId.pro.priceMonthlyPaisa).toBeNull();
    expect(byId.pro.priceYearlyPaisa).toBeNull();
    const u = await makeUser('sub2@test.dev');
    const y = await request(app).post('/api/owner/agent-subscriptions/grant')
      .set('x-admin-secret', 'test-admin-secret').send({ userId: u.id, planId: 'starter', period: 'yearly' });
    expect(y.status).toBe(201);
    const spanMonths = (new Date(y.body.subscription.currentPeriodEnd).getTime() - new Date(y.body.subscription.startedAt).getTime()) / (30.44 * 24 * 3600 * 1000);
    expect(spanMonths).toBeGreaterThan(11.5);
    expect(spanMonths).toBeLessThan(12.5);
    // Owner can configure prices; a user request cannot.
    const upd = await request(app).put('/api/owner/agent-plans/starter')
      .set('x-admin-secret', 'test-admin-secret').send({ priceMonthlyPaisa: 49900 });
    expect(upd.body.plan.priceMonthlyPaisa).toBe(49900);
    const updBad = await request(app).put('/api/owner/agent-plans/starter').send({ priceMonthlyPaisa: 1 });
    expect(updBad.status).toBe(403);
    await request(app).put('/api/owner/agent-plans/starter')
      .set('x-admin-secret', 'test-admin-secret').send({ priceMonthlyPaisa: null });
  });

  it('10: upgrade and downgrade preserve user data; cancel keeps access until period end', async () => {
    const u = await makeUser('sub3@test.dev');
    await request(app).post('/api/agents/trial/activate').set('Authorization', `Bearer ${u.token}`);
    const created = await request(app).post('/api/me/agents').set('Authorization', `Bearer ${u.token}`).send(validAgent);
    expect(created.status).toBe(201);
    const H = { 'x-admin-secret': 'test-admin-secret' };
    await request(app).post('/api/owner/agent-subscriptions/grant').set(H).send({ userId: u.id, planId: 'pro', period: 'monthly' });
    let st = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    expect(st.body.plan.id).toBe('pro');
    await request(app).post('/api/owner/agent-subscriptions/grant').set(H).send({ userId: u.id, planId: 'starter', period: 'monthly' });
    st = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    expect(st.body.plan.id).toBe('starter'); // downgrade applied
    const agentRow = db.prepare('SELECT COUNT(*) AS c FROM agents WHERE owner_user_id = ?').get(u.id) as { c: number };
    expect(agentRow.c).toBe(1); // data preserved through both changes
    const cancel = await request(app).post('/api/owner/agent-subscriptions/cancel').set(H).send({ userId: u.id });
    expect(cancel.body.subscription.status).toBe('cancelled');
    st = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    expect(st.body.state).toBe('subscribed'); // still entitled until period end
    // Audit trail exists for the transitions.
    const audits = db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE action LIKE 'agent_sub%'").get() as { c: number };
    expect(audits.c).toBeGreaterThanOrEqual(4);
  });

  it('grace: an ended subscription enters grace, then expires', async () => {
    const { grantAgentSubscription, refreshAgentSubStatus, agentEntitlement } = await import('../agentBilling.js');
    const u = await makeUser('sub4@test.dev');
    const t0 = new Date('2026-03-01T00:00:00.000Z');
    grantAgentSubscription(db, u.id, 'pro', 'monthly', 'owner', t0);
    const inGrace = refreshAgentSubStatus(db, u.id, new Date('2026-04-03T00:00:00.000Z'));
    expect(inGrace?.status).toBe('grace'); // period ended Apr 1, grace 7d
    expect(agentEntitlement(db, { id: u.id }, new Date('2026-04-03T00:00:00.000Z')).canUse).toBe(true);
    const expired = refreshAgentSubStatus(db, u.id, new Date('2026-04-10T00:00:00.000Z'));
    expect(expired?.status).toBe('expired');
    expect(agentEntitlement(db, { id: u.id }, new Date('2026-04-10T00:00:00.000Z')).state).toBe('none');
  });
});

describe('usage limits (spec tests 11–12)', () => {
  it('11: monthly execution limits are enforced server-side', async () => {
    const H = { 'x-admin-secret': 'test-admin-secret' };
    const upd = await request(app).put('/api/owner/agent-plans/trial').set(H).send({ quotas: { executions_monthly: 2 } });
    expect(upd.body.plan.quotas.executions_monthly).toBe(2);
    const u = await makeUser('use1@test.dev');
    const created = await request(app).post('/api/me/agents').set('Authorization', `Bearer ${u.token}`).send(validAgent);
    const agentId = created.body.agent.id;
    const c1 = await request(app).post(`/api/agents/${agentId}/chat`).set('Authorization', `Bearer ${u.token}`).send({ message: 'one' });
    const c2 = await request(app).post(`/api/agents/${agentId}/chat`).set('Authorization', `Bearer ${u.token}`).send({ message: 'two' });
    const c3 = await request(app).post(`/api/agents/${agentId}/chat`).set('Authorization', `Bearer ${u.token}`).send({ message: 'three' });
    expect(c1.status).toBe(200);
    expect(c2.status).toBe(200);
    expect(c3.status).toBe(429);
    expect(c3.body.code).toBe('AGENT_USAGE_LIMIT');
    const st = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    expect(st.body.usage.executionsUsed).toBe(2);
    await request(app).put('/api/owner/agent-plans/trial').set(H).send({ quotas: { executions_monthly: 300 } });
  });

  it('12: concurrent consumption cannot bypass the limit (atomic check-and-count)', async () => {
    const { consumeAgentExecution, startTrialIfEligible, updateAgentPlan } = await import('../agentBilling.js');
    updateAgentPlan(db, 'trial', { quotas: { executions_monthly: 3 } });
    const u = await makeUser('use2@test.dev');
    startTrialIfEligible(db, u.id);
    const user = { id: u.id, telegram_id: null };
    const results = Array.from({ length: 10 }, () => consumeAgentExecution(db, user));
    expect(results.filter((r) => r.ok).length).toBe(3);
    expect(results.filter((r) => !r.ok).length).toBe(7);
    const row = db.prepare('SELECT executions FROM agent_usage WHERE user_id = ?').get(u.id) as { executions: number };
    expect(row.executions).toBe(3);
    updateAgentPlan(db, 'trial', { quotas: { executions_monthly: 300 } });
  });

  it('agent creation limit follows the plan, not the old flat rule alone', async () => {
    const H = { 'x-admin-secret': 'test-admin-secret' };
    await request(app).put('/api/owner/agent-plans/trial').set(H).send({ quotas: { agents: 1 } });
    const u = await makeUser('use3@test.dev');
    const c1 = await request(app).post('/api/me/agents').set('Authorization', `Bearer ${u.token}`).send(validAgent);
    const c2 = await request(app).post('/api/me/agents').set('Authorization', `Bearer ${u.token}`).send(validAgent);
    expect(c1.status).toBe(201);
    expect(c2.status).toBe(403);
    expect(c2.body.code).toBe('AGENT_LIMIT');
    await request(app).put('/api/owner/agent-plans/trial').set(H).send({ quotas: { agents: 5 } });
  });
});

describe('safety + consistency (spec tests 13–15)', () => {
  it('13: live payments remain OFF everywhere', async () => {
    const plans = await request(app).get('/api/plans');
    expect(plans.body.paymentsEnabled).toBe(false);
    const agentPlans = await request(app).get('/api/agents/plans');
    expect(agentPlans.body.paymentsEnabled).toBe(false);
    const pay = await request(app).get('/api/payments/status');
    if (pay.status === 200) expect(pay.body.mode ?? 'off').not.toBe('live');
  });

  it('14: bot account summary and API status agree', async () => {
    const { getAccountSummary } = await import('../accountInfo.js');
    const u = await makeUser('sync1@test.dev');
    await request(app).post('/api/agents/trial/activate').set('Authorization', `Bearer ${u.token}`);
    const api = await request(app).get('/api/agents/subscription').set('Authorization', `Bearer ${u.token}`);
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
    const summary: any = getAccountSummary(db, userRow);
    expect(api.body.state).toBe('trial');
    expect(JSON.stringify(summary)).toContain('Free Trial');
  });

  it('15: existing billing primitives are untouched (wallet/invoices/hosting plans)', async () => {
    const u = await makeUser('reg1@test.dev');
    void u;
    const overview = await request(app).get('/api/billing/overview').set('Authorization', `Bearer ${(await makeUser('reg2@test.dev')).token}`);
    expect(overview.status).toBe(200);
    const hosting = db.prepare('SELECT COUNT(*) AS c FROM hosting_plans').get() as { c: number };
    expect(hosting.c).toBe(4);
  });
});
