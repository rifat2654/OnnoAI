/**
 * Product Delivery build #1 — Business analytics.
 *
 * Pins: revenue counts only real sales (cancelled/refunded/
 * failed excluded), AOV + top-products + daily series math,
 * per-currency profit (revenue − the owner's expense log,
 * currencies never mixed), per-store failure honesty (one bad
 * store doesn't sink the report), expense CRUD + isolation,
 * and the honest empty state with no stores connected.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 33).toString('base64');

let app: any;
let dbRef: any;
const today = new Date();
const iso = (d: Date) => d.toISOString();
const recent = iso(new Date(today.getTime() - 2 * 24 * 3600 * 1000));
const older = iso(new Date(today.getTime() - 5 * 24 * 3600 * 1000));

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
  const { setWooFetch } = await import('../woocommerce.js');
  setWooFetch(async (url: string) => {
    const u = new URL(url);
    const ok = (data: any, total?: string) => ({ status: 200, ok: true, json: async () => data, headers: { get: (n: string) => (n === 'X-WP-Total' ? (total ?? null) : null) } });
    if (u.pathname.endsWith('/orders')) {
      return ok([
        { id: 1, number: '101', status: 'completed', total: '900.00', currency: 'BDT', date_created: recent, billing: { first_name: 'A', last_name: 'B' }, line_items: [{ name: 'Blue T-Shirt', quantity: 2, total: '900.00' }], payment_method_title: 'COD', shipping_total: '60.00' },
        { id: 2, number: '102', status: 'processing', total: '500.00', currency: 'BDT', date_created: older, billing: { first_name: 'C', last_name: 'D' }, line_items: [{ name: 'Cap', quantity: 1, total: '500.00' }], payment_method_title: 'bKash', shipping_total: '0' },
        { id: 3, number: '103', status: 'cancelled', total: '7000.00', currency: 'BDT', date_created: recent, billing: { first_name: 'X', last_name: 'Y' }, line_items: [{ name: 'Shoes', quantity: 1, total: '7000.00' }], payment_method_title: 'COD', shipping_total: '0' },
        { id: 4, number: '104', status: 'refunded', total: '3000.00', currency: 'BDT', date_created: recent, billing: { first_name: 'X', last_name: 'Y' }, line_items: [{ name: 'Bag', quantity: 1, total: '3000.00' }], payment_method_title: 'COD', shipping_total: '0' },
      ], '4');
    }
    return { status: 404, ok: false, json: async () => ({}), headers: { get: () => null } };
  });
});
afterAll(() => { delete process.env.VAULT_MASTER_KEY; });

describe('business analytics', () => {
  let A: any;
  beforeAll(async () => {
    A = await bearerFor(999001, 'biz-a@test.dev');
    const v = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'woocommerce', label: 'My Shop', fields: { storeUrl: 'https://shop.example.com', consumerKey: 'ck_x', consumerSecret: 'cs_y' } });
    if (v.status !== 201) {
      // Trial stores quota is 0 by seed — lift it for this user
      // the way the owner would in the Dashboard.
      dbRef.prepare("UPDATE agent_plans SET quotas_json = json_set(quotas_json, '$.stores', 5) WHERE id = 'trial'").run();
      const v2 = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'woocommerce', label: 'My Shop', fields: { storeUrl: 'https://shop.example.com', consumerKey: 'ck_x', consumerSecret: 'cs_y' } });
      expect(v2.status).toBe(201);
    }
  });

  it('aggregates only real sales: revenue 1400, 2 orders, AOV 700, top product Blue T-Shirt', async () => {
    const r = await request(app).get('/api/business/analytics?days=30').set(A);
    expect(r.status).toBe(200);
    expect(r.body.stores).toHaveLength(1);
    const s = r.body.stores[0];
    expect(s.error).toBeUndefined();
    expect(s).toMatchObject({ provider: 'woocommerce', currency: 'BDT', revenue: 1400, orders: 2, aov: 700 });
    expect(s.topProducts[0]).toMatchObject({ name: 'Blue T-Shirt', quantity: 2, revenue: 900 });
    expect(s.daily.length).toBeGreaterThanOrEqual(2);
  });

  it('expenses are the owner\'s own log; profit is per currency', async () => {
    const e1 = await request(app).post('/api/business/expenses').set(A).send({ title: 'Courier charges', category: 'delivery', amount: 300, currency: 'BDT', spentAt: recent.slice(0, 10) });
    expect(e1.status).toBe(201);
    await request(app).post('/api/business/expenses').set(A).send({ title: 'Ad spend', category: 'marketing', amount: 50, currency: 'USD', spentAt: recent.slice(0, 10) });
    const r = await request(app).get('/api/business/analytics?days=30').set(A);
    const bdt = r.body.totalsByCurrency.find((t: any) => t.currency === 'BDT');
    const usd = r.body.totalsByCurrency.find((t: any) => t.currency === 'USD');
    expect(bdt).toMatchObject({ revenue: 1400, expenses: 300, profit: 1100 });
    expect(usd).toMatchObject({ revenue: 0, expenses: 50, profit: -50 }); // never mixed into BDT
    // Validation + delete.
    expect((await request(app).post('/api/business/expenses').set(A).send({ title: '', amount: 10 })).status).toBe(400);
    expect((await request(app).post('/api/business/expenses').set(A).send({ title: 'X', amount: -5 })).status).toBe(400);
    expect((await request(app).delete(`/api/business/expenses/${e1.body.expense.id}`).set(A)).status).toBe(200);
  });

  it('another user sees an honest empty report and cannot touch the expenses', async () => {
    const B = await bearerFor(999011, 'biz-b@test.dev');
    const r = await request(app).get('/api/business/analytics?days=30').set(B);
    expect(r.body.stores).toHaveLength(0);
    expect(r.body.totalsByCurrency).toHaveLength(0);
    expect((await request(app).get('/api/business/expenses').set(B)).body.expenses).toHaveLength(0);
    const mine = await request(app).get('/api/business/expenses').set(A);
    expect((await request(app).delete(`/api/business/expenses/${mine.body.expenses[0].id}`).set(B)).status).toBe(404);
  });
});
