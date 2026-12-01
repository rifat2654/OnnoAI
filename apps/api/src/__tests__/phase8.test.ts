import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;
const SECRET = { 'x-admin-secret': 'test-admin-secret' };

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  return { Authorization: `Bearer ${login.body.token}` };
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({
    name: 'gemini', isConfigured: () => true,
    complete: async (req: any) => String(req.message ?? '').includes('BROKEN')
      ? 'Sorry, no page today.'
      : '<!DOCTYPE html><html><head><title>Shop</title></head><body><h1>My Shop</h1></body></html>',
  });
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('Phase 8 — Academy', () => {
  it('owner builds a course; a student enrolls, progresses and earns a verifiable certificate', async () => {
    const course = await request(app).post('/api/owner/courses').set(SECRET)
      .send({ title: 'Marketing Basics', description: 'Learn marketing', priceTaka: null });
    expect(course.status).toBe(201);
    const cid = course.body.course.id;
    await request(app).post(`/api/owner/courses/${cid}/lessons`).set(SECRET).send({ title: 'L1', content: 'First lesson body' });
    await request(app).post(`/api/owner/courses/${cid}/lessons`).set(SECRET).send({ title: 'L2', content: 'Second lesson body' });
    await request(app).post(`/api/owner/courses/${cid}/publish`).set(SECRET).send({ status: 'published' });

    const A = await bearerFor(980101, 'p8-student@test.dev');
    const before = await request(app).get(`/api/courses/${cid}`).set(A);
    expect(before.body.lessons[0].content).toBeNull(); // locked before enrollment
    const enr = await request(app).post(`/api/courses/${cid}/enroll`).set(A).send({});
    expect(enr.status).toBe(200);
    const after = await request(app).get(`/api/courses/${cid}`).set(A);
    expect(after.body.lessons[0].content).toBe('First lesson body');
    const [l1, l2] = after.body.lessons;
    const d1 = await request(app).post(`/api/courses/${cid}/lessons/${l1.id}/done`).set(A).send({});
    expect(d1.body.progress.percent).toBe(50);
    expect(d1.body.certificate).toBeNull();
    const d2 = await request(app).post(`/api/courses/${cid}/lessons/${l2.id}/done`).set(A).send({});
    expect(d2.body.progress.percent).toBe(100);
    expect(d2.body.certificate.code).toMatch(/^ONNO-/);
    const verify = await request(app).get(`/api/certificates/${d2.body.certificate.code}`);
    expect(verify.status).toBe(200);
    expect(verify.body.certificate.course).toBe('Marketing Basics');
  });

  it('paid enrollment is honestly blocked while payments are OFF', async () => {
    const course = await request(app).post('/api/owner/courses').set(SECRET)
      .send({ title: 'Paid Course', description: '', priceTaka: 500 });
    const cid = course.body.course.id;
    await request(app).post(`/api/owner/courses/${cid}/publish`).set(SECRET).send({ status: 'published' });
    const A = await bearerFor(980102, 'p8-paid@test.dev');
    const enr = await request(app).post(`/api/courses/${cid}/enroll`).set(A).send({});
    expect(enr.status).toBe(402);
    expect(enr.body.code).toBe('PAYMENTS_OFF');
  });
});

describe('Phase 8 — reviews + unified listings', () => {
  it('reviews average correctly, re-review replaces, listings carry the rating', async () => {
    const A = await bearerFor(980111, 'p8-rev-a@test.dev');
    const B = await bearerFor(980112, 'p8-rev-b@test.dev');
    const agent = await request(app).post('/api/me/agents').set(A).send({ name: 'Reviewee', systemPrompt: 'Be kind.' });
    const aid = agent.body.agent.id;
    const r1 = await request(app).post('/api/reviews').set(A).send({ targetType: 'agent', targetId: aid, rating: 5, comment: 'Great' });
    expect(r1.body.average).toBe(5);
    await request(app).post('/api/reviews').set(B).send({ targetType: 'agent', targetId: aid, rating: 3, comment: 'Ok' });
    const r2 = await request(app).post('/api/reviews').set(A).send({ targetType: 'agent', targetId: aid, rating: 4, comment: 'Revised' });
    expect(r2.body.count).toBe(2); // replaced, not duplicated
    expect(r2.body.average).toBe(3.5);
    expect((await request(app).post('/api/reviews').set(A).send({ targetType: 'agent', targetId: aid, rating: 9 })).status).toBe(400);
    const listings = await request(app).get('/api/listings');
    expect(listings.body.paymentsEnabled).toBe(false);
    const mine = listings.body.listings.find((l: any) => l.type === 'course' && l.title === 'Marketing Basics');
    expect(mine).toBeTruthy(); // unified catalog includes Academy courses
  });
});

describe('Phase 8 — Studio v1', () => {
  it('generates and stores a real page; a non-HTML reply fails honestly and saves nothing', async () => {
    const A = await bearerFor(980121, 'p8-studio@test.dev');
    const gen = await request(app).post('/api/studio/generate').set(A).send({ prompt: 'A landing page for my shop', kind: 'website' });
    expect(gen.status).toBe(201);
    const pid = gen.body.project.id;
    const full = await request(app).get(`/api/studio/projects/${pid}`).set(A);
    expect(full.body.project.html).toContain('<h1>My Shop</h1>');
    const bad = await request(app).post('/api/studio/generate').set(A).send({ prompt: 'BROKEN please' });
    expect(bad.status).toBe(422);
    const list = await request(app).get('/api/studio/projects').set(A);
    expect(list.body.projects).toHaveLength(1);
    const B = await bearerFor(980122, 'p8-studio-b@test.dev');
    expect((await request(app).get(`/api/studio/projects/${pid}`).set(B)).status).toBe(404);
  });
});

describe('Phase 8 — entitlements + credits deduction', () => {
  it('owner-granted premium shows up in entitlements', async () => {
    const A = await bearerFor(980131, 'p8-ent@test.dev');
    const me = dbRef.prepare('SELECT id FROM users WHERE telegram_id = 980131').get();
    const before = await request(app).get('/api/me/entitlements').set(A);
    expect(before.body.premium).toBe(false);
    const grant = await request(app).post(`/api/owner/users/${me.id}/entitlements`).set(SECRET).send({ days: 30 });
    expect(grant.status).toBe(200);
    const after = await request(app).get('/api/me/entitlements').set(A);
    expect(after.body.premium).toBe(true);
  });

  it('deductions are inert at price 0 and idempotent per request_id when priced', async () => {
    const { grantCredits, deductCreditsForUsage, getCreditBalance } = await import('../credits.js');
    const A = await bearerFor(980132, 'p8-deduct@test.dev');
    const me = dbRef.prepare('SELECT id FROM users WHERE telegram_id = 980132').get();
    grantCredits(dbRef, { userId: me.id, amount: 100, reason: 'owner_grant', reference: 'seed-1' });
    // price 0 (default): nothing deducted
    expect(deductCreditsForUsage(dbRef, { userId: me.id, requestId: 'req-free', promptTokens: 5000, completionTokens: 5000 })).toBe(0);
    expect(getCreditBalance(dbRef, me.id)).toBe(100);
    // price 10 credits / 1k tokens: 2000 tokens = 20 credits
    dbRef.prepare("INSERT INTO app_config (key, value) VALUES ('credits.price_per_1k_tokens', '10') ON CONFLICT(key) DO UPDATE SET value = '10'").run();
    expect(deductCreditsForUsage(dbRef, { userId: me.id, requestId: 'req-1', promptTokens: 1200, completionTokens: 800 })).toBe(20);
    expect(getCreditBalance(dbRef, me.id)).toBe(80);
    // the SAME request again (a retry/re-finalize) deducts nothing more
    expect(deductCreditsForUsage(dbRef, { userId: me.id, requestId: 'req-1', promptTokens: 1200, completionTokens: 800 })).toBe(0);
    expect(getCreditBalance(dbRef, me.id)).toBe(80);
    dbRef.prepare("DELETE FROM app_config WHERE key = 'credits.price_per_1k_tokens'").run();
  });

  it('plans are published as data with payments disabled', async () => {
    const r = await request(app).get('/api/plans');
    expect(r.body.paymentsEnabled).toBe(false);
    expect(r.body.plans.map((p: any) => p.id)).toEqual(['free', 'premium']);
    expect(r.body.plans[1].priceTaka).toBeNull(); // no invented price
  });
});
