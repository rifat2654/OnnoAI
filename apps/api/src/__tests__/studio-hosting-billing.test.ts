import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { deflateRawSync } from 'node:zlib';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
delete process.env.SSLCOMMERZ_STORE_ID;
delete process.env.SSLCOMMERZ_STORE_PASSWORD;
delete process.env.PAYMENTS_ENABLED;

let app: any;
let db: any;
const A = { 'Content-Type': 'application/json' };
const dev = (id: number) => ({ id, first_name: 'T' });
let uidA = 0;
let uidB = 0;

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
  const ra = await request(app).post('/api/auth/telegram').send({ devUser: dev(993001) });
  uidA = ra.body.user.id;
  const rb = await request(app).post('/api/auth/telegram').send({ devUser: dev(993002) });
  uidB = rb.body.user.id;
});

describe('billing engine', () => {
  it('plans seed with Free priced and paid prices NULL (never invented)', async () => {
    const { listHostingPlans } = await import('../billing.js');
    const plans = listHostingPlans(db);
    expect(plans.map((p) => p.id)).toEqual(['free', 'pro', 'business', 'enterprise']);
    expect(plans[0].priceMonthlyPaisa).toBe(0);
    expect(plans[1].priceMonthlyPaisa).toBeNull();
    expect(plans[3].priceYearlyPaisa).toBeNull();
  });

  it('wallet moves are atomic and idempotent; overdraft is refused', async () => {
    const { walletApply, getWallet } = await import('../billing.js');
    const r1 = walletApply(db, uidA, 'topup', 5000, { idempotencyKey: 't1' });
    expect(r1).toEqual({ applied: true, balancePaisa: 5000 });
    const r2 = walletApply(db, uidA, 'topup', 5000, { idempotencyKey: 't1' });
    expect(r2.applied).toBe(false);
    expect(getWallet(db, uidA).balancePaisa).toBe(5000);
    expect(() => walletApply(db, uidA, 'charge', -9000, { idempotencyKey: 't2' })).toThrow(/insufficient/);
    expect(getWallet(db, uidA).balancePaisa).toBe(5000);
    const r3 = walletApply(db, uidA, 'charge', -1200, { idempotencyKey: 't3' });
    expect(r3.balancePaisa).toBe(3800);
  });

  it('usage metering dedupes by idempotency key and computes alerts at >=70%', async () => {
    const { recordUsage, usageSummary } = await import('../billing.js');
    expect(recordUsage(db, { userId: uidB, resource: 'bandwidth_gb', quantity: 4, ratePaisaPerUnit: 0, idempotencyKey: 'u1' }).recorded).toBe(true);
    expect(recordUsage(db, { userId: uidB, resource: 'bandwidth_gb', quantity: 4, idempotencyKey: 'u1' }).recorded).toBe(false);
    const s = usageSummary(db, uidB);
    expect(s.totals.bandwidth_gb).toBe(4); // free quota 5 GB -> 80%
    expect(s.alerts.some((a) => a.resource === 'bandwidth_gb' && a.pct >= 70)).toBe(true);
  });

  it('invoices and coupons work; owner can set a plan price', async () => {
    const r = await request(app).get('/api/billing/plans');
    expect(r.body.payments.mode).toBe('off');
    const upd = await request(app).put('/api/owner/hosting-plans/pro')
      .set({ 'x-admin-secret': 'test-admin-secret' }).send({ priceMonthlyPaisa: 49900 });
    expect(upd.status).toBe(200);
    expect(upd.body.plan.priceMonthlyPaisa).toBe(49900);
    const cp = await request(app).post('/api/owner/coupons')
      .set({ 'x-admin-secret': 'test-admin-secret' }).send({ code: 'LAUNCH10', percentOff: 10 });
    expect(cp.status).toBe(200);
    const val = await request(app).post('/api/billing/coupon/validate').set(A).send({ devUser: dev(993001), code: 'launch10' });
    expect(val.body.ok).toBe(true);
    expect(val.body.percentOff).toBe(10);
  });
});

describe('studio pro + hosting', () => {
  let projectId = 0;
  const filesV1 = [
    { path: 'index.html', content: '<html lang="en"><head><title>Shop</title><meta name="description" content="d"><meta name="viewport" content="width=device-width"></head><body><h1>Shop</h1><a href="about.html">About</a></body></html>' },
    { path: 'about.html', content: '<html><body>About us</body></html>' },
    { path: 'styles.css', content: 'body{margin:0}' },
  ];
  it('saves multi-file projects with versions; rollback restores', async () => {
    // create the project row directly (v1 generate is AI-backed)
    const { saveStudioProject } = await import('../ecosystem.js');
    const p = saveStudioProject(db, uidA, { name: 'Shop', prompt: 'shop', kind: 'website', html: filesV1[0].content });
    projectId = p.id;
    const save = await request(app).put(`/api/studio/projects/${projectId}/files`).set(A).send({ devUser: dev(993001), files: filesV1, label: 'v1' });
    expect(save.status).toBe(200);
    const got = await request(app).get(`/api/studio/projects/${projectId}/files`).set(A).send({ devUser: dev(993001) });
    expect(got.body.files.map((f: any) => f.path)).toEqual(['about.html', 'index.html', 'styles.css']);
    expect(got.body.versions.length).toBeGreaterThanOrEqual(1);
    const v1 = got.body.versions[got.body.versions.length - 1].id;
    const filesV2 = filesV1.map((f) => f.path === 'index.html' ? { ...f, content: f.content.replace('Shop</h1>', 'Shop V2</h1>') } : f);
    await request(app).put(`/api/studio/projects/${projectId}/files`).set(A).send({ devUser: dev(993001), files: filesV2, label: 'v2' });
    const rb = await request(app).post(`/api/studio/projects/${projectId}/rollback`).set(A).send({ devUser: dev(993001), versionId: v1 });
    expect(rb.status).toBe(200);
    const after = await request(app).get(`/api/studio/projects/${projectId}/files`).set(A).send({ devUser: dev(993001) });
    expect(after.body.files.find((f: any) => f.path === 'index.html').content).toContain('Shop</h1>');
  });

  it('static checks report honest results', async () => {
    const r = await request(app).get(`/api/studio/projects/${projectId}/checks`).set(A).send({ devUser: dev(993001) });
    const byId = Object.fromEntries(r.body.checks.map((c: any) => [c.id, c.ok]));
    expect(byId.title).toBe(true);
    expect(byId.viewport).toBe(true);
    expect(byId.single_h1).toBe(true);
  });

  it('ZIP export/import round-trips (incl. DEFLATE entries)', async () => {
    const exp = await request(app).get(`/api/studio/projects/${projectId}/export.zip`).set(A).send({ devUser: dev(993001) })
      .buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect(exp.status).toBe(200);
    expect((exp.body as Buffer).length).toBeGreaterThan(50);
    const { unzipFiles, zipStore } = await import('../studioPro.js');
    const round = unzipFiles(exp.body as Buffer);
    expect(round?.some((f) => f.path === 'index.html')).toBe(true);
    // deflate-compressed zip built by hand
    const data = Buffer.from('<html><body>zip</body></html>');
    const comp = deflateRawSync(data);
    const name = Buffer.from('index.html');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    const zipped = Buffer.concat([local, name, comp]);
    const parsed = unzipFiles(zipped);
    expect(parsed?.[0].content).toContain('zip');
    void zipStore;
  });

  it('publishes natively, serves pages, rolls back, stops; other users are isolated', async () => {
    const pub = await request(app).post('/api/hosting/publish').set(A).send({ devUser: dev(993001), projectId });
    expect(pub.status).toBe(201);
    const url = pub.body.deployment.url as string;
    expect(url).toMatch(/^\/hosted\/p\d+-[0-9a-f]+\/$/);
    const home = await request(app).get(url);
    expect(home.status).toBe(200);
    expect(home.text).toContain('Shop');
    const about = await request(app).get(url + 'about.html');
    expect(about.text).toContain('About us');
    const other = await request(app).get(`/api/studio/projects/${projectId}/files`).set(A).send({ devUser: dev(993002) });
    expect(other.status).toBe(404);
    const stop = await request(app).post(`/api/hosting/deployments/${pub.body.deployment.id}/stop`).set(A).send({ devUser: dev(993001) });
    expect(stop.status).toBe(200);
    const gone = await request(app).get(url);
    expect(gone.status).toBe(404);
  });
});

describe('payments stay OFF and IPN is verified + idempotent', () => {
  it('status is off and top-up init is refused with PAYMENTS_OFF', async () => {
    const st = await request(app).get('/api/payments/status');
    expect(st.body.mode).toBe('off');
    expect(st.body.paymentsEnabled).toBe(false);
    const init = await request(app).post('/api/payments/topup/init').set(A).send({ devUser: dev(993001), amountPaisa: 10000 });
    expect(init.status).toBe(501);
    expect(init.body.code).toBe('PAYMENTS_OFF');
  });

  it('IPN credits only after gateway validation, exactly once; mismatches rejected', async () => {
    const { createTransaction, handleIpn } = await import('../payments.js');
    const { getWallet } = await import('../billing.js');
    const before = getWallet(db, uidB).balancePaisa;
    const tx = createTransaction(db, uidB, 20000, 'topup');
    const goodValidator = async () => ({ valid: true, status: 'VALID', amount: '200.00', currency: 'BDT', tranId: tx.tran_id });
    const r1 = await handleIpn(db, { tran_id: tx.tran_id, val_id: 'V1' }, goodValidator);
    expect(r1.outcome).toBe('credited');
    expect(getWallet(db, uidB).balancePaisa).toBe(before + 20000);
    const r2 = await handleIpn(db, { tran_id: tx.tran_id, val_id: 'V1' }, goodValidator);
    expect(r2.outcome).toBe('already_processed');
    expect(getWallet(db, uidB).balancePaisa).toBe(before + 20000);
    const tx2 = createTransaction(db, uidB, 30000, 'topup');
    const badValidator = async () => ({ valid: true, status: 'VALID', amount: '1.00', currency: 'BDT', tranId: tx2.tran_id });
    const r3 = await handleIpn(db, { tran_id: tx2.tran_id, val_id: 'V2' }, badValidator);
    expect(r3.outcome).toBe('amount_mismatch');
    expect(getWallet(db, uidB).balancePaisa).toBe(before + 20000);
    const r4 = await handleIpn(db, { tran_id: 'ONNO-unknown', val_id: 'V3' }, goodValidator);
    expect(r4.ok).toBe(false);
  });
});
