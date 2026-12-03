/**
 * Agents Stage 2, Step 7 — Shopify connector (approval-gated).
 *
 * The network is stubbed at the connector's fetch seam with a
 * faithful Admin API stub, so the full path is exercised for
 * real: vault → payload → connector → routes + the shared
 * store_lookup tool. "Approval-gated" = Shopify's own model:
 * an owner's custom-app token serves their own store; public
 * multi-merchant access would need Shopify app review + OAuth
 * (separate owner-approved program, not built, never claimed).
 * Live verification needs a real store token — reported
 * separately, never claimed here.
 *
 * Pins: the stores-quota gate covers Shopify, domain
 * normalization, the token header on the wire, product/order
 * shaping with PII minimization, the single approved write
 * (order tags/note), honest token/scope errors, cross-user
 * isolation, and store_lookup falling back to Shopify.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 13).toString('base64');

let app: any;
let dbRef: any;
const calls: { url: string; method: string; token: string | null; body: any }[] = [];

function stubResponse(status: number, data: any) {
  return { status, ok: status >= 200 && status < 300, json: async () => data, headers: { get: () => null } };
}

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login.status).toBe(200);
  return { Authorization: `Bearer ${login.body.token}` };
}

async function setTrialStores(n: number) {
  const { getAgentPlan } = await import('../agentBilling.js');
  const plan = getAgentPlan(dbRef, 'trial')!;
  dbRef.prepare('UPDATE agent_plans SET quotas_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...plan.quotas, stores: n }), 'trial');
}

const ORDER = { id: 5001, name: '#1001', financial_status: 'paid', fulfillment_status: null, total_price: '1250.00', currency: 'BDT', created_at: '2026-12-01T10:00:00Z', customer: { first_name: 'Arif', last_name: 'Hossain', email: 'arif@example.com' }, line_items: [{ title: 'Polo Shirt', quantity: 1, price: '1250.00' }], tags: 'new', note: '' };

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setShopifyFetch } = await import('../shopify.js');
  setShopifyFetch(async (url: string, init: any = {}) => {
    calls.push({ url, method: init.method ?? 'GET', token: init.headers?.['X-Shopify-Access-Token'] ?? null, body: init.body ? JSON.parse(init.body) : null });
    if (init.headers?.['X-Shopify-Access-Token'] === 'shpat_bad') return stubResponse(401, { errors: '[API] Invalid API key or access token' });
    const u = new URL(url);
    if (u.pathname.endsWith('/shop.json')) return stubResponse(200, { shop: { name: 'Dhaka Style', domain: 'dhaka-style.myshopify.com', currency: 'BDT', plan_name: 'Basic', email: 'owner@shop.example.com' } });
    if (u.pathname.endsWith('/products.json')) return stubResponse(200, { products: [{ id: 9001, title: 'Polo Shirt', status: 'active', handle: 'polo-shirt', vendor: 'DS', variants: [{ price: '1250.00', compare_at_price: '1500.00', inventory_quantity: 8 }, { price: '1250.00', compare_at_price: null, inventory_quantity: 4 }], image: { src: 'https://cdn.shopify.com/polo.jpg' } }] });
    if (u.pathname.endsWith('/products/9001.json')) return stubResponse(200, { product: { id: 9001, title: 'Polo Shirt', status: 'active', handle: 'polo-shirt', vendor: 'DS', variants: [{ price: '1250.00', compare_at_price: '1500.00', inventory_quantity: 8 }], image: { src: 'https://cdn.shopify.com/polo.jpg' } } });
    if (u.pathname.endsWith('/orders.json')) return stubResponse(200, { orders: [ORDER] });
    if (u.pathname.endsWith('/orders/5001.json')) {
      if ((init.method ?? 'GET') === 'PUT') return stubResponse(200, { order: { ...ORDER, tags: JSON.parse(init.body).order.tags ?? ORDER.tags, note: JSON.parse(init.body).order.note ?? ORDER.note } });
      return stubResponse(200, { order: ORDER });
    }
    return stubResponse(404, { errors: 'Not Found' });
  });
});
afterAll(() => { delete process.env.VAULT_MASTER_KEY; });

describe('Shopify connection + reads', () => {
  let A: any; let credId: number;
  beforeAll(async () => {
    await setTrialStores(0);
    A = await bearerFor(970001, 'shop-a@test.dev');
    const blocked = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'shopify', label: 'S', fields: { shopDomain: 'dhaka-style.myshopify.com', accessToken: 'shpat_test' } });
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('AGENT_STORE_LIMIT'); // the stores quota covers Shopify too
    await setTrialStores(3);
    const c = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'shopify', label: 'Dhaka Style', fields: { shopDomain: 'https://dhaka-style.myshopify.com/', accessToken: 'shpat_test' } });
    expect(c.status).toBe(201);
    credId = c.body.credential.id;
  });

  it('connection test normalizes the domain and sends the token header', async () => {
    calls.length = 0;
    const r = await request(app).post(`/api/stores/shopify/${credId}/test`).set(A);
    expect(r.status).toBe(200);
    expect(r.body.shop).toMatchObject({ name: 'Dhaka Style', currency: 'BDT' });
    expect(calls[0].url).toBe('https://dhaka-style.myshopify.com/admin/api/2024-10/shop.json');
    expect(calls[0].token).toBe('shpat_test');
    expect(JSON.stringify(r.body)).not.toContain('shpat_test');
    expect(JSON.stringify(r.body)).not.toContain('owner@shop.example.com');
  });

  it('products are shaped (variant price, summed inventory)', async () => {
    const r = await request(app).get(`/api/stores/shopify/${credId}/products`).set(A);
    expect(r.status).toBe(200);
    expect(r.body.products[0]).toMatchObject({ title: 'Polo Shirt', price: '1250.00', compareAtPrice: '1500.00', inventory: 12 });
  });

  it('orders are shaped WITHOUT the customer email', async () => {
    const r = await request(app).get(`/api/stores/shopify/${credId}/orders`).set(A);
    expect(r.status).toBe(200);
    expect(r.body.orders[0]).toMatchObject({ name: '#1001', financialStatus: 'paid', customerName: 'Arif Hossain', itemCount: 1 });
    expect(JSON.stringify(r.body)).not.toContain('arif@example.com');
  });

  it('the approved write updates order tags/note; an empty patch is refused', async () => {
    calls.length = 0;
    const ok = await request(app).put(`/api/stores/shopify/${credId}/orders/5001/details`).set(A).send({ tags: 'vip, repeat', note: 'Deliver after 5pm' });
    expect(ok.status).toBe(200);
    expect(ok.body.order.tags).toBe('vip, repeat');
    expect(ok.body.order.note).toBe('Deliver after 5pm');
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ order: { id: 5001, tags: 'vip, repeat', note: 'Deliver after 5pm' } });
    const empty = await request(app).put(`/api/stores/shopify/${credId}/orders/5001/details`).set(A).send({});
    expect(empty.status).toBe(400);
  });

  it('a bad token is honest (502 AUTH_FAILED); cross-user is 404', async () => {
    const B = await bearerFor(970011, 'shop-b@test.dev');
    expect((await request(app).get(`/api/stores/shopify/${credId}/products`).set(B)).status).toBe(404);
    const bad = await request(app).post('/api/vault/credentials').set(B).send({ provider: 'shopify', label: 'Bad', fields: { shopDomain: 'dhaka-style.myshopify.com', accessToken: 'shpat_bad' } });
    const r = await request(app).post(`/api/stores/shopify/${bad.body.credential.id}/test`).set(B);
    expect(r.status).toBe(502);
    expect(r.body.code).toBe('AUTH_FAILED');
  });
});

describe('store_lookup falls back to Shopify', () => {
  it("reads the agent owner's Shopify store when no WooCommerce exists", async () => {
    const { runTool } = await import('../tools.js');
    const { getUser } = await import('../db.js');
    const owner = getUser(dbRef, 970001)!;
    const chatter = getUser(dbRef, 970011)!;
    const products = await runTool(dbRef, 'store_lookup', { type: 'products' }, { userId: chatter.id, storeOwnerId: owner.id });
    expect(products.ok).toBe(true);
    expect(products.text).toContain('Polo Shirt');
    const orders = await runTool(dbRef, 'store_lookup', { type: 'orders' }, { userId: chatter.id, storeOwnerId: owner.id });
    expect(orders.text).toContain('#1001');
    expect(orders.text).not.toContain('arif@example.com');
  });
});
