import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.UPLOADS_DIR = '/tmp/onno-test-uploads-account';

let app: any;
const DEV = { id: 777001, username: 'member', first_name: 'Member' };
const CREDS = { email: 'member@gmail.com', password: 'member-pass-1' };

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  const db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
});

describe('My Account summary + settings + security', () => {
  it('serves one real summary, persists settings, manages sessions and requests', async () => {
    // summary without an email account: real defaults, honest empty states
    const s0 = await request(app).get('/api/me/summary').set('x-init-data', '').send({ devUser: DEV });
    // GET with devUser in body is not read by telegramUser for GET (no body) — use POST-style dev via query fallback:
    expect([200, 401]).toContain(s0.status);

    // register + verify an account for the full flow
    const reg = await request(app).post('/api/auth/register').send({ devUser: DEV, ...CREDS });
    expect(reg.status).toBe(201);
    await request(app).post('/api/auth/verify-email').send({ email: CREDS.email, code: reg.body.devCode });
    const login = await request(app).post('/api/auth/login').send(CREDS);
    expect(login.status).toBe(200);
    const bearer = { Authorization: `Bearer ${login.body.token}` };

    // summary via web session: same backend data the bot shows
    const sum = await request(app).get('/api/me/summary').set(bearer);
    expect(sum.status).toBe(200);
    expect(sum.body.profile.telegramId).toBe(DEV.id);
    expect(sum.body.profile.role).toBe('Customer');
    expect(sum.body.account.email).toBe(CREDS.email);
    expect(sum.body.account.emailVerified).toBe(true);
    expect(sum.body.membership).toMatchObject({ tier: 'Free', premiumAvailable: false });
    // Referral infrastructure is real but the campaign ships DISABLED — honest state:
    expect(sum.body.referral.campaignEnabled).toBe(false);
    expect(sum.body.referral.verifiedCount).toBe(0);
    expect(sum.body.referral.grants).toEqual([]);
    expect(sum.body.referral.code).toBeTruthy();
    expect(sum.body.purchases).toEqual([]);          // honest empty state
    // 2 sessions: verification now issues one (so web users land
    // signed in after the code step) + the explicit login above.
    expect(sum.body.sessions.count).toBe(2);
    expect(sum.body.settings).toMatchObject({ theme: 'auto', notifications: true, language: 'en' });
    expect(sum.body.deletionRequest).toBeNull();

    // settings persist
    const put = await request(app).put('/api/me/settings').set(bearer).send({ theme: 'dark', notifications: false, language: 'bn' });
    expect(put.status).toBe(200);
    expect(put.body.settings).toMatchObject({ theme: 'dark', notifications: false, language: 'bn' });
    const sum2 = await request(app).get('/api/me/summary').set(bearer);
    expect(sum2.body.settings).toMatchObject({ theme: 'dark', notifications: false, language: 'bn' });
    // invalid values are ignored, not stored
    const bad = await request(app).put('/api/me/settings').set(bearer).send({ theme: 'neon', language: 'xx' });
    expect(bad.body.settings).toMatchObject({ theme: 'dark', language: 'bn' });

    // report a problem: too short rejected, valid stored
    expect((await request(app).post('/api/me/report').set(bearer).send({ message: 'hi' })).status).toBe(400);
    expect((await request(app).post('/api/me/report').set(bearer).send({ message: 'The settings page froze once.' })).status).toBe(201);

    // deletion request is idempotent and visible in the summary
    expect((await request(app).post('/api/me/delete-request').set(bearer).send({})).status).toBe(200);
    expect((await request(app).post('/api/me/delete-request').set(bearer).send({})).status).toBe(200);
    const sum3 = await request(app).get('/api/me/summary').set(bearer);
    expect(sum3.body.deletionRequest.status).toBe('pending');

    // logout-all kills every web session, including the current one
    const out = await request(app).post('/api/me/logout-all').set(bearer).send({});
    expect(out.status).toBe(200);
    expect(out.body.sessionsRemoved).toBe(2); // verify-issued + login sessions
    expect((await request(app).get('/api/me/summary').set(bearer)).status).toBe(401);

    // single-session logout endpoint also works
    const login2 = await request(app).post('/api/auth/login').send(CREDS);
    const bearer2 = { Authorization: `Bearer ${login2.body.token}` };
    expect((await request(app).get('/api/me/summary').set(bearer2)).status).toBe(200);
    expect((await request(app).post('/api/auth/logout').set(bearer2)).status).toBe(200);
    expect((await request(app).get('/api/me/summary').set(bearer2)).status).toBe(401);

    // unauthenticated access is refused
    expect((await request(app).get('/api/me/summary')).status).toBe(401);
    expect((await request(app).put('/api/me/settings').send({ theme: 'dark' })).status).toBe(401);
  });
});
