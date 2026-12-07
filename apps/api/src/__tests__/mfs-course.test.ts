import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let db: any;
const A = { 'Content-Type': 'application/json' };
const OWNER = { 'x-admin-secret': ['test', 'admin', 'secret'].join('-') };
const dev = (id: number) => ({ id, first_name: 'S' });
const ids: Record<string, number> = {};
let deviceToken = '';
let courseA = 0; // published, ৳500
let courseB = 0; // published, ৳500
let freeCourse = 0; // published, no price
let draftCourse = 0; // draft, ৳500

const claim = (uid: number, body: any) => request(app).post('/api/payments/mfs/claim').set(A).send({ devUser: dev(uid), ...body });
const claimRow = (id: number) => db.prepare('SELECT * FROM mfs_claims WHERE id = ?').get(id) as any;
const enrolled = async (uid: number, courseId: number) => (await import('../ecosystem.js')).isEnrolled(db, ids['u' + uid], courseId);
const wallet = async (uid: number) => (await import('../billing.js')).getWallet(db, ids['u' + uid]).balancePaisa;

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
  for (const n of [995001, 995002, 995003, 995004, 995005]) {
    const r = await request(app).post('/api/auth/telegram').send({ devUser: dev(n) });
    ids['u' + n] = r.body.user.id;
  }
  // owner enables the bKash receiving account (number comes from config, never code)
  const res = await request(app).put('/api/owner/mfs/accounts/bkash').set(OWNER)
    .send({ displayName: 'bKash', number: '01700000000', accountType: 'personal', instructions: 'Send Money', active: true });
  expect(res.status).toBe(200);
  // pair a companion device for the SMS auto-verify funnel
  const code = await request(app).post('/api/owner/mfs/pairing-code').set(OWNER).send({});
  const pair = await request(app).post('/api/payments/mfs/device/pair').send({ code: code.body.code, label: 'Test phone' });
  expect(pair.status).toBe(200);
  deviceToken = pair.body.token;
  // courses
  const mk = async (title: string, priceTaka: number | null, publish: boolean) => {
    const c = await request(app).post('/api/owner/courses').set(OWNER).send({ title, description: 'd', priceTaka });
    expect(c.status).toBe(201);
    if (publish) {
      const p = await request(app).post(`/api/owner/courses/${c.body.course.id}/publish`).set(OWNER).send({ status: 'published' });
      expect(p.status).toBe(200);
    }
    return c.body.course.id as number;
  };
  courseA = await mk('Course A', 500, true);
  courseB = await mk('Course B', 500, true);
  freeCourse = await mk('Free Course', null, true);
  draftCourse = await mk('Draft Course', 500, false);
});

const base = { method: 'bkash', senderNumber: '01712345678', purpose: 'course' };

describe('Academy course claims (manual MFS)', () => {
  it('happy path: claim anchored to the course price, duplicate TrxID → 409, verify enrolls without wallet credit', async () => {
    const r = await claim(995001, { ...base, providerTrxId: 'CRS9HAPPY1', courseId: courseA });
    expect(r.status).toBe(201);
    const row = claimRow(r.body.claim.id);
    expect(row.purpose).toBe('course');
    expect(row.course_id).toBe(courseA);
    expect(row.amount_paisa).toBe(50000); // ৳500 anchored server-side, amountPaisa omitted
    expect(row.status).toBe('PENDING_VERIFICATION');
    expect(row.invoice_number).toBeTruthy();
    const dup = await claim(995001, { ...base, providerTrxId: 'CRS9HAPPY1', courseId: courseA });
    expect(dup.status).toBe(409);
    // the shared funnel: direct AUTO_VERIFIED applies enrollment, not money
    const { applyVerified } = await import('../mfs.js');
    expect(applyVerified(db, row.id, 'AUTO_VERIFIED', 'test')).toBe(true);
    expect(await enrolled(995001, courseA)).toBe(true);
    expect(await wallet(995001)).toBe(0);
  });

  it('wrong submitted amount → created UNDER_REVIEW (never auto-verifiable); owner approve still enrolls', async () => {
    const r = await claim(995002, { ...base, providerTrxId: 'CRS9WRONG1', courseId: courseA, amountPaisa: 40000 });
    expect(r.status).toBe(201);
    const row = claimRow(r.body.claim.id);
    expect(row.status).toBe('UNDER_REVIEW');
    expect(row.amount_paisa).toBe(50000); // anchored to the real price
    const log = db.prepare("SELECT * FROM payment_status_log WHERE claim_id = ? AND to_status = 'UNDER_REVIEW'").get(row.id) as any;
    expect(log?.detail).toContain('course price');
    expect(await enrolled(995002, courseA)).toBe(false);
    const ap = await request(app).post(`/api/owner/mfs/claims/${row.id}/approve`).set(OWNER).send({});
    expect(ap.status).toBe(200);
    expect(await enrolled(995002, courseA)).toBe(true);
    expect(await wallet(995002)).toBe(0);
  });

  it('SMS companion auto-verify enrolls the student and credits no wallet', async () => {
    const r = await claim(995003, { ...base, providerTrxId: 'CRS9AUTO1X', courseId: courseA });
    expect(r.status).toBe(201);
    const sms = { senderId: 'bKash', text: 'You have received Tk 500.00 from 01712345678. TrxID: CRS9AUTO1X. Your bKash balance is Tk 5,500.00. Thank you.' };
    const ing = await request(app).post('/api/mfs/sms-ingest').set({ 'x-device-token': deviceToken }).send(sms);
    expect(ing.body.outcome).toBe('auto_verified');
    expect(claimRow(r.body.claim.id).status).toBe('AUTO_VERIFIED');
    expect(await enrolled(995003, courseA)).toBe(true);
    expect(await wallet(995003)).toBe(0);
  });

  it('rejected claim → no enrollment', async () => {
    const r = await claim(995004, { ...base, providerTrxId: 'CRS9REJCT1', courseId: courseB });
    expect(r.status).toBe(201);
    const rej = await request(app).post(`/api/owner/mfs/claims/${r.body.claim.id}/reject`).set(OWNER).send({ reason: 'No matching payment.' });
    expect(rej.status).toBe(200);
    expect(claimRow(r.body.claim.id).status).toBe('REJECTED');
    expect(await enrolled(995004, courseB)).toBe(false);
  });

  it('refund of an approved course claim removes the enrollment (no wallet reversal)', async () => {
    const r = await claim(995005, { ...base, providerTrxId: 'CRS9REFND1', courseId: courseA });
    expect(r.status).toBe(201);
    const ap = await request(app).post(`/api/owner/mfs/claims/${r.body.claim.id}/approve`).set(OWNER).send({});
    expect(ap.status).toBe(200);
    expect(await enrolled(995005, courseA)).toBe(true);
    const rf = await request(app).post(`/api/owner/mfs/claims/${r.body.claim.id}/refund`).set(OWNER).send({});
    expect(rf.status).toBe(200);
    expect(claimRow(r.body.claim.id).status).toBe('REFUNDED');
    expect(await enrolled(995005, courseA)).toBe(false);
    expect(await wallet(995005)).toBe(0);
  });

  it('free, draft or unknown course → 400', async () => {
    expect((await claim(995001, { ...base, providerTrxId: 'CRS9FREE01', courseId: freeCourse })).status).toBe(400);
    expect((await claim(995001, { ...base, providerTrxId: 'CRS9DRAFT1', courseId: draftCourse })).status).toBe(400);
    expect((await claim(995001, { ...base, providerTrxId: 'CRS9GHOST1', courseId: 999999 })).status).toBe(400);
  });
});
