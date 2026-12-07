/**
 * Daily News v2 (2026-12-07) — capability tests:
 *  - search layer: publishedDate mapping + news opts pass-through,
 *    with the Tavily client replaced through the module's factory
 *    seam (same precedent as tavily.test.ts). These tests prove OUR
 *    plumbing, not Tavily's live service.
 *  - web_search tool: newsFresh/domains/dedupe args, output format
 *    with and without dates, domain validation.
 *  - sent-story dedupe: recording, filtering, changed-headline
 *    updates, 7-day expiry, per-workflow and per-user isolation,
 *    OFF by default, and an end-to-end Flow run proving the engine
 *    passes the workflow identity through.
 *  - upgrade: a database created WITHOUT flow_news_sent (the
 *    pre-change schema) boots with the new code and the first
 *    dedupe use succeeds (AGENTS.md migration lesson).
 *  - Mini App form wiring + i18n parity for the new editor fields.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import vm from 'node:vm';

process.env.TAVILY_API_KEY = 'tvly-test-key-not-real';

interface FakeResult { title: string; url: string; content: string; publishedDate?: string }
let db: any;
let searchCalls: Array<{ query: string; options: any }> = [];
let fakeResults: FakeResult[] = [];
let tavilyMod: any;
let searchMod: any;
let toolsMod: any;
let flowMod: any;
let dbMod: any;

function fakeClient(): any {
  return {
    search: async (query: string, options: any) => {
      searchCalls.push({ query, options });
      return { results: fakeResults };
    },
  };
}

function story(title: string, url: string, publishedDate?: string): FakeResult {
  return { title, url, content: 'snippet for ' + title, ...(publishedDate ? { publishedDate } : {}) };
}

function makeUser(telegramId: number): number {
  db.prepare('INSERT INTO users (telegram_id, first_name) VALUES (?, ?)').run(telegramId, 'News Tester');
  return (db.prepare('SELECT id FROM users WHERE telegram_id = ?').get(telegramId) as { id: number }).id;
}

beforeAll(async () => {
  dbMod = await import('../db.js');
  tavilyMod = await import('../tavily.js');
  searchMod = await import('../search.js');
  toolsMod = await import('../tools.js');
  flowMod = await import('../flow.js');
  db = dbMod.openDb(':memory:');
  searchMod.initSearchQuota(db);
  tavilyMod.setTavilyClientFactory(() => fakeClient());
});

afterAll(() => {
  tavilyMod.setTavilyClientFactory(null);
  delete process.env.TAVILY_API_KEY;
});

describe('search layer: publishedDate + news opts (additive)', () => {
  it('maps publishedDate (date part only) and forwards topic/timeRange/includeDomains', async () => {
    searchCalls = [];
    fakeResults = [story('Big story', 'https://prothomalo.com/a', '2026-12-07T05:30:00.000Z')];
    const out = await tavilyMod.tavilySearchRaw('bangladesh news', 5, { topic: 'news', timeRange: 'day', includeDomains: ['prothomalo.com'] });
    expect(out[0].publishedDate).toBe('2026-12-07');
    const opts = searchCalls[0].options;
    expect(opts.topic).toBe('news');
    expect(opts.timeRange).toBe('day');
    expect(opts.includeDomains).toEqual(['prothomalo.com']);
  });

  it('a no-opts call sends the exact pre-change request and returns the exact pre-change shape', async () => {
    searchCalls = [];
    fakeResults = [story('Plain story', 'https://example.com/x')];
    const out = await tavilyMod.tavilySearchRaw('plain query', 5);
    expect(searchCalls[0].options).toEqual({ maxResults: 5, searchDepth: 'basic', includeAnswer: false });
    expect(out[0]).toEqual({ title: 'Plain story', url: 'https://example.com/x', snippet: 'snippet for Plain story' });
    expect('publishedDate' in out[0]).toBe(false);
  });

  it('webSearch threads opts through to the provider', async () => {
    searchCalls = [];
    fakeResults = [story('World story', 'https://reuters.com/w', '2026-12-06')];
    const out = await searchMod.webSearch('world news', 5, { topic: 'news', timeRange: 'week', includeDomains: ['reuters.com'] });
    expect(out.provider).toBe('tavily');
    expect(out.results[0].publishedDate).toBe('2026-12-06');
    expect(searchCalls[0].options.timeRange).toBe('week');
    expect(searchCalls[0].options.includeDomains).toEqual(['reuters.com']);
  });
});

describe('web_search tool: format + args', () => {
  it('shows (YYYY-MM-DD) after the title only for results that have a date', async () => {
    fakeResults = [
      story('Dated story', 'https://bbc.com/news/1', '2026-12-07'),
      story('Undated story', 'https://bbc.com/news/2'),
    ];
    const r = await toolsMod.runTool(db, 'web_search', { query: 'news' }, { userId: 101 });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('[1] Dated story (2026-12-07)\nhttps://bbc.com/news/1');
    expect(r.text).toContain('[2] Undated story\nhttps://bbc.com/news/2');
  });

  it('newsFresh maps to topic=news + timeRange=day; domains are sanitized before use', async () => {
    searchCalls = [];
    fakeResults = [story('Fresh', 'https://prothomalo.com/a', '2026-12-07')];
    const r = await toolsMod.runTool(db, 'web_search', {
      query: 'top news',
      newsFresh: true,
      domains: ['https://www.ProthomAlo.com/news/', 'bad domain!', 'example.com', 'ftp://x.org/path?q=1', 42, 'example.com'],
    }, { userId: 101 });
    expect(r.ok).toBe(true);
    const opts = searchCalls[0].options;
    expect(opts.topic).toBe('news');
    expect(opts.timeRange).toBe('day');
    expect(opts.includeDomains).toEqual(['www.prothomalo.com', 'example.com', 'x.org']);
  });

  it('without the new args the provider receives no news options at all', async () => {
    searchCalls = [];
    fakeResults = [story('Ordinary', 'https://example.com/o')];
    await toolsMod.runTool(db, 'web_search', { query: 'ordinary' }, { userId: 101 });
    const opts = searchCalls[0].options;
    expect('topic' in opts).toBe(false);
    expect('timeRange' in opts).toBe(false);
    expect('includeDomains' in opts).toBe(false);
  });
});

describe('sanitizeSearchDomains', () => {
  it('rejects non-arrays and junk, strips protocol/path/port, dedupes, caps at 20', () => {
    const s = toolsMod.sanitizeSearchDomains;
    expect(s(undefined)).toEqual([]);
    expect(s('prothomalo.com')).toEqual([]);
    expect(s(['localhost', 'a.b', 'UPPER.COM', 'upper.com', 'sub.example.co.uk:8080/x'])).toEqual(['a.b', 'upper.com', 'sub.example.co.uk']);
    const many = Array.from({ length: 30 }, (_, i) => `site${i}.com`);
    expect(s(many)).toHaveLength(20);
  });
});

describe('sent-story dedupe (workflow context only)', () => {
  const S1 = story('Metro rail opens new station', 'https://prothomalo.com/metro/1?utm_source=feed', '2026-12-07');
  const S2 = story('Rain forecast for Dhaka', 'https://thedailystar.net/rain/2', '2026-12-07');

  it('listing/index pages are never filtered or recorded (their content churns under one URL)', async () => {
    const listing = story('আজকের সর্বশেষ খবর | Latest News', 'https://www.jugantor.com/latest', '2026-12-07');
    const home = story('Prothom Alo', 'https://www.prothomalo.com/', '2026-12-07');
    fakeResults = [listing, home];
    const ctx = { userId: 101, workflowId: 509 };
    const r1 = await toolsMod.runTool(db, 'web_search', { query: 'news', dedupe: true }, ctx);
    expect(r1.text).toContain('Latest News');
    const rows = db.prepare('SELECT url_fingerprint FROM flow_news_sent WHERE workflow_id = 509').all() as Array<{ url_fingerprint: string }>;
    expect(rows).toEqual([]); // nothing recorded for listing pages
    const r2 = await toolsMod.runTool(db, 'web_search', { query: 'news', dedupe: true }, ctx);
    expect(r2.text).toContain('Latest News'); // and never filtered on a later run
    expect(r2.text).not.toContain('already sent by this workflow');
  });

  it('first run records; second run filters the same stories (URL variants included)', async () => {
    fakeResults = [S1, S2];
    const ctx = { userId: 101, workflowId: 501 };
    const r1 = await toolsMod.runTool(db, 'web_search', { query: 'news', dedupe: true }, ctx);
    expect(r1.text).toContain('Metro rail opens new station');
    expect(r1.text).toContain('Rain forecast for Dhaka');
    const rows = db.prepare('SELECT url_fingerprint FROM flow_news_sent WHERE workflow_id = 501').all() as Array<{ url_fingerprint: string }>;
    expect(rows.map((r) => r.url_fingerprint).sort()).toEqual(['prothomalo.com/metro/1', 'thedailystar.net/rain/2']);

    // Same stories, but S1's URL now carries different tracking params.
    fakeResults = [story(S1.title, 'https://prothomalo.com/metro/1?fbclid=zzz', '2026-12-07'), S2];
    const r2 = await toolsMod.runTool(db, 'web_search', { query: 'news', dedupe: true }, ctx);
    expect(r2.text).toContain('already sent by this workflow');
    expect(r2.text).not.toContain('Metro rail');
  });

  it('a changed headline on a sent URL is a developing story: it passes and refreshes the record', async () => {
    fakeResults = [story('Metro rail opens new station — two more planned', 'https://prothomalo.com/metro/1', '2026-12-07'), S2];
    const r = await toolsMod.runTool(db, 'web_search', { query: 'news', dedupe: true }, { userId: 101, workflowId: 501 });
    expect(r.text).toContain('Metro rail opens new station — two more planned');
    expect(r.text).not.toContain('Rain forecast for Dhaka');
    const row = db.prepare('SELECT title FROM flow_news_sent WHERE workflow_id = 501 AND url_fingerprint = ?').get('prothomalo.com/metro/1') as { title: string };
    expect(row.title).toContain('two more planned');
  });

  it('records older than 7 days no longer filter', async () => {
    db.prepare("INSERT INTO flow_news_sent (workflow_id, user_id, url_fingerprint, url, title, sent_at) VALUES (501, 101, 'oldsite.com/story', 'https://oldsite.com/story', 'Old story', datetime('now', '-8 days'))").run();
    fakeResults = [story('Old story', 'https://oldsite.com/story', '2026-12-07')];
    const r = await toolsMod.runTool(db, 'web_search', { query: 'news', dedupe: true }, { userId: 101, workflowId: 501 });
    expect(r.text).toContain('Old story');
    expect(r.text).not.toContain('already sent');
  });

  it('isolation: another workflow and another user are not filtered by this memory', async () => {
    fakeResults = [S2];
    const otherWorkflow = await toolsMod.runTool(db, 'web_search', { query: 'news', dedupe: true }, { userId: 101, workflowId: 502 });
    expect(otherWorkflow.text).toContain('Rain forecast for Dhaka');
    const otherUser = await toolsMod.runTool(db, 'web_search', { query: 'news', dedupe: true }, { userId: 202, workflowId: 501 });
    expect(otherUser.text).toContain('Rain forecast for Dhaka');
  });

  it('dedupe is OFF by default: no filtering and no recording without the arg or without a workflow', async () => {
    const before = (db.prepare('SELECT COUNT(*) AS n FROM flow_news_sent').get() as { n: number }).n;
    fakeResults = [S1];
    const noArg = await toolsMod.runTool(db, 'web_search', { query: 'news' }, { userId: 101, workflowId: 509 });
    expect(noArg.text).toContain('Metro rail opens new station');
    const noWorkflow = await toolsMod.runTool(db, 'web_search', { query: 'news', dedupe: true }, { userId: 101 });
    expect(noWorkflow.text).toContain('Metro rail opens new station');
    const after = (db.prepare('SELECT COUNT(*) AS n FROM flow_news_sent').get() as { n: number }).n;
    expect(after).toBe(before);
  });

  it('end-to-end: a real Flow run passes its workflow identity to the tool', async () => {
    const userId = makeUser(777001);
    fakeResults = [story('E2E headline', 'https://example.com/e2e', '2026-12-07')];
    const w = flowMod.createWorkflow(db, userId, {
      name: 'News v2 e2e',
      triggerType: 'manual',
      steps: [{ type: 'tool', tool: 'web_search', args: { query: 'news', newsFresh: true, dedupe: true } }],
    });
    const run1 = await flowMod.executeWorkflowRun(db, flowMod.createRun(db, w, 'manual', '').id);
    expect(run1.status).toBe('done');
    const step1 = (db.prepare('SELECT output FROM workflow_run_steps WHERE run_id = ?').get(run1.id) as { output: string }).output;
    expect(step1).toContain('E2E headline (2026-12-07)');
    const run2 = await flowMod.executeWorkflowRun(db, flowMod.createRun(db, w, 'manual', '').id);
    expect(run2.status).toBe('done');
    const step2 = (db.prepare('SELECT output FROM workflow_run_steps WHERE run_id = ?').get(run2.id) as { output: string }).output;
    expect(step2).toContain('already sent by this workflow');
  });
});

describe('upgrade: pre-change database (no flow_news_sent) boots and works', () => {
  it('openDb recreates the table, keeps existing data, first dedupe use succeeds', async () => {
    const path = join(tmpdir(), `onno-news-v2-upgrade-${Date.now()}.db`);
    try {
      // Build a database with the CURRENT code, seed representative
      // pre-existing data, then remove the new table to reproduce
      // the exact pre-change on-disk schema.
      const before = dbMod.openDb(path);
      before.prepare('INSERT INTO users (telegram_id, first_name) VALUES (?, ?)').run(888001, 'Upgrade User');
      const uid = (before.prepare('SELECT id FROM users WHERE telegram_id = 888001').get() as { id: number }).id;
      before.prepare('INSERT INTO workflows (user_id, name) VALUES (?, ?)').run(uid, 'Pre-change workflow');
      before.exec('DROP TABLE flow_news_sent');
      before.close();

      // Boot with the new code: migrate() must recreate the table
      // without touching the existing rows.
      const after = dbMod.openDb(path);
      const tables = after.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'flow_news_sent'").all();
      expect(tables).toHaveLength(1);
      const wf = after.prepare('SELECT name FROM workflows WHERE user_id = ?').get(uid) as { name: string };
      expect(wf.name).toBe('Pre-change workflow');

      fakeResults = [story('Upgrade headline', 'https://example.com/news/upgrade-story', '2026-12-07')];
      const r = await toolsMod.runTool(after, 'web_search', { query: 'news', dedupe: true }, { userId: uid, workflowId: 601 });
      expect(r.ok).toBe(true);
      expect(r.text).toContain('Upgrade headline');
      const recorded = after.prepare('SELECT COUNT(*) AS n FROM flow_news_sent WHERE workflow_id = 601').get() as { n: number };
      expect(recorded.n).toBe(1);
      after.close();
    } finally {
      for (const suffix of ['', '-wal', '-shm']) rmSync(path + suffix, { force: true });
    }
  });
});

describe('miniapp form wiring + i18n', () => {
  const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
  const indexHtml = readFileSync(new URL('../../public/miniapp/index.html', import.meta.url), 'utf8');
  const i18nSrc = readFileSync(new URL('../../public/miniapp/i18n.js', import.meta.url), 'utf8');

  it('the web_search editor renders the three new fields bound to the step draft', () => {
    expect(appJs).toContain('data-scheck="aNewsFresh"');
    expect(appJs).toContain('data-scheck="aDedupe"');
    expect(appJs).toContain("area('aDomains', t('flowNewsDomains'), 3)");
    expect(appJs).toContain("t('flowNewsFresh')");
    expect(appJs).toContain("t('flowNewsDedupe')");
  });

  it('the fields map to tool args and round-trip back into the draft', () => {
    expect(appJs).toContain('if (d.aNewsFresh) a.newsFresh = true;');
    expect(appJs).toContain('if (d.aDedupe) a.dedupe = true;');
    expect(appJs).toContain('d.aNewsFresh = a.newsFresh === true;');
    expect(appJs).toContain('d.aDedupe = a.dedupe === true;');
    expect(appJs).toContain("d.aDomains = Array.isArray(a.domains) ? a.domains.join('\\n') : '';");
  });

  it('asset versions are bumped', () => {
    expect(indexHtml).toContain('app.js?v=91');
    expect(indexHtml).toContain('i18n.js?v=70');
  });

  it('the three new i18n keys exist, non-empty, in all four locales', () => {
    const sandbox: { module: { exports: unknown } } = { module: { exports: {} } };
    vm.runInNewContext(i18nSrc, sandbox);
    const I18N = sandbox.module.exports as any;
    for (const lang of ['en', 'bn', 'hi', 'ar']) {
      for (const key of ['flowNewsFresh', 'flowNewsDomains', 'flowNewsDedupe']) {
        expect(typeof I18N[lang][key], `${lang}.${key}`).toBe('string');
        expect(I18N[lang][key].trim().length, `${lang}.${key} empty`).toBeGreaterThan(0);
      }
    }
  });

  it('the AI Flow Builder can discover the new args from the tool catalog', () => {
    const ws = toolsMod.TOOL_CATALOG.find((t: any) => t.id === 'web_search');
    expect(ws.description).toContain('newsFresh');
    expect(ws.argsHint).toContain('dedupe');
    expect(ws.argsHint).toContain('domains');
  });
});
