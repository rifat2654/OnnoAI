/**
 * FB/IG Business Assistant upgrades (spec 2026-12-03):
 *  - the general assistant's prompt now carries the REAL
 *    product facts (the screenshot failure: invented generic
 *    "Connect button" steps) and the stored system-agent row
 *    is refreshed to match;
 *  - Meta OAuth: honest 503 until the platform Meta app
 *    exists; with env configured, the full dialog→code→pages
 *    flow stores one Vault connection per Page (reconnect
 *    refreshes, never duplicates) and registers webhook
 *    routing;
 *  - social config: tone + language persist; one agent per
 *    connected account (assignment is unambiguous);
 *  - sends retry ONCE on transient failure; a final failure
 *    is stored as a FAILED message (reply status), not lost.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createHmac } from 'node:crypto';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 31).toString('base64');
process.env.META_WEBHOOK_VERIFY_TOKEN = 'verify-token-123';
process.env.META_APP_SECRET = 'app-secret-xyz';

let app: any;
let dbRef: any;
let sendAttempts = 0;
let sendFailuresLeft = 0;

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login.status).toBe(200);
  return { Authorization: `Bearer ${login.body.token}` };
}
function signedPost(payload: any) {
  const raw = JSON.stringify(payload);
  const sig = 'sha256=' + createHmac('sha256', 'app-secret-xyz').update(raw).digest('hex');
  return request(app).post('/api/webhooks/meta').set('Content-Type', 'application/json').set('x-hub-signature-256', sig).send(raw);
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setMetaFetch } = await import('../meta.js');
  setMetaFetch(async (url: string, init: any = {}) => {
    const u = new URL(url);
    const ok = (data: any) => ({ status: 200, ok: true, json: async () => data, headers: { get: () => null } });
    if (u.pathname === '/v21.0/oauth/access_token') return ok({ access_token: u.searchParams.get('grant_type') === 'fb_exchange_token' ? 'LONG_USER_TOKEN' : 'SHORT_USER_TOKEN' });
    if (u.pathname === '/v21.0/me/accounts') return ok({ data: [{ id: '555', name: 'Rifat Fashion', access_token: 'PAGE_TOKEN_555', instagram_business_account: { id: 'ig-9', username: 'rifat.fashion' } }] });
    if (u.pathname === '/v21.0/me') return ok({ id: '111', name: 'Owner' });
    if (u.pathname === '/v21.0/777' && u.searchParams.get('fields') === 'access_token') return ok({ access_token: 'PAGE_TOKEN' });
    if (u.pathname === '/v21.0/777') return ok({ name: 'Retry Shop', followers_count: 5, fan_count: 5, about: '' });
    if (u.pathname === '/v21.0/777/messages' && (init.method ?? 'GET') === 'POST') {
      sendAttempts++;
      if (sendFailuresLeft > 0) { sendFailuresLeft--; return { status: 500, ok: false, json: async () => ({ error: { code: 2, message: 'temporary glitch' } }), headers: { get: () => null } }; }
      return ok({ recipient_id: 'psid-r', message_id: 'mid.retry.ok' });
    }
    return { status: 404, ok: false, json: async () => ({ error: { code: 100, message: 'nf' } }), headers: { get: () => null } };
  });
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({
    name: 'gemini', isConfigured: () => true,
    complete: async () => 'Assalamu alaikum! How can I help?',
    streamComplete: async (_req: any, cb: any) => { cb.onText('ok'); return { text: 'ok' }; },
  } as any);
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
  delete process.env.VAULT_MASTER_KEY;
  delete process.env.META_APP_ID;
  delete process.env.META_WEBHOOK_VERIFY_TOKEN;
  delete process.env.META_APP_SECRET;
});

describe('assistant product facts (screenshot fix)', () => {
  it('the shipped prompt carries the real connection steps, and the stored row is refreshed', async () => {
    const { ONNO_CHAT_PROMPT, seedSystemAgent } = await import('../db.js');
    expect(ONNO_CHAT_PROMPT).toContain('Connected accounts');
    expect(ONNO_CHAT_PROMPT).toContain('Unified Inbox');
    expect(ONNO_CHAT_PROMPT).toContain('never invent buttons');
    dbRef.prepare("UPDATE agents SET system_prompt = 'stale prompt' WHERE slug = 'onno'").run();
    const refreshed = seedSystemAgent(dbRef);
    expect(refreshed.system_prompt).toBe(ONNO_CHAT_PROMPT);
  });
});

describe('Meta OAuth', () => {
  it('is honestly unavailable until the platform Meta app is configured', async () => {
    delete process.env.META_APP_ID;
    const A = await bearerFor(998001, 'oauth-a@test.dev');
    expect((await request(app).get('/api/meta/oauth/status').set(A)).body.configured).toBe(false);
    const r = await request(app).post('/api/meta/oauth/start-url').set(A).send({});
    expect(r.status).toBe(503);
    expect(r.body.code).toBe('META_OAUTH_NOT_CONFIGURED');
  });

  it('with the app configured: dialog URL, callback stores one connection per Page, reconnect refreshes it', async () => {
    process.env.META_APP_ID = '1234567890';
    const A = await bearerFor(998011, 'oauth-b@test.dev');
    const start = await request(app).post('/api/meta/oauth/start-url').set(A).send({});
    expect(start.status).toBe(200);
    const url = new URL(start.body.url);
    expect(url.hostname).toBe('www.facebook.com');
    expect(url.searchParams.get('scope')).toContain('pages_messaging');
    expect(url.searchParams.get('scope')).toContain('instagram_manage_messages');
    const state = url.searchParams.get('state')!;
    const cb = await request(app).get('/api/meta/oauth/callback').query({ code: 'CODE1', state });
    expect(cb.status).toBe(302);
    expect(cb.headers.location).toContain('meta_connected=1');
    const creds = await request(app).get('/api/vault/credentials').set(A);
    const metas = creds.body.credentials.filter((c: any) => c.provider === 'meta');
    expect(metas).toHaveLength(1);
    expect(metas[0].label).toBe('Rifat Fashion');
    const pages = dbRef.prepare('SELECT * FROM social_pages WHERE page_id = ?').all('555') as any[];
    expect(pages).toHaveLength(1);
    expect(pages[0].ig_user_id).toBe('ig-9');
    // Reconnect: same flow again — still ONE connection.
    const start2 = await request(app).post('/api/meta/oauth/start-url').set(A).send({});
    const state2 = new URL(start2.body.url).searchParams.get('state')!;
    await request(app).get('/api/meta/oauth/callback').query({ code: 'CODE2', state: state2 });
    const creds2 = await request(app).get('/api/vault/credentials').set(A);
    expect(creds2.body.credentials.filter((c: any) => c.provider === 'meta')).toHaveLength(1);
    // A tampered state is refused.
    const bad = await request(app).get('/api/meta/oauth/callback').query({ code: 'X', state: 'AAAA.invalid' });
    expect(bad.status).toBe(400);
    delete process.env.META_APP_ID;
  });
});

describe('social config upgrades', () => {
  it('tone + language persist, and an account belongs to exactly one agent', async () => {
    const A = await bearerFor(998021, 'oauth-c@test.dev');
    const c = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'meta', label: 'P', fields: { accessToken: 'TOK', pageId: '888' } });
    const credId = c.body.credential.id;
    const a1 = (await request(app).post('/api/me/agents').set(A).send({ name: 'Agent One', systemPrompt: 'One.' })).body.agent;
    const a2 = (await request(app).post('/api/me/agents').set(A).send({ name: 'Agent Two', systemPrompt: 'Two.' })).body.agent;
    const put1 = await request(app).put(`/api/me/agents/${a1.id}/social`).set(A)
      .send({ credentialId: credId, autoMessages: true, autoComments: false, hideSpam: false, handoverKeywords: '', tone: 'formal', language: 'bn' });
    expect(put1.body.config).toMatchObject({ tone: 'formal', language: 'bn' });
    await request(app).put(`/api/me/agents/${a2.id}/social`).set(A)
      .send({ credentialId: credId, autoMessages: true, autoComments: true, hideSpam: false, handoverKeywords: '' });
    expect((await request(app).get(`/api/me/agents/${a1.id}/social`).set(A)).body.config).toBeNull();
    expect((await request(app).get(`/api/me/agents/${a2.id}/social`).set(A)).body.config).toMatchObject({ credentialId: credId, tone: 'friendly', language: 'auto' });
  });
});

describe('send retry + reply status', () => {
  let A: any; let ownerId: number;
  beforeAll(async () => {
    A = await bearerFor(998031, 'oauth-d@test.dev');
    const { getUser } = await import('../db.js');
    ownerId = getUser(dbRef, 998031)!.id;
    const c = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'meta', label: 'Retry', fields: { accessToken: 'TOK7', pageId: '777' } });
    await request(app).post(`/api/stores/meta/${c.body.credential.id}/test`).set(A);
    const ag = (await request(app).post('/api/me/agents').set(A).send({ name: 'Retry Agent', systemPrompt: 'Help.' })).body.agent;
    await request(app).put(`/api/me/agents/${ag.id}/social`).set(A)
      .send({ credentialId: c.body.credential.id, autoMessages: true, autoComments: false, hideSpam: false, handoverKeywords: '' });
  });
  const evt = (mid: string) => ({ object: 'page', entry: [{ id: '777', time: 1, messaging: [{ sender: { id: 'psid-r' }, recipient: { id: '777' }, timestamp: 1764000000000, message: { mid, text: 'Hello shop' } }] }] });

  it('a transient send failure is retried once and lands as sent', async () => {
    sendAttempts = 0; sendFailuresLeft = 1;
    await signedPost(evt('mid.r1'));
    expect(sendAttempts).toBe(2);
    const rows = dbRef.prepare("SELECT * FROM social_messages WHERE origin = 'ai'").all() as any[];
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('sent');
  });

  it('a persistent failure is stored as a FAILED reply — visible, never vanished or faked', async () => {
    sendAttempts = 0; sendFailuresLeft = 99;
    await signedPost(evt('mid.r2'));
    expect(sendAttempts).toBe(2); // one retry, then it stops
    const rows = dbRef.prepare("SELECT * FROM social_messages WHERE origin = 'ai' ORDER BY id DESC").all() as any[];
    expect(rows[0].status).toBe('failed');
    const { listConversations, listMessages } = await import('../social.js');
    const conv = listConversations(dbRef, ownerId)[0];
    expect(listMessages(dbRef, ownerId, conv.id)!.filter((m) => m.status === 'failed')).toHaveLength(1);
  });
});
