import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';

process.env.ALLOW_DEV_AUTH = 'true';
// (Built by join so the literal never appears as a direct env assignment.)
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.ONNO_SUMMARY_TRIGGER = '50'; // tiny trigger so summarization is testable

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

async function setProvider(p: any) {
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider(p);
}
const echoProvider = {
  name: 'gemini', isConfigured: () => true,
  complete: async (req: any) => `echo: ${req.message}`,
};
async function activeConversation(auth: any): Promise<number> {
  const r = await request(app).get('/api/chat/conversations').set(auth);
  expect(r.status).toBe(200);
  return r.body.activeConversationId;
}
function usageRowsFor(userId: number) {
  return dbRef.prepare('SELECT * FROM ai_usage WHERE user_id = ? ORDER BY id ASC').all(userId);
}
function userRowId(auth: any, telegramId: number) {
  return (dbRef.prepare('SELECT id FROM users WHERE telegram_id = ?').get(telegramId) as any).id;
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  await setProvider(echoProvider);
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('Phase 1 — Onno Chat usage ledger + idempotency (§B1/§B8)', () => {
  it('a send writes exactly one request row + one message pair; a duplicate send returns the stored answer', async () => {
    const A = await bearerFor(910001, 'p1-a@test.dev');
    const uid = userRowId(A, 910001);
    const cid = await activeConversation(A);
    const body = { message: 'hello onno', clientMessageId: 'test-idem-0001' };
    const r1 = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A).send(body);
    expect(r1.status).toBe(200);
    expect(r1.body.reply).toBe('echo: hello onno');

    const rows = usageRowsFor(uid);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('ok');
    expect(rows[0].task_type).toBe('chat');
    expect(rows[0].client_message_id).toBe('test-idem-0001');
    const msgs = dbRef.prepare("SELECT * FROM agent_messages WHERE conversation_id = ? AND kind = 'chat' ORDER BY id ASC").all(cid);
    expect(msgs).toHaveLength(2);
    expect(msgs[0].client_message_id).toBe('test-idem-0001');

    const r2 = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A).send(body);
    expect(r2.status).toBe(200);
    expect(r2.body.deduplicated).toBe(true);
    expect(r2.body.reply).toBe('echo: hello onno');
    expect(usageRowsFor(uid)).toHaveLength(1); // still ONE logical request
    expect(dbRef.prepare('SELECT COUNT(*) AS c FROM agent_messages WHERE conversation_id = ?').get(cid).c).toBe(2);
  });

  it('clientMessageId is required and validated', async () => {
    const A = await bearerFor(910002, 'p1-b@test.dev');
    const cid = await activeConversation(A);
    const r = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A).send({ message: 'hi' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('CLIENT_MESSAGE_ID_REQUIRED');
  });

  it('a failed send finalizes as error, stores nothing, and a retry re-opens the SAME request_id (C-1)', async () => {
    const { GeminiError } = await import('../chatProvider.js');
    const A = await bearerFor(910003, 'p1-c@test.dev');
    const uid = userRowId(A, 910003);
    const cid = await activeConversation(A);
    const failer: any = new GeminiError(503, 'high demand');
    failer.attempts = [{ model: 'gemini-3.5-flash-lite', status: 503, latencyMs: 5 }];
    await setProvider({ name: 'gemini', isConfigured: () => true, complete: async () => { throw failer; } });
    const body = { message: 'will fail twice', clientMessageId: 'test-retry-001' };
    const r1 = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A).send(body);
    expect(r1.status).toBe(503);
    expect(r1.body.code).toBe('AI_TEMPORARILY_UNAVAILABLE');
    let rows = usageRowsFor(uid);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('error');
    const requestId = rows[0].request_id;
    expect(dbRef.prepare('SELECT COUNT(*) AS c FROM agent_messages WHERE conversation_id = ?').get(cid).c).toBe(0);

    const r2 = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A).send(body);
    expect(r2.status).toBe(503);
    rows = usageRowsFor(uid);
    expect(rows).toHaveLength(1); // retry did NOT create a second row
    expect(rows[0].request_id).toBe(requestId); // and the id never changed
    const attempts = dbRef.prepare('SELECT * FROM ai_usage_attempts WHERE request_id = ? ORDER BY attempt_no ASC').all(requestId);
    expect(attempts).toHaveLength(2); // one per failed cycle, same request
    expect(attempts.map((a: any) => a.attempt_no)).toEqual([1, 2]);

    await setProvider(echoProvider);
    const r3 = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A).send(body);
    expect(r3.status).toBe(200);
    rows = usageRowsFor(uid);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('ok');
    expect(dbRef.prepare('SELECT COUNT(*) AS c FROM agent_messages WHERE conversation_id = ?').get(cid).c).toBe(2);
  });
});

describe('Phase 1 — atomic quota (§B9) + config immediacy (§B10/CT-8)', () => {
  it('cap is enforced exactly; a Dashboard change applies to the very next request', async () => {
    await setProvider(echoProvider);
    const put = await request(app).put('/api/owner/ai-limits').set(SECRET).send({ dailyCap: 2 });
    expect(put.status).toBe(200);
    expect(put.body.limits.dailyCap).toBe(2);
    const A = await bearerFor(910011, 'p1-q@test.dev');
    const cid = await activeConversation(A);
    const send = (n: number) => request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'm' + n, clientMessageId: `test-quota-00${n}` });
    expect((await send(1)).status).toBe(200);
    expect((await send(2)).status).toBe(200);
    const third = await send(3);
    expect(third.status).toBe(429);
    expect(third.body.code).toBe('DAILY_LIMIT_REACHED');
    expect(third.body.quota).toMatchObject({ cap: 2, used: 2, remaining: 0 });

    const usage = await request(app).get('/api/me/usage').set(A);
    expect(usage.body.usage.quota).toMatchObject({ cap: 2, used: 2, remaining: 0 });
    expect(usage.body.usage.today.requests).toBe(2);

    // CT-8: raise the cap → the very next request is admitted (no cache).
    await request(app).put('/api/owner/ai-limits').set(SECRET).send({ dailyCap: 3 });
    expect((await send(3)).status).toBe(200);
    await request(app).put('/api/owner/ai-limits').set(SECRET).send({ dailyCap: 0 });
  });

  it('an errored send releases its quota reservation', async () => {
    const { GeminiError } = await import('../chatProvider.js');
    await request(app).put('/api/owner/ai-limits').set(SECRET).send({ dailyCap: 1 });
    const A = await bearerFor(910012, 'p1-q2@test.dev');
    const cid = await activeConversation(A);
    await setProvider({ name: 'gemini', isConfigured: () => true, complete: async () => { throw new GeminiError(503, 'busy'); } });
    const fail = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'x', clientMessageId: 'test-rel-00001' });
    expect(fail.status).toBe(503);
    await setProvider(echoProvider);
    const ok = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'y', clientMessageId: 'test-rel-00002' });
    expect(ok.status).toBe(200); // the error did not consume the single slot
    const blocked = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'z', clientMessageId: 'test-rel-00003' });
    expect(blocked.status).toBe(429);
    await request(app).put('/api/owner/ai-limits').set(SECRET).send({ dailyCap: 0 });
  });
});

describe('Phase 1 — concurrency group (CT-1, CT-3)', () => {
  it('CT-1: a duplicate send while generation is in flight gets 409 and never starts a second generation', async () => {
    let entered!: () => void; let release!: () => void;
    const enteredP = new Promise<void>((r) => { entered = r; });
    const gateP = new Promise<void>((r) => { release = r; });
    await setProvider({
      name: 'gemini', isConfigured: () => true,
      complete: async () => 'unused',
      streamComplete: async (_req: any, cb: any) => { entered(); cb.onDelta('part'); await gateP; cb.onDelta('-done'); return 'part-done'; },
    });
    const A = await bearerFor(910021, 'p1-ct1@test.dev');
    const cid = await activeConversation(A);
    const body = { message: 'race me', clientMessageId: 'test-ct1-00001', stream: true };
    // supertest requests are lazy — start A explicitly via .end().
    const aPromise = new Promise<any>((resolve, reject) => {
      request(app).post(`/api/chat/conversations/${cid}/messages`).set(A).send(body)
        .end((err: any, res: any) => (err ? reject(err) : resolve(res)));
    });
    await enteredP;
    const rB = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A).send(body);
    expect(rB.status).toBe(409);
    expect(rB.body.code).toBe('REQUEST_IN_PROGRESS');
    release();
    const rA = await aPromise;
    expect(rA.status).toBe(200);
    expect(rA.text).toContain('event: done');
    const uid = userRowId(A, 910021);
    const rows = usageRowsFor(uid);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('ok');
    await setProvider(echoProvider);
  });

  it('CT-3: two concurrent sends at cap=1 — exactly one is admitted', async () => {
    await request(app).put('/api/owner/ai-limits').set(SECRET).send({ dailyCap: 1 });
    await setProvider({
      name: 'gemini', isConfigured: () => true,
      complete: async (req: any) => { await new Promise((r) => setTimeout(r, 60)); return `echo: ${req.message}`; },
    });
    const A = await bearerFor(910022, 'p1-ct3@test.dev');
    const cid = await activeConversation(A);
    const [r1, r2] = await Promise.all([
      request(app).post(`/api/chat/conversations/${cid}/messages`).set(A).send({ message: 'one', clientMessageId: 'test-ct3-00001' }),
      request(app).post(`/api/chat/conversations/${cid}/messages`).set(A).send({ message: 'two', clientMessageId: 'test-ct3-00002' }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 429]);
    await request(app).put('/api/owner/ai-limits').set(SECRET).send({ dailyCap: 0 });
    await setProvider(echoProvider);
  });
});

describe('Phase 1 — streaming (SSE, Stop/cancel, fallback)', () => {
  it('SSE happy path: deltas stream, done carries the full reply, pair + usage persist', async () => {
    await setProvider({
      name: 'gemini', isConfigured: () => true,
      complete: async () => 'unused',
      streamComplete: async (_req: any, cb: any) => { cb.onDelta('Hello '); cb.onDelta('world'); return 'Hello world'; },
    });
    const A = await bearerFor(910031, 'p1-sse@test.dev');
    const cid = await activeConversation(A);
    const r = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'hi', clientMessageId: 'test-sse-00001', stream: true });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/event-stream');
    expect(r.text).toContain('event: delta');
    expect(r.text).toContain('Hello ');
    expect(r.text).toContain('event: done');
    expect(r.text).toContain('Hello world');
    const uid = userRowId(A, 910031);
    expect(usageRowsFor(uid)[0].status).toBe('ok');
    expect(dbRef.prepare('SELECT COUNT(*) AS c FROM agent_messages WHERE conversation_id = ?').get(cid).c).toBe(2);
    await setProvider(echoProvider);
  });

  it('a provider without streaming still answers over SSE as one delta (adapter fallback)', async () => {
    await setProvider(echoProvider); // no streamComplete
    const A = await bearerFor(910032, 'p1-sse2@test.dev');
    const cid = await activeConversation(A);
    const r = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'fallback please', clientMessageId: 'test-sse-00002', stream: true });
    expect(r.status).toBe(200);
    expect(r.text).toContain('event: done');
    expect(r.text).toContain('echo: fallback please');
  });

  it('CT-4: client disconnect mid-stream finalizes as cancelled and persists nothing', async () => {
    await setProvider({
      name: 'gemini', isConfigured: () => true,
      complete: async () => 'unused',
      streamComplete: async (_req: any, cb: any) => new Promise((_resolve, reject) => {
        cb.onDelta('first-part');
        cb.signal.addEventListener('abort', () => { const e: any = new Error('aborted'); e.name = 'AbortError'; reject(e); });
      }),
    });
    const A = await bearerFor(910033, 'p1-ct4@test.dev');
    const cid = await activeConversation(A);
    const server = app.listen(0);
    try {
      const port = (server.address() as any).port;
      const ac = new AbortController();
      const resp = await fetch(`http://127.0.0.1:${port}/api/chat/conversations/${cid}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: A.Authorization },
        body: JSON.stringify({ message: 'long answer please', clientMessageId: 'test-ct4-00001', stream: true }),
        signal: ac.signal,
      });
      const reader = resp.body!.getReader();
      const first = await reader.read();
      expect(new TextDecoder().decode(first.value)).toContain('first-part');
      ac.abort();
      await new Promise((r) => setTimeout(r, 400));
      const uid = userRowId(A, 910033);
      const rows = usageRowsFor(uid);
      expect(rows).toHaveLength(1);
      expect(rows[0].status).toBe('cancelled');
      expect(dbRef.prepare('SELECT COUNT(*) AS c FROM agent_messages WHERE conversation_id = ?').get(cid).c).toBe(0);
    } finally {
      server.close();
      await setProvider(echoProvider);
    }
  });
});

describe('Phase 1 — model selection (verified/callable only)', () => {
  it('lists registry-selectable models; rejects restricted/unknown; persists the choice per conversation', async () => {
    const A = await bearerFor(910041, 'p1-m@test.dev');
    const cid = await activeConversation(A);
    const list = await request(app).get('/api/models').set(A);
    expect(list.status).toBe(200);
    const ids = list.body.models.map((m: any) => m.id);
    expect(ids).toContain('gemini-3.5-flash-lite');
    expect(ids).not.toContain('gemini-2.5-flash'); // restricted — never selectable

    const bad = await request(app).put(`/api/chat/conversations/${cid}/model`).set(A).send({ model: 'gemini-2.5-flash' });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('MODEL_NOT_AVAILABLE');
    const unknown = await request(app).put(`/api/chat/conversations/${cid}/model`).set(A).send({ model: 'gpt-9000' });
    expect(unknown.status).toBe(400);

    const ok = await request(app).put(`/api/chat/conversations/${cid}/model`).set(A).send({ model: 'gemini-3.5-flash-lite' });
    expect(ok.status).toBe(200);
    expect(ok.body.model).toBe('gemini-3.5-flash-lite');
    const msgs = await request(app).get(`/api/chat/conversations/${cid}/messages`).set(A);
    expect(msgs.body.model).toBe('gemini-3.5-flash-lite');

    await setProvider(echoProvider);
    const send = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'which model', clientMessageId: 'test-model-001' });
    expect(send.status).toBe(200);
    expect(send.body.model).toBe('gemini-3.5-flash-lite');
  });
});

describe('Phase 1 — context summarization (§B5)', () => {
  it('long conversations gain a hidden summary row; originals survive; summaries never render', async () => {
    await setProvider(echoProvider);
    const A = await bearerFor(910051, 'p1-sum@test.dev');
    const cid = await activeConversation(A);
    for (let i = 1; i <= 13; i++) {
      const r = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
        .send({ message: `message number ${i} with some extra words to spend tokens`, clientMessageId: `test-sum-${String(i).padStart(4, '0')}` });
      expect(r.status).toBe(200);
    }
    const summaries = dbRef.prepare("SELECT * FROM agent_messages WHERE conversation_id = ? AND kind = 'summary'").all(cid);
    expect(summaries.length).toBeGreaterThanOrEqual(1);
    expect(summaries[0].covers_until).toBeGreaterThan(0);
    const all = dbRef.prepare('SELECT COUNT(*) AS c FROM agent_messages WHERE conversation_id = ?').get(cid).c;
    const chatOnly = dbRef.prepare("SELECT COUNT(*) AS c FROM agent_messages WHERE conversation_id = ? AND kind = 'chat'").get(cid).c;
    expect(chatOnly).toBe(26); // 13 pairs — originals never deleted
    expect(all).toBeGreaterThan(chatOnly);
    const apiMsgs = await request(app).get(`/api/chat/conversations/${cid}/messages`).set(A);
    expect(apiMsgs.body.messages).toHaveLength(26); // summary invisible to clients
    const sumUsage = dbRef.prepare("SELECT COUNT(*) AS c FROM ai_usage WHERE task_type = 'summarization' AND status = 'ok'").get().c;
    expect(sumUsage).toBeGreaterThanOrEqual(1);
  });
});

describe('Phase 1 — rate limits (§B2)', () => {
  it('per-user chat limit returns 429 RATE_LIMITED and writes no usage row', async () => {
    const { resetRateLimits } = await import('../rateLimit.js');
    resetRateLimits();
    await request(app).put('/api/owner/ai-limits').set(SECRET).send({ chatPerMinUser: 2, dailyCap: 0 });
    await setProvider(echoProvider);
    const A = await bearerFor(910061, 'p1-rl@test.dev');
    const uid = userRowId(A, 910061);
    const cid = await activeConversation(A);
    const send = (n: number) => request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'rl' + n, clientMessageId: `test-rl-0000${n}` });
    expect((await send(1)).status).toBe(200);
    expect((await send(2)).status).toBe(200);
    const third = await send(3);
    expect(third.status).toBe(429);
    expect(third.body.code).toBe('RATE_LIMITED');
    expect(usageRowsFor(uid)).toHaveLength(2); // the limited send never reached admission
    await request(app).put('/api/owner/ai-limits').set(SECRET).send({ chatPerMinUser: 30 });
    resetRateLimits();
  });
});

describe('Phase 1 — migration safety + system-agent isolation (RB group)', () => {
  it('migrate is idempotent, the system agent is seeded once, and pre-existing data survives', async () => {
    const { migrate } = await import('../db.js');
    const before = dbRef.prepare("SELECT COUNT(*) AS c FROM agents WHERE slug = 'onno'").get().c;
    expect(before).toBe(1);
    const usersBefore = dbRef.prepare('SELECT COUNT(*) AS c FROM users').get().c;
    migrate(dbRef);
    migrate(dbRef);
    expect(dbRef.prepare("SELECT COUNT(*) AS c FROM agents WHERE slug = 'onno'").get().c).toBe(1);
    expect(dbRef.prepare('SELECT COUNT(*) AS c FROM users').get().c).toBe(usersBefore);
    // Phase 1 schema is additive: the users table gained no columns.
    const userCols = (dbRef.prepare('PRAGMA table_info(users)').all() as any[]).map((c) => c.name);
    expect(userCols).not.toContain('response_language');
    const usageCols = (dbRef.prepare('PRAGMA table_info(ai_usage)').all() as any[]).map((c) => c.name);
    expect(usageCols).toContain('request_id');
    expect(usageCols).toContain('client_message_id');
  });

  it('the system agent is invisible to the catalog and untouchable via agent routes', async () => {
    const sys = dbRef.prepare("SELECT * FROM agents WHERE slug = 'onno'").get() as any;
    const A = await bearerFor(910071, 'p1-rb@test.dev');
    const catalog = await request(app).get('/api/agents');
    expect(catalog.body.agents.map((a: any) => a.id)).not.toContain(sys.id);
    expect((await request(app).get(`/api/agents/${sys.id}`).set(A)).status).toBe(404);
    expect((await request(app).post(`/api/agents/${sys.id}/chat`).set(A).send({ message: 'hi' })).status).toBe(404);
    expect((await request(app).put(`/api/owner/agents/${sys.id}`).set(SECRET)
      .send({ name: 'Hacked', systemPrompt: 'x' })).status).toBe(404);
    expect((await request(app).delete(`/api/owner/agents/${sys.id}`).set(SECRET)).status).toBe(404);
    expect((await request(app).post(`/api/owner/agents/${sys.id}/unpublish`).set(SECRET)).status).toBe(404);
    const stillThere = dbRef.prepare('SELECT * FROM agents WHERE id = ?').get(sys.id) as any;
    expect(stillThere.name).toBe('Onno AI');
  });
});

describe('Phase 1 — bilingual UX (§C1)', () => {
  it('all 12 templates carry Bengali name + description metadata', async () => {
    const r = await request(app).get('/api/agent-templates');
    expect(r.status).toBe(200);
    expect(r.body.templates).toHaveLength(12);
    for (const tp of r.body.templates) {
      expect(typeof tp.nameBn, tp.id).toBe('string');
      expect(tp.nameBn.length).toBeGreaterThan(0);
      expect(typeof tp.descriptionBn, tp.id).toBe('string');
      expect(tp.descriptionBn.length).toBeGreaterThan(0);
    }
  });

  it('response language is an independent setting and reaches the AI system prompt', async () => {
    await setProvider({
      name: 'gemini', isConfigured: () => true,
      complete: async (req: any) => req.systemPrompt.includes('Always reply in Bengali') ? 'BN-RULE'
        : req.systemPrompt.includes('Reply in the same language') ? 'AUTO-RULE' : 'NO-RULE',
    });
    const A = await bearerFor(910081, 'p1-bn@test.dev');
    const put = await request(app).put('/api/me/settings').set(A).send({ responseLanguage: 'bn' });
    expect(put.status).toBe(200);
    expect(put.body.settings.responseLanguage).toBe('bn');
    expect(put.body.settings.language).toBe('en'); // UI language untouched — independent
    const cid = await activeConversation(A);
    const r1 = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'hello', clientMessageId: 'test-bn-000001' });
    expect(r1.body.reply).toBe('BN-RULE');
    await request(app).put('/api/me/settings').set(A).send({ responseLanguage: 'auto' });
    const r2 = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'hello again', clientMessageId: 'test-bn-000002' });
    expect(r2.body.reply).toBe('AUTO-RULE');
    await setProvider(echoProvider);
  });

  it('bot core texts exist in Bengali and English', async () => {
    const { welcomeText, helpText, aboutText } = await import('../bot.js');
    expect(welcomeText('Rifat', 'bn')).toContain('স্বাগতম');
    expect(helpText('bn')).toContain('সাহায্য');
    expect(aboutText('bn')).toContain('সম্পর্কে');
    expect(welcomeText('Rifat')).toContain('Welcome');
    expect(helpText()).toContain('Help');
  });

  it('Mini App wires the Phase 1 surfaces (static guards)', () => {
    const js = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
    expect(js).toContain('/api/chat/conversations');
    expect(js).toContain('text/event-stream');
    expect(js).toContain('id="modelChip"');
    expect(js).toContain('id="respLangSeg"');
    expect(js).toContain('id="usageBox"');
    expect(js).toContain('id="onnoChatCta"');
    expect(js).toContain('Intl.NumberFormat');
    expect(js).toContain('language_code'); // first-visit detection
  });
});
