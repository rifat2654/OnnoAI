import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = 'test-admin-secret-123';
process.env.UPLOADS_DIR = '/tmp/onno-test-uploads-ref';

let app: any;
const SECRET = { 'x-admin-secret': 'test-admin-secret-123' };

async function makeUser(id: number, email: string, startParam?: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  await request(app).post('/api/auth/telegram').send({ devUser: dev, ...(startParam ? { startParam } : {}) });
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  const login0 = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login0.status).toBe(403); // not verified yet
  return { dev, reg, email };
}
async function verify(email: string, code: string) {
  const r = await request(app).post('/api/auth/verify-email').send({ email, code });
  expect(r.status).toBe(200);
}
async function summaryFor(email: string) {
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login.status).toBe(200);
  const s = await request(app).get('/api/me/summary').set({ Authorization: `Bearer ${login.body.token}` });
  expect(s.status).toBe(200);
  return s.body;
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  const db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
});

describe('Referral + Premium campaign (ships DISABLED)', () => {
  // Timeout raised from the 5s default: this scenario registers many users
  // (scrypt hashing is CPU-heavy) and times out under full-suite parallel
  // load on small VMs, though it passes standalone. Assertions unchanged.
  it('attributes, counts verified, never grants while disabled, grants on enable + at threshold, owner-only settings', { timeout: 30000 }, async () => {
    // Owner config: defaults OFF / 5 / 7, and owner-only enforcement
    expect((await request(app).get('/api/owner/referral-config')).status).toBe(403);
    expect((await request(app).put('/api/owner/referral-config').send({ enabled: true, required: 5, premiumDays: 7 })).status).toBe(403);
    const cfg0 = await request(app).get('/api/owner/referral-config').set(SECRET);
    expect(cfg0.body.config).toMatchObject({ enabled: false, required: 5, premiumDays: 7 });
    expect((await request(app).put('/api/owner/referral-config').set(SECRET).send({ enabled: false, required: 0, premiumDays: 7 })).status).toBe(400);

    // A is the referrer; grab A's code from the real summary
    const A = await makeUser(880001, 'a@gmail.com');
    await verify(A.email, A.reg.body.devCode);
    const aSum = await summaryFor(A.email);
    const codeA = aSum.referral.code;
    expect(codeA).toBeTruthy();
    expect(aSum.referral.link).toContain('start=ref_' + codeA);
    expect(aSum.membership.tier).toBe('Free');

    // B joins via A's link: pending until B verifies email, then verified
    const B = await makeUser(880002, 'b@gmail.com', 'ref_' + codeA);
    let s = await summaryFor(A.email);
    expect(s.referral.pendingCount).toBe(1);
    expect(s.referral.verifiedCount).toBe(0);
    await verify(B.email, B.reg.body.devCode);
    s = await summaryFor(A.email);
    expect(s.referral.verifiedCount).toBe(1);
    expect(s.referral.pendingCount).toBe(0);

    // Owner lowers the requirement to 1 but keeps the campaign OFF:
    // C joins + verifies → A is at 2 verified (≥ threshold) yet gets NOTHING.
    await request(app).put('/api/owner/referral-config').set(SECRET).send({ enabled: false, required: 1, premiumDays: 7 });
    const C = await makeUser(880003, 'c@gmail.com', 'ref_' + codeA);
    await verify(C.email, C.reg.body.devCode);
    s = await summaryFor(A.email);
    expect(s.referral.verifiedCount).toBe(2);
    expect(s.membership.tier).toBe('Free');
    expect(s.referral.grants).toEqual([]);

    // Owner switches the campaign ON → the enable-sweep settles earned rewards:
    // floor(2 / 1) = 2 grants × 7 days, stacked → Premium for ~14 days.
    const on = await request(app).put('/api/owner/referral-config').set(SECRET).send({ enabled: true, required: 1, premiumDays: 7 });
    expect(on.body.config.enabled).toBe(true);
    s = await summaryFor(A.email);
    expect(s.membership.tier).toBe('Premium');
    expect(s.referral.grants.length).toBe(2);
    const exp = new Date(String(s.membership.expiresAt).replace(' ', 'T') + 'Z').getTime();
    expect(exp).toBeGreaterThan(Date.now() + 13 * 86400000);
    expect(exp).toBeLessThan(Date.now() + 15 * 86400000);

    // While ENABLED, hitting the threshold on a fresh verification grants immediately:
    const H = await makeUser(880004, 'h@gmail.com');
    await verify(H.email, H.reg.body.devCode);
    const hSum = await summaryFor(H.email);
    const I = await makeUser(880005, 'i@gmail.com', 'ref_' + hSum.referral.code);
    await verify(I.email, I.reg.body.devCode);
    const h2 = await summaryFor(H.email);
    expect(h2.membership.tier).toBe('Premium');
    expect(h2.referral.grants.length).toBe(1);

    // Self-referral and double attribution are rejected:
    const J = await makeUser(880006, 'j@gmail.com');
    await verify(J.email, J.reg.body.devCode);
    const jSum = await summaryFor(J.email);
    await request(app).post('/api/auth/telegram').send({ devUser: J.dev, startParam: 'ref_' + jSum.referral.code });
    const K = await makeUser(880007, 'k@gmail.com', 'ref_' + codeA); // K → A (pending)
    await request(app).post('/api/auth/telegram').send({ devUser: K.dev, startParam: 'ref_' + hSum.referral.code }); // attempt re-attribution to H
    const aNow = await summaryFor(A.email);
    const hNow = await summaryFor(H.email);
    expect(aNow.referral.pendingCount).toBe(1); // K still belongs to A
    expect(hNow.referral.pendingCount).toBe(0); // H did not steal K
    const jNow = await summaryFor(J.email);
    expect(jNow.referral.pendingCount + jNow.referral.verifiedCount).toBe(0); // no self-referral

    // Totals are real:
    const totals = await request(app).get('/api/owner/referral-config').set(SECRET);
    expect(totals.body.totals.totalReferrals).toBe(4); // B, C, I, K
    expect(totals.body.totals.verifiedReferrals).toBe(3); // B, C, I
    expect(totals.body.totals.premiumUsers).toBe(2); // A and H
  });
});
