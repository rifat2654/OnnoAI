/**
 * Product Delivery build #4 — Steadfast Courier connector.
 *
 * Pins the connector pattern end to end against a faithful
 * Packzy-shaped stub: vault provider exists with the right
 * fields, connect gate is entitlement-only (NOT the stores
 * quota — a courier is not a store), balance/test, the
 * owner-confirmed consignment create (payload + audit),
 * validation that rejects bad parcels before any API call,
 * status lookups by invoice/cid/tracking, auth failure
 * mapping, and cross-user isolation. Real merchant E2E stays
 * pending the owner's own Steadfast account — never claimed.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 43).toString('base64');

let app: any;
let dbRef: any;
let posts: any[] = [];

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
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setSteadfastFetch } = await import('../steadfast.js');
  setSteadfastFetch(async (url: string, init: any = {}) => {
    const ok = (data: any) => ({ status: 200, ok: true, json: async () => data, headers: { get: () => null } });
    if (init.headers?.['Api-Key'] === 'bad-key') return { status: 401, ok: false, json: async () => ({ status: 401, message: 'Unauthenticated' }), headers: { get: () => null } };
    if (url.endsWith('/get_balance')) return ok({ status: 200, current_balance: 1250.5 });
    if (url.endsWith('/create_order') && init.method === 'POST') {
      const body = JSON.parse(init.body);
      posts.push(body);
      return ok({ status: 200, message: 'Consignment has been created successfully.', consignment: { consignment_id: 9001, invoice: body.invoice, tracking_code: 'SF' + body.invoice, recipient_name: body.recipient_name, recipient_phone: body.recipient_phone, recipient_address: body.recipient_address, cod_amount: body.cod_amount, status: 'in_review', created_at: '2026-12-03 10:00:00' } });
    }
    if (url.includes('/status_by_invoice/')) return ok({ status: 200, delivery_status: { consignment_id: 9001, invoice: 'INV-1', tracking_code: 'SFINV-1', recipient_name: 'Karim', recipient_phone: '01712345678', recipient_address: 'Dhaka', cod_amount: 500, status: 'delivered', created_at: '2026-12-01 09:00:00' } });
    if (url.includes('/status_by_cid/')) return ok({ status: 200, delivery_status: { consignment_id: 9001, invoice: 'INV-1', tracking_code: 'SFINV-1', status: 'in_transit' } });
    if (url.includes('/status_by_trackingcode/')) return ok({ status: 200, delivery_status: { consignment_id: 9002, invoice: 'INV-2', tracking_code: 'SFTRK', status: 'pending' } });
    return { status: 404, ok: false, json: async () => ({ status: 404, message: 'not found' }), headers: { get: () => null } };
  });
});
afterAll(() => { delete process.env.VAULT_MASTER_KEY; });

describe('vault provider CHECK migration', () => {
  it('an old 4-provider vault table is rebuilt with its rows intact', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const file = path.join(os.tmpdir(), `onno-vault-mig-${Date.now()}.db`);
    try {
      const { DatabaseSync } = await import('node:sqlite');
      const raw = new DatabaseSync(file);
      raw.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, telegram_id INTEGER UNIQUE, username TEXT, first_name TEXT, last_name TEXT, photo_url TEXT, role TEXT NOT NULL DEFAULT 'customer', created_at TEXT NOT NULL DEFAULT (datetime('now')));
        INSERT INTO users (id, telegram_id) VALUES (1, 555);
        CREATE TABLE vault_credentials (
          id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
          provider TEXT NOT NULL CHECK (provider IN ('woocommerce', 'meta', 'shopify', 'tiktok')),
          label TEXT NOT NULL DEFAULT '', secret_hint TEXT NOT NULL DEFAULT '',
          payload_ct TEXT NOT NULL, payload_nonce TEXT NOT NULL, payload_tag TEXT NOT NULL,
          dek_wrapped TEXT NOT NULL, dek_nonce TEXT NOT NULL, dek_tag TEXT NOT NULL,
          key_version INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), last_used_at TEXT);
        INSERT INTO vault_credentials (user_id, provider, label, payload_ct, payload_nonce, payload_tag, dek_wrapped, dek_nonce, dek_tag)
          VALUES (1, 'woocommerce', 'Old Shop', 'ct', 'n', 't', 'dk', 'dn', 'dt');`);
      raw.close();
      const { openDb } = await import('../db.js');
      const migrated = openDb(file);
      const rows = migrated.prepare('SELECT provider, label, payload_ct FROM vault_credentials').all() as any[];
      expect(rows).toEqual([{ provider: 'woocommerce', label: 'Old Shop', payload_ct: 'ct' }]);
      migrated.prepare(`INSERT INTO vault_credentials (user_id, provider, payload_ct, payload_nonce, payload_tag, dek_wrapped, dek_nonce, dek_tag)
        VALUES (1, 'steadfast', 'ct', 'n', 't', 'dk', 'dn', 'dt')`).run();
      expect(migrated.prepare('SELECT COUNT(*) AS n FROM vault_credentials').get()).toMatchObject({ n: 2 });
      migrated.close();
    } finally {
      try { fs.unlinkSync(file); } catch { /* gone */ }
    }
  });
});

describe('steadfast courier', () => {
  let A: any; let credId: number;
  beforeAll(async () => {
    A = await bearerFor(999301, 'sf-a@test.dev');
    // NOTE: trial stores quota stays 0 in this file on purpose —
    // a courier connection must NOT consume the stores quota.
    const v = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'steadfast', label: 'Steadfast', fields: { apiKey: 'ak-1', secretKey: 'sk-1' } });
    expect(v.status).toBe(201);
    credId = v.body.credential.id;
  });

  it('balance/test reads the merchant balance', async () => {
    const t = await request(app).post(`/api/courier/steadfast/${credId}/test`).set(A).send({});
    expect(t.status).toBe(200);
    expect(t.body.balance).toMatchObject({ balance: 1250.5, currency: 'BDT' });
  });

  it('create books a consignment with the validated payload and is audited', async () => {
    const r = await request(app).post(`/api/courier/steadfast/${credId}/orders`).set(A)
      .send({ invoice: 'INV-100', recipientName: 'Karim Uddin', recipientPhone: '01712345678', recipientAddress: 'House 5, Road 2, Dhanmondi, Dhaka', codAmount: 1450, note: 'Fragile' });
    expect(r.status).toBe(200);
    expect(r.body.consignment).toMatchObject({ consignmentId: 9001, invoice: 'INV-100', trackingCode: 'SFINV-100', status: 'in_review', codAmount: 1450 });
    expect(posts[0]).toMatchObject({ invoice: 'INV-100', recipient_name: 'Karim Uddin', cod_amount: 1450, note: 'Fragile' });
    const audit = dbRef.prepare("SELECT * FROM audit_log WHERE action = 'courier_consignment_created'").all() as any[];
    expect(audit).toHaveLength(1);
  });

  it('validation rejects bad parcels before the API is called', async () => {
    const before = posts.length;
    for (const bad of [
      { invoice: '', recipientName: 'X', recipientPhone: '01712345678', recipientAddress: 'Dhaka Bangladesh', codAmount: 0 },
      { invoice: 'INV', recipientName: 'X', recipientPhone: '123', recipientAddress: 'Dhaka Bangladesh', codAmount: 0 },
      { invoice: 'INV', recipientName: 'X', recipientPhone: '01712345678', recipientAddress: 'short', codAmount: 0 },
      { invoice: 'INV', recipientName: 'X', recipientPhone: '01712345678', recipientAddress: 'Dhaka Bangladesh', codAmount: -5 },
    ]) {
      expect((await request(app).post(`/api/courier/steadfast/${credId}/orders`).set(A).send(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(posts).toHaveLength(before);
  });

  it('status lookups work by invoice, cid and tracking code', async () => {
    const byInv = await request(app).get(`/api/courier/steadfast/${credId}/status?invoice=INV-1`).set(A);
    expect(byInv.body.consignment.status).toBe('delivered');
    const byCid = await request(app).get(`/api/courier/steadfast/${credId}/status?cid=9001`).set(A);
    expect(byCid.body.consignment.status).toBe('in_transit');
    const byTrk = await request(app).get(`/api/courier/steadfast/${credId}/status?tracking=SFTRK`).set(A);
    expect(byTrk.body.consignment.consignmentId).toBe(9002);
    expect((await request(app).get(`/api/courier/steadfast/${credId}/status`).set(A)).status).toBe(400);
  });

  it('bad API keys map to an honest auth error, and other users are shut out', async () => {
    const bad = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'steadfast', label: 'Bad', fields: { apiKey: 'bad-key', secretKey: 'x' } });
    const t = await request(app).post(`/api/courier/steadfast/${bad.body.credential.id}/test`).set(A).send({});
    expect(t.status).toBe(502);
    expect(t.body.code).toBe('AUTH_FAILED');
    const B = await bearerFor(999311, 'sf-b@test.dev');
    expect((await request(app).get(`/api/courier/steadfast/${credId}/balance`).set(B)).status).toBe(404);
    expect((await request(app).post(`/api/courier/steadfast/${credId}/orders`).set(B).send({ invoice: 'X1', recipientName: 'Y', recipientPhone: '01712345678', recipientAddress: 'Dhaka Bangladesh', codAmount: 1 })).status).toBe(404);
  });
});
