/**
 * Agents Stage 2, Step 3 — Per-Agent Knowledge Base, Agent
 * Duplication, Model Picker.
 *
 * Pins: KB links are owner-validated and scope BOTH the chat
 * prompt augmentation and the kb_search tool; an agent's knowledge
 * belongs to the agent (a published agent answers from its owner's
 * attached documents for every chatter, and a chatter's own KB
 * never leaks into someone else's agent); duplication copies the
 * configuration + owned KB links but never conversations, passes
 * through the same creation gate as a fresh agent, and cannot
 * copy the system agent; the user builder's model must be a
 * registry-eligible model while the Owner Dashboard's free-text
 * model field keeps working.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;
const SECRET = { 'x-admin-secret': ['test', 'admin', 'secret'].join('-') };

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login.status).toBe(200);
  return { Authorization: `Bearer ${login.body.token}` };
}

async function seedKbDoc(telegramId: number, title: string, text: string): Promise<number> {
  const { getUser, createFile } = await import('../db.js');
  const { ingestDocument } = await import('../kb.js');
  const u = getUser(dbRef, telegramId)!;
  const f = createFile(dbRef, { userId: u.id, kind: 'document', originalName: title + '.txt', mime: 'text/plain', size: text.length, storageName: 'seed-' + telegramId + '-' + Math.random().toString(36).slice(2), extractedText: text });
  return ingestDocument(dbRef, u.id, f).id;
}

async function makeAgent(auth: any, body: any) {
  const r = await request(app).post('/api/me/agents').set(auth).send({ name: 'Agent', systemPrompt: 'You are a test agent.', ...body });
  expect(r.status).toBe(201);
  return r.body.agent;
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

describe('Per-Agent KB — link management', () => {
  it('attach/list/detach round-trip; foreign doc ids are dropped, never linked', async () => {
    const A = await bearerFor(930001, 's3-a@test.dev');
    const B = await bearerFor(930002, 's3-b@test.dev');
    const agent = await makeAgent(A, { name: 'KB Agent' });
    const docA = await seedKbDoc(930001, 'A FAQ', 'The refund window is 45 days for members.');
    const docB = await seedKbDoc(930002, 'B Secret', 'B private launch plan.');

    const before = await request(app).get(`/api/me/agents/${agent.id}/kb`).set(A);
    expect(before.status).toBe(200);
    expect(before.body.attached).toEqual([]);
    expect(before.body.available.map((d: any) => d.id)).toContain(docA);
    expect(before.body.available.map((d: any) => d.id)).not.toContain(docB);

    const put = await request(app).put(`/api/me/agents/${agent.id}/kb`).set(A).send({ documentIds: [docA, docB, 999999] });
    expect(put.status).toBe(200);
    expect(put.body.attachedIds).toEqual([docA]); // B's doc + the unknown id dropped

    const after = await request(app).get(`/api/me/agents/${agent.id}/kb`).set(A);
    expect(after.body.attached.map((d: any) => d.id)).toEqual([docA]);

    const detach = await request(app).put(`/api/me/agents/${agent.id}/kb`).set(A).send({ documentIds: [] });
    expect(detach.body.attachedIds).toEqual([]);
  });

  it("another user's agent KB is a 404, and deleting a KB doc removes its links", async () => {
    const A = await bearerFor(930011, 's3-c@test.dev');
    const B = await bearerFor(930012, 's3-d@test.dev');
    const agent = await makeAgent(A, { name: 'Owned' });
    const doc = await seedKbDoc(930011, 'Doc', 'Some attachable content here.');
    await request(app).put(`/api/me/agents/${agent.id}/kb`).set(A).send({ documentIds: [doc] });
    expect((await request(app).get(`/api/me/agents/${agent.id}/kb`).set(B)).status).toBe(404);
    expect((await request(app).put(`/api/me/agents/${agent.id}/kb`).set(B).send({ documentIds: [] })).status).toBe(404);
    const del = await request(app).delete(`/api/kb/documents/${doc}`).set(A);
    expect(del.status).toBe(200);
    const kb = await request(app).get(`/api/me/agents/${agent.id}/kb`).set(A);
    expect(kb.body.attached).toEqual([]);
  });
});

describe('Per-Agent KB — chat behaviour', () => {
  it('attached docs feed the agent prompt even with the general KB toggle OFF; unattached docs stay out', async () => {
    const { setChatProvider } = await import('../chatProvider.js');
    let seenPrompt = '';
    setChatProvider({ name: 'fake', isConfigured: () => true, complete: async ({ systemPrompt, message }: any) => { seenPrompt = systemPrompt; return 'answer: ' + message; } });
    const A = await bearerFor(930021, 's3-e@test.dev');
    const agent = await makeAgent(A, { name: 'Support' });
    const faq = await seedKbDoc(930021, 'FAQ', 'The refund window is 45 days for members.');
    await seedKbDoc(930021, 'Personal', 'The office picnic is on Friday at noon.');
    await request(app).put(`/api/me/agents/${agent.id}/kb`).set(A).send({ documentIds: [faq] });
    // kbChatEnabled defaults to false — the agent KB must not depend on it.
    const chat = await request(app).post(`/api/agents/${agent.id}/chat`).set(A).send({ message: 'What is the refund window for members?' });
    expect(chat.status).toBe(200);
    expect(seenPrompt).toContain('45 days');
    expect(seenPrompt).not.toContain('picnic');
  });

  it("kb_search tool is scoped to the agent's documents", async () => {
    const { setChatProvider } = await import('../chatProvider.js');
    let calls = 0; let secondMessage = '';
    setChatProvider({
      name: 'fake', isConfigured: () => true,
      complete: async ({ message }: any) => {
        calls++;
        if (calls === 1) return '{"tool":"kb_search","args":{"query":"picnic"}}';
        secondMessage = message; return 'final answer';
      },
    });
    const A = await bearerFor(930031, 's3-f@test.dev');
    const agent = await makeAgent(A, { name: 'Tooly', tools: ['kb_search'] });
    const faq = await seedKbDoc(930031, 'FAQ', 'The refund window is 45 days for members.');
    await seedKbDoc(930031, 'Personal', 'The office picnic is on Friday at noon.');
    await request(app).put(`/api/me/agents/${agent.id}/kb`).set(A).send({ documentIds: [faq] });
    const chat = await request(app).post(`/api/agents/${agent.id}/chat`).set(A).send({ message: 'When is the picnic?' });
    expect(chat.status).toBe(200);
    expect(chat.body.reply).toBe('final answer');
    // The picnic lives in the UNATTACHED document — scoped search found nothing.
    expect(secondMessage).toContain("No matching passages were found in this agent's Knowledge Base documents.");
    expect(secondMessage).not.toContain('picnic is on Friday');
  });

  it("a published agent answers from its owner's KB for other users; the chatter's own KB never leaks in", async () => {
    const { setChatProvider } = await import('../chatProvider.js');
    const { setAgentPublication } = await import('../db.js');
    let seenPrompt = '';
    setChatProvider({ name: 'fake', isConfigured: () => true, complete: async ({ systemPrompt, message }: any) => { seenPrompt = systemPrompt; return 'ok: ' + message; } });
    const A = await bearerFor(930041, 's3-g@test.dev');
    const B = await bearerFor(930042, 's3-h@test.dev');
    const agent = await makeAgent(A, { name: 'Shop Helper' });
    const faq = await seedKbDoc(930041, 'Shop FAQ', 'The refund window is 45 days for members.');
    await request(app).put(`/api/me/agents/${agent.id}/kb`).set(A).send({ documentIds: [faq] });
    await seedKbDoc(930042, 'B Diary', 'The office picnic is on Friday at noon.');
    setAgentPublication(dbRef, agent.id, 'public', 'approved');
    // B enables their own KB-in-chat — it still must not enter A's agent.
    await request(app).put('/api/me/settings').set(B).send({ kbChatEnabled: true });
    const chat = await request(app).post(`/api/agents/${agent.id}/chat`).set(B).send({ message: 'What is the refund window for members?' });
    expect(chat.status).toBe(200);
    expect(seenPrompt).toContain('45 days');
    expect(seenPrompt).not.toContain('picnic');
  });
});

describe('Agent duplication', () => {
  it('copies config + owned KB links, starts private with no conversations', async () => {
    const A = await bearerFor(930051, 's3-i@test.dev');
    const src = await makeAgent(A, { name: 'Original', model: 'gemini-3.5-flash-lite', tier: 'professional', tools: ['calculator'] });
    const doc = await seedKbDoc(930051, 'Doc', 'Attachable content for the copy test.');
    await request(app).put(`/api/me/agents/${src.id}/kb`).set(A).send({ documentIds: [doc] });
    const dup = await request(app).post(`/api/me/agents/${src.id}/duplicate`).set(A).send({});
    expect(dup.status).toBe(201);
    const c = dup.body.agent;
    expect(c.id).not.toBe(src.id);
    expect(c.name).toBe('Original (copy)');
    expect(c.visibility).toBe('private');
    expect(c.model).toBe('gemini-3.5-flash-lite');
    expect(c.tier).toBe('professional');
    expect(c.tools).toEqual(['calculator']);
    const kb = await request(app).get(`/api/me/agents/${c.id}/kb`).set(A);
    expect(kb.body.attached.map((d: any) => d.id)).toEqual([doc]);
    const convs = await request(app).get(`/api/agents/${c.id}/conversations`).set(A);
    expect(convs.body.conversations ?? convs.body).toBeDefined();
    expect(JSON.stringify(convs.body)).not.toContain('Original');
  });

  it("duplicating another user's public agent works but copies none of their KB", async () => {
    const { setAgentPublication } = await import('../db.js');
    const A = await bearerFor(930061, 's3-j@test.dev');
    const B = await bearerFor(930062, 's3-k@test.dev');
    const src = await makeAgent(B, { name: 'Public One' });
    const docB = await seedKbDoc(930062, 'B Doc', 'B-owned content that must not travel.');
    await request(app).put(`/api/me/agents/${src.id}/kb`).set(B).send({ documentIds: [docB] });
    setAgentPublication(dbRef, src.id, 'public', 'approved');
    const dup = await request(app).post(`/api/me/agents/${src.id}/duplicate`).set(A).send({});
    expect(dup.status).toBe(201);
    expect(dup.body.agent.name).toBe('Public One (copy)');
    const kb = await request(app).get(`/api/me/agents/${dup.body.agent.id}/kb`).set(A);
    expect(kb.body.attached).toEqual([]);
  });

  it('the system agent cannot be duplicated; an expired trial blocks duplication like creation', async () => {
    const { getSystemAgent, getUser } = await import('../db.js');
    const A = await bearerFor(930071, 's3-l@test.dev');
    const sys = getSystemAgent(dbRef);
    expect((await request(app).post(`/api/me/agents/${sys.id}/duplicate`).set(A).send({})).status).toBe(404);
    const mine = await makeAgent(A, { name: 'Mine' });
    const u = getUser(dbRef, 930071)!;
    dbRef.prepare("UPDATE agent_trials SET expires_at = '2020-01-01 00:00:00' WHERE user_id = ?").run(u.id);
    const dup = await request(app).post(`/api/me/agents/${mine.id}/duplicate`).set(A).send({});
    expect(dup.status).toBe(403);
    expect(dup.body.code).toBe('AGENT_TRIAL_EXPIRED');
  });
});

describe('Model Picker validation (user builder)', () => {
  it('rejects unknown/restricted models, accepts an eligible one, clearing works', async () => {
    const A = await bearerFor(930081, 's3-m@test.dev');
    const bad = await request(app).post('/api/me/agents').set(A).send({ name: 'X', systemPrompt: 'p', model: 'gpt-9000' });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('MODEL_NOT_AVAILABLE');
    const restricted = await request(app).post('/api/me/agents').set(A).send({ name: 'X', systemPrompt: 'p', model: 'gemini-2.5-flash' });
    expect(restricted.status).toBe(400);
    const good = await makeAgent(A, { name: 'Picker', model: 'gemini-3.5-flash-lite' });
    expect(good.model).toBe('gemini-3.5-flash-lite');
    const badEdit = await request(app).put(`/api/me/agents/${good.id}`).set(A).send({ name: 'Picker', systemPrompt: 'p', model: 'gpt-9000' });
    expect(badEdit.status).toBe(400);
    const cleared = await request(app).put(`/api/me/agents/${good.id}`).set(A).send({ name: 'Picker', systemPrompt: 'p', model: '' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.agent.model).toBeNull();
  });

  it("the Owner Dashboard's free-text model field is unchanged", async () => {
    const created = await request(app).post('/api/owner/agents').set(SECRET)
      .send({ name: 'Owner Agent', systemPrompt: 'p', model: 'gemini-2.0-flash' });
    expect(created.status).toBe(201);
    expect(created.body.agent.model).toBe('gemini-2.0-flash');
  });
});
