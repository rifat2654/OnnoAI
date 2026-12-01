import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let token = '';
const auth = () => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  const db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
  // A pure WEB user: register (webSignup) -> verify -> login. No Telegram anywhere.
  const reg = await request(app).post('/api/auth/register')
    .send({ webSignup: true, name: 'Web User', email: 'p6-web@test.dev', password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email: 'p6-web@test.dev', code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email: 'p6-web@test.dev', password: 'password-123' });
  expect(login.status).toBe(200);
  token = login.body.token;
});

describe('P6 — the website is fully usable with a session (no Telegram)', () => {
  it('dashboard: account summary + usage load', async () => {
    const s = await request(app).get('/api/me/summary').set(auth());
    expect(s.status).toBe(200);
    expect(s.body.account.email).toBe('p6-web@test.dev');
    const u = await request(app).get('/api/me/usage').set(auth());
    expect(u.status).toBe(200);
    expect(u.body.credits).toBeDefined();
  });

  it('profile/settings round-trip works', async () => {
    const put = await request(app).put('/api/me/settings').set(auth()).send({ language: 'bn', responseLanguage: 'bn' });
    expect(put.status).toBe(200);
    const got = await request(app).get('/api/me/summary').set(auth());
    expect(got.body.settings.language).toBe('bn');
  });

  it('chat: conversation CRUD + history endpoints respond', async () => {
    const c = await request(app).post('/api/chat/conversations').set(auth()).send({});
    expect(c.status).toBe(201);
    const list = await request(app).get('/api/chat/conversations').set(auth());
    expect(list.status).toBe(200);
    expect(list.body.conversations.length).toBeGreaterThanOrEqual(1);
    const msgs = await request(app).get(`/api/chat/conversations/${c.body.conversation.id}/messages`).set(auth());
    expect(msgs.status).toBe(200);
  });

  it('agents: catalog, templates and tools are readable', async () => {
    expect((await request(app).get('/api/agents').set(auth())).status).toBe(200);
    const tpl = await request(app).get('/api/agent-templates').set(auth());
    expect(tpl.status).toBe(200);
    expect(tpl.body.templates).toHaveLength(12);
    expect((await request(app).get('/api/tools').set(auth())).status).toBe(200);
  });

  it('modules: flow, studio, code, kb, memories, academy, listings all respond', async () => {
    for (const path of ['/api/workflows', '/api/notifications', '/api/reminders', '/api/studio/projects',
      '/api/code/projects', '/api/kb/documents', '/api/memories', '/api/courses', '/api/listings', '/api/files',
      '/api/plans', '/api/me/entitlements']) {
      const r = await request(app).get(path).set(auth());
      expect(r.status, path).toBe(200);
    }
  });

  it('memory: a web user can save and read a memory', async () => {
    const add = await request(app).post('/api/memories').set(auth()).send({ content: 'Prefers concise answers' });
    expect(add.status).toBe(201);
    const list = await request(app).get('/api/memories').set(auth());
    expect(list.body.memories).toHaveLength(1);
  });

  it('genuine-status surfaces stay honest for web users too', async () => {
    const run = await request(app).post('/api/code/projects').set(auth()).send({ name: 'P6 Probe' });
    expect(run.status).toBe(201);
    const exec = await request(app).post(`/api/code/projects/${run.body.project.id}/run`).set(auth()).send({});
    expect(exec.status).toBe(501);
    expect(exec.body.code).toBe('EXECUTION_NOT_AVAILABLE');
    const search = await request(app).get('/api/search/status').set(auth());
    expect(search.status).toBe(200);
    expect(search.body.configured).toBe(false);
  });

  it('telegram linking state is visible (not yet linked)', async () => {
    const st = await request(app).post('/api/auth/link-status').set(auth()).send({});
    expect(st.status).toBe(200);
    expect(st.body.linked).toBe(false);
  });

  it('logout ends the session', async () => {
    const out = await request(app).post('/api/auth/logout').set(auth()).send({});
    expect(out.status).toBe(200);
    expect((await request(app).get('/api/me/summary').set(auth())).status).toBe(401);
  });
});

describe('Professional polish — styled 404s', () => {
  it('an unknown page path returns the styled 404 page, API unknowns stay JSON', async () => {
    const page = await request(app).get('/this-page-does-not-exist');
    expect(page.status).toBe(404);
    expect(page.text).toContain('Page not found');
    expect(page.text).toContain('Onno AI');
    const api = await request(app).get('/api/this-route-does-not-exist');
    expect(api.status).toBe(404);
    expect(api.text).not.toContain('Page not found');
    expect(api.body.error).toBe('Not found.');
  });
});
