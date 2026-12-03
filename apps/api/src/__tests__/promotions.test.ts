/**
 * Product Delivery build #2 — Promotions.
 *
 * Pins: WooCommerce coupons list + owner-confirmed create
 * (payload shape, code normalization, validation rejects bad
 * input BEFORE the store is called), Shopify discounts as
 * price rule + code (two calls, negative value), audit
 * entries for both writes, and cross-user isolation.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 37).toString('base64');

let app: any;
let dbRef: any;
let wooPosts: any[] = [];
let shopifyCalls: { path: string; body: any }[] = [];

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
  setWooFetch(async (url: string, init: any = {}) => {
    const u = new URL(url);
    const ok = (data: any, total?: string) => ({ status: 200, ok: true, json: async () => data, headers: { get: (n: string) => (n === 'X-WP-Total' ? (total ?? null) : null) } });
    if (u.pathname.endsWith('/coupons') && (init.method ?? 'GET') === 'GET') {
      return ok([{ id: 5, code: 'EID10', amount: '10.00', discount_type: 'percent', description: 'Eid sale', date_expires: null, usage_count: 3, usage_limit: 100, minimum_amount: '0.00', maximum_amount: '' }], '1');
    }
    if (u.pathname.endsWith('/coupons') && init.method === 'POST') {
      const body = JSON.parse(init.body);
      wooPosts.push(body);
      return ok({ id: 9, ...body, discount_type: body.discount_type, date_expires: body.date_expires ?? null, usage_count: 0, usage_limit: body.usage_limit ?? null, minimum_amount: body.minimum_amount ?? '', maximum_amount: body.maximum_amount ?? '' });
    }
    return { status: 404, ok: false, json: async () => ({}), headers: { get: () => null } };
  });
  const { setShopifyFetch } = await import('../shopify.js');
  setShopifyFetch(async (url: string, init: any = {}) => {
    const u = new URL(url);
    const ok = (data: any) => ({ status: 200, ok: true, json: async () => data, headers: { get: () => null } });
    if (u.pathname.endsWith('/price_rules.json') && (init.method ?? 'GET') === 'GET') {
      return ok({ price_rules: [{ id: 41, title: 'WELCOME5', value_type: 'fixed_amount', value: '-5.00', starts_at: '2026-01-01T00:00:00Z', ends_at: null, target_type: 'line_item' }] });
    }
    if (u.pathname.endsWith('/price_rules.json') && init.method === 'POST') {
      const body = JSON.parse(init.body);
      shopifyCalls.push({ path: 'price_rules', body });
      return ok({ price_rule: { id: 77, ...body.price_rule } });
    }
    if (u.pathname.includes('/price_rules/77/discount_codes.json') && init.method === 'POST') {
      const body = JSON.parse(init.body);
      shopifyCalls.push({ path: 'discount_codes', body });
      return ok({ discount_code: { id: 88, code: body.discount_code.code, price_rule_id: 77 } });
    }
    return { status: 404, ok: false, json: async () => ({ errors: 'nf' }), headers: { get: () => null } };
  });
});
afterAll(() => { delete process.env.VAULT_MASTER_KEY; });

describe('promotions', () => {
  let A: any; let wooId: number; let shopifyId: number;
  beforeAll(async () => {
    A = await bearerFor(999101, 'promo-a@test.dev');
    const w = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'woocommerce', label: 'Woo', fields: { storeUrl: 'https://shop.example.com', consumerKey: 'ck', consumerSecret: 'cs' } });
    expect(w.status).toBe(201); wooId = w.body.credential.id;
    const s = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'shopify', label: 'Shop', fields: { shopDomain: 'my-shop.myshopify.com', accessToken: 'shpat_x' } });
    expect(s.status).toBe(201); shopifyId = s.body.credential.id;
  });

  it('Woo coupons: list shapes correctly; create posts the validated payload and is audited', async () => {
    const list = await request(app).get(`/api/stores/woocommerce/${wooId}/coupons`).set(A);
    expect(list.status).toBe(200);
    expect(list.body.coupons[0]).toMatchObject({ code: 'EID10', discountType: 'percent', usageCount: 3, usageLimit: 100 });
    const created = await request(app).post(`/api/stores/woocommerce/${wooId}/coupons`).set(A)
      .send({ code: 'winter-sale', discountType: 'percent', amount: 15, dateExpires: '2027-01-31', usageLimit: 50, minimumAmount: 500 });
    expect(created.status).toBe(200);
    expect(created.body.coupon.code).toBe('WINTER-SALE');
    expect(wooPosts).toHaveLength(1);
    expect(wooPosts[0]).toMatchObject({ code: 'WINTER-SALE', discount_type: 'percent', amount: '15', date_expires: '2027-01-31T23:59:59', usage_limit: 50, minimum_amount: '500' });
    const audit = dbRef.prepare("SELECT * FROM audit_log WHERE action = 'store_coupon_created'").all() as any[];
    expect(audit).toHaveLength(1);
  });

  it('Woo coupon validation rejects bad input before the store is ever called', async () => {
    const before = wooPosts.length;
    for (const bad of [
      { code: 'x', discountType: 'percent', amount: 10 },
      { code: 'HAS SPACE', discountType: 'percent', amount: 10 },
      { code: 'OKAY1', discountType: 'bogus', amount: 10 },
      { code: 'OKAY1', discountType: 'percent', amount: 0 },
      { code: 'OKAY1', discountType: 'percent', amount: 150 },
      { code: 'OKAY1', discountType: 'fixed_cart', amount: 10, dateExpires: '31-01-2027' },
    ]) {
      const r = await request(app).post(`/api/stores/woocommerce/${wooId}/coupons`).set(A).send(bad);
      expect(r.status, JSON.stringify(bad)).toBe(400);
    }
    expect(wooPosts).toHaveLength(before);
  });

  it('Shopify discounts: list + create makes price rule then code, negative value, audited', async () => {
    const list = await request(app).get(`/api/stores/shopify/${shopifyId}/discounts`).set(A);
    expect(list.body.priceRules[0]).toMatchObject({ title: 'WELCOME5', valueType: 'fixed_amount' });
    const created = await request(app).post(`/api/stores/shopify/${shopifyId}/discounts`).set(A)
      .send({ code: 'eid20', valueType: 'percentage', value: 20, endsAt: '2027-02-01' });
    expect(created.status).toBe(200);
    expect(created.body.code).toBe('EID20');
    expect(shopifyCalls.map((c) => c.path)).toEqual(['price_rules', 'discount_codes']);
    expect(shopifyCalls[0].body.price_rule).toMatchObject({ title: 'EID20', value_type: 'percentage', value: '-20', target_type: 'line_item', ends_at: '2027-02-01T23:59:59Z' });
    expect(shopifyCalls[1].body.discount_code.code).toBe('EID20');
    expect((await request(app).post(`/api/stores/shopify/${shopifyId}/discounts`).set(A).send({ code: 'TOOMUCH', valueType: 'percentage', value: 101 })).status).toBe(400);
    const audit = dbRef.prepare("SELECT * FROM audit_log WHERE action = 'store_discount_created'").all() as any[];
    expect(audit).toHaveLength(1);
  });

  it('another user cannot read or create promotions on these stores', async () => {
    const B = await bearerFor(999111, 'promo-b@test.dev');
    expect((await request(app).get(`/api/stores/woocommerce/${wooId}/coupons`).set(B)).status).toBe(404);
    expect((await request(app).post(`/api/stores/woocommerce/${wooId}/coupons`).set(B).send({ code: 'HACK1', discountType: 'percent', amount: 5 })).status).toBe(404);
    expect((await request(app).get(`/api/stores/shopify/${shopifyId}/discounts`).set(B)).status).toBe(404);
  });
});
