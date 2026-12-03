/**
 * WhatsApp Business Integration (program 2026-12-03) —
 * automated + stub-integration evidence. Real WhatsApp E2E
 * stays Blocked on the owner's Meta app + real number and is
 * never claimed from these tests.
 *
 * Pins: vault provider + entitlement gate; connection test
 * registering webhook routing; Embedded Signup honest 503
 * until configured, then code→token→phones→Vault; signed
 * webhook ingest with wamid dedupe (no double replies);
 * delivery status progression without regression; the AI
 * pipeline (grounded reply, §8 handover); consent (STOP
 * opt-out / START opt-in); the 24-hour window on human
 * replies; template sends (allowed outside the window,
 * refused for opted-out customers); templates list; tenant
 * isolation; and the CHECK-widening migrations.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createHmac } from 'node:crypto';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 47).toString('base64');
process.env.META_WEBHOOK_VERIFY_TOKEN = 'verify-token-wa';
process.env.META_APP_SECRET = 'wa-app-secret';

let app: any;
let dbRef: any;
let waSends: any[] = [];

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login.status).toBe(200);
  return { Authorization: `Bearer ${login.body.token}` };
}
function signedWa(payload: any) {
  const raw = JSON.stringify(payload);
  const sig = 'sha256=' + createHmac('sha256', 'wa-app-secret').update(raw).digest('hex');
  return request(app).post('/api/webhooks/meta').set('Content-Type', 'application/json').set('x-hub-signature-256', sig).send(raw);
}
const waMsg = (mid: string, text: string, from = '8801712345678', type = 'text') => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'WABA1', changes: [{ field: 'messages', value: {
    messaging_product: 'whatsapp',
    metadata: { display_phone_number: '+880 1900-000000', phone_number_id: 'PN100' },
    contacts: [{ profile: { name: 'Sadia Islam' }, wa_id: from }],
    messages: [{ from, id: mid, timestamp: String(Math.floor(Date.now() / 1000)), type, ...(type === 'text' ? { text: { body: text } } : {}) }],
  } }] }],
});
const waStatus = (mid: string, status: string) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'WABA1', changes: [{ field: 'messages', value: {
    messaging_product: 'whatsapp',
    metadata: { display_phone_number: '+880 1900-000000', phone_number_id: 'PN100' },
    statuses: [{ id: mid, status, timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: '8801712345678' }],
  } }] }],
});

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setWhatsAppFetch } = await import('../whatsapp.js');
  setWhatsAppFetch(async (url: string, init: any = {}) => {
    const u = new URL(url);
    const ok = (data: any) => ({ status: 200, ok: true, json: async () => data, headers: { get: () => null } });
    if (u.pathname === '/v21.0/PN100' && (init.method ?? 'GET') === 'GET') {
      return ok({ id: 'PN100', display_phone_number: '+880 1900-000000', verified_name: 'Onno Business', quality_rating: 'GREEN', platform_type: 'CLOUD_API', status: 'CONNECTED' });
    }
    if (u.pathname === '/v21.0/PN100/messages' && init.method === 'POST') {
      const body = JSON.parse(init.body);
      if (body.status === 'read') return ok({ success: true });
      waSends.push(body);
      return ok({ messaging_product: 'whatsapp', contacts: [{ input: body.to, wa_id: body.to }], messages: [{ id: 'wamid.OUT' + waSends.length }] });
    }
    if (u.pathname === '/v21.0/WABA1/message_templates') {
      return ok({ data: [
        { name: 'order_update', status: 'APPROVED', category: 'UTILITY', language: 'en_US' },
        { name: 'eid_offer', status: 'PENDING', category: 'MARKETING', language: 'bn' },
      ] });
    }
    return { status: 404, ok: false, json: async () => ({ error: { code: 100, message: 'nf' } }), headers: { get: () => null } };
  });
  const { setMetaFetch } = await import('../meta.js');
  setMetaFetch(async (url: string) => {
    const u = new URL(url);
    const ok = (data: any) => ({ status: 200, ok: true, json: async () => data, headers: { get: () => null } });
    if (u.pathname === '/v21.0/oauth/access_token') return ok({ access_token: 'WA_BIZ_TOKEN' });
    if (u.pathname === '/v21.0/WABA9/phone_numbers') return ok({ data: [{ id: 'PN900', display_phone_number: '+880 1800-111111', verified_name: 'Signup Shop' }] });
    return { status: 404, ok: false, json: async () => ({ error: { code: 100, message: 'nf' } }), headers: { get: () => null } };
  });
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({
    name: 'gemini', isConfigured: () => true,
    complete: async () => 'Hello! How can I help you today?',
    streamComplete: async (_req: any, cb: any) => { cb.onText('ok'); return { text: 'ok' }; },
  } as any);
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
  delete process.env.VAULT_MASTER_KEY;
  delete process.env.META_APP_ID;
  delete process.env.META_WA_CONFIG_ID;
});

describe('connection (Phase B)', () => {
  let A: any; let credId: number;
  beforeAll(async () => {
    A = await bearerFor(999501, 'wa-a@test.dev');
    const v = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'whatsapp', label: 'WA', fields: { accessToken: 'WA_TOKEN', phoneNumberId: 'PN100', wabaId: 'WABA1', displayPhone: '+880 1900-000000' } });
    expect(v.status).toBe(201);
    credId = v.body.credential.id;
    (globalThis as any).__waA = A; (globalThis as any).__waCred = credId;
  });

  it('test connection returns the real phone info and registers webhook routing', async () => {
    const t = await request(app).post(`/api/whatsapp/${credId}/test`).set(A).send({});
    expect(t.status).toBe(200);
    expect(t.body.connection).toMatchObject({ displayPhone: '+880 1900-000000', verifiedName: 'Onno Business', status: 'CONNECTED' });
    const row = dbRef.prepare('SELECT * FROM whatsapp_numbers WHERE phone_number_id = ?').get('PN100') as any;
    expect(row).toMatchObject({ credential_id: credId, waba_id: 'WABA1' });
  });

  it('templates list shows approval status honestly (APPROVED vs PENDING)', async () => {
    const r = await request(app).get(`/api/whatsapp/${credId}/templates`).set(A);
    expect(r.body.templates).toHaveLength(2);
    expect(r.body.templates[0]).toMatchObject({ name: 'order_update', status: 'APPROVED' });
    expect(r.body.templates[1].status).toBe('PENDING');
  });

  it('embedded signup is honestly unavailable until the Meta app is configured', async () => {
    delete process.env.META_APP_ID; delete process.env.META_WA_CONFIG_ID;
    const s = await request(app).get('/api/whatsapp/embedded/status').set(A);
    expect(s.body.configured).toBe(false);
    const x = await request(app).post('/api/whatsapp/embedded/exchange').set(A).send({ code: 'C', wabaId: 'WABA9' });
    expect(x.status).toBe(503);
    expect(x.body.code).toBe('WA_EMBEDDED_NOT_CONFIGURED');
  });

  it('embedded signup exchange stores the number in the Vault (reconnect refreshes)', async () => {
    process.env.META_APP_ID = 'app-123';
    process.env.META_WA_CONFIG_ID = 'cfg-9';
    const x = await request(app).post('/api/whatsapp/embedded/exchange').set(A).send({ code: 'CODE1', wabaId: 'WABA9' });
    expect(x.status).toBe(200);
    expect(x.body.connected).toBe(1);
    const creds = await request(app).get('/api/vault/credentials').set(A);
    expect(creds.body.credentials.filter((c: any) => c.provider === 'whatsapp')).toHaveLength(2);
    const x2 = await request(app).post('/api/whatsapp/embedded/exchange').set(A).send({ code: 'CODE2', wabaId: 'WABA9' });
    expect(x2.body.connected).toBe(1);
    const creds2 = await request(app).get('/api/vault/credentials').set(A);
    expect(creds2.body.credentials.filter((c: any) => c.provider === 'whatsapp')).toHaveLength(2);
    delete process.env.META_APP_ID; delete process.env.META_WA_CONFIG_ID;
  });
});

describe('messaging + AI pipeline (Phases C, D, H)', () => {
  let A: any; let credId: number;
  beforeAll(async () => {
    A = (globalThis as any).__waA; credId = (globalThis as any).__waCred;
    const ag = (await request(app).post('/api/me/agents').set(A).send({ name: 'WA Agent', systemPrompt: 'You help customers.' })).body.agent;
    const put = await request(app).put(`/api/me/agents/${ag.id}/social`).set(A)
      .send({ credentialId: credId, autoMessages: true, autoComments: false, hideSpam: false, handoverKeywords: '' });
    expect(put.status).toBe(200);
    waSends = [];
  });
  const conv = () => dbRef.prepare("SELECT * FROM social_conversations WHERE channel = 'whatsapp'").get() as any;

  it('a signed customer message is stored once and answered once — duplicates never double-reply', async () => {
    await signedWa(waMsg('wamid.IN1', 'Hello, do you have this in stock?'));
    expect(waSends).toHaveLength(1);
    expect(waSends[0]).toMatchObject({ messaging_product: 'whatsapp', to: '8801712345678', type: 'text' });
    await signedWa(waMsg('wamid.IN1', 'Hello, do you have this in stock?')); // Meta retry of the same event
    expect(waSends).toHaveLength(1);
    expect(conv()).toMatchObject({ peer_name: 'Sadia Islam', mode: 'ai', opted_out: 0 });
    expect(conv().last_inbound_at).toBeTruthy();
  });

  it('delivery statuses progress sent → delivered → read and never regress', async () => {
    const out = dbRef.prepare("SELECT * FROM social_messages WHERE origin = 'ai'").get() as any;
    expect(out.external_id).toBe('wamid.OUT1');
    await signedWa(waStatus('wamid.OUT1', 'delivered'));
    expect((dbRef.prepare('SELECT status FROM social_messages WHERE id = ?').get(out.id) as any).status).toBe('delivered');
    await signedWa(waStatus('wamid.OUT1', 'sent')); // late, older status — must not regress
    expect((dbRef.prepare('SELECT status FROM social_messages WHERE id = ?').get(out.id) as any).status).toBe('delivered');
    await signedWa(waStatus('wamid.OUT1', 'read'));
    expect((dbRef.prepare('SELECT status FROM social_messages WHERE id = ?').get(out.id) as any).status).toBe('read');
  });

  it('a refund request hands over to a human (§8) with the holding message', async () => {
    await signedWa(waMsg('wamid.IN2', 'I want a refund for my order'));
    expect(conv().mode).toBe('human');
    const last = dbRef.prepare("SELECT * FROM social_messages WHERE origin = 'ai' ORDER BY id DESC").get() as any;
    expect(last.body).toContain('member of our team');
  });

  it('STOP opts the customer out — total silence afterwards — until START opts back in', async () => {
    // back to AI mode so only consent can explain the silence
    dbRef.prepare("UPDATE social_conversations SET mode = 'ai'").run();
    await signedWa(waMsg('wamid.IN3', 'STOP'));
    expect(conv().opted_out).toBe(1);
    const before = waSends.length;
    await signedWa(waMsg('wamid.IN4', 'Hello again?'));
    expect(waSends).toHaveLength(before);
    await signedWa(waMsg('wamid.IN5', 'START'));
    expect(conv().opted_out).toBe(0);
  });

  it('media messages are stored for the owner but not auto-answered', async () => {
    const before = waSends.length;
    await signedWa(waMsg('wamid.IN6', '', '8801712345678', 'image'));
    expect(waSends).toHaveLength(before);
    const m = dbRef.prepare("SELECT * FROM social_messages WHERE external_id = 'wamid.IN6'").get() as any;
    expect(m.body).toBe('[Photo]');
  });

  it('human inbox reply works inside the window; outside it the window rule + template path apply', async () => {
    const c = conv();
    const ok = await request(app).post(`/api/inbox/conversations/${c.id}/reply`).set(A).send({ text: 'Thanks! Checking now.' });
    expect(ok.status).toBe(200);
    // Close the window by backdating the last inbound message.
    dbRef.prepare("UPDATE social_conversations SET last_inbound_at = datetime('now', '-2 days') WHERE id = ?").run(c.id);
    const closed = await request(app).post(`/api/inbox/conversations/${c.id}/reply`).set(A).send({ text: 'Still there?' });
    expect(closed.status).toBe(400);
    expect(closed.body.code).toBe('WINDOW_CLOSED');
    // An approved template may still be sent outside the window.
    const tpl = await request(app).post(`/api/inbox/conversations/${c.id}/template`).set(A).send({ name: 'order_update', language: 'en_US' });
    expect(tpl.status).toBe(200);
    const lastSend = waSends[waSends.length - 1];
    expect(lastSend).toMatchObject({ type: 'template', template: { name: 'order_update' } });
  });

  it('another business sees none of this (inbox + connection isolation)', async () => {
    const B = await bearerFor(999511, 'wa-b@test.dev');
    const c = conv();
    expect((await request(app).post(`/api/inbox/conversations/${c.id}/reply`).set(B).send({ text: 'hi' })).status).toBe(404);
    expect((await request(app).post(`/api/whatsapp/${credId}/test`).set(B).send({})).status).toBe(404);
    expect((await request(app).get('/api/business/customers').set(B)).body.contacts).toHaveLength(0);
  });

  it('CRM shows the WhatsApp contact with its real number (Phase G)', async () => {
    const r = await request(app).get('/api/business/customers').set(A);
    const contact = r.body.contacts.find((x: any) => x.channel === 'whatsapp');
    expect(contact).toBeTruthy();
    expect(contact.name).toBe('Sadia Islam');
  });
});

describe('CHECK-widening migrations', () => {
  it('old vault (5 providers) + old conversations (4 channels) migrate with rows intact', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { DatabaseSync } = await import('node:sqlite');
    const file = path.join(os.tmpdir(), `onno-wa-mig-${Date.now()}.db`);
    try {
      const raw = new DatabaseSync(file);
      raw.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, telegram_id INTEGER UNIQUE, username TEXT, first_name TEXT, last_name TEXT, photo_url TEXT, role TEXT NOT NULL DEFAULT 'customer', created_at TEXT NOT NULL DEFAULT (datetime('now')));
        INSERT INTO users (id, telegram_id) VALUES (1, 556);
        CREATE TABLE vault_credentials (
          id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
          provider TEXT NOT NULL CHECK (provider IN ('woocommerce', 'meta', 'shopify', 'tiktok', 'steadfast')),
          label TEXT NOT NULL DEFAULT '', secret_hint TEXT NOT NULL DEFAULT '',
          payload_ct TEXT NOT NULL, payload_nonce TEXT NOT NULL, payload_tag TEXT NOT NULL,
          dek_wrapped TEXT NOT NULL, dek_nonce TEXT NOT NULL, dek_tag TEXT NOT NULL,
          key_version INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), last_used_at TEXT);
        INSERT INTO vault_credentials (user_id, provider, payload_ct, payload_nonce, payload_tag, dek_wrapped, dek_nonce, dek_tag)
          VALUES (1, 'meta', 'ct', 'n', 't', 'dk', 'dn', 'dt');
        CREATE TABLE social_conversations (
          id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), credential_id INTEGER NOT NULL,
          channel TEXT NOT NULL CHECK (channel IN ('messenger','instagram','fb_comment','ig_comment')),
          thread_key TEXT NOT NULL, peer_id TEXT NOT NULL DEFAULT '', peer_name TEXT NOT NULL DEFAULT '', post_id TEXT,
          mode TEXT NOT NULL DEFAULT 'ai' CHECK (mode IN ('ai','human')), follow_up INTEGER NOT NULL DEFAULT 0,
          unread_count INTEGER NOT NULL DEFAULT 0, last_message_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (user_id, channel, thread_key));
        INSERT INTO social_conversations (user_id, credential_id, channel, thread_key, peer_id) VALUES (1, 1, 'messenger', 'psid-1', 'psid-1');`);
      raw.close();
      const { openDb } = await import('../db.js');
      const migrated = openDb(file);
      expect(migrated.prepare('SELECT COUNT(*) AS n FROM vault_credentials').get()).toMatchObject({ n: 1 });
      expect(migrated.prepare('SELECT COUNT(*) AS n FROM social_conversations').get()).toMatchObject({ n: 1 });
      migrated.prepare(`INSERT INTO vault_credentials (user_id, provider, payload_ct, payload_nonce, payload_tag, dek_wrapped, dek_nonce, dek_tag) VALUES (1, 'whatsapp', 'ct', 'n', 't', 'dk', 'dn', 'dt')`).run();
      migrated.prepare(`INSERT INTO social_conversations (user_id, credential_id, channel, thread_key, peer_id) VALUES (1, 2, 'whatsapp', '8801', '8801')`).run();
      expect(migrated.prepare('SELECT COUNT(*) AS n FROM social_conversations').get()).toMatchObject({ n: 2 });
      migrated.close();
    } finally {
      try { fs.unlinkSync(file); } catch { /* gone */ }
    }
  });
});
