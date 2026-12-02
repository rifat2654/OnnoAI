import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.TAVILY_API_KEY = 'test-tavily-key';
process.env.SEARCH_FREE_MONTHLY_CAP = '2';

const { openDb, setConfigValue } = await import('../db.js');
const { createApp } = await import('../app.js');

describe('Stage 9D: Tavily free-tier quota guard', () => {
  let app: any;
  let token = '';
  const realFetch = globalThis.fetch;

  beforeAll(async () => {
    vi.stubGlobal('fetch', async (url: any, init: any) => {
      const u = String(url);
      if (u.includes('api.tavily.com')) {
        return new Response(JSON.stringify({
          results: [{ title: 'Dhaka news', url: 'https://example.com/dhaka', content: 'Latest from Dhaka.' }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const db = openDb(':memory:');
    setConfigValue(db, 'rate.chat_per_min_user', '1000');
    setConfigValue(db, 'rate.chat_per_min_ip', '5000');
    app = createApp(db);
    const reg = await request(app).post('/api/auth/register').send({ devUser: { id: 777002, first_name: 'Search' }, email: 'search@example.com', password: 'password123' });
    await request(app).post('/api/auth/verify-email').send({ email: 'search@example.com', code: reg.body.devCode });
    const login = await request(app).post('/api/auth/login').send({ email: 'search@example.com', password: 'password123' });
    token = login.body.token;
  });

  afterAll(() => {
    globalThis.fetch = realFetch;
    delete process.env.TAVILY_API_KEY;
    delete process.env.SEARCH_FREE_MONTHLY_CAP;
  });

  it('a real search succeeds, is counted, and marks search verified', async () => {
    const r = await request(app).post('/api/search').set('Authorization', 'Bearer ' + token).send({ query: 'Dhaka weather' });
    expect(r.status).toBe(200);
    expect(r.body.provider).toBe('tavily');
    expect(r.body.results[0].title).toBe('Dhaka news');
    const st = await request(app).get('/api/search/status').set('Authorization', 'Bearer ' + token);
    expect(st.body.configured).toBe(true);
    expect(st.body.verified).toBe(true);
    expect(st.body.quota.used).toBe(1);
    expect(st.body.quota.cap).toBe(2);
    expect(st.body.quota.remaining).toBe(1);
  });

  it('the catalog upgrades Web Research to Active only after that real success', async () => {
    const cat = await request(app).get('/api/tool-catalog');
    const wr = cat.body.tools.find((t: any) => t.id === 'web-research');
    expect(wr.status).toBe('active');
    expect(wr.engine).toBe('view');
  });

  it('when the free cap is reached, calls STOP with 429 — no paid fallback exists', async () => {
    const ok = await request(app).post('/api/search').set('Authorization', 'Bearer ' + token).send({ query: 'second query' });
    expect(ok.status).toBe(200);
    const blocked = await request(app).post('/api/search').set('Authorization', 'Bearer ' + token).send({ query: 'third query' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('SEARCH_FREE_QUOTA_EXHAUSTED');
    expect(blocked.body.error).toContain('no paid search');
  });

  it('search requires an account', async () => {
    const r = await request(app).post('/api/search').send({ query: 'x' });
    expect(r.status).toBe(401);
  });
});
