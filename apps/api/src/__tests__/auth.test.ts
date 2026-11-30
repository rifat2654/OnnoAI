import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

// Env before config load (dynamic imports). Dev auth exposes codes ONLY in this local test mode.
process.env.ALLOW_DEV_AUTH = 'true';
process.env.UPLOADS_DIR = '/tmp/onno-test-uploads-auth';

let app: any;
const DEV = { id: 555001, username: 'authuser', first_name: 'Auth' };
const DEV2 = { id: 555002, username: 'other', first_name: 'Other' };
const CREDS = { email: 'person@gmail.com', password: 'secret-pass-1' };

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  const db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
});

describe('Email/password auth linked to Telegram', () => {
  it('registers, rejects duplicates, verifies, logs in, resets password', async () => {
    // register (Telegram identity required + linked)
    const reg = await request(app).post('/api/auth/register').send({ devUser: DEV, ...CREDS });
    expect(reg.status).toBe(201);
    expect(reg.body.account.email).toBe(CREDS.email);
    expect(reg.body.account.emailVerified).toBe(false);
    expect(reg.body.devCode).toMatch(/^\d{6}$/);
    expect(JSON.stringify(reg.body)).not.toContain(CREDS.password);

    // duplicate email (different Telegram) and duplicate Telegram (different email) both rejected
    expect((await request(app).post('/api/auth/register').send({ devUser: DEV2, ...CREDS })).status).toBe(409);
    expect((await request(app).post('/api/auth/register').send({ devUser: DEV, email: 'second@gmail.com', password: 'secret-pass-2' })).status).toBe(409);

    // weak password + bad email rejected
    expect((await request(app).post('/api/auth/register').send({ devUser: DEV2, email: 'x@gmail.com', password: 'short' })).status).toBe(400);
    expect((await request(app).post('/api/auth/register').send({ devUser: DEV2, email: 'not-an-email', password: 'secret-pass-9' })).status).toBe(400);

    // login blocked before verification
    expect((await request(app).post('/api/auth/login').send(CREDS)).status).toBe(403);

    // wrong code fails, right code verifies
    expect((await request(app).post('/api/auth/verify-email').send({ email: CREDS.email, code: '000000' })).status).toBe(400);
    const ver = await request(app).post('/api/auth/verify-email').send({ email: CREDS.email, code: reg.body.devCode });
    expect(ver.status).toBe(200);
    expect(ver.body.account.emailVerified).toBe(true);

    // telegram auth response now carries the linked account
    const tg = await request(app).post('/api/auth/telegram').send({ devUser: DEV });
    expect(tg.body.account.email).toBe(CREDS.email);
    expect(tg.body.account.emailVerified).toBe(true);

    // wrong password fails, right password logs in with a session that works
    expect((await request(app).post('/api/auth/login').send({ email: CREDS.email, password: 'wrong-pass-1' })).status).toBe(401);
    const login = await request(app).post('/api/auth/login').send(CREDS);
    expect(login.status).toBe(200);
    expect(login.body.telegramId).toBe(DEV.id);
    const sess = await request(app).get('/api/auth/session').set('Authorization', `Bearer ${login.body.token}`);
    expect(sess.status).toBe(200);
    expect(sess.body.account.email).toBe(CREDS.email);
    expect((await request(app).get('/api/auth/session').set('Authorization', 'Bearer deadbeef')).status).toBe(401);

    // change password via Telegram-linked profile endpoint
    expect((await request(app).post('/api/auth/change-password').send({ devUser: DEV, currentPassword: 'nope-nope-1', newPassword: 'new-pass-123' })).status).toBe(401);
    expect((await request(app).post('/api/auth/change-password').send({ devUser: DEV, currentPassword: CREDS.password, newPassword: 'new-pass-123' })).status).toBe(200);
    expect((await request(app).post('/api/auth/login').send(CREDS)).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: CREDS.email, password: 'new-pass-123' })).status).toBe(200);

    // forgot + reset flow
    const forgot = await request(app).post('/api/auth/forgot').send({ email: CREDS.email });
    expect(forgot.status).toBe(200);
    expect(forgot.body.devCode).toMatch(/^\d{6}$/);
    // unknown email gets the same generic 200 (no enumeration), without a code
    const ghost = await request(app).post('/api/auth/forgot').send({ email: 'ghost@gmail.com' });
    expect(ghost.status).toBe(200);
    expect(ghost.body.devCode).toBeUndefined();
    expect((await request(app).post('/api/auth/reset').send({ email: CREDS.email, code: '111111', newPassword: 'final-pass-1' })).status).toBe(400);
    expect((await request(app).post('/api/auth/reset').send({ email: CREDS.email, code: forgot.body.devCode, newPassword: 'final-pass-1' })).status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email: CREDS.email, password: 'final-pass-1' })).status).toBe(200);
    // a used code cannot be reused
    expect((await request(app).post('/api/auth/reset').send({ email: CREDS.email, code: forgot.body.devCode, newPassword: 'again-pass-1' })).status).toBe(400);

    // profile name update
    const prof = await request(app).put('/api/auth/profile').send({ devUser: DEV, firstName: 'Renamed', lastName: 'User' });
    expect(prof.status).toBe(200);
    expect(prof.body.user.first_name).toBe('Renamed');
  });
});
