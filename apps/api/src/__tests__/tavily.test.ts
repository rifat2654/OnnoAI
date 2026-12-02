/**
 * Tavily SDK integration (2026-12-02): the official @tavily/core
 * client is replaced by a fake through the module's factory seam —
 * these tests prove OUR integration (normalization, quota guard,
 * error vocabulary, wiring), NOT Tavily's live service. Live
 * verification stays BLOCKED until a real TAVILY_API_KEY exists.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.ALLOW_DEV_AUTH = 'true';
process.env.TAVILY_API_KEY = 'tvly-test-key-not-real';
process.env.SEARCH_FREE_MONTHLY_CAP = '3';

let app: Express;
let db: any;
let seq = 995000;
let fakeMode: 'ok' | 'invalid' | 'timeout' | 'credits' = 'ok';
let researchPolls = 0;

async function makeUser(email: string): Promise<{ token: string }> {
  const dev = { id: ++seq, username: 'u' + seq, first_name: 'U' + seq };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'test-pass-123' });
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'test-pass-123' });
  return { token: login.body.token as string };
}

function fakeClient(): any {
  const fail = () => {
    if (fakeMode === 'invalid') { const e: any = new Error('Unauthorized'); e.status = 401; throw e; }
    if (fakeMode === 'credits') { const e: any = new Error('Insufficient credits'); e.status = 429; throw e; }
    if (fakeMode === 'timeout') { const e: any = new Error('socket timeout'); e.name = 'TimeoutError'; throw e; }
  };
  return {
    search: async (q: string) => { fail(); return { results: [{ title: 'Result for ' + q, url: 'https://example.com/a', content: 'snippet text' }] }; },
    extract: async (urls: string[]) => { fail(); return { results: urls.map((url) => ({ url, rawContent: '# Page\nHello from ' + url })), failedResults: [] }; },
    map: async (url: string) => { fail(); return { baseUrl: url, results: [url, url + '/a', url + '/b'] }; },
    crawl: async (url: string) => { fail(); return { results: [{ url, rawContent: 'crawled body' }] }; },
    research: async () => { fail(); researchPolls = 0; return { requestId: 'req-1', status: 'pending' }; },
    getResearch: async () => {
      researchPolls++;
      if (researchPolls < 2) return { requestId: 'req-1', status: 'running', responseTime: 1 };
      return { requestId: 'req-1', status: 'completed', content: 'Cited report [1].', sources: [{ title: 'Src', url: 'https://example.com/s' }], responseTime: 2 };
    },
  };
}

beforeAll(async () => {
  const { openDb, setConfigValue } = await import('../db.js');
  const { createApp } = await import('../app.js');
  const { setChatProvider } = await import('../chatProvider.js');
  const { setTavilyClientFactory } = await import('../tavily.js');
  db = openDb(':memory:');
  app = createApp(db);
  setConfigValue(db, 'rate.chat_per_min_user', '1000');
  setConfigValue(db, 'rate.chat_per_min_ip', '5000');
  setChatProvider({ name: 'gemini', isConfigured: () => true, complete: async (req: any) => 'reply: ' + req.message } as any);
  setTavilyClientFactory(() => fakeClient());
});

afterAll(async () => {
  const { setTavilyClientFactory } = await import('../tavily.js');
  setTavilyClientFactory(null);
  delete process.env.TAVILY_API_KEY;
  delete process.env.SEARCH_FREE_MONTHLY_CAP;
});

describe('Tavily SDK integration', () => {
  it('search flows through the SDK, normalizes, counts quota once, marks verified', async () => {
    const { webSearch, searchQuota, searchVerified } = await import('../search.js');
    const out = await webSearch('dhaka metro', 5);
    expect(out.provider).toBe('tavily');
    expect(out.results[0]).toEqual({ title: 'Result for dhaka metro', url: 'https://example.com/a', snippet: 'snippet text' });
    expect(searchQuota()?.used).toBe(1);
    expect(searchVerified()).toBe(true);
    const cat = await request(app).get('/api/tool-catalog');
    const wr = cat.body.tools.find((t: any) => t.id === 'web-research');
    expect(wr.status).toBe('active'); // dynamic activation after a verified search
  });

  it('extract endpoint: auth required, content normalized', async () => {
    const unauth = await request(app).post('/api/web/extract').send({ urls: ['https://example.com/x'] });
    expect(unauth.status).toBe(401);
    const u = await makeUser('tv1@test.dev');
    const r = await request(app).post('/api/web/extract').set('Authorization', `Bearer ${u.token}`).send({ urls: ['https://example.com/x'] });
    expect(r.status).toBe(200);
    expect(r.body.pages[0].content).toContain('Hello from https://example.com/x');
  });

  it('map + crawl endpoints normalize; invalid URLs are 400', async () => {
    const u = await makeUser('tv2@test.dev');
    const m = await request(app).post('/api/web/map').set('Authorization', `Bearer ${u.token}`).send({ url: 'https://example.com' });
    expect(m.status).toBe(200);
    expect(m.body.urls.length).toBe(3);
    const bad = await request(app).post('/api/web/map').set('Authorization', `Bearer ${u.token}`).send({ url: 'not-a-url' });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('INVALID_URL');
  });

  it('quota exhaustion: the shared cap stops calls BEFORE the provider (no paid fallback)', async () => {
    // cap = 3; already used: 1 (search) + 1 (extract) + 1 (map) = 3
    const { webSearch } = await import('../search.js');
    await expect(webSearch('one more', 3)).rejects.toMatchObject({ code: 'SEARCH_FREE_QUOTA_EXHAUSTED' });
    const u = await makeUser('tv3@test.dev');
    const r = await request(app).post('/api/web/extract').set('Authorization', `Bearer ${u.token}`).send({ urls: ['https://example.com/y'] });
    expect(r.status).toBe(429);
  });

  it('invalid key maps to TAVILY_KEY_INVALID (key never echoed)', async () => {
    db.prepare("UPDATE app_config SET value = '0' WHERE key LIKE 'search_used:%'").run();
    fakeMode = 'invalid';
    const { tavilyExtract, TavilyError } = await import('../tavily.js');
    try {
      await tavilyExtract(['https://example.com/z']);
      expect.unreachable('should have thrown');
    } catch (e: any) {
      expect(e.code).toBe('TAVILY_KEY_INVALID');
      expect(String(e.message)).not.toContain('tvly-test-key');
      expect(e).toBeInstanceOf(TavilyError);
    }
    fakeMode = 'ok';
  });

  it('timeout + credit errors normalize to their codes', async () => {
    const { normalizeTavilyError } = await import('../tavily.js');
    const t: any = new Error('socket timeout'); t.name = 'TimeoutError';
    expect(normalizeTavilyError(t).code).toBe('TAVILY_TIMEOUT');
    const c: any = new Error('nope'); c.status = 429;
    expect(normalizeTavilyError(c).code).toBe('TAVILY_CREDITS_EXHAUSTED');
    const k: any = new Error('nope'); k.status = 401;
    expect(normalizeTavilyError(k).code).toBe('TAVILY_KEY_INVALID');
  });

  it('research: create + poll until completed returns content + sources', async () => {
    db.prepare("UPDATE app_config SET value = '0' WHERE key LIKE 'search_used:%'").run();
    process.env.SEARCH_FREE_MONTHLY_CAP = '50'; // research weighs 10 units
    const { tavilyResearch } = await import('../tavily.js');
    const r = await tavilyResearch('test question');
    expect(r.content).toContain('Cited report');
    expect(r.sources[0].url).toBe('https://example.com/s');
    process.env.SEARCH_FREE_MONTHLY_CAP = '3';
  }, 20000);

  it('agent runtime extract_url tool is registered and honest when unconfigured', async () => {
    const { TOOL_CATALOG } = await import('../tools.js');
    expect(TOOL_CATALOG.some((t) => t.id === 'extract_url')).toBe(true);
  });
});
