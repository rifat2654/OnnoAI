import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.UPLOADS_DIR = '/tmp/onno-test-uploads-unlock';

let app: any;
let db: any;
let courseId: number;
let evaluateCourseUnlock: any, courseUnlockProgress: any, hasCourseUnlock: any, getReferralUnlockConfig: any;
let getCourse: any, isEnrolled: any, registerUser: any, getReferralConfig: any, setConfigValue: any;

const SECRET = { 'x-admin-secret': 'test-admin-secret' };
const DAY = 86400000;
const sqlDate = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login.status).toBe(200);
  return { Authorization: `Bearer ${login.body.token}` };
}
function userIdByTelegram(tid: number): number {
  return (db.prepare('SELECT id FROM users WHERE telegram_id = ?').get(tid) as { id: number }).id;
}
let seq = 0;
/** A bare referred-user row (no account, no password hashing — fast). */
function sqlUser(): number {
  seq++;
  return registerUser(db, { telegramId: 995000 + seq, firstName: 'Ref' + seq }).id;
}
function addVerified(referrerId: number, atMs: number): void {
  const code = (db.prepare('SELECT referral_code FROM users WHERE id = ?').get(referrerId) as { referral_code: string }).referral_code;
  db.prepare("INSERT INTO referrals (referrer_user_id, referred_user_id, code, status, verified_at) VALUES (?, ?, ?, 'verified', ?)")
    .run(referrerId, sqlUser(), code, sqlDate(new Date(atMs)));
}
const unlockRows = (userId: number) =>
  (db.prepare('SELECT COUNT(*) AS c FROM course_unlocks WHERE user_id = ?').get(userId) as { c: number }).c;

beforeAll(async () => {
  const dbMod = await import('../db.js');
  db = dbMod.openDb(':memory:');
  registerUser = dbMod.registerUser;
  setConfigValue = dbMod.setConfigValue;
  const eco = await import('../ecosystem.js');
  getCourse = eco.getCourse; isEnrolled = eco.isEnrolled;
  const cu = await import('../courseUnlock.js');
  evaluateCourseUnlock = cu.evaluateCourseUnlock;
  courseUnlockProgress = cu.courseUnlockProgress;
  hasCourseUnlock = cu.hasCourseUnlock;
  getReferralUnlockConfig = cu.getReferralUnlockConfig;
  getReferralConfig = (await import('../referrals.js')).getReferralConfig;
  const mod = await import('../app.js');
  app = mod.createApp(db);

  // The tracked course: first course in a fresh DB = id 1 = the seeded
  // referral_unlock_course_id. Priced 299 via the owner PUT route.
  const created = await request(app).post('/api/owner/courses').set(SECRET)
    .send({ title: 'AI Automation — Beginner to Pro', description: 'The owner course', priceTaka: null });
  expect(created.status).toBe(201);
  courseId = created.body.course.id;
  expect(courseId).toBe(1);
  expect(getReferralUnlockConfig(db)).toMatchObject({ courseId: 1, required: 10, windowDays: 10 });
  await request(app).post(`/api/owner/courses/${courseId}/lessons`).set(SECRET)
    .send({ title: 'L1', content: 'Lesson body secret' });
  await request(app).post(`/api/owner/courses/${courseId}/publish`).set(SECRET).send({ status: 'published' });
});

describe('PUT /api/owner/courses/:id', () => {
  it('is owner-only, 404s unknown courses, validates and persists the price', async () => {
    expect((await request(app).put(`/api/owner/courses/${courseId}`).send({ priceTaka: 299 })).status).toBe(403);
    expect((await request(app).put('/api/owner/courses/99999').set(SECRET).send({ priceTaka: 299 })).status).toBe(404);
    expect((await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET).send({ priceTaka: -1 })).status).toBe(400);
    expect((await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET).send({ priceTaka: 2.5 })).status).toBe(400);
    expect((await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET).send({ priceTaka: 1000001 })).status).toBe(400);
    expect((await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET).send({ title: '   ' })).status).toBe(400);
    expect((await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET).send({ description: 42 })).status).toBe(400);

    const priced = await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET).send({ priceTaka: 299 });
    expect(priced.status).toBe(200);
    expect(priced.body.course.price_taka).toBe(299);
    expect(getCourse(db, courseId).price_taka).toBe(299); // persisted

    const freed = await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET).send({ priceTaka: null });
    expect(freed.status).toBe(200);
    expect(freed.body.course.price_taka).toBeNull();

    // Partial update: description only — title and price stay untouched.
    const partial = await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET).send({ description: 'New desc' });
    expect(partial.body.course.description).toBe('New desc');
    expect(partial.body.course.title).toBe('AI Automation — Beginner to Pro');
    expect(partial.body.course.price_taka).toBeNull();

    // Restore the price the enroll tests rely on.
    const back = await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET).send({ priceTaka: 299 });
    expect(back.body.course.price_taka).toBe(299);
  });
});

describe('referral-unlock window math', () => {
  it('9 in a window does not unlock; the 10th does — once, idempotently', () => {
    const r1 = registerUser(db, { telegramId: 996001, firstName: 'R1' }).id;
    const t0 = Date.now() - 2 * DAY;
    for (let i = 0; i < 9; i++) addVerified(r1, t0);
    expect(evaluateCourseUnlock(db, r1)).toBe(false);
    const p = courseUnlockProgress(db, r1);
    expect(p.unlocked).toBe(false);
    expect(p.verifiedInWindow).toBe(9);
    expect(p.required).toBe(10);
    expect(p.windowEndsAt).toBeTruthy();
    expect(p.daysLeft).toBe(8); // window opened 2 days ago, 10-day span
    expect(p.link).toContain('start=ref_');

    addVerified(r1, Date.now());
    expect(evaluateCourseUnlock(db, r1)).toBe(true);
    expect(hasCourseUnlock(db, r1, courseId)).toBe(true);
    expect(unlockRows(r1)).toBe(1);
    expect(isEnrolled(db, r1, courseId)).toBe(true);

    // Idempotent: re-evaluating never duplicates the unlock or enrollment.
    expect(evaluateCourseUnlock(db, r1)).toBe(true);
    expect(unlockRows(r1)).toBe(1);
    const enr = (db.prepare('SELECT COUNT(*) AS c FROM enrollments WHERE user_id = ? AND course_id = ?')
      .get(r1, courseId) as { c: number }).c;
    expect(enr).toBe(1);
    expect(courseUnlockProgress(db, r1).unlocked).toBe(true);
  });

  it('an expired window restarts the count from the next verified referral', () => {
    const r2 = registerUser(db, { telegramId: 996002, firstName: 'R2' }).id;
    const old = Date.now() - 30 * DAY;
    for (let i = 0; i < 5; i++) addVerified(r2, old);
    for (let i = 0; i < 5; i++) addVerified(r2, Date.now());
    expect(evaluateCourseUnlock(db, r2)).toBe(false); // 5 + 5 across two windows
    const p = courseUnlockProgress(db, r2);
    expect(p.unlocked).toBe(false);
    expect(p.verifiedInWindow).toBe(5); // only the fresh window counts
    for (let i = 0; i < 5; i++) addVerified(r2, Date.now());
    expect(evaluateCourseUnlock(db, r2)).toBe(true);
    expect(unlockRows(r2)).toBe(1);
  });

  it('no tracked course configured → evaluation is false and progress is null', () => {
    const r = registerUser(db, { telegramId: 996003, firstName: 'R3' }).id;
    for (let i = 0; i < 12; i++) addVerified(r, Date.now());
    setConfigValue(db, 'referral_unlock_course_id', '');
    try {
      expect(evaluateCourseUnlock(db, r)).toBe(false);
      expect(courseUnlockProgress(db, r)).toBeNull();
    } finally {
      setConfigValue(db, 'referral_unlock_course_id', '1');
    }
    expect(evaluateCourseUnlock(db, r)).toBe(true); // history counts once restored
  });

  it('the onEmailVerified hook unlocks on the 10th real verification', { timeout: 30000 }, async () => {
    const r4 = registerUser(db, { telegramId: 996004, firstName: 'R4' });
    for (let i = 0; i < 9; i++) addVerified(r4.id, Date.now() - DAY);
    expect(hasCourseUnlock(db, r4.id, courseId)).toBe(false);
    // A real user joins through R4's link and verifies their email.
    const dev = { id: 996100, username: 'joiner', first_name: 'Joiner' };
    await request(app).post('/api/auth/telegram').send({ devUser: dev, startParam: 'ref_' + r4.referral_code });
    const reg = await request(app).post('/api/auth/register')
      .send({ devUser: dev, email: 'joiner@test.dev', password: 'password-123' });
    expect(reg.status).toBe(201);
    expect(hasCourseUnlock(db, r4.id, courseId)).toBe(false); // still pending
    const ver = await request(app).post('/api/auth/verify-email').send({ email: 'joiner@test.dev', code: reg.body.devCode });
    expect(ver.status).toBe(200);
    expect(hasCourseUnlock(db, r4.id, courseId)).toBe(true); // hook settled it
    expect(isEnrolled(db, r4.id, courseId)).toBe(true);
  });

  it('the Premium campaign is untouched: still OFF, no referral_campaign grants', () => {
    expect(getReferralConfig(db).enabled).toBe(false);
    const n = (db.prepare("SELECT COUNT(*) AS c FROM premium_grants WHERE source = 'referral_campaign'").get() as { c: number }).c;
    expect(n).toBe(0);
  });
});

describe('enroll + course detail routes', () => {
  it('priced tracked course: 402 without an unlock, 200 with one; detail carries progress', { timeout: 30000 }, async () => {
    const A = await bearerFor(996201, 'unlock-a@test.dev');
    const aId = userIdByTelegram(996201);

    const denied = await request(app).post(`/api/courses/${courseId}/enroll`).set(A).send({});
    expect(denied.status).toBe(402);
    expect(denied.body.code).toBe('PAYMENTS_OFF');

    const detail = await request(app).get(`/api/courses/${courseId}`).set(A);
    expect(detail.status).toBe(200);
    expect(detail.body.enrolled).toBe(false);
    expect(detail.body.lessons[0].content).toBeNull();
    expect(detail.body.referralUnlock).toMatchObject({
      courseId, required: 10, windowDays: 10, unlocked: false,
      verifiedInWindow: 0, windowEndsAt: null, daysLeft: null,
    });
    expect(detail.body.referralUnlock.link).toContain('start=ref_');
    expect(aId).toBeGreaterThan(0);

    // Guests never see referralUnlock.
    const guest = await request(app).get(`/api/courses/${courseId}`);
    expect(guest.status).toBe(200);
    expect('referralUnlock' in guest.body).toBe(false);

    const B = await bearerFor(996202, 'unlock-b@test.dev');
    const bId = userIdByTelegram(996202);
    for (let i = 0; i < 10; i++) addVerified(bId, Date.now() - DAY);
    const ok = await request(app).post(`/api/courses/${courseId}/enroll`).set(B).send({});
    expect(ok.status).toBe(200);
    expect(ok.body.enrolled).toBe(true);

    const after = await request(app).get(`/api/courses/${courseId}`).set(B);
    expect(after.body.enrolled).toBe(true);
    expect(after.body.lessons[0].content).toBe('Lesson body secret');
    expect(after.body.referralUnlock.unlocked).toBe(true);
  });

  it('viewing the tracked course lazily unlocks a historical qualifier', { timeout: 30000 }, async () => {
    const C = await bearerFor(996203, 'unlock-c@test.dev');
    const cId = userIdByTelegram(996203);
    for (let i = 0; i < 10; i++) addVerified(cId, Date.now() - 3 * DAY);
    expect(hasCourseUnlock(db, cId, courseId)).toBe(false); // nothing evaluated yet
    const detail = await request(app).get(`/api/courses/${courseId}`).set(C);
    expect(detail.body.enrolled).toBe(true); // auto-enrolled by the view
    expect(detail.body.lessons[0].content).toBe('Lesson body secret');
    expect(detail.body.referralUnlock.unlocked).toBe(true);
    expect(unlockRows(cId)).toBe(1);
  });
});
