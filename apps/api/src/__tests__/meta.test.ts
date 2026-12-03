/**
 * Agents Stage 2, Step 6 — Meta (Facebook Page + Instagram)
 * connector. The network is stubbed at the connector's fetch
 * seam with a faithful Graph API stub (including the Page-token
 * resolution step), so the whole path is exercised for real:
 * vault → payload → connector → routes + the social_lookup tool.
 * Live verification needs a real Page token + Meta app review
 * for third-party businesses and is reported separately — never
 * claimed here.
 *
 * Pins: entitlement gate on connect (no stores quota — Meta is
 * not a store), Page-token resolution, profile/posts/IG shaping,
 * conversation list shaping, the two owner-approved writes
 * (publish post, conversation reply) with empty-text refusal,
 * honest token errors, missing-Page-ID clarity, cross-user
 * isolation, and the agent tool's public-content-only boundary.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 11).toString('base64');

let app: any;
let dbRef: any;
const calls: { path: string; method: string; token: string | null; body: string | null }[] = [];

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

const META_FIELDS = { accessToken: 'USER_TOKEN', pageId: '555', igUserId: '999' };

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setMetaFetch } = await import('../meta.js');
  setMetaFetch(async (url: string, init: any = {}) => {
    const u = new URL(url);
    const token = u.searchParams.get('access_token');
    calls.push({ path: u.pathname, method: init.method ?? 'GET', token, body: init.body ? String(init.body) : null });
    if (token === 'BAD_TOKEN') return stubResponse(401, { error: { code: 190, message: 'The access token has expired.' } });
    const p = u.pathname;
    if (p === '/v21.0/me') return stubResponse(200, { id: '111', name: 'Test Owner' });
    if (p === '/v21.0/555' && u.searchParams.get('fields') === 'access_token') return stubResponse(200, { access_token: 'PAGE_TOKEN' });
    if (p === '/v21.0/555') return stubResponse(200, { name: 'Rifat Fashion', about: 'Clothing store in Dhaka', followers_count: 1200, fan_count: 1100 });
    if (p === '/v21.0/555/posts') return stubResponse(200, { data: [{ id: '555_1', message: 'New winter collection is here!', created_time: '2026-12-01T09:00:00+0000', permalink_url: 'https://facebook.com/555_1', likes: { summary: { total_count: 42 } }, comments: { summary: { total_count: 7 } }, shares: { count: 3 } }] });
    if (p === '/v21.0/555/feed') return stubResponse(200, { id: '555_2' });
    if (p === '/v21.0/555/conversations') return stubResponse(200, { data: [{ id: 'conv_1', participants: { data: [{ name: 'Rifat Fashion' }, { name: 'Nusrat J.' }] }, updated_time: '2026-12-02T10:00:00+0000', message_count: 4, unread_count: 1, snippet: 'Do you have size M?' }] });
    if (p === '/v21.0/conv_1/messages') return stubResponse(200, { messages: { data: [] } });
    if (p === '/v21.0/999') return stubResponse(200, { username: 'rifat.fashion', followers_count: 800, media_count: 25 });
    if (p === '/v21.0/999/media') return stubResponse(200, { data: [{ id: 'm1', caption: 'Winter drop ❄️', media_type: 'IMAGE', permalink: 'https://instagram.com/p/m1', timestamp: '2026-12-01T08:00:00+0000', like_count: 150, comments_count: 12 }] });
    return stubResponse(404, { error: { code: 100, message: 'Object does not exist' } });
  });
});
afterAll(() => { delete process.env.VAULT_MASTER_KEY; });

describe('Meta connection + reads', () => {
  let A: any; let credId: number;
  beforeAll(async () => {
    A = await bearerFor(960001, 'meta-a@test.dev');
    const c = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'meta', label: 'My Page', fields: META_FIELDS });
    expect(c.status).toBe(201); // trial active; stores quota (0) must NOT block a social connection
    credId = c.body.credential.id;
  });

  it('connection test resolves the Page token and reports page + IG', async () => {
    calls.length = 0;
    const r = await request(app).post(`/api/stores/meta/${credId}/test`).set(A);
    expect(r.status).toBe(200);
    expect(r.body.connection.page).toMatchObject({ name: 'Rifat Fashion', followers: 1200 });
    expect(r.body.connection.instagram).toMatchObject({ username: 'rifat.fashion' });
    // The Page profile call must carry the resolved PAGE token, not the user token.
    const pageCall = calls.find((c) => c.path === '/v21.0/555' && c.token === 'PAGE_TOKEN');
    expect(pageCall).toBeTruthy();
    expect(JSON.stringify(r.body)).not.toContain('USER_TOKEN');
  });

  it('page posts are shaped with engagement counts', async () => {
    const r = await request(app).get(`/api/stores/meta/${credId}/page/posts`).set(A);
    expect(r.status).toBe(200);
    expect(r.body.posts[0]).toMatchObject({ message: 'New winter collection is here!', likes: 42, comments: 7, shares: 3 });
  });

  it('conversations are shaped as list metadata for the owner', async () => {
    const r = await request(app).get(`/api/stores/meta/${credId}/page/conversations`).set(A);
    expect(r.status).toBe(200);
    expect(r.body.conversations[0]).toMatchObject({ id: 'conv_1', unreadCount: 1, snippet: 'Do you have size M?' });
    expect(r.body.conversations[0].participants).toContain('Nusrat J.');
  });

  it('instagram profile + media are shaped', async () => {
    const ig = await request(app).get(`/api/stores/meta/${credId}/instagram`).set(A);
    expect(ig.body.instagram).toMatchObject({ username: 'rifat.fashion', followers: 800, mediaCount: 25 });
    const media = await request(app).get(`/api/stores/meta/${credId}/instagram/media`).set(A);
    expect(media.body.media[0]).toMatchObject({ mediaType: 'IMAGE', likes: 150 });
  });

  it('the approved writes: publish a post and reply in a conversation; empty text refused', async () => {
    calls.length = 0;
    const post = await request(app).post(`/api/stores/meta/${credId}/page/posts`).set(A).send({ message: 'Eid sale starts Friday!' });
    expect(post.status).toBe(200);
    expect(post.body.post.id).toBe('555_2');
    expect(calls.find((c) => c.path === '/v21.0/555/feed')?.body).toContain('Eid+sale');
    const empty = await request(app).post(`/api/stores/meta/${credId}/page/posts`).set(A).send({ message: '   ' });
    expect(empty.status).toBe(400);
    const reply = await request(app).post(`/api/stores/meta/${credId}/page/conversations/conv_1/reply`).set(A).send({ message: 'Yes, size M is available!' });
    expect(reply.status).toBe(200);
    expect(calls.find((c) => c.path === '/v21.0/conv_1/messages')).toBeTruthy();
  });

  it("another user cannot reach someone else's connection (404)", async () => {
    const B = await bearerFor(960011, 'meta-b@test.dev');
    expect((await request(app).get(`/api/stores/meta/${credId}/page`).set(B)).status).toBe(404);
  });
});

describe('Meta failure honesty', () => {
  it('an expired token reports AUTH_FAILED, never fake data', async () => {
    const A = await bearerFor(960021, 'meta-c@test.dev');
    const c = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'meta', label: 'Bad', fields: { accessToken: 'BAD_TOKEN', pageId: '555' } });
    const r = await request(app).post(`/api/stores/meta/${c.body.credential.id}/test`).set(A);
    expect(r.status).toBe(502);
    expect(r.body.code).toBe('AUTH_FAILED');
  });

  it('a connection without a Page ID says exactly that (400 NOT_CONFIGURED)', async () => {
    const A = await bearerFor(960031, 'meta-d@test.dev');
    const c = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'meta', label: 'IG only', fields: { accessToken: 'USER_TOKEN', igUserId: '999' } });
    const r = await request(app).get(`/api/stores/meta/${c.body.credential.id}/page`).set(A);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('NOT_CONFIGURED');
    const ig = await request(app).get(`/api/stores/meta/${c.body.credential.id}/instagram`).set(A);
    expect(ig.status).toBe(200); // the IG side still works
  });

  it('an expired trial blocks connecting Meta (AGENT_TRIAL_EXPIRED)', async () => {
    const { getUser } = await import('../db.js');
    const A = await bearerFor(960041, 'meta-e@test.dev');
    await request(app).post('/api/me/agents').set(A).send({ name: 'X', systemPrompt: 'You are X.' }); // starts the trial
    const u = getUser(dbRef, 960041)!;
    dbRef.prepare("UPDATE agent_trials SET expires_at = '2020-01-01 00:00:00' WHERE user_id = ?").run(u.id);
    const r = await request(app).post('/api/vault/credentials').set(A).send({ provider: 'meta', label: 'Late', fields: META_FIELDS });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('AGENT_TRIAL_EXPIRED');
  });
});

describe('social_lookup agent tool', () => {
  it("reads the agent OWNER's public content for any chatter; honest when unconnected", async () => {
    const { runTool } = await import('../tools.js');
    const { getUser } = await import('../db.js');
    const owner = getUser(dbRef, 960001)!;
    const chatter = getUser(dbRef, 960011)!;
    const posts = await runTool(dbRef, 'social_lookup', { type: 'posts' }, { userId: chatter.id, storeOwnerId: owner.id });
    expect(posts.ok).toBe(true);
    expect(posts.text).toContain('New winter collection');
    const none = await runTool(dbRef, 'social_lookup', { type: 'posts' }, { userId: chatter.id, storeOwnerId: chatter.id });
    expect(none.ok).toBe(false);
    expect(none.text).toContain('No Facebook/Instagram account is connected');
  });
});
