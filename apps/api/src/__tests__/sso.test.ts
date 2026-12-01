import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createHmac, createHash } from 'node:crypto';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.BOT_TOKEN = 'sso-test-bot-token';

let app: any;
let db: any;
let mintSsoToken: any;
let linkedUserId = 0;   // telegram user WITH a verified email account
let plainUserId = 0;    // telegram user with NO email account
let unverifiedUserId = 0; // telegram user with an UNVERIFIED account

const userIdOf = (tid: number) => (db.prepare('SELECT id FROM users WHERE telegram_id = ?').get(tid) as any).id;

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
  ({ mintSsoToken } = await import('../sso.js'));

  const mkUser = async (tid: number) => {
    await request(app).post('/api/auth/telegram').send({ devUser: { id: tid, first_name: 'SSO' } });
    return userIdOf(tid);
  };
  linkedUserId = await mkUser(992001);
  const reg = await request(app).post('/api/auth/register')
    .send({ devUser: { id: 992001, first_name: 'SSO' }, email: 'sso-linked@test.dev', password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email: 'sso-linked@test.dev', code: reg.body.devCode });

  plainUserId = await mkUser(992002);

  unverifiedUserId = await mkUser(992003);
  const reg3 = await request(app).post('/api/auth/register')
    .send({ devUser: { id: 992003, first_name: 'SSO' }, email: 'sso-unverified@test.dev', password: 'password-123' });
  expect(reg3.status).toBe(201);
});

const redeem = (token: string) => request(app).get(`/api/auth/telegram-sso?token=${encodeURIComponent(token)}`);

describe('Telegram -> Website SSO', () => {
  it('a valid token logs the linked account in: redirect carries a working session', async () => {
    const token = mintSsoToken(db, linkedUserId);
    const r = await redeem(token);
    expect(r.status).toBe(302);
    expect(r.headers.location).toMatch(/^\/app#sso=[0-9a-f]{64}$/);
    const session = r.headers.location.split('#sso=')[1];
    const me = await request(app).get('/api/me/summary').set({ Authorization: `Bearer ${session}` });
    expect(me.status).toBe(200);
    expect(me.body.account.email).toBe('sso-linked@test.dev');
  });

  it('REPLAY: the same token can never be used twice', async () => {
    const token = mintSsoToken(db, linkedUserId);
    expect((await redeem(token)).headers.location).toMatch(/^\/app#sso=/);
    const again = await redeem(token);
    expect(again.status).toBe(302);
    expect(again.headers.location).toBe('/#login');
  });

  it('a tampered token is rejected to the login page', async () => {
    const token = mintSsoToken(db, linkedUserId);
    const [p, sig] = token.split('.');
    const forged = `${p}.${sig[0] === 'A' ? 'B' : 'A'}${sig.slice(1)}`;
    expect((await redeem(forged)).headers.location).toBe('/#login');
    expect((await redeem('not-a-token')).headers.location).toBe('/#login');
    expect((await redeem('')).headers.location).toBe('/#login');
  });

  it('an EXPIRED token is rejected even with a valid signature and DB row', async () => {
    const payload = `${linkedUserId}.${Date.now() - 1000}.${'ab'.repeat(16)}`;
    const key = createHash('sha256').update('onno-sso-v1:' + process.env.BOT_TOKEN).digest();
    const sig = createHmac('sha256', key).update(payload).digest();
    const token = Buffer.from(payload).toString('base64url') + '.' + sig.toString('base64url');
    db.prepare(`INSERT INTO sso_tokens (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '-1 minute'))`)
      .run(createHash('sha256').update(token).digest('hex'), linkedUserId);
    expect((await redeem(token)).headers.location).toBe('/#login');
  });

  it('a user WITHOUT an email account lands on the normal login page (no session, no auto-account)', async () => {
    const before = (db.prepare('SELECT COUNT(*) AS c FROM accounts').get() as any).c;
    const token = mintSsoToken(db, plainUserId);
    const r = await redeem(token);
    expect(r.headers.location).toBe('/#login');
    const after = (db.prepare('SELECT COUNT(*) AS c FROM accounts').get() as any).c;
    expect(after).toBe(before);
  });

  it('an UNVERIFIED account also lands on the login page', async () => {
    const token = mintSsoToken(db, unverifiedUserId);
    expect((await redeem(token)).headers.location).toBe('/#login');
  });

  it('the bot exposes the website button in the main keyboard', async () => {
    const { mainKeyboard, BTN } = await import('../bot.js');
    const kb: any = mainKeyboard();
    const labels = (kb.keyboard as any[][]).flat().map((b: any) => b.text);
    expect(labels).toContain(BTN.website);
    expect(BTN.website).toBe('🌐 Open Onno AI Website');
  });
});
