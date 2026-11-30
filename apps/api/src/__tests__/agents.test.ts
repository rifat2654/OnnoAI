import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = 'test-admin-secret';

let app: any;
let dbRef: any;
const SECRET = { 'x-admin-secret': 'test-admin-secret' };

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
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('Onno Agents platform', () => {
  it('owner CRUD: secret required, draft hidden, publish lists — and the system prompt never leaks publicly', async () => {
    expect((await request(app).get('/api/owner/agents')).status).toBe(403);
    expect((await request(app).get('/api/agents')).body.agents).toEqual([]);

    const bad = await request(app).post('/api/owner/agents').set(SECRET).send({ name: 'NoPrompt' });
    expect(bad.status).toBe(400);

    const created = await request(app).post('/api/owner/agents').set(SECRET)
      .send({ name: 'Study Helper', icon: '📚', category: 'Education', description: 'Helps you study', systemPrompt: 'SECRET PROMPT' });
    expect(created.status).toBe(201);
    const id = created.body.agent.id;
    expect(created.body.agent.status).toBe('draft');
    expect((await request(app).get('/api/agents')).body.agents).toEqual([]);
    expect((await request(app).get(`/api/agents/${id}`)).status).toBe(404);

    const pub = await request(app).post(`/api/owner/agents/${id}/publish`).set(SECRET);
    expect(pub.body.agent.status).toBe('published');
    const list = await request(app).get('/api/agents');
    expect(list.body.agents).toHaveLength(1);
    expect(list.body.agents[0].name).toBe('Study Helper');
    expect(JSON.stringify(list.body)).not.toContain('SECRET PROMPT');
    const one = await request(app).get(`/api/agents/${id}`);
    expect(one.status).toBe(200);
    expect(JSON.stringify(one.body)).not.toContain('SECRET PROMPT');

    const unpub = await request(app).post(`/api/owner/agents/${id}/unpublish`).set(SECRET);
    expect(unpub.body.agent.status).toBe('draft');
    expect((await request(app).get('/api/agents')).body.agents).toEqual([]);
    await request(app).post(`/api/owner/agents/${id}/publish`).set(SECRET);
  });

  it('chat: honest AI_NOT_CONNECTED when no provider is configured; nothing is stored', async () => {
    const { setChatProvider } = await import('../chatProvider.js');
    setChatProvider({ name: 'none', isConfigured: () => false, complete: async () => { throw new Error('must not be called'); } });
    const A = await bearerFor(880001, 'agent-a@gmail.com');
    const list = await request(app).get('/api/agents');
    const id = list.body.agents[0].id;

    expect((await request(app).get(`/api/agents/${id}/messages`)).status).toBe(401);
    const chat = await request(app).post(`/api/agents/${id}/chat`).set(A).send({ message: 'Hello!' });
    expect(chat.status).toBe(503);
    expect(chat.body.code).toBe('AI_NOT_CONNECTED');
    const msgs = await request(app).get(`/api/agents/${id}/messages`).set(A);
    expect(msgs.body.messages).toEqual([]);
    expect(msgs.body.messageCount).toBe(0);
  });

  it('chat with a configured provider: replies stored per user, history private, counts real, clear works', async () => {
    const { setChatProvider } = await import('../chatProvider.js');
    setChatProvider({
      name: 'fake', isConfigured: () => true,
      complete: async ({ systemPrompt, message }) => `reply[${systemPrompt ? 'sys' : 'nosys'}]: ${message}`,
    });
    const A = await bearerFor(880002, 'agent-b@gmail.com');
    const B = await bearerFor(880003, 'agent-c@gmail.com');
    const list = await request(app).get('/api/agents');
    const id = list.body.agents[0].id;

    const c1 = await request(app).post(`/api/agents/${id}/chat`).set(A).send({ message: 'Hi there' });
    expect(c1.status).toBe(200);
    expect(c1.body.reply).toContain('Hi there');
    expect(c1.body.messageCount).toBe(2);

    const hA = await request(app).get(`/api/agents/${id}/messages`).set(A);
    expect(hA.body.messages.map((m: any) => m.role)).toEqual(['user', 'assistant']);
    const hB = await request(app).get(`/api/agents/${id}/messages`).set(B);
    expect(hB.body.messages).toEqual([]); // B cannot see A's history

    const del = await request(app).delete(`/api/agents/${id}/messages`).set(A);
    expect(del.body.ok).toBe(true);
    expect((await request(app).get(`/api/agents/${id}/messages`).set(A)).body.messageCount).toBe(0);
  });

  it('temporary provider failure (503): honest AI_TEMPORARILY_UNAVAILABLE, duplicate sends store nothing', async () => {
    const { setChatProvider, GeminiError } = await import('../chatProvider.js');
    setChatProvider({
      name: 'busy', isConfigured: () => true,
      complete: async () => { throw new GeminiError(503, 'This model is currently experiencing high demand.'); },
    });
    const A = await bearerFor(880006, 'agent-f@gmail.com');
    const list = await request(app).get('/api/agents');
    const id = list.body.agents[0].id;
    for (let i = 0; i < 2; i++) {
      const r = await request(app).post(`/api/agents/${id}/chat`).set(A).send({ message: 'Hello?' });
      expect(r.status).toBe(503);
      expect(r.body.code).toBe('AI_TEMPORARILY_UNAVAILABLE');
    }
    const msgs = await request(app).get(`/api/agents/${id}/messages`).set(A);
    expect(msgs.body.messages).toEqual([]); // failed requests stored nothing — no phantom history, no charge possible
    expect(msgs.body.messageCount).toBe(0);
  });

  it('user-private agents: creator can open and chat; everyone else gets 404; /api/me/agents lists only mine', async () => {
    const { createUserAgent } = await import('../db.js');
    const { setChatProvider } = await import('../chatProvider.js');
    setChatProvider({ name: 'fake', isConfigured: () => true, complete: async ({ message }) => 'echo: ' + message });
    const A = await bearerFor(880004, 'agent-d@gmail.com');
    const B = await bearerFor(880005, 'agent-e@gmail.com');
    expect((await request(app).get('/api/me/agents').set(A)).body.agents).toEqual([]);

    const aRow = dbRef.prepare('SELECT id FROM users WHERE telegram_id = ?').get(880004) as { id: number };
    const priv = createUserAgent(dbRef, aRow.id, { name: 'My Private Agent', systemPrompt: 'Be brief.' });
    expect(priv.visibility).toBe('private');

    // Not in the public catalog, invisible to B, visible to its creator.
    const pub = await request(app).get('/api/agents');
    expect(pub.body.agents.find((x: any) => x.id === priv.id)).toBeUndefined();
    expect((await request(app).get(`/api/agents/${priv.id}`)).status).toBe(404);
    expect((await request(app).get(`/api/agents/${priv.id}/messages`).set(B)).status).toBe(404);
    const mine = await request(app).get('/api/me/agents').set(A);
    expect(mine.body.agents.map((x: any) => x.id)).toEqual([priv.id]);
    expect((await request(app).get('/api/me/agents').set(B)).body.agents).toEqual([]);

    // Creator can chat with it (fake provider still configured from previous test).
    const chat = await request(app).post(`/api/agents/${priv.id}/chat`).set(A).send({ message: 'ping' });
    expect(chat.status).toBe(200);
    expect(chat.body.reply).toContain('ping');
    const chatB = await request(app).post(`/api/agents/${priv.id}/chat`).set(B).send({ message: 'ping' });
    expect(chatB.status).toBe(404);
  });
});
