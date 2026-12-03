/**
 * Agents Stage 2, Step 8 — TikTok connector (approval-gated).
 *
 * The network is stubbed at the connector's fetch seam with a
 * faithful Display API stub (including TikTok's body-level
 * error channel), so the full path is exercised for real:
 * vault → payload → connector → routes + the agent tool.
 * Posting and TikTok Shop are NOT built: they need TikTok's
 * app audit / partner approval (external, not sought) — the
 * connector is read-only by design and says so.
 *
 * Pins: entitlement gate on connect (no stores quota — TikTok
 * is not a store), Bearer token on the wire, profile/video
 * shaping, body-error honesty (invalid token → AUTH_FAILED),
 * cross-user isolation, and the tool's honest unconnected state.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 17).toString('base64');

let app: any;
let dbRef: any;
const calls: { url: string; method: string; auth: string | null }[] = [];

function stubResponse(status: number, data: any) {
  return { status, ok: status >= 200 && status < 300, json: async () => data, headers: { get: () => null } };
}

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login.status).toBe(200);
  return { Authorization: `Bearer ${login.body.token}` };
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setTikTokFetch } = await import('../tiktok.js');
  setTikTokFetch(async (url: string, init: any = {}) => {
    calls.push({ url, method: init.method ?? 'GET', auth: init.headers?.Authorization ?? null });
    if (init.headers?.Authorization === 'Bearer BAD_TT') {
      return stubResponse(401, { error: { code: 'access_token_invalid', message: 'The access token is invalid.', log_id: 'x' } });
    }
    if (url.includes('/user/info/')) {
      return stubResponse(200, { data: { user: { open_id: 'tt-open-1', display_name: 'Rifat Style', bio_description: 'Fashion from Dhaka', avatar_url: 'https://tiktokcdn.com/a.jpg', profile_deep_link: 'https://www.tiktok.com/@rifatstyle', is_verified: false, follower_count: 5200, following_count: 130, likes_count: 41000, video_count: 33 } }, error: { code: 'ok', message: '', log_id: 'y' } });
    }
    if (url.includes('/video/list/')) {
      return stubResponse(200, { data: { videos: [{ id: '7300000000000000001', title: 'Winter haul 2026', video_description: 'New arrivals', duration: 32, cover_image_url: 'https://tiktokcdn.com/c.jpg', share_url: 'https://www.tiktok.com/@rifatstyle/video/7300000000000000001', view_count: 12500, like_count: 940, comment_count: 46, share_count: 31, create_time: 1764000000 }], cursor: 1, has_more: false }, error: { code: 'ok', message: '', log_id: 'z' } });
    }
    return stubResponse(404, { error: { code: 'not_found', message: 'not found' } });
  });
});
afterAll(() => { delete process.env.VAULT_MASTER_KEY; });

describe('TikTok connection + reads', () => {
  let A: any; let credId: number;
  beforeAll(async () => {
    A = await bearerFor(980001, 'tt-a@test.dev');
    const c = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'tiktok', label: 'My TikTok', fields: { accessToken: 'act_tt_good', openId: 'tt-open-1' } });
    expect(c.status).toBe(201); // entitlement gate only — no stores quota for a social account
    credId = c.body.credential.id;
  });

  it('connection test sends the Bearer token and shapes the profile', async () => {
    calls.length = 0;
    const r = await request(app).post(`/api/stores/tiktok/${credId}/test`).set(A);
    expect(r.status).toBe(200);
    expect(r.body.profile).toMatchObject({ displayName: 'Rifat Style', followers: 5200, likes: 41000, videoCount: 33 });
    expect(calls[0].auth).toBe('Bearer act_tt_good');
    expect(JSON.stringify(r.body)).not.toContain('act_tt_good');
  });

  it('videos are shaped with engagement counts', async () => {
    const r = await request(app).get(`/api/stores/tiktok/${credId}/videos`).set(A);
    expect(r.status).toBe(200);
    expect(r.body.videos[0]).toMatchObject({ title: 'Winter haul 2026', views: 12500, likes: 940 });
    expect(r.body.hasMore).toBe(false);
  });

  it('an invalid token is honest (502 AUTH_FAILED), never fake data', async () => {
    const B = await bearerFor(980011, 'tt-b@test.dev');
    const bad = await request(app).post('/api/vault/credentials').set(B).send({ provider: 'tiktok', label: 'Bad', fields: { accessToken: 'BAD_TT' } });
    const r = await request(app).post(`/api/stores/tiktok/${bad.body.credential.id}/test`).set(B);
    expect(r.status).toBe(502);
    expect(r.body.code).toBe('AUTH_FAILED');
  });

  it("another user cannot reach someone else's connection (404)", async () => {
    const B = await bearerFor(980021, 'tt-c@test.dev');
    expect((await request(app).get(`/api/stores/tiktok/${credId}/profile`).set(B)).status).toBe(404);
  });
});

describe('social_lookup_tiktok agent tool', () => {
  it("reads the agent owner's TikTok for any chatter; honest when unconnected", async () => {
    const { runTool } = await import('../tools.js');
    const { getUser } = await import('../db.js');
    const owner = getUser(dbRef, 980001)!;
    const chatter = getUser(dbRef, 980021)!;
    const r = await runTool(dbRef, 'social_lookup_tiktok', {}, { userId: chatter.id, storeOwnerId: owner.id });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('Rifat Style');
    expect(r.text).toContain('Winter haul 2026');
    const none = await runTool(dbRef, 'social_lookup_tiktok', {}, { userId: chatter.id, storeOwnerId: chatter.id });
    expect(none.ok).toBe(false);
    expect(none.text).toContain('No TikTok account is connected');
  });
});
