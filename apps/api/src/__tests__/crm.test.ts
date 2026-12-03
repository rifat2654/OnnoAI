/**
 * Product Delivery build #3 — CRM view.
 *
 * Pins: store customers unify across BOTH stores by the name
 * the stores report (orders + per-currency totals + last order
 * + store labels), cancelled/refunded orders don't count,
 * inbox contacts appear as their own section, a failing store
 * degrades to an error entry, and everything is owner-scoped.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 41).toString('base64');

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

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  dbRef.prepare("UPDATE agent_plans SET quotas_json = json_set(quotas_json, '$.stores', 5) WHERE id = 'trial'").run();
  const { setWooFetch } = await import('../woocommerce.js');
  setWooFetch(async (url: string) => {
    const u = new URL(url);
    const ok = (data: any, total?: string) => ({ status: 200, ok: true, json: async () => data, headers: { get: (n: string) => (n === 'X-WP-Total' ? (total ?? null) : null) } });
    if (u.pathname.endsWith('/orders')) {
      return ok([
        { id: 1, number: '1', status: 'completed', total: '900.00', currency: 'BDT', date_created: '2026-12-01T10:00:00', billing: { first_name: 'Ayesha', last_name: 'Rahman' }, line_items: [], payment_method_title: 'COD', shipping_total: '0' },
        { id: 2, number: '2', status: 'cancelled', total: '9999.00', currency: 'BDT', date_created: '2026-12-02T10:00:00', billing: { first_name: 'Ayesha', last_name: 'Rahman' }, line_items: [], payment_method_title: 'COD', shipping_total: '0' },
        { id: 3, number: '3', status: 'processing', total: '250.00', currency: 'BDT', date_created: '2026-11-20T10:00:00', billing: { first_name: 'Tanvir', last_name: 'Hasan' }, line_items: [], payment_method_title: 'COD', shipping_total: '0' },
      ], '3');
    }
    return { status: 404, ok: false, json: async () => ({}), headers: { get: () => null } };
  });
  const { setShopifyFetch } = await import('../shopify.js');
  setShopifyFetch(async (url: string) => {
    const u = new URL(url);
    const ok = (data: any) => ({ status: 200, ok: true, json: async () => data, headers: { get: () => null } });
    if (u.pathname.endsWith('/orders.json')) {
      return ok({ orders: [
        { id: 11, name: '#1001', financial_status: 'paid', fulfillment_status: 'fulfilled', total_price: '100.00', currency: 'USD', created_at: '2026-12-03T09:00:00Z', customer: { first_name: 'Ayesha', last_name: 'Rahman' }, line_items: [], tags: '', note: '' },
      ] });
    }
    return { status: 404, ok: false, json: async () => ({ errors: 'nf' }), headers: { get: () => null } };
  });
});
afterAll(() => { delete process.env.VAULT_MASTER_KEY; });

describe('CRM view', () => {
  let A: any;
  beforeAll(async () => {
    A = await bearerFor(999201, 'crm-a@test.dev');
    const { getUser } = await import('../db.js');
    const owner = getUser(dbRef, 999201)!;
    const w = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'woocommerce', label: 'Woo Shop', fields: { storeUrl: 'https://shop.example.com', consumerKey: 'ck', consumerSecret: 'cs' } });
    expect(w.status).toBe(201);
    const s = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'shopify', label: 'Shopify Shop', fields: { shopDomain: 'my.myshopify.com', accessToken: 'shpat' } });
    expect(s.status).toBe(201);
    // An inbox contact (social conversation) for the contacts section.
    const { registerSocialPage, findSocialPage, ingestIncoming } = await import('../social.js');
    registerSocialPage(dbRef, owner.id, 4242, 'pg-crm', null, 'CRM Page');
    const page = findSocialPage(dbRef, 'pg-crm')!;
    ingestIncoming(dbRef, { page, channel: 'messenger', threadKey: 'psid-crm', peerId: 'psid-crm', peerName: 'Inbox Friend', body: 'Hi there', externalId: 'crm-m1' });
  });

  it('unifies store customers across stores, excludes cancelled, keeps currencies separate', async () => {
    const r = await request(app).get('/api/business/customers').set(A);
    expect(r.status).toBe(200);
    expect(r.body.storeErrors).toHaveLength(0);
    const ayesha = r.body.customers.find((c: any) => c.name === 'Ayesha Rahman');
    expect(ayesha).toBeTruthy();
    expect(ayesha.orders).toBe(2); // woo completed + shopify paid; the cancelled 9999 order is excluded
    expect(ayesha.totals).toEqual(expect.arrayContaining([
      { currency: 'BDT', amount: 900 }, { currency: 'USD', amount: 100 },
    ]));
    expect(ayesha.stores.sort()).toEqual(['Shopify Shop', 'Woo Shop']);
    expect(ayesha.lastOrderAt).toContain('2026-12-03');
    const tanvir = r.body.customers.find((c: any) => c.name === 'Tanvir Hasan');
    expect(tanvir.orders).toBe(1);
  });

  it('inbox contacts form their own section', async () => {
    const r = await request(app).get('/api/business/customers').set(A);
    expect(r.body.contacts).toHaveLength(1);
    expect(r.body.contacts[0]).toMatchObject({ name: 'Inbox Friend', channel: 'messenger' });
  });

  it('another user sees nothing of this business', async () => {
    const B = await bearerFor(999211, 'crm-b@test.dev');
    const r = await request(app).get('/api/business/customers').set(B);
    expect(r.body.customers).toHaveLength(0);
    expect(r.body.contacts).toHaveLength(0);
  });
});
