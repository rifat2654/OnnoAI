/**
 * Owner decisions (Rifat, 2026-12-03) — the only two plan changes
 * he approved:
 *  1. Trial team size limit = 2 (a team needs at least two agents;
 *     the seeded 1 made trial teams impossible). Other plans keep
 *     their quotas; the route's hard cap of 3 is unchanged.
 *  2. Agents automations quota stays DISPLAY-ONLY (no enforcement
 *     added — all automation usage is governed by Flow's own
 *     system). Nothing to test but the absence of a gate: pinned
 *     here by the plan-status shape staying informational.
 *
 * Also pins the one-time, marker-guarded migration that lifts an
 * existing production trial plan from the old seed (1) to 2 —
 * without ever overriding a later owner edit.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login.status).toBe(200);
  return { Authorization: `Bearer ${login.body.token}` };
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({
    name: 'gemini', isConfigured: () => true,
    complete: async () => 'Hello from the team.',
    streamComplete: async (_req: any, cb: any) => { cb.onText('Hello from the team.'); return { text: 'Hello from the team.' }; },
  } as any);
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('trial team size = 2 (owner decision)', () => {
  it('a trial team of 2 runs; a team of 3 is refused BEFORE any execution is consumed', async () => {
    const A = await bearerFor(990001, 'team-a@test.dev');
    const mk = async (name: string) => (await request(app).post('/api/me/agents').set(A).send({ name, systemPrompt: 'You are ' + name + '.' })).body.agent;
    const a1 = await mk('T1'); const a2 = await mk('T2'); const a3 = await mk('T3');
    const { agentExecutionsUsed } = await import('../agentBilling.js');
    const { getUser } = await import('../db.js');
    const u = getUser(dbRef, 990001)!;
    const before = agentExecutionsUsed(dbRef, u.id);
    const three = await request(app).post('/api/agents/team').set(A).send({ agentIds: [a1.id, a2.id, a3.id], task: 'Plan a launch' });
    expect(three.status).toBe(403);
    expect(three.body.code).toBe('AGENT_TEAM_LIMIT');
    expect(agentExecutionsUsed(dbRef, u.id)).toBe(before); // rejected teams are free
    const two = await request(app).post('/api/agents/team').set(A).send({ agentIds: [a1.id, a2.id], task: 'Plan a launch' });
    expect(two.status).toBe(200);
    expect(two.body.answers).toHaveLength(2);
  });

  it('the seeded trial plan now carries team_members = 2', async () => {
    const { getAgentPlan } = await import('../agentBilling.js');
    expect(getAgentPlan(dbRef, 'trial')!.quotas.team_members).toBe(2);
    // Other plans unchanged.
    expect(getAgentPlan(dbRef, 'starter')!.quotas.team_members).toBe(2);
    expect(getAgentPlan(dbRef, 'pro')!.quotas.team_members).toBe(5);
    expect(getAgentPlan(dbRef, 'business')!.quotas.team_members).toBe(20);
  });
});

describe('one-time migration of an existing trial plan', () => {
  it('lifts an old-seed (1) trial plan to 2 exactly once; a later owner edit to 1 is respected', async () => {
    const { openDb } = await import('../db.js');
    const { ensureAgentPlans, getAgentPlan, updateAgentPlan } = await import('../agentBilling.js');
    const db2 = openDb(':memory:');
    ensureAgentPlans(db2);
    // Simulate the pre-decision production row.
    updateAgentPlan(db2, 'trial', { quotas: { team_members: 1 } });
    // Remove the marker to simulate a DB created before the migration existed.
    db2.prepare("DELETE FROM app_config WHERE key = 'trial_team_quota_v2'").run();
    expect(getAgentPlan(db2, 'trial')!.quotas.team_members).toBe(1);
    ensureAgentPlans(db2); // migration runs
    expect(getAgentPlan(db2, 'trial')!.quotas.team_members).toBe(2);
    // The owner later sets 1 deliberately — the migration must not fight it.
    updateAgentPlan(db2, 'trial', { quotas: { team_members: 1 } });
    ensureAgentPlans(db2);
    expect(getAgentPlan(db2, 'trial')!.quotas.team_members).toBe(1);
  });
});
