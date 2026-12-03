/**
 * Social Commerce Phase C — Unified Inbox API.
 *
 * Pins: the stored cross-channel list with previews, reading a
 * thread marks it read, a human reply goes out through the Send
 * API / comment reply and takes the conversation over
 * (mode=human), the mode can be handed back to the AI, and
 * another business sees none of it.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createHmac } from 'node:crypto';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 29).toString('base64');
process.env.META_WEBHOOK_VERIFY_TOKEN = 'verify-token-123';
process.env.META_APP_SECRET = 'app-secret-xyz';

let app: any;
let dbRef: any;
const sends: { path: string; body: any }[] = [];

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
    if (u.pathname === '/v21.0/me') return ok({ id: '111', name: 'Owner' });
    if (u.pathname === '/v21.0/555' && u.searchParams.get('fields') === 'access_token') return ok({ access_token: 'PAGE_TOKEN' });
    if (u.pathname === '/v21.0/555') return ok({ name: 'Shop', followers_count: 1, fan_count: 1, about: '' });
    if ((init.method ?? 'GET') === 'POST') {
      let body: any = init.body; try { body = JSON.parse(init.body); } catch { body = String(init.body); }
      sends.push({ path: u.pathname, body });
      if (u.pathname === '/v21.0/555/messages') return ok({ recipient_id: 'psid-1', message_id: 'mid.human.1' });
      if (u.pathname.endsWith('/replies')) return ok({ id: 'reply.human.1' });
      return ok({ success: true });
    }
    return { status: 404, ok: false, json: async () => ({ error: { code: 100, message: 'nf' } }), headers: { get: () => null } };
  });
});
afterAll(() => {
  delete process.env.VAULT_MASTER_KEY;
  delete process.env.META_WEBHOOK_VERIFY_TOKEN;
  delete process.env.META_APP_SECRET;
});

describe('Unified Inbox API', () => {
  let A: any; let convId: number;
  beforeAll(async () => {
    A = await bearerFor(997001, 'socb-c@test.dev');
    const c = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'meta', label: 'Page', fields: { accessToken: 'USER_TOKEN', pageId: '555' } });
    await request(app).post(`/api/stores/meta/${c.body.credential.id}/test`).set(A); // registers Page 555
    // No social config exists in this file, so the pipeline stays
    // silent — the inbox is purely the owner's surface here.
    await signedPost({ object: 'page', entry: [{ id: '555', time: 1, messaging: [{ sender: { id: 'psid-9' }, recipient: { id: '555' }, timestamp: 1764000000000, message: { mid: 'mid.c1', text: 'Do you deliver to Sylhet?' } }] }] });
  });

  it('lists the conversation with a preview and unread count', async () => {
    const r = await request(app).get('/api/inbox/conversations').set(A);
    expect(r.status).toBe(200);
    expect(r.body.conversations).toHaveLength(1);
    convId = r.body.conversations[0].id;
    expect(r.body.conversations[0]).toMatchObject({ channel: 'messenger', unreadCount: 1, lastMessage: 'Do you deliver to Sylhet?' });
  });

  it('reading the thread returns messages and clears the unread count', async () => {
    const r = await request(app).get(`/api/inbox/conversations/${convId}/messages`).set(A);
    expect(r.status).toBe(200);
    expect(r.body.messages).toHaveLength(1);
    const again = await request(app).get('/api/inbox/conversations').set(A);
    expect(again.body.conversations[0].unreadCount).toBe(0);
  });

  it('a human reply is sent through the Send API, stored, and takes over the conversation', async () => {
    sends.length = 0;
    const r = await request(app).post(`/api/inbox/conversations/${convId}/reply`).set(A).send({ text: 'Yes, we deliver to Sylhet in 2 days.' });
    expect(r.status).toBe(200);
    const dm = sends.find((s) => s.path === '/v21.0/555/messages');
    expect(dm?.body.message.text).toBe('Yes, we deliver to Sylhet in 2 days.');
    expect(dm?.body.recipient.id).toBe('psid-9');
    const thread = await request(app).get(`/api/inbox/conversations/${convId}/messages`).set(A);
    expect(thread.body.messages).toHaveLength(2);
    expect(thread.body.messages[1]).toMatchObject({ origin: 'human', direction: 'out' });
    expect(thread.body.conversation.mode).toBe('human');
  });

  it('the conversation can be handed back to the AI; empty replies are refused', async () => {
    const back = await request(app).post(`/api/inbox/conversations/${convId}/mode`).set(A).send({ mode: 'ai' });
    expect(back.status).toBe(200);
    const thread = await request(app).get(`/api/inbox/conversations/${convId}/messages`).set(A);
    expect(thread.body.conversation.mode).toBe('ai');
    expect((await request(app).post(`/api/inbox/conversations/${convId}/reply`).set(A).send({ text: '  ' })).status).toBe(400);
    expect((await request(app).post(`/api/inbox/conversations/${convId}/mode`).set(A).send({ mode: 'robot' })).status).toBe(400);
  });

  it("another business cannot see or touch this inbox", async () => {
    const B = await bearerFor(997011, 'socb-d@test.dev');
    expect((await request(app).get('/api/inbox/conversations').set(B)).body.conversations).toHaveLength(0);
    expect((await request(app).get(`/api/inbox/conversations/${convId}/messages`).set(B)).status).toBe(404);
    expect((await request(app).post(`/api/inbox/conversations/${convId}/reply`).set(B).send({ text: 'intruder' })).status).toBe(404);
  });
});
