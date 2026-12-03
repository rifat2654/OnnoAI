/**
 * Agents Stage 2, Step 4 — plan-based limits for the resources
 * that exist: the kb_docs quota (documents attached across ALL of
 * a user's agents) is enforced at the attach path, the billing
 * status reports KB usage, and an expired trial blocks attaching
 * like it blocks creation. The personal Knowledge Base itself is
 * NOT metered by Agents plans (only agent attachments are) — a
 * user can always ingest their own documents.
 *
 * (team_members + automations quotas have no enforceable Agents
 * resource yet — see STAGE2_PROGRESS.md step 4 notes.)
 */
import { describe, it, expect, beforeAll } from 'vitest';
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

async function seedKbDoc(telegramId: number, title: string): Promise<number> {
  const { getUser, createFile } = await import('../db.js');
  const { ingestDocument } = await import('../kb.js');
  const u = getUser(dbRef, telegramId)!;
  const text = `${title} — attachable content with several words for retrieval.`;
  const f = createFile(dbRef, { userId: u.id, kind: 'document', originalName: title + '.txt', mime: 'text/plain', size: text.length, storageName: 's4-' + telegramId + '-' + Math.random().toString(36).slice(2), extractedText: text });
  return ingestDocument(dbRef, u.id, f).id;
}

async function makeAgent(auth: any, name: string) {
  const r = await request(app).post('/api/me/agents').set(auth).send({ name, systemPrompt: 'You are a test agent.' });
  expect(r.status).toBe(201);
  return r.body.agent;
}

async function setTrialKbQuota(n: number) {
  const { getAgentPlan } = await import('../agentBilling.js');
  const plan = getAgentPlan(dbRef, 'trial')!;
  const quotas = { ...plan.quotas, kb_docs: n };
  dbRef.prepare('UPDATE agent_plans SET quotas_json = ? WHERE id = ?').run(JSON.stringify(quotas), 'trial');
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
});

describe('kb_docs plan quota', () => {
  it('counts attachments across ALL agents; replacing one agent\'s set does not double-count', async () => {
    await setTrialKbQuota(2);
    const A = await bearerFor(940001, 's4-a@test.dev');
    const a1 = await makeAgent(A, 'One');
    const a2 = await makeAgent(A, 'Two');
    const d1 = await seedKbDoc(940001, 'D1');
    const d2 = await seedKbDoc(940001, 'D2');
    const d3 = await seedKbDoc(940001, 'D3');

    expect((await request(app).put(`/api/me/agents/${a1.id}/kb`).set(A).send({ documentIds: [d1, d2] })).status).toBe(200);
    // Re-attaching the SAME set to the same agent stays at 2 — allowed.
    expect((await request(app).put(`/api/me/agents/${a1.id}/kb`).set(A).send({ documentIds: [d1, d2] })).status).toBe(200);
    // A third document on ANOTHER agent crosses the plan total of 2.
    const over = await request(app).put(`/api/me/agents/${a2.id}/kb`).set(A).send({ documentIds: [d3] });
    expect(over.status).toBe(403);
    expect(over.body.code).toBe('AGENT_KB_LIMIT');
    // Shrinking agent 1 frees room; then agent 2 may attach.
    expect((await request(app).put(`/api/me/agents/${a1.id}/kb`).set(A).send({ documentIds: [d1] })).status).toBe(200);
    expect((await request(app).put(`/api/me/agents/${a2.id}/kb`).set(A).send({ documentIds: [d3] })).status).toBe(200);
    await setTrialKbQuota(10);
  });

  it('billing status reports KB usage + limit', async () => {
    const A = await bearerFor(940011, 's4-b@test.dev');
    const a1 = await makeAgent(A, 'Metered');
    const d1 = await seedKbDoc(940011, 'M1');
    await request(app).put(`/api/me/agents/${a1.id}/kb`).set(A).send({ documentIds: [d1] });
    const sub = await request(app).get('/api/agents/subscription').set(A);
    expect(sub.status).toBe(200);
    expect(sub.body.usage.kbDocsUsed).toBe(1);
    expect(sub.body.usage.kbDocsLimit).toBe(10);
  });

  it('an expired trial blocks attaching (AGENT_TRIAL_EXPIRED), but the data stays readable', async () => {
    const { getUser } = await import('../db.js');
    const A = await bearerFor(940021, 's4-c@test.dev');
    const a1 = await makeAgent(A, 'Expiring');
    const d1 = await seedKbDoc(940021, 'E1');
    const u = getUser(dbRef, 940021)!;
    dbRef.prepare("UPDATE agent_trials SET expires_at = '2020-01-01 00:00:00' WHERE user_id = ?").run(u.id);
    const put = await request(app).put(`/api/me/agents/${a1.id}/kb`).set(A).send({ documentIds: [d1] });
    expect(put.status).toBe(403);
    expect(put.body.code).toBe('AGENT_TRIAL_EXPIRED');
    const get = await request(app).get(`/api/me/agents/${a1.id}/kb`).set(A);
    expect(get.status).toBe(200); // reading existing state is never blocked
  });

  it('personal KB ingestion is NOT gated by the Agents quota', async () => {
    await setTrialKbQuota(0); // even a zero agent-KB quota…
    const A = await bearerFor(940031, 's4-d@test.dev');
    const docId = await seedKbDoc(940031, 'Personal'); // …ingesting a personal document works
    expect(docId).toBeGreaterThan(0);
    const list = await request(app).get('/api/kb/documents').set(A);
    expect(list.body.documents.map((d: any) => d.id)).toContain(docId);
    await setTrialKbQuota(10);
  });
});
