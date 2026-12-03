/**
 * Agents Stage 2, Step 5 — WooCommerce connector.
 *
 * The network is stubbed at the connector's fetch seam with a
 * faithful wp-json/wc/v3 stub, so the full path is exercised for
 * real: vault (encrypted at rest) → payload → connector → routes
 * and the store_lookup agent tool. Live verification against a
 * REAL store requires a real store's credentials and is reported
 * separately — never claimed here.
 *
 * Pins: stores-quota gate at connect time (trial = 0 by the
 * seeded plan), metadata-only connection lists, connection test,
 * product/order shaping with PII minimization (no customer email
 * anywhere), the single approved write (order status, whitelist),
 * honest upstream errors, cross-user isolation, and the agent
 * tool's owner-store semantics.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 7).toString('base64');

let app: any;
let dbRef: any;
const calls: { url: string; method: string; auth: string | null; body: any }[] = [];
let stubMode: 'ok' | 'auth' = 'ok';

function stubResponse(status: number, data: any, total?: number) {
  return {
    status, ok: status >= 200 && status < 300,
    json: async () => data,
    headers: { get: (h: string) => (h.toLowerCase() === 'x-wp-total' && total != null ? String(total) : null) },
  };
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

const WOO_FIELDS = { storeUrl: 'https://shop.example.com', consumerKey: 'ck_test_key', consumerSecret: 'cs_test_secret' };

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setWooFetch } = await import('../woocommerce.js');
  setWooFetch(async (url: string, init: any = {}) => {
    calls.push({ url, method: init.method ?? 'GET', auth: init.headers?.Authorization ?? null, body: init.body ? JSON.parse(init.body) : null });
    if (stubMode === 'auth') return stubResponse(401, { code: 'woocommerce_rest_cannot_view', message: 'Sorry, you cannot list resources.' });
    if (url.includes('/system_status')) return stubResponse(200, { environment: { site_url: 'https://shop.example.com', home_url: 'https://shop.example.com', version: '9.4.1', wp_version: '6.7' } });
    if (url.includes('/products/42')) return stubResponse(200, { id: 42, name: 'Blue T-Shirt', price: '450', regular_price: '600', sale_price: '450', stock_status: 'instock', stock_quantity: 12, permalink: 'https://shop.example.com/product/blue-t-shirt/', sku: 'TS-BLU', images: [{ src: 'https://shop.example.com/img.jpg' }] });
    if (url.includes('/products')) return stubResponse(200, [{ id: 42, name: 'Blue T-Shirt', price: '450', regular_price: '600', sale_price: '450', stock_status: 'instock', stock_quantity: 12, permalink: 'https://shop.example.com/product/blue-t-shirt/', sku: 'TS-BLU', images: [{ src: 'https://shop.example.com/img.jpg' }] }], 1);
    if (url.includes('/orders/77')) {
      if ((init.method ?? 'GET') === 'PUT') return stubResponse(200, { id: 77, number: '77', status: JSON.parse(init.body).status, total: '950.00', currency: 'BDT', date_created: '2026-12-01T10:00:00', billing: { first_name: 'Karim', last_name: 'Uddin', email: 'karim@example.com' }, line_items: [{ name: 'Blue T-Shirt', quantity: 2, total: '900.00' }], payment_method_title: 'Cash on delivery', shipping_total: '50.00' });
      return stubResponse(200, { id: 77, number: '77', status: 'processing', total: '950.00', currency: 'BDT', date_created: '2026-12-01T10:00:00', billing: { first_name: 'Karim', last_name: 'Uddin', email: 'karim@example.com' }, line_items: [{ name: 'Blue T-Shirt', quantity: 2, total: '900.00' }], payment_method_title: 'Cash on delivery', shipping_total: '50.00' });
    }
    if (url.includes('/orders')) return stubResponse(200, [{ id: 77, number: '77', status: 'processing', total: '950.00', currency: 'BDT', date_created: '2026-12-01T10:00:00', billing: { first_name: 'Karim', last_name: 'Uddin', email: 'karim@example.com' }, line_items: [{ name: 'Blue T-Shirt', quantity: 2, total: '900.00' }], payment_method_title: 'Cash on delivery', shipping_total: '50.00' }], 1);
    return stubResponse(404, {});
  });
});
afterAll(() => { delete process.env.VAULT_MASTER_KEY; });

describe('store connection gate (plan stores quota)', () => {
  it('trial plan (stores = 0 by seed) cannot connect a store', async () => {
    await setTrialStores(0);
    const A = await bearerFor(950001, 'woo-a@test.dev');
    const r = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'woocommerce', label: 'My Shop', fields: WOO_FIELDS });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('AGENT_STORE_LIMIT');
  });

  it('with quota, connects up to the limit; the list never contains a secret', async () => {
    await setTrialStores(2);
    const A = await bearerFor(950011, 'woo-b@test.dev');
    const c1 = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'woocommerce', label: 'Shop One', fields: WOO_FIELDS });
    expect(c1.status).toBe(201);
    const c2 = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'woocommerce', label: 'Shop Two', fields: WOO_FIELDS });
    expect(c2.status).toBe(201);
    const c3 = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'woocommerce', label: 'Shop Three', fields: WOO_FIELDS });
    expect(c3.status).toBe(403);
    expect(c3.body.code).toBe('AGENT_STORE_LIMIT');
    const list = await request(app).get('/api/stores/woocommerce').set(A);
    expect(list.status).toBe(200);
    expect(list.body.connections).toHaveLength(2);
    expect(JSON.stringify(list.body)).not.toContain('cs_test_secret');
    expect(JSON.stringify(list.body)).not.toContain('ck_test_key');
  });
});

describe('WooCommerce reads', () => {
  let A: any; let credId: number;
  beforeAll(async () => {
    await setTrialStores(5);
    A = await bearerFor(950021, 'woo-c@test.dev');
    const c = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'woocommerce', label: 'Main Shop', fields: WOO_FIELDS });
    credId = c.body.credential.id;
  });

  it('connection test hits the real API shape with Basic auth from the vault', async () => {
    calls.length = 0;
    const r = await request(app).post(`/api/stores/woocommerce/${credId}/test`).set(A);
    expect(r.status).toBe(200);
    expect(r.body.connection.wooVersion).toBe('9.4.1');
    expect(calls[0].url).toBe('https://shop.example.com/wp-json/wc/v3/system_status');
    const expected = 'Basic ' + Buffer.from('ck_test_key:cs_test_secret').toString('base64');
    expect(calls[0].auth).toBe(expected);
  });

  it('products are shaped (price, sale, stock, image)', async () => {
    const r = await request(app).get(`/api/stores/woocommerce/${credId}/products`).set(A);
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(1);
    expect(r.body.products[0]).toMatchObject({ name: 'Blue T-Shirt', price: '450', salePrice: '450', stockQuantity: 12 });
  });

  it('orders are shaped WITHOUT customer email/phone/address (PII minimization)', async () => {
    const r = await request(app).get(`/api/stores/woocommerce/${credId}/orders`).set(A);
    expect(r.status).toBe(200);
    expect(r.body.orders[0]).toMatchObject({ number: '77', status: 'processing', customerName: 'Karim Uddin', itemCount: 2 });
    expect(JSON.stringify(r.body)).not.toContain('karim@example.com');
  });

  it('the approved write changes order status; a bogus status is refused before any call', async () => {
    calls.length = 0;
    const ok = await request(app).put(`/api/stores/woocommerce/${credId}/orders/77/status`).set(A).send({ status: 'completed' });
    expect(ok.status).toBe(200);
    expect(ok.body.order.status).toBe('completed');
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ status: 'completed' });
    const bad = await request(app).put(`/api/stores/woocommerce/${credId}/orders/77/status`).set(A).send({ status: 'shipped-please' });
    expect(bad.status).toBe(400);
  });

  it('upstream auth failure is honest (502 AUTH_FAILED), never fake data', async () => {
    stubMode = 'auth';
    const r = await request(app).get(`/api/stores/woocommerce/${credId}/products`).set(A);
    expect(r.status).toBe(502);
    expect(r.body.code).toBe('AUTH_FAILED');
    stubMode = 'ok';
  });

  it("another user cannot reach someone else's store (404)", async () => {
    const B = await bearerFor(950031, 'woo-d@test.dev');
    const r = await request(app).get(`/api/stores/woocommerce/${credId}/products`).set(B);
    expect(r.status).toBe(404);
  });
});

describe('store_lookup agent tool', () => {
  it("reads the AGENT OWNER's store for any chatter; honest when no store exists", async () => {
    const { runTool } = await import('../tools.js');
    const { getUser } = await import('../db.js');
    const owner = getUser(dbRef, 950021)!;
    const chatter = getUser(dbRef, 950031)!;
    const products = await runTool(dbRef, 'store_lookup', { type: 'products', query: 'shirt' }, { userId: chatter.id, storeOwnerId: owner.id });
    expect(products.ok).toBe(true);
    expect(products.text).toContain('Blue T-Shirt');
    const orders = await runTool(dbRef, 'store_lookup', { type: 'orders' }, { userId: chatter.id, storeOwnerId: owner.id });
    expect(orders.text).toContain('Order #77');
    expect(orders.text).not.toContain('karim@example.com');
    const none = await runTool(dbRef, 'store_lookup', { type: 'products' }, { userId: chatter.id, storeOwnerId: chatter.id });
    expect(none.ok).toBe(false);
    expect(none.text).toContain('not connected');
  });
});
