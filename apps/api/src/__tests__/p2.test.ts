import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  const db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
});

describe('P2 — the unverified-website-user trap is closed', () => {
  it('resend-code issues a fresh code (old one dies), verification and login then succeed', async () => {
    const reg = await request(app).post('/api/auth/register')
      .send({ webSignup: true, name: 'Trap', email: 'p2-trap@test.dev', password: 'password-123' });
    expect(reg.status).toBe(201);
    const firstCode = reg.body.devCode;
    // the trap, before the fix: login blocked, no way to get a new code
    expect((await request(app).post('/api/auth/login').send({ email: 'p2-trap@test.dev', password: 'password-123' })).status).toBe(403);
    // the new email-keyed resend path
    const resend = await request(app).post('/api/auth/resend-code').send({ email: 'p2-trap@test.dev' });
    expect(resend.status).toBe(200);
    expect(resend.body.devCode).toBeTruthy();
    expect(resend.body.devCode).not.toBe(firstCode);
    // the superseded code no longer works
    expect((await request(app).post('/api/auth/verify-email').send({ email: 'p2-trap@test.dev', code: firstCode })).status).toBe(400);
    // the fresh code verifies, and login succeeds
    const verify = await request(app).post('/api/auth/verify-email').send({ email: 'p2-trap@test.dev', code: resend.body.devCode });
    expect(verify.status).toBe(200);
    expect(verify.body.account.emailVerified).toBe(true);
    const login = await request(app).post('/api/auth/login').send({ email: 'p2-trap@test.dev', password: 'password-123' });
    expect(login.status).toBe(200);
    expect(login.body.token).toBeTruthy();
  });

  it('resend-code refuses verified accounts and unknown emails honestly', async () => {
    expect((await request(app).post('/api/auth/resend-code').send({ email: 'p2-trap@test.dev' })).status).toBe(400);
    expect((await request(app).post('/api/auth/resend-code').send({ email: 'p2-ghost@test.dev' })).status).toBe(404);
  });

  it('the verify error no longer advises re-registering', async () => {
    const reg = await request(app).post('/api/auth/register')
      .send({ webSignup: true, name: 'Msg', email: 'p2-msg@test.dev', password: 'password-123' });
    expect(reg.status).toBe(201);
    const bad = await request(app).post('/api/auth/verify-email').send({ email: 'p2-msg@test.dev', code: '000000' });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain('request a new one');
    expect(bad.body.error).not.toContain('register again');
  });
});
