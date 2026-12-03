/**
 * Social Commerce Phase A — reception & storage.
 *
 * Pins: webhook hub verification (configured/unconfigured),
 * X-Hub-Signature-256 enforcement, Page routing via the
 * registration map, idempotent ingestion (Meta retries can
 * never duplicate a message), echo suppression, comment-event
 * ingestion, unknown-Page tolerance, and the Send/comment API
 * client functions against a Graph stub. Real webhook delivery
 * needs the owner's Meta app (Phase D) — never claimed here.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createHmac } from 'node:crypto';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 19).toString('base64');
process.env.META_WEBHOOK_VERIFY_TOKEN = 'verify-token-123';
process.env.META_APP_SECRET = 'app-secret-xyz';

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

function signedPost(payload: any, secret = 'app-secret-xyz') {
  const raw = JSON.stringify(payload);
  const sig = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
  return request(app).post('/api/webhooks/meta')
    .set('Content-Type', 'application/json')
    .set('x-hub-signature-256', sig)
    .send(raw);
}

const MSG_EVENT = {
  object: 'page',
  entry: [{
    id: '555', time: 1764000000,
    messaging: [{ sender: { id: 'psid-1' }, recipient: { id: '555' }, timestamp: 1764000000000, message: { mid: 'mid.001', text: 'Is the blue t-shirt in stock?' } }],
  }],
};
const COMMENT_EVENT = {
  object: 'page',
  entry: [{
    id: '555', time: 1764000100,
    changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'cmt.001', post_id: '555_900', from: { id: 'fan-1', name: 'Nusrat J.' }, message: 'Price please?', created_time: 1764000100 } }],
  }],
};

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setMetaFetch } = await import('../meta.js');
  setMetaFetch(async (url: string, init: any = {}) => {
    const u = new URL(url);
    const ok = (data: any) => ({ status: 200, ok: true, json: async () => data, headers: { get: () => null } });
    if (u.pathname === '/v21.0/me') return ok({ id: '111', name: 'Test Owner' });
    if (u.pathname === '/v21.0/555' && u.searchParams.get('fields') === 'access_token') return ok({ access_token: 'PAGE_TOKEN' });
    if (u.pathname === '/v21.0/555') return ok({ name: 'Rifat Fashion', followers_count: 1200, fan_count: 1100, about: '' });
    if (u.pathname === '/v21.0/555/messages') return ok({ recipient_id: 'psid-1', message_id: 'mid.out.1' });
    if (u.pathname === '/v21.0/cmt.001/replies') return ok({ id: 'cmt.002' });
    if (u.pathname === '/v21.0/555_900/comments') return ok({ data: [{ id: 'cmt.001', from: { id: 'fan-1', name: 'Nusrat J.' }, message: 'Price please?', created_time: '2026-12-01T09:00:00+0000', like_count: 2 }] });
    return { status: 404, ok: false, json: async () => ({ error: { code: 100, message: 'nf' } }), headers: { get: () => null } };
  });
});
afterAll(() => {
  delete process.env.VAULT_MASTER_KEY;
  delete process.env.META_WEBHOOK_VERIFY_TOKEN;
  delete process.env.META_APP_SECRET;
});

describe('webhook verification + signature', () => {
  it('hub verification returns the challenge for the right token, 403 otherwise', async () => {
    const good = await request(app).get('/api/webhooks/meta').query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'verify-token-123', 'hub.challenge': 'CH-42' });
    expect(good.status).toBe(200);
    expect(good.text).toBe('CH-42');
    const bad = await request(app).get('/api/webhooks/meta').query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': 'CH-42' });
    expect(bad.status).toBe(403);
  });

  it('a POST with a bad signature is rejected (401) and stores nothing', async () => {
    const r = await signedPost(MSG_EVENT, 'the-wrong-secret');
    expect(r.status).toBe(401);
    const rows = dbRef.prepare('SELECT COUNT(*) AS c FROM social_messages').get() as any;
    expect(rows.c).toBe(0);
  });
});

describe('ingestion (routing, dedupe, echo, comments)', () => {
  let ownerId: number;
  beforeAll(async () => {
    const A = await bearerFor(995001, 'soc-a@test.dev');
    const c = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'meta', label: 'Page', fields: { accessToken: 'USER_TOKEN', pageId: '555' } });
    expect(c.status).toBe(201);
    const test = await request(app).post(`/api/stores/meta/${c.body.credential.id}/test`).set(A);
    expect(test.status).toBe(200); // registers Page 555 → this business
    const { getUser } = await import('../db.js');
    ownerId = getUser(dbRef, 995001)!.id;
  });

  it('a message event is stored once — Meta retries never duplicate it', async () => {
    expect((await signedPost(MSG_EVENT)).status).toBe(200);
    expect((await signedPost(MSG_EVENT)).status).toBe(200); // retry
    const { listConversations, listMessages } = await import('../social.js');
    const convs = listConversations(dbRef, ownerId);
    expect(convs).toHaveLength(1);
    expect(convs[0]).toMatchObject({ channel: 'messenger', peerId: 'psid-1', unreadCount: 1 });
    const msgs = listMessages(dbRef, ownerId, convs[0].id)!;
    expect(msgs).toHaveLength(1);
    expect(msgs[0].body).toContain('blue t-shirt');
  });

  it('echo events (our own sends) are never stored', async () => {
    const echo = JSON.parse(JSON.stringify(MSG_EVENT));
    echo.entry[0].messaging[0].message = { mid: 'mid.echo', text: 'Our own reply', is_echo: true };
    echo.entry[0].sender = { id: '555' };
    expect((await signedPost(echo)).status).toBe(200);
    const rows = dbRef.prepare("SELECT COUNT(*) AS c FROM social_messages WHERE external_id = 'mid.echo'").get() as any;
    expect(rows.c).toBe(0);
  });

  it('a comment event lands in an fb_comment conversation with the author name', async () => {
    expect((await signedPost(COMMENT_EVENT)).status).toBe(200);
    const { listConversations, listMessages } = await import('../social.js');
    const convs = listConversations(dbRef, ownerId);
    const cc = convs.find((c) => c.channel === 'fb_comment');
    expect(cc).toBeTruthy();
    expect(cc!.peerName).toBe('Nusrat J.');
    expect(listMessages(dbRef, ownerId, cc!.id)![0].body).toBe('Price please?');
  });

  it('events for an unknown Page are accepted (200) and ignored', async () => {
    const unknown = JSON.parse(JSON.stringify(MSG_EVENT));
    unknown.entry[0].id = '999999';
    unknown.entry[0].messaging[0].message.mid = 'mid.unknown';
    expect((await signedPost(unknown)).status).toBe(200);
    const rows = dbRef.prepare("SELECT COUNT(*) AS c FROM social_messages WHERE external_id = 'mid.unknown'").get() as any;
    expect(rows.c).toBe(0);
  });

  it("one business's inbox is invisible to another user", async () => {
    const { listConversations, listMessages } = await import('../social.js');
    const { getUser } = await import('../db.js');
    await bearerFor(995011, 'soc-b@test.dev');
    const other = getUser(dbRef, 995011)!;
    expect(listConversations(dbRef, other.id)).toHaveLength(0);
    const convs = listConversations(dbRef, ownerId);
    expect(listMessages(dbRef, other.id, convs[0].id)).toBeNull();
  });
});

describe('Send API + comment client functions', () => {
  it('metaSendMessage / metaListComments / metaReplyToComment hit the right Graph paths', async () => {
    const { metaSendMessage, metaListComments, metaReplyToComment } = await import('../meta.js');
    const cred = { accessToken: 'USER_TOKEN', pageId: '555' };
    const sent = await metaSendMessage(cred, 'psid-1', 'Yes, it is in stock!');
    expect(sent.messageId).toBe('mid.out.1');
    const comments = await metaListComments(cred, '555_900');
    expect(comments[0]).toMatchObject({ id: 'cmt.001', fromName: 'Nusrat J.', likeCount: 2 });
    const reply = await metaReplyToComment(cred, 'cmt.001', 'Price is 450 taka.');
    expect(reply.id).toBe('cmt.002');
  });
});
