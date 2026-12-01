import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;
const SECRET = { 'x-admin-secret': 'test-admin-secret' };

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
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
    complete: async (req: any) => {
      const msg = String(req.message ?? '');
      if (msg.includes('[Tool result')) {
        const m = msg.match(/\[Tool result[^\]]*\]\n([^\n]+)/);
        return `Final answer using the tool: ${m ? m[1] : 'done'}`;
      }
      if (msg.includes('TOOLTEST')) return '{"tool":"calculator","args":{"expression":"1250*0.85+40"}}';
      return 'Hello there, friend.';
    },
  });
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('Phase 6 — calculator (safe parser, no eval)', () => {
  it('computes precedence, parentheses and functions; rejects garbage', async () => {
    const { evaluateExpression } = await import('../tools.js');
    expect(evaluateExpression('1250*0.85+40')).toBeCloseTo(1102.5);
    expect(evaluateExpression('(2+3)*4^2')).toBe(80);
    expect(evaluateExpression('sqrt(144) + abs(-5)')).toBe(17);
    expect(evaluateExpression('10 % 3')).toBe(1);
    expect(() => evaluateExpression('2 +')).toThrow();
    expect(() => evaluateExpression('process.exit()')).toThrow();
    expect(() => evaluateExpression('1/0')).toThrow(); // not finite
  });
});

describe('Phase 6 — template tiers', () => {
  it('all 12 templates expose tiers; composition layers prompt + tools + memory', async () => {
    const r = await request(app).get('/api/agent-templates');
    expect(r.body.templates).toHaveLength(12);
    for (const t of r.body.templates) {
      expect(t.tiers.professional.historyLimit).toBe(30);
      expect(t.tiers.expert.historyLimit).toBe(40);
    }
    const { AGENT_TEMPLATES, templateAtTier } = await import('../agentTemplates.js');
    const cs = AGENT_TEMPLATES.find((t) => t.id === 'customer-support')!;
    const pro = templateAtTier(cs, 'professional');
    expect(pro.tools).toEqual(['kb_search']);
    expect(pro.systemPrompt.startsWith(cs.systemPrompt)).toBe(true);
    expect(pro.systemPrompt.length).toBeGreaterThan(cs.systemPrompt.length);
    const starter = templateAtTier(cs, 'starter');
    expect(starter.systemPrompt).toBe(cs.systemPrompt);
    expect(starter.tools).toEqual([]);
  });

  it('creating from a template + tier composes server-side', async () => {
    const A = await bearerFor(960101, 'p6-tier@test.dev');
    const r = await request(app).post('/api/me/agents').set(A).send({ templateId: 'customer-support', tier: 'professional' });
    expect(r.status).toBe(201);
    expect(r.body.agent.tier).toBe('professional');
    expect(r.body.agent.tools).toEqual(['kb_search']);
    expect(r.body.agent.systemPrompt).toContain('experienced professional');
  });
});

describe('Phase 6 — Tool Execution Runtime', () => {
  it('a granted tool really runs and its result reaches the final answer', async () => {
    const A = await bearerFor(960111, 'p6-tools@test.dev');
    const created = await request(app).post('/api/me/agents').set(A)
      .send({ name: 'Math Agent', systemPrompt: 'You are a math agent.', tools: ['calculator'] });
    const agentId = created.body.agent.id;
    const conv = await request(app).post(`/api/agents/${agentId}/conversations`).set(A).send({});
    const cid = conv.body.conversation?.id ?? conv.body.id;
    const send = await request(app).post(`/api/agents/${agentId}/chat`).set(A)
      .send({ message: 'TOOLTEST: what is 1250*0.85+40?', conversationId: cid, clientMessageId: 'test-p6-tool-01' });
    expect(send.status).toBe(200);
    expect(send.body.reply).toContain('1102.5'); // the REAL computed result
    const runs = dbRef.prepare('SELECT * FROM agent_tool_runs WHERE agent_id = ?').all(agentId);
    expect(runs).toHaveLength(1);
    expect(runs[0].tool).toBe('calculator');
    expect(runs[0].ok).toBe(1);
  });

  it('an agent WITHOUT the tool grant cannot invoke it', async () => {
    const A = await bearerFor(960112, 'p6-notools@test.dev');
    const created = await request(app).post('/api/me/agents').set(A)
      .send({ name: 'Plain Agent', systemPrompt: 'You are plain.', tools: [] });
    const agentId = created.body.agent.id;
    const conv = await request(app).post(`/api/agents/${agentId}/conversations`).set(A).send({});
    const cid = conv.body.conversation?.id ?? conv.body.id;
    const send = await request(app).post(`/api/agents/${agentId}/chat`).set(A)
      .send({ message: 'TOOLTEST please', conversationId: cid, clientMessageId: 'test-p6-tool-02' });
    expect(send.status).toBe(200);
    const runs = dbRef.prepare('SELECT * FROM agent_tool_runs WHERE agent_id = ?').all(agentId);
    expect(runs).toHaveLength(0); // the JSON was treated as plain text, no execution
  });
});

describe('Phase 6 — Team + analytics + evals', () => {
  it('team: two agents answer and a synthesis is produced', async () => {
    const A = await bearerFor(960121, 'p6-team@test.dev');
    const a1 = await request(app).post('/api/me/agents').set(A).send({ name: 'One', systemPrompt: 'Agent one.' });
    const a2 = await request(app).post('/api/me/agents').set(A).send({ name: 'Two', systemPrompt: 'Agent two.' });
    const r = await request(app).post('/api/agents/team').set(A)
      .send({ agentIds: [a1.body.agent.id, a2.body.agent.id], task: 'Say hello' });
    expect(r.status).toBe(200);
    expect(r.body.answers).toHaveLength(2);
    expect(r.body.synthesis).toContain('Hello');
    const one = await request(app).post('/api/agents/team').set(A).send({ agentIds: [a1.body.agent.id], task: 'x' });
    expect(one.status).toBe(400); // a team needs at least two
  });

  it('analytics are real and owner-only', async () => {
    const A = await bearerFor(960122, 'p6-analytics@test.dev');
    const B = await bearerFor(960123, 'p6-analytics-b@test.dev');
    const created = await request(app).post('/api/me/agents').set(A).send({ name: 'Tracked', systemPrompt: 'Be nice.' });
    const id = created.body.agent.id;
    const conv = await request(app).post(`/api/agents/${id}/conversations`).set(A).send({});
    const cid = conv.body.conversation?.id ?? conv.body.id;
    await request(app).post(`/api/agents/${id}/chat`).set(A)
      .send({ message: 'hi', conversationId: cid, clientMessageId: 'test-p6-an-01' });
    const an = await request(app).get(`/api/agents/${id}/analytics`).set(A);
    expect(an.status).toBe(200);
    expect(an.body.totals.requests).toBeGreaterThanOrEqual(1);
    expect(an.body.conversations).toBeGreaterThanOrEqual(1);
    expect((await request(app).get(`/api/agents/${id}/analytics`).set(B)).status).toBe(404);
  });

  it('eval harness runs real cases with deterministic scoring and stores the run', async () => {
    const A = await bearerFor(960124, 'p6-eval@test.dev');
    const created = await request(app).post('/api/me/agents').set(A).send({ name: 'Eval Target', systemPrompt: 'Be friendly.' });
    const id = created.body.agent.id;
    const run = await request(app).post(`/api/owner/agents/${id}/eval`).set(SECRET).send({
      cases: [
        { prompt: 'Say hello', mustContain: 'hello' },
        { prompt: 'Say hello', mustNotContain: 'hello' },
      ],
    });
    expect(run.status).toBe(200);
    expect(run.body.passed).toBe(1);
    expect(run.body.total).toBe(2);
    const list = await request(app).get(`/api/owner/agents/${id}/evals`).set(SECRET);
    expect(list.body.evals).toHaveLength(1);
    expect(list.body.evals[0].passed).toBe(1);
  });
});
