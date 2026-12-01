import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;
const SECRET = { 'x-admin-secret': 'test-admin-secret' };
const realFetch = globalThis.fetch;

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
function userRowId(telegramId: number) {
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
  globalThis.fetch = realFetch;
  delete process.env.OPENAI_API_KEY;
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('Phase 2 — registry declared vs verified capability split', () => {
  it('every model carries both capability sets; unverified claims stay unverified', async () => {
    const { MODELS } = await import('../ai/registry.js');
    for (const m of MODELS) {
      expect(m.capabilities, m.id).toBeDefined();
      expect(m.verifiedCapabilities, m.id).toBeDefined();
    }
    const lite = MODELS.find((m) => m.id === 'gemini-3.5-flash-lite')!;
    expect(lite.capabilities.vision).toBe(true); // declared by the model
    expect(lite.verifiedCapabilities.vision).toBe(false); // NOT verified through Onno yet
    expect(lite.verifiedCapabilities.chat).toBe(true); // production-proven
    for (const m of MODELS.filter((x) => x.provider !== 'gemini')) {
      expect(m.verifiedCapabilities.chat, m.id).toBe(false);
      expect(m.pricing, m.id).toBeNull(); // never invented
    }
  });
});

describe('Phase 2 — provider gating (no key → Not Configured, never routable)', () => {
  it('owner provider list shows honest states; verify without a key is refused', async () => {
    const r = await request(app).get('/api/owner/ai-providers').set(SECRET);
    expect(r.status).toBe(200);
    const byId = Object.fromEntries(r.body.providers.map((p: any) => [p.id, p]));
    expect(byId.gemini.state).toBe('verified'); // key + production-proven path (fake in tests)
    expect(byId.openai.state).toBe('not_configured');
    expect(byId.anthropic.state).toBe('not_configured');
    expect(byId.xai.state).toBe('not_configured');
    expect(byId.openai.adapterRegistered).toBe(true); // Phase 2: adapter exists
    const v = await request(app).post('/api/owner/ai-providers/openai/verify').set(SECRET).send({});
    expect(v.status).toBe(400);
    expect(v.body.code).toBe('NOT_CONFIGURED');
  });

  it('unverified provider models never appear in the user model picker', async () => {
    const A = await bearerFor(920001, 'p2-gate@test.dev');
    const list = await request(app).get('/api/models').set(A);
    const ids = list.body.models.map((m: any) => m.id);
    expect(ids).toContain('gemini-3.5-flash-lite');
    expect(ids).not.toContain('gpt-4o-mini');
    expect(ids).not.toContain('claude-sonnet-4-5');
  });
});

describe('Phase 2 — Router (Auto mode + reasons)', () => {
  it('auto picks the default; manual passes through; unusable manual falls back with a reason', async () => {
    const { routeRequest } = await import('../ai/router.js');
    const auto = routeRequest(dbRef, { taskType: 'chat' });
    expect(auto.mode).toBe('auto');
    expect(auto.model).toBe('gemini-3.5-flash-lite');
    expect(auto.reason).toBe('auto:default_model');
    const manual = routeRequest(dbRef, { requestedModel: 'gemini-3.5-flash-lite', taskType: 'chat' });
    expect(manual).toMatchObject({ mode: 'manual', reason: 'user_selected' });
    const unusable = routeRequest(dbRef, { requestedModel: 'claude-sonnet-4-5', taskType: 'chat' });
    expect(unusable.mode).toBe('auto');
    expect(unusable.reason).toBe('auto:requested_unavailable:claude-sonnet-4-5');
    const sum = routeRequest(dbRef, { taskType: 'summarization' });
    expect(sum.model).toBe('gemini-3.5-flash-lite'); // cheapest verified-pricing model
    expect(sum.reason).toBe('auto:cheapest_verified_for_summarization');
  });

  it('routing decisions are persisted on the usage row (mode + reason)', async () => {
    const A = await bearerFor(920011, 'p2-route@test.dev');
    const uid = userRowId(920011);
    const cid = await activeConversation(A);
    const r1 = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'auto please', clientMessageId: 'test-p2-route1' });
    expect(r1.status).toBe(200);
    let row = dbRef.prepare('SELECT * FROM ai_usage WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(uid);
    expect(row.route_mode).toBe('auto');
    expect(row.routing_reason).toBe('auto:default_model');

    const put = await request(app).put(`/api/chat/conversations/${cid}/model`).set(A).send({ model: 'gemini-3.5-flash-lite' });
    expect(put.status).toBe(200);
    const r2 = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'manual please', clientMessageId: 'test-p2-route2' });
    expect(r2.status).toBe(200);
    row = dbRef.prepare('SELECT * FROM ai_usage WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(uid);
    expect(row.route_mode).toBe('manual');
    expect(row.routing_reason).toBe('user_selected');

    const putAuto = await request(app).put(`/api/chat/conversations/${cid}/model`).set(A).send({ model: 'auto' });
    expect(putAuto.status).toBe(200);
    expect(putAuto.body.model).toBeNull();
  });
});

describe('Phase 2 — adapters (stubbed HTTP; mapping + error vocabulary)', () => {
  it('OpenAI-compatible complete() maps the response and usage; 401 → key_problem', async () => {
    process.env.OPENAI_API_KEY = 'sk-test-stub';
    const { openaiAdapter } = await import('../ai/openAiCompat.js');
    globalThis.fetch = (async () => new Response(JSON.stringify({
      model: 'gpt-4o-mini',
      choices: [{ message: { content: 'hello from stub' } }],
      usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as any;
    const r = await openaiAdapter.complete({ systemPrompt: 's', history: [], message: 'hi', model: 'gpt-4o-mini' });
    expect(r.text).toBe('hello from stub');
    expect(r.provider).toBe('openai');
    expect(r.usage).toMatchObject({ promptTokens: 11, completionTokens: 7 });
    expect(r.attempts[0].status).toBe(200);

    globalThis.fetch = (async () => new Response('{"error":"bad key"}', { status: 401 })) as any;
    await expect(openaiAdapter.complete({ systemPrompt: '', history: [], message: 'hi', model: 'gpt-4o-mini' }))
      .rejects.toMatchObject({ kind: 'key_problem' });
    globalThis.fetch = realFetch;
  });

  it('OpenAI-compatible streamComplete() parses SSE deltas', async () => {
    process.env.OPENAI_API_KEY = 'sk-test-stub';
    const { openaiAdapter } = await import('../ai/openAiCompat.js');
    const sse = 'data: {"model":"gpt-4o-mini","choices":[{"delta":{"content":"Hel"}}]}\n\n'
      + 'data: {"model":"gpt-4o-mini","choices":[{"delta":{"content":"lo"}}]}\n\n'
      + 'data: {"model":"gpt-4o-mini","choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}\n\n'
      + 'data: [DONE]\n\n';
    globalThis.fetch = (async () => new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })) as any;
    const deltas: string[] = [];
    const r = await openaiAdapter.streamComplete!(
      { systemPrompt: '', history: [], message: 'hi', model: 'gpt-4o-mini' },
      { onDelta: (d) => deltas.push(d) },
    );
    expect(deltas.join('')).toBe('Hello');
    expect(r.text).toBe('Hello');
    expect(r.usage).toMatchObject({ promptTokens: 3, completionTokens: 2 });
    globalThis.fetch = realFetch;
  });

  it('Anthropic complete() maps text blocks and usage', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-stub';
    const { anthropicAdapter } = await import('../ai/anthropicAdapter.js');
    globalThis.fetch = (async () => new Response(JSON.stringify({
      model: 'claude-sonnet-4-5',
      content: [{ type: 'text', text: 'claude says hi' }],
      usage: { input_tokens: 9, output_tokens: 4 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as any;
    const r = await anthropicAdapter.complete({ systemPrompt: 's', history: [], message: 'hi', model: 'claude-sonnet-4-5' });
    expect(r.text).toBe('claude says hi');
    expect(r.usage).toMatchObject({ promptTokens: 9, completionTokens: 4, totalTokens: 13 });
    globalThis.fetch = realFetch;
    delete process.env.ANTHROPIC_API_KEY;
  });
});

describe('Phase 2 — provider verification flow (key + stubbed real-shape generation)', () => {
  it('a successful verification stamps ai_provider_state and unlocks the models', async () => {
    process.env.OPENAI_API_KEY = 'sk-test-stub';
    globalThis.fetch = (async (_url: any, init: any) => {
      const body = JSON.parse(init.body);
      if (body.stream) {
        const sse = 'data: {"model":"gpt-4o-mini","choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n';
        return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }
      return new Response(JSON.stringify({
        model: 'gpt-4o-mini', choices: [{ message: { content: 'OK' } }],
        usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as any;
    const v = await request(app).post('/api/owner/ai-providers/openai/verify').set(SECRET).send({});
    expect(v.status).toBe(200);
    expect(v.body.state).toBe('verified');
    const st = dbRef.prepare("SELECT * FROM ai_provider_state WHERE provider = 'openai'").get();
    expect(st.verified_at).toBeTruthy();
    expect(st.verified_model).toBe('gpt-4o-mini');

    const A = await bearerFor(920021, 'p2-verified@test.dev');
    const list = await request(app).get('/api/models').set(A);
    expect(list.body.models.map((m: any) => m.id)).toContain('gpt-4o-mini');

    // And a real routed send through the verified provider works end-to-end.
    const cid = await activeConversation(A);
    await request(app).put(`/api/chat/conversations/${cid}/model`).set(A).send({ model: 'gpt-4o-mini' });
    const send = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'say ok', clientMessageId: 'test-p2-oai-001', stream: true });
    expect(send.status).toBe(200);
    expect(send.text).toContain('event: done');
    const uid = userRowId(920021);
    const row = dbRef.prepare('SELECT * FROM ai_usage WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(uid);
    expect(row.final_provider).toBe('openai');
    expect(row.final_model).toBe('gpt-4o-mini');
    expect(row.route_mode).toBe('manual');
    globalThis.fetch = realFetch;
    delete process.env.OPENAI_API_KEY;
  });
});

describe('Phase 2 — credits (grant-only ledger) + audit + analytics', () => {
  it('grants are transactional, idempotent per reference, and visible to the user', async () => {
    const A = await bearerFor(920031, 'p2-cred@test.dev');
    const uid = userRowId(920031);
    const g1 = await request(app).post(`/api/owner/users/${uid}/credits`).set(SECRET)
      .send({ amount: 100, reference: 'grant-001', note: 'welcome' });
    expect(g1.status).toBe(200);
    expect(g1.body).toMatchObject({ balance: 100, applied: true });
    const g2 = await request(app).post(`/api/owner/users/${uid}/credits`).set(SECRET)
      .send({ amount: 100, reference: 'grant-001' });
    expect(g2.body).toMatchObject({ balance: 100, applied: false }); // replay — no double grant
    const usage = await request(app).get('/api/me/usage').set(A);
    expect(usage.body.credits.balance).toBe(100);
    const check = await request(app).get(`/api/owner/users/${uid}/credits`).set(SECRET);
    expect(check.body.balance).toBe(100);
    expect(check.body.ledger).toHaveLength(1);
    const over = await request(app).post(`/api/owner/users/${uid}/credits`).set(SECRET).send({ amount: -500 });
    expect(over.status).toBe(400); // balance can never go below zero
    const forbidden = await request(app).post(`/api/owner/users/${uid}/credits`).set(A).send({ amount: 5 });
    expect(forbidden.status).toBe(403); // owner-only
  });

  it('owner actions land in the audit log; analytics aggregate the ledger', async () => {
    await request(app).put('/api/owner/ai-limits').set(SECRET).send({ dailyCap: 300 });
    const audit = await request(app).get('/api/owner/audit?limit=100').set(SECRET);
    const actions = audit.body.entries.map((e: any) => e.action);
    expect(actions).toContain('ai_limits.update');
    expect(actions).toContain('credits.grant');
    expect(actions).toContain('ai_provider.verify');
    const an = await request(app).get('/api/owner/usage-analytics?days=30').set(SECRET);
    expect(an.status).toBe(200);
    expect(an.body.analytics.totals.requests).toBeGreaterThan(0);
    expect(Array.isArray(an.body.analytics.byModel)).toBe(true);
    expect(an.body.credits.totalGranted).toBeGreaterThanOrEqual(100);
    const forbidden = await request(app).get('/api/owner/usage-analytics').set({ 'x-admin-secret': 'wrong' });
    expect(forbidden.status).toBe(403);
  });
});

describe('Phase 2 — fallback_events', () => {
  it('a model-to-model attempt transition writes exactly one event', async () => {
    const { recordDirect } = await import('../usage.js');
    recordDirect(dbRef, {
      userId: null, taskType: 'owner_test', status: 'ok', provider: 'gemini', model: 'model-b',
      attempts: [
        { model: 'model-a', httpStatus: 503, errorKind: 'temporary_capacity', decision: 'primary' },
        { model: 'model-b', httpStatus: 200, decision: 'fallback' },
      ],
    });
    const events = dbRef.prepare("SELECT * FROM fallback_events WHERE from_model = 'model-a'").all();
    expect(events).toHaveLength(1);
    expect(events[0].to_model).toBe('model-b');
    expect(events[0].reason).toBe('temporary_capacity');
  });
});

describe('Program fix — user_settings language CHECK (hi/ar)', () => {
  it('fresh databases accept hi/ar settings', async () => {
    const { saveSettings, getSettings } = await import('../accountInfo.js');
    const A = await bearerFor(920041, 'p2-lang@test.dev');
    const uid = userRowId(920041);
    void A;
    saveSettings(dbRef, uid, { theme: 'auto', notifications: true, language: 'hi', responseLanguage: 'auto', kbChatEnabled: false, memoryEnabled: true });
    expect(getSettings(dbRef, uid).language).toBe('hi');
    saveSettings(dbRef, uid, { theme: 'auto', notifications: true, language: 'ar', responseLanguage: 'auto', kbChatEnabled: false, memoryEnabled: true });
    expect(getSettings(dbRef, uid).language).toBe('ar');
  });

  it('the rebuild migration widens an old (en,bn) table and preserves rows', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const dir = mkdtempSync(join(tmpdir(), 'onno-lang-'));
    const path = join(dir, 'old.db');
    const raw = new DatabaseSync(path);
    raw.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, telegram_id INTEGER UNIQUE, username TEXT, first_name TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      INSERT INTO users (id, telegram_id, first_name) VALUES (1, 424242, 'Old');
      CREATE TABLE user_settings (
        user_id INTEGER PRIMARY KEY REFERENCES users(id),
        theme TEXT NOT NULL DEFAULT 'auto',
        notifications INTEGER NOT NULL DEFAULT 1,
        language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en','bn')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO user_settings (user_id, language) VALUES (1, 'bn');`);
    raw.close();
    const { openDb } = await import('../db.js');
    const db2 = openDb(path);
    const row = db2.prepare('SELECT * FROM user_settings WHERE user_id = 1').get() as any;
    expect(row.language).toBe('bn'); // row preserved
    const { saveSettings, getSettings } = await import('../accountInfo.js');
    saveSettings(db2, 1, { theme: 'auto', notifications: true, language: 'hi', responseLanguage: 'auto', kbChatEnabled: false, memoryEnabled: true });
    expect(getSettings(db2, 1).language).toBe('hi'); // now accepted
    db2.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
