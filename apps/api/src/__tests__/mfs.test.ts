import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let db: any;
const A = { 'Content-Type': 'application/json' };
const OWNER = { 'x-admin-secret': 'test-admin-secret' };
const dev = (id: number) => ({ id, first_name: 'M' });
let uid = 0;
let deviceToken = '';

/* Labelled SAMPLE fixtures — representative formats, NOT captured from a
 * real provider account. Real-device verification is still pending. */
const SMS = {
  bkash: { senderId: 'bKash', text: 'You have received Tk 500.00 from 01712345678. TrxID: 9HX7K2LMNP. Your bKash balance is Tk 5,500.00. Thank you.' },
  bkashWrongAmount: { senderId: 'bKash', text: 'You have received Tk 450.00 from 01712345678. TrxID: 9HX7K2LMNQ. Your bKash balance is Tk 5,950.00.' },
  nagad: { senderId: 'Nagad', text: 'You have received Tk. 300.00 from 01812345678. Txn ID: 71H2K9XZ4. Balance Tk. 1,200.00.' },
  rocket: { senderId: 'Rocket', text: 'You have received Tk. 250.00 from 01912345678. TxnID: 4567890123. Balance Tk. 900.00.' },
  upay: { senderId: 'Upay', text: 'You have received BDT 400.00 from 01612345678. Trx ID: UPY8X2K4LM. Balance BDT 2,000.00.' },
  otp: { senderId: 'bKash', text: 'Your bKash OTP is 482910. Do not share it with anyone.' },
};

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
  const r = await request(app).post('/api/auth/telegram').send({ devUser: dev(994001) });
  uid = r.body.user.id;
  // owner enables bKash + nagad receiving accounts
  for (const m of ['bkash', 'nagad']) {
    const res = await request(app).put(`/api/owner/mfs/accounts/${m}`).set(OWNER)
      .send({ displayName: m, number: '01700000000', accountType: 'personal', instructions: 'Send Money', active: true });
    expect(res.status).toBe(200);
  }
  // pair a companion device
  const code = await request(app).post('/api/owner/mfs/pairing-code').set(OWNER).send({});
  const pair = await request(app).post('/api/payments/mfs/device/pair').send({ code: code.body.code, label: 'Test phone' });
  expect(pair.status).toBe(200);
  deviceToken = pair.body.token;
});

const ingest = (sms: { senderId: string; text: string }, token = deviceToken) =>
  request(app).post('/api/mfs/sms-ingest').set({ 'x-device-token': token }).send(sms);
const claim = (body: any) => request(app).post('/api/payments/mfs/claim').set(A).send({ devUser: dev(994001), ...body });
const wallet = async () => (await import('../billing.js')).getWallet(db, uid).balancePaisa;

describe('SMS parsers (labelled fixtures)', () => {
  it('parses all four providers; OTP/unrelated SMS is not a payment', async () => {
    const { parseMfsSms } = await import('../mfs.js');
    expect(parseMfsSms(SMS.bkash.senderId, SMS.bkash.text)).toEqual({ method: 'bkash', trxId: '9HX7K2LMNP', amountPaisa: 50000, senderNumber: '01712345678' });
    expect(parseMfsSms(SMS.nagad.senderId, SMS.nagad.text)).toEqual({ method: 'nagad', trxId: '71H2K9XZ4', amountPaisa: 30000, senderNumber: '01812345678' });
    expect(parseMfsSms(SMS.rocket.senderId, SMS.rocket.text)).toEqual({ method: 'rocket', trxId: '4567890123', amountPaisa: 25000, senderNumber: '01912345678' });
    expect(parseMfsSms(SMS.upay.senderId, SMS.upay.text)).toEqual({ method: 'upay', trxId: 'UPY8X2K4LM', amountPaisa: 40000, senderNumber: '01612345678' });
    expect(parseMfsSms(SMS.otp.senderId, SMS.otp.text)).toBeNull();
    expect(parseMfsSms('Random', 'Hello, lunch at 1pm?')).toBeNull();
  });
});

describe('MFS claim + matching engine', () => {
  it('claim stays PENDING on submission alone; matching SMS auto-verifies and credits exactly once', async () => {
    const before = await wallet();
    const c = await claim({ method: 'bkash', senderNumber: '01712345678', providerTrxId: '9HX7K2LMNP', amountPaisa: 50000 });
    expect(c.status).toBe(201);
    expect(c.body.claim.status).toBe('PENDING_VERIFICATION');
    expect(await wallet()).toBe(before); // submission alone credits NOTHING
    const ing = await ingest(SMS.bkash);
    expect(ing.body.outcome).toBe('auto_verified');
    expect(await wallet()).toBe(before + 50000);
    const dup = await ingest(SMS.bkash);
    expect(dup.body.outcome).toBe('duplicate');
    expect(await wallet()).toBe(before + 50000); // no double credit
    const mine = await request(app).get('/api/payments/mfs/claims').set(A).send({ devUser: dev(994001) });
    expect(mine.body.claims[0].status).toBe('AUTO_VERIFIED');
  });

  it('out-of-order: SMS first, claim later -> verified at claim time', async () => {
    const before = await wallet();
    const ing = await ingest(SMS.nagad);
    expect(ing.body.outcome).toBe('stored_unmatched');
    const c = await claim({ method: 'nagad', senderNumber: '01812345678', providerTrxId: '71H2K9XZ4', amountPaisa: 30000 });
    expect(c.body.claim.status).toBe('AUTO_VERIFIED');
    expect(await wallet()).toBe(before + 30000);
  });

  it('wrong amount -> UNDER_REVIEW, no credit; rejection needs a reason', async () => {
    const before = await wallet();
    const c = await claim({ method: 'bkash', senderNumber: '01712345678', providerTrxId: '9HX7K2LMNQ', amountPaisa: 50000 });
    const ing = await ingest(SMS.bkashWrongAmount);
    expect(ing.body.outcome).toBe('amount_mismatch');
    expect(await wallet()).toBe(before);
    const noReason = await request(app).post(`/api/owner/mfs/claims/${c.body.claim.id}/reject`).set(OWNER).send({});
    expect(noReason.status).toBe(400);
    const rej = await request(app).post(`/api/owner/mfs/claims/${c.body.claim.id}/reject`).set(OWNER).send({ reason: 'Amount does not match the SMS.' });
    expect(rej.status).toBe(200);
    const detail = await request(app).get(`/api/owner/mfs/claims/${c.body.claim.id}`).set(OWNER);
    expect(detail.body.claim.status).toBe('REJECTED');
    expect(detail.body.log.some((l: any) => l.to_status === 'UNDER_REVIEW')).toBe(true);
    expect(detail.body.log.some((l: any) => l.to_status === 'REJECTED')).toBe(true);
  });

  it('duplicate transaction ID across claims is refused (409)', async () => {
    const c = await claim({ method: 'bkash', senderNumber: '01712345678', providerTrxId: '9HX7K2LMNP', amountPaisa: 50000 });
    expect(c.status).toBe(409);
    expect(c.body.code).toBe('DUPLICATE_TRX');
  });

  it('manual approval credits once; refund reverses it', async () => {
    const before = await wallet();
    const c = await claim({ method: 'bkash', senderNumber: '01799999999', providerTrxId: 'MANUAL12345', amountPaisa: 10000 });
    const ap = await request(app).post(`/api/owner/mfs/claims/${c.body.claim.id}/approve`).set(OWNER).send({});
    expect(ap.status).toBe(200);
    expect(await wallet()).toBe(before + 10000);
    const ap2 = await request(app).post(`/api/owner/mfs/claims/${c.body.claim.id}/approve`).set(OWNER).send({});
    expect(ap2.status).toBe(400);
    expect(await wallet()).toBe(before + 10000);
    const rf = await request(app).post(`/api/owner/mfs/claims/${c.body.claim.id}/refund`).set(OWNER).send({});
    expect(rf.status).toBe(200);
    expect(await wallet()).toBe(before);
  });

  it('subscription purchase: server-side price, activation only after verification', async () => {
    await request(app).put('/api/owner/hosting-plans/pro').set(OWNER).send({ priceMonthlyPaisa: 49900 });
    const { getSubscription } = await import('../billing.js');
    expect(getSubscription(db, uid).planId).toBe('free');
    // user tries to underpay by sending a tiny amountPaisa — server uses the plan price
    const c = await claim({ method: 'bkash', senderNumber: '01712345678', providerTrxId: 'SUBPAY12345', purpose: 'subscription', planId: 'pro', period: 'monthly', amountPaisa: 100 });
    expect(c.body.claim.amount_paisa).toBe(49900);
    expect(getSubscription(db, uid).planId).toBe('free'); // not yet verified
    const ap = await request(app).post(`/api/owner/mfs/claims/${c.body.claim.id}/approve`).set(OWNER).send({});
    expect(ap.status).toBe(200);
    expect(getSubscription(db, uid).planId).toBe('pro');
  });

  it('unknown-format SMS is stored as UNKNOWN_FORMAT and matches nothing', async () => {
    const ing = await ingest({ senderId: 'bKash', text: 'bKash: your statement is ready. Download the app to view.' });
    expect(ing.body.outcome).toBe('unknown_format');
    const ev = await request(app).get('/api/owner/mfs/sms-events').set(OWNER);
    expect(ev.body.events.some((e: any) => e.parse_status === 'unknown_format')).toBe(true);
  });

  it('disabled method: not listed, claim refused', async () => {
    const methods = await request(app).get('/api/payments/mfs/methods').set(A).send({ devUser: dev(994001) });
    expect(methods.body.methods.map((m: any) => m.method).sort()).toEqual(['bkash', 'nagad']);
    const c = await claim({ method: 'rocket', senderNumber: '01912345678', providerTrxId: '4567890123', amountPaisa: 25000 });
    expect(c.status).toBe(400);
  });
});

describe('companion device security', () => {
  it('ingest requires a valid device token; revoked devices are locked out', async () => {
    const noTok = await request(app).post('/api/mfs/sms-ingest').send(SMS.upay);
    expect(noTok.status).toBe(401);
    const devices = await request(app).get('/api/owner/mfs/devices').set(OWNER);
    const id = devices.body.devices[0].id;
    await request(app).post(`/api/owner/mfs/devices/${id}/revoke`).set(OWNER).send({});
    const after = await ingest(SMS.upay);
    expect(after.status).toBe(401);
  });

  it('pairing codes are single-use', async () => {
    const code = await request(app).post('/api/owner/mfs/pairing-code').set(OWNER).send({});
    const p1 = await request(app).post('/api/payments/mfs/device/pair').send({ code: code.body.code, label: 'Phone 2' });
    expect(p1.status).toBe(200);
    const p2 = await request(app).post('/api/payments/mfs/device/pair').send({ code: code.body.code, label: 'Phone 3' });
    expect(p2.status).toBe(400);
  });
});
