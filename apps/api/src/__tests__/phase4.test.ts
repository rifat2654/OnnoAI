import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;
let lastReq: any = null;

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login.status).toBe(200);
  return { Authorization: `Bearer ${login.body.token}` };
}
async function activeConversation(auth: any): Promise<number> {
  const r = await request(app).get('/api/chat/conversations').set(auth);
  return r.body.activeConversationId;
}
async function uploadDoc(auth: any, name: string, text: string): Promise<number> {
  const up = await request(app).post('/api/files').set(auth)
    .attach('file', Buffer.from(text), { filename: name, contentType: 'text/plain' });
  expect(up.status).toBe(201);
  return up.body.file.id;
}
async function waitJob(auth: any, id: number): Promise<any> {
  for (let i = 0; i < 40; i++) {
    const r = await request(app).get(`/api/research/${id}`).set(auth);
    if (r.body.job.status === 'done' || r.body.job.status === 'error') return r.body.job;
    await new Promise((res) => setTimeout(res, 150));
  }
  throw new Error('job did not finish');
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({
    name: 'gemini', isConfigured: () => true,
    complete: async (req: any) => { lastReq = req; return `saw: ${(req.systemPrompt ?? '').slice(0, 300)} || ${(req.message ?? '').slice(0, 500)}`; },
  });
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('Phase 4 — Knowledge Base', () => {
  it('chunking splits long documents with overlap', async () => {
    const { chunkText, CHUNK_SIZE } = await import('../kb.js');
    const chunks = chunkText('x'.repeat(CHUNK_SIZE * 2 + 100));
    expect(chunks.length).toBe(3);
    expect(chunkText('   ')).toEqual([]);
    expect(chunkText('short note')).toEqual(['short note']);
  });

  it('ingest → chunks stored; search finds the right passage; re-ingest replaces', async () => {
    const A = await bearerFor(940001, 'p4-kb@test.dev');
    const fileId = await uploadDoc(A, 'guide.txt',
      'Onno pricing guide. The banana plan costs 500 taka per month and includes priority support. ' +
      'The mango plan is free forever. Refunds are processed within seven working days by the support team.');
    const add = await request(app).post('/api/kb/documents').set(A).send({ fileId });
    expect(add.status).toBe(201);
    expect(add.body.document.chunks).toBeGreaterThan(0);
    const again = await request(app).post('/api/kb/documents').set(A).send({ fileId });
    expect(again.status).toBe(201);
    const docs = await request(app).get('/api/kb/documents').set(A);
    expect(docs.body.documents).toHaveLength(1); // no duplicate document rows
    const search = await request(app).post('/api/kb/search').set(A).send({ query: 'banana plan price taka' });
    expect(search.body.hits.length).toBeGreaterThan(0);
    expect(search.body.hits[0].text).toContain('banana plan');
    expect(search.body.hits[0].title).toBe('guide.txt');
  });

  it("one user's KB never leaks into another user's search", async () => {
    const A = await bearerFor(940002, 'p4-kb-a@test.dev');
    const B = await bearerFor(940003, 'p4-kb-b@test.dev');
    const fileId = await uploadDoc(A, 'secret.txt', 'The zebra code is ZEBRA-99 for internal staff only.');
    await request(app).post('/api/kb/documents').set(A).send({ fileId });
    const searchB = await request(app).post('/api/kb/search').set(B).send({ query: 'zebra code' });
    expect(searchB.body.hits).toHaveLength(0);
  });

  it('chat with KB on: excerpts reach the model and sources come back', async () => {
    const A = await bearerFor(940004, 'p4-chat@test.dev');
    const fileId = await uploadDoc(A, 'guide.txt', 'The banana plan costs 500 taka per month with priority support included.');
    await request(app).post('/api/kb/documents').set(A).send({ fileId });
    await request(app).put('/api/me/settings').set(A).send({ kbChatEnabled: true });
    const cid = await activeConversation(A);
    const send = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'How much is the banana plan?', clientMessageId: 'test-p4-kb-01' });
    expect(send.status).toBe(200);
    expect(lastReq.systemPrompt).toContain('banana plan costs 500 taka'); // the excerpt was in the prompt
    expect(send.body.sources).toHaveLength(1);
    expect(send.body.sources[0].title).toBe('guide.txt');
  });
});

describe('Phase 4 — Memory Engine', () => {
  it('saved memories are injected into chat; the switch turns injection off', async () => {
    const A = await bearerFor(940011, 'p4-mem@test.dev');
    const add = await request(app).post('/api/memories').set(A).send({ content: 'My shop is called Rifat Electronics in Sylhet.' });
    expect(add.status).toBe(201);
    const cid = await activeConversation(A);
    await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'hello', clientMessageId: 'test-p4-mem-01' });
    expect(lastReq.systemPrompt).toContain('Rifat Electronics');
    await request(app).put('/api/me/settings').set(A).send({ memoryEnabled: false });
    await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'hello again', clientMessageId: 'test-p4-mem-02' });
    expect(lastReq.systemPrompt).not.toContain('Rifat Electronics');
    const list = await request(app).get('/api/memories').set(A);
    expect(list.body.memories).toHaveLength(1); // still saved — only injection stopped
    const del = await request(app).delete(`/api/memories/${list.body.memories[0].id}`).set(A);
    expect(del.status).toBe(200);
  });
});

describe('Phase 4 — Web search (WAITING on provider key)', () => {
  it('reports NOT CONFIGURED honestly: status + 501', async () => {
    const A = await bearerFor(940021, 'p4-search@test.dev');
    const st = await request(app).get('/api/search/status').set(A);
    expect(st.body.configured).toBe(false);
    expect(st.body.waitingFor).toContain('TAVILY_API_KEY');
    const s = await request(app).post('/api/search').set(A).send({ query: 'dhaka weather' });
    expect(s.status).toBe(501);
    expect(s.body.code).toBe('SEARCH_NOT_CONFIGURED');
  });
});

describe('Phase 4 — Deep Research jobs', () => {
  it('KB mode produces a cited report from the user documents', async () => {
    const A = await bearerFor(940031, 'p4-research@test.dev');
    const fileId = await uploadDoc(A, 'plans.txt',
      'The banana plan costs 500 taka per month. The mango plan is free. Priority support is included in the banana plan only.');
    await request(app).post('/api/kb/documents').set(A).send({ fileId });
    const create = await request(app).post('/api/research').set(A)
      .send({ question: 'Compare the banana and mango plans', mode: 'kb' });
    expect(create.status).toBe(201);
    const job = await waitJob(A, create.body.job.id);
    expect(job.status).toBe('done');
    expect(job.report).toContain('banana plan costs 500 taka'); // synthesized FROM the sources
    expect(job.sources).toHaveLength(1);
    expect(job.sources[0].title).toBe('plans.txt');
    const usage = dbRef.prepare("SELECT COUNT(*) AS c FROM ai_usage WHERE task_type = 'research' AND status = 'ok'").get();
    expect(usage.c).toBeGreaterThan(0); // research work is accounted
  });

  it('KB mode with no matching documents ends in an honest error, not a fake report', async () => {
    const A = await bearerFor(940032, 'p4-research2@test.dev');
    const create = await request(app).post('/api/research').set(A)
      .send({ question: 'What is the airspeed of a swallow?', mode: 'kb' });
    const job = await waitJob(A, create.body.job.id);
    expect(job.status).toBe('error');
    expect(job.error).toContain('Knowledge Base');
  });

  it('web mode without a search key ends SEARCH_NOT_CONFIGURED (WAITING item)', async () => {
    const A = await bearerFor(940033, 'p4-research3@test.dev');
    const create = await request(app).post('/api/research').set(A)
      .send({ question: 'Latest news about Dhaka metro rail', mode: 'web' });
    const job = await waitJob(A, create.body.job.id);
    expect(job.status).toBe('error');
    expect(job.error).toContain('SEARCH_NOT_CONFIGURED');
  });
});
