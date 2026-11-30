import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = 'test-admin-secret';

let app: any;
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
  const db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
  const { setChatProvider } = await import('../chatProvider.js');
  // Echo provider: the reply reveals exactly how much context it received.
  setChatProvider({
    name: 'gemini', isConfigured: () => true,
    complete: async (req: any) => `ctx:${req.history.length}`,
  } as any);
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('Chat conversations (Smart Header ⋮ menu backend)', () => {
  it('full lifecycle: legacy backfill, new chat isolation, history list, scoped delete safety', async () => {
    const A = await bearerFor(101, 'a101@test.dev');
    const B = await bearerFor(102, 'b102@test.dev');
    const created = await request(app).post('/api/owner/agents').set(SECRET)
      .send({ name: 'Conv Agent', icon: '🧪', category: 'Test', description: 'd', systemPrompt: 'You are a test agent.' });
    const id = created.body.agent.id;
    await request(app).post(`/api/owner/agents/${id}/publish`).set(SECRET);

    // 1) First chat (no conversationId) — legacy flow, lands in the active conversation.
    const c1 = await request(app).post(`/api/agents/${id}/chat`).set(A).send({ message: 'hello' });
    expect(c1.status).toBe(200);
    expect(c1.body.reply).toBe('ctx:0');
    const conv1 = c1.body.conversationId;
    expect(typeof conv1).toBe('number');

    const msgs = await request(app).get(`/api/agents/${id}/messages`).set(A);
    expect(msgs.body.conversationId).toBe(conv1);
    expect(msgs.body.messages).toHaveLength(2);

    // 2) History list shows the one conversation with preview + count.
    let list = await request(app).get(`/api/agents/${id}/conversations`).set(A);
    expect(list.body.conversations).toHaveLength(1);
    expect(list.body.conversations[0]).toMatchObject({ id: conv1, messageCount: 2, preview: 'hello', active: true });

    // 3) New Chat: a fresh conversation; old history untouched.
    const nc = await request(app).post(`/api/agents/${id}/conversations`).set(A);
    expect(nc.status).toBe(201);
    const conv2 = nc.body.conversation.id;
    expect(conv2).not.toBe(conv1);
    expect((await request(app).get(`/api/agents/${id}/conversations/${conv2}/messages`).set(A)).body.messages).toHaveLength(0);
    expect((await request(app).get(`/api/agents/${id}/conversations/${conv1}/messages`).set(A)).body.messages).toHaveLength(2);

    // 4) Context isolation: chatting in the new conversation sees NO old context…
    const c2 = await request(app).post(`/api/agents/${id}/chat`).set(A).send({ message: 'fresh start', conversationId: conv2 });
    expect(c2.body.reply).toBe('ctx:0');
    // …and chatting in the old one still sees its own history.
    const c3 = await request(app).post(`/api/agents/${id}/chat`).set(A).send({ message: 'again', conversationId: conv1 });
    expect(c3.body.reply).toBe('ctx:2');

    // 5) Cross-user safety: B cannot read, post into, or delete A's conversations.
    expect((await request(app).get(`/api/agents/${id}/conversations/${conv1}/messages`).set(B)).status).toBe(404);
    expect((await request(app).post(`/api/agents/${id}/chat`).set(B).send({ message: 'intrude', conversationId: conv1 })).status).toBe(404);
    expect((await request(app).delete(`/api/agents/${id}/conversations/${conv1}`).set(B)).status).toBe(404);
    const bList = await request(app).get(`/api/agents/${id}/conversations`).set(B);
    expect(bList.body.conversations.every((c: any) => c.messageCount === 0)).toBe(true);

    // 6) Delete Current Chat deletes ONLY that conversation.
    expect((await request(app).delete(`/api/agents/${id}/conversations/${conv2}`).set(A)).status).toBe(200);
    expect((await request(app).get(`/api/agents/${id}/conversations/${conv2}/messages`).set(A)).status).toBe(404);
    expect((await request(app).get(`/api/agents/${id}/conversations/${conv1}/messages`).set(A)).body.messages).toHaveLength(4);
    expect((await request(app).get(`/api/agents/${id}`)).status).toBe(200); // the agent itself is untouched
    expect((await request(app).delete(`/api/agents/${id}/conversations/999999`).set(A)).status).toBe(404);

    // 7) Legacy clear-all endpoint still clears everything for this user+agent.
    expect((await request(app).delete(`/api/agents/${id}/messages`).set(A)).status).toBe(200);
    expect((await request(app).get(`/api/agents/${id}/messages`).set(A)).body.messages).toHaveLength(0);
  });

  it('unauthenticated access is rejected', async () => {
    const created = await request(app).post('/api/owner/agents').set(SECRET)
      .send({ name: 'Guard Agent', icon: '🛡️', category: 'Test', description: 'd', systemPrompt: 'x' });
    const id = created.body.agent.id;
    await request(app).post(`/api/owner/agents/${id}/publish`).set(SECRET);
    expect((await request(app).get(`/api/agents/${id}/conversations`)).status).toBe(401);
    expect((await request(app).post(`/api/agents/${id}/conversations`)).status).toBe(401);
    expect((await request(app).delete(`/api/agents/${id}/conversations/1`)).status).toBe(401);
  });
});
