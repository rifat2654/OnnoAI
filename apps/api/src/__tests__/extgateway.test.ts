import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

const { openDb, setConfigValue } = await import('../db.js');
const { createApp } = await import('../app.js');
const { setSubscription, getWallet } = await import('../billing.js');
const { reserveExtLaunch, extQuotaStatus, extDayKey } = await import('../extGateway.js');

const ADMIN = process.env.ADMIN_SECRET;
let app: any;
let db: any;
let seq = 0;

async function makeUser(): Promise<{ token: string; id: number }> {
  seq += 1;
  const email = `ext${seq}@example.com`;
  const reg = await request(app).post('/api/auth/register').send({ devUser: { id: 880000 + seq, first_name: 'Ext' }, email, password: 'password123' });
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password123' });
  const row = db.prepare('SELECT user_id FROM accounts WHERE email = ?').get(email.toLowerCase()) as { user_id: number };
  return { token: login.body.token, id: row.user_id };
}

function launch(token: string, toolId: string, key: string) {
  return request(app).post('/api/tools/external/launch').set('Authorization', 'Bearer ' + token).send({ toolId, idempotencyKey: key });
}

beforeAll(async () => {
  db = openDb(':memory:');
  setConfigValue(db, 'rate.chat_per_min_user', '10000');
  setConfigValue(db, 'rate.chat_per_min_ip', '50000');
  app = createApp(db);
});

describe('External AI Tool Gateway', () => {
  it('status lists the verified providers; launch requires auth', async () => {
    const anon = await request(app).get('/api/tools/external');
    expect(anon.status).toBe(401);
    const u = await makeUser();
    const r = await request(app).get('/api/tools/external').set('Authorization', 'Bearer ' + u.token);
    expect(r.status).toBe(200);
    const hosts = Object.fromEntries(r.body.tools.map((t: any) => [t.toolId, t.host]));
    // 2026-12-02 (owner: "make every feature functional"): the image
    // trio joined the gateway on the same verified Google Flow host.
    expect(hosts).toEqual({ text2video: 'labs.google', 'video-ai-pro': 'labs.google', 'vocal-remove': 'vocalremover.org', 'music-gen': 'suno.com', text2img: 'labs.google', img2img: 'labs.google', 'img-edit': 'labs.google' });
    expect(r.body.quota).toMatchObject({ planId: 'free', limit: 3, used: 0, remaining: 3 });
  });

  it('Free plan: 3 launches pass, the 4th is blocked and does not count', async () => {
    const u = await makeUser();
    for (let i = 0; i < 3; i++) {
      const r = await launch(u.token, 'text2video', 'free-' + i);
      expect(r.status).toBe(200);
      expect(r.body.url).toBe('https://labs.google/flow');
      expect(r.body.quota.remaining).toBe(2 - i);
    }
    const blocked = await launch(u.token, 'text2video', 'free-4th');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe('EXTERNAL_QUOTA_EXHAUSTED');
    const st = await request(app).get('/api/tools/external').set('Authorization', 'Bearer ' + u.token);
    expect(st.body.quota.used).toBe(3); // the blocked attempt did not count
  });

  it('ONE shared counter across all four tools', async () => {
    const u = await makeUser();
    expect((await launch(u.token, 'text2video', 's1')).status).toBe(200);
    expect((await launch(u.token, 'vocal-remove', 's2')).status).toBe(200);
    expect((await launch(u.token, 'music-gen', 's3')).status).toBe(200);
    expect((await launch(u.token, 'video-ai-pro', 's4')).status).toBe(429);
  });

  it('duplicate clicks with the same idempotency key never double-count', async () => {
    const u = await makeUser();
    const a = await launch(u.token, 'music-gen', 'dup-key');
    const b = await launch(u.token, 'music-gen', 'dup-key');
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(b.body.duplicate).toBe(true);
    expect(b.body.quota.used).toBe(1);
  });

  it('invalid requests do not count (unknown tool, missing key)', async () => {
    const u = await makeUser();
    expect((await launch(u.token, 'nope', 'k1')).status).toBe(400);
    const noKey = await request(app).post('/api/tools/external/launch').set('Authorization', 'Bearer ' + u.token).send({ toolId: 'music-gen' });
    expect(noKey.status).toBe(400);
    const st = await request(app).get('/api/tools/external').set('Authorization', 'Bearer ' + u.token);
    expect(st.body.quota.used).toBe(0);
  });

  it('concurrency cannot exceed the limit', async () => {
    const u = await makeUser();
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => launch(u.token, 'text2video', 'conc-' + i)));
    const okCount = results.filter((r) => r.status === 200).length;
    expect(okCount).toBe(3);
    expect(extQuotaStatus(db, u.id).used).toBe(3);
  });

  it('daily reset: yesterday\u2019s launches do not consume today\u2019s quota', async () => {
    const u = await makeUser();
    const yesterday = extDayKey(new Date(Date.now() - 86_400_000));
    for (let i = 0; i < 3; i++) {
      db.prepare('INSERT INTO ext_launches (user_id, tool_id, idem_key, day_key) VALUES (?, ?, ?, ?)').run(u.id, 'music-gen', 'old-' + u.id + '-' + i, yesterday);
    }
    const q = extQuotaStatus(db, u.id);
    expect(q.used).toBe(0);
    expect(q.remaining).toBe(3);
    expect(q.resetsAt.endsWith('T00:00:00.000Z')).toBe(true);
  });

  it('plan changes apply the new limit immediately WITHOUT resetting usage', async () => {
    const u = await makeUser();
    expect((await launch(u.token, 'music-gen', 'p1')).status).toBe(200);
    expect((await launch(u.token, 'music-gen', 'p2')).status).toBe(200);
    setSubscription(db, u.id, 'pro', 'monthly', 30);
    let q = extQuotaStatus(db, u.id);
    expect(q).toMatchObject({ planId: 'pro', limit: 10, used: 2, remaining: 8 });
    setSubscription(db, u.id, 'business', 'monthly', 30);
    q = extQuotaStatus(db, u.id);
    expect(q).toMatchObject({ planId: 'business', limit: 20, used: 2, remaining: 18 });
  });

  it('Pro = 10 and Business = 20 launches exactly', async () => {
    const pro = await makeUser();
    setSubscription(db, pro.id, 'pro', 'monthly', 30);
    for (let i = 0; i < 10; i++) expect((await launch(pro.token, 'text2video', 'pro-' + i)).status).toBe(200);
    expect((await launch(pro.token, 'text2video', 'pro-11')).status).toBe(429);
    const biz = await makeUser();
    setSubscription(db, biz.id, 'business', 'monthly', 30);
    for (let i = 0; i < 20; i++) expect((await launch(biz.token, 'music-gen', 'biz-' + i)).status).toBe(200);
    expect((await launch(biz.token, 'music-gen', 'biz-21')).status).toBe(429);
  });

  it('bot path and API path share the same counter (cross-platform consistency)', async () => {
    const u = await makeUser();
    // The bot reserves through the same module function the API uses.
    const r1 = reserveExtLaunch(db, u.id, 'vocal-remove', `bot:${u.id}:42:vocal-remove`);
    expect(r1.ok).toBe(true);
    const viaApi = await launch(u.token, 'text2video', 'x-platform');
    expect(viaApi.status).toBe(200);
    expect(viaApi.body.quota.used).toBe(2);
    const st = await request(app).get('/api/tools/external').set('Authorization', 'Bearer ' + u.token);
    expect(st.body.quota.used).toBe(2);
  });

  it('provider URL safety: non-allowlisted destinations are refused; a disabled provider blocks launches without counting', async () => {
    const bad = await request(app).put('/api/owner/ext-providers/music-gen').set('x-admin-secret', ADMIN).send({ url: 'https://evil.example.com/phish' });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('EXT_URL_NOT_ALLOWED');
    const off = await request(app).put('/api/owner/ext-providers/music-gen').set('x-admin-secret', ADMIN).send({ enabled: false });
    expect(off.status).toBe(200);
    const u = await makeUser();
    const r = await launch(u.token, 'music-gen', 'disabled-1');
    expect(r.status).toBe(503);
    expect(extQuotaStatus(db, u.id).used).toBe(0); // unavailable launches never count
    const cat = await request(app).get('/api/tool-catalog');
    expect(cat.body.tools.find((t: any) => t.id === 'music-gen').status).toBe('pending'); // catalog reflects the disabled provider
    await request(app).put('/api/owner/ext-providers/music-gen').set('x-admin-secret', ADMIN).send({ enabled: true });
    const cat2 = await request(app).get('/api/tool-catalog');
    expect(cat2.body.tools.find((t: any) => t.id === 'music-gen').status).toBe('active');
  });

  it('existing accounts, subscriptions and wallets are untouched by launches', async () => {
    const u = await makeUser();
    setSubscription(db, u.id, 'pro', 'monthly', 30);
    const before = getWallet(db, u.id).balancePaisa;
    await launch(u.token, 'text2video', 'keep-1');
    await launch(u.token, 'music-gen', 'keep-2');
    expect(getWallet(db, u.id).balancePaisa).toBe(before);
    expect(extQuotaStatus(db, u.id).planId).toBe('pro');
    const me = await request(app).get('/api/me/summary').set('Authorization', 'Bearer ' + u.token);
    expect(me.status).toBe(200);
  });

  it('the four gateway tools are Active in the catalog with the external engine', async () => {
    const cat = await request(app).get('/api/tool-catalog');
    for (const id of ['text2video', 'video-ai-pro', 'vocal-remove', 'music-gen']) {
      const tool = cat.body.tools.find((t: any) => t.id === id);
      expect(tool.status).toBe('active');
      expect(tool.engine).toBe('external');
      expect(tool.desc.en).toContain('not inside Onno AI');
    }
  });
});
