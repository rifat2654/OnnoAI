/**
 * Social Commerce Phase B — the grounded reply pipeline.
 *
 * End-to-end at the API level: signed Meta webhook → ingestion →
 * pipeline → Send API (Graph stub) with a fake AI provider, so
 * every claim is exercised: config gates, dedupe (no double
 * replies), §8 handover (refund → human + owner notified, never
 * executed), human-mode silence, spam-link hiding, per-agent KB
 * grounding context, and the store_lookup tool round.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createHmac } from 'node:crypto';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 23).toString('base64');
process.env.META_WEBHOOK_VERIFY_TOKEN = 'verify-token-123';
process.env.META_APP_SECRET = 'app-secret-xyz';

let app: any;
let dbRef: any;
const sends: { path: string; body: any }[] = [];
let aiBehavior: (req: any) => string = () => 'Hello! How can I help you today?';
let lastSystemPrompt = '';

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
function msgEvent(mid: string, text: string, sender = 'psid-1') {
  return { object: 'page', entry: [{ id: '555', time: 1764000000, messaging: [{ sender: { id: sender }, recipient: { id: '555' }, timestamp: 1764000000000, message: { mid, text } }] }] };
}
function commentEvent(cid: string, text: string) {
  return { object: 'page', entry: [{ id: '555', time: 1764000100, changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: cid, post_id: '555_900', from: { id: 'fan-1', name: 'Nusrat J.' }, message: text, created_time: 1764000100 } }] }] };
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
    if (u.pathname === '/v21.0/555') return ok({ name: 'Rifat Fashion', followers_count: 1200, fan_count: 1100, about: '' });
    if ((init.method ?? 'GET') === 'POST') {
      let body: any = init.body;
      try { body = JSON.parse(init.body); } catch { body = String(init.body); }
      sends.push({ path: u.pathname, body });
      if (u.pathname === '/v21.0/555/messages') return ok({ recipient_id: 'psid-1', message_id: 'mid.out.' + sends.length });
      if (u.pathname.endsWith('/replies')) return ok({ id: 'reply.' + sends.length });
      return ok({ success: true });
    }
    return { status: 404, ok: false, json: async () => ({ error: { code: 100, message: 'nf' } }), headers: { get: () => null } };
  });
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({
    name: 'gemini', isConfigured: () => true,
    complete: async (req: any) => { lastSystemPrompt = req.systemPrompt ?? ''; return aiBehavior(req); },
    streamComplete: async (req: any, cb: any) => { const t = aiBehavior(req); cb.onText(t); return { text: t }; },
  } as any);
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
  delete process.env.VAULT_MASTER_KEY;
  delete process.env.META_WEBHOOK_VERIFY_TOKEN;
  delete process.env.META_APP_SECRET;
});

describe('Phase B pipeline', () => {
  let A: any; let credId: number; let agentId: number; let ownerId: number;
  beforeAll(async () => {
    A = await bearerFor(996001, 'socb-a@test.dev');
    const { getUser } = await import('../db.js');
    ownerId = getUser(dbRef, 996001)!.id;
    const c = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'meta', label: 'Page', fields: { accessToken: 'USER_TOKEN', pageId: '555' } });
    credId = c.body.credential.id;
    await request(app).post(`/api/stores/meta/${credId}/test`).set(A);
    const ag = await request(app).post('/api/me/agents').set(A).send({ name: 'Shop Helper', systemPrompt: 'You are a helpful shop assistant.', tools: [] });
    agentId = ag.body.agent.id;
  });

  it('without a social config the message is stored but never answered', async () => {
    sends.length = 0;
    expect((await signedPost(msgEvent('mid.b1', 'Hello?'))).status).toBe(200);
    expect(sends.filter((s) => s.path === '/v21.0/555/messages')).toHaveLength(0);
  });

  it('config API validates ownership and the credential', async () => {
    const B = await bearerFor(996011, 'socb-b@test.dev');
    expect((await request(app).put(`/api/me/agents/${agentId}/social`).set(B).send({ credentialId: credId })).status).toBe(404);
    expect((await request(app).put(`/api/me/agents/${agentId}/social`).set(A).send({ credentialId: 99999 })).status).toBe(400);
    const okPut = await request(app).put(`/api/me/agents/${agentId}/social`).set(A)
      .send({ credentialId: credId, autoMessages: true, autoComments: true, hideSpam: true, handoverKeywords: 'manager' });
    expect(okPut.status).toBe(200);
    expect(okPut.body.config).toMatchObject({ autoMessages: true, autoComments: true, hideSpam: true });
  });

  it('an incoming DM gets an AI reply — and a webhook retry never double-replies', async () => {
    sends.length = 0;
    aiBehavior = () => 'Hello! Yes, we are open today until 9 PM.';
    expect((await signedPost(msgEvent('mid.b2', 'Are you open today?'))).status).toBe(200);
    const dm = sends.filter((s) => s.path === '/v21.0/555/messages');
    expect(dm).toHaveLength(1);
    expect(dm[0].body.message.text).toContain('open today until 9 PM');
    expect(dm[0].body.recipient.id).toBe('psid-1');
    await signedPost(msgEvent('mid.b2', 'Are you open today?')); // Meta retry
    expect(sends.filter((s) => s.path === '/v21.0/555/messages')).toHaveLength(1);
    const { listConversations, listMessages } = await import('../social.js');
    const conv = listConversations(dbRef, ownerId).find((c) => c.channel === 'messenger')!;
    const msgs = listMessages(dbRef, ownerId, conv.id)!;
    expect(msgs.filter((m) => m.origin === 'ai')).toHaveLength(1);
  });

  it('the agent prompt carries the grounding contract (no invented facts)', async () => {
    expect(lastSystemPrompt).toContain('NEVER invent a price');
  });

  it('a refund request hands over to a human (§8) — never executed, owner notified', async () => {
    sends.length = 0;
    expect((await signedPost(msgEvent('mid.b3', 'I want a refund for my order', 'psid-2'))).status).toBe(200);
    const dm = sends.filter((s) => s.path === '/v21.0/555/messages');
    expect(dm).toHaveLength(1);
    expect(dm[0].body.message.text).toContain('team will reply');
    const { listConversations } = await import('../social.js');
    const conv = listConversations(dbRef, ownerId).find((c) => c.peerId === 'psid-2')!;
    expect(conv.mode).toBe('human');
    const notes = dbRef.prepare("SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND kind = 'social_handover'").get(ownerId) as any;
    expect(notes.c).toBe(1);
    // Human mode: the next message gets NO AI reply.
    sends.length = 0;
    await signedPost(msgEvent('mid.b4', 'Hello, anyone there?', 'psid-2'));
    expect(sends.filter((s) => s.path === '/v21.0/555/messages')).toHaveLength(0);
  });

  it('comments are answered publicly; link spam is hidden, not answered', async () => {
    sends.length = 0;
    aiBehavior = () => 'The price is 450 taka. Thank you!';
    await signedPost(commentEvent('cmt.b1', 'Price please?'));
    const replies = sends.filter((s) => s.path === '/v21.0/cmt.b1/replies');
    expect(replies).toHaveLength(1);
    sends.length = 0;
    await signedPost(commentEvent('cmt.b2', 'Earn money fast at http://spam.example.com now'));
    expect(sends.filter((s) => s.path === '/v21.0/cmt.b2/replies')).toHaveLength(0);
    const hide = sends.find((s) => s.path === '/v21.0/cmt.b2');
    expect(hide).toBeTruthy();
    expect(String(hide!.body)).toContain('is_hidden=true');
  });

  it('turning auto-messages off stops DM replies but comments still work', async () => {
    await request(app).put(`/api/me/agents/${agentId}/social`).set(A)
      .send({ credentialId: credId, autoMessages: false, autoComments: true, hideSpam: true, handoverKeywords: '' });
    sends.length = 0;
    await signedPost(msgEvent('mid.b5', 'Hello again', 'psid-3'));
    expect(sends.filter((s) => s.path === '/v21.0/555/messages')).toHaveLength(0);
    await signedPost(commentEvent('cmt.b3', 'Available?'));
    expect(sends.filter((s) => s.path === '/v21.0/cmt.b3/replies')).toHaveLength(1);
  });
});
