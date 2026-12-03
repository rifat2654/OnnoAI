/**
 * Stage 2 Step 2 (Agent Builder foundations): the agent tool
 * runtime (src/tools.ts) had ZERO automated coverage, and the
 * Stage-1 audit had marked web_search "built, dormant" from the
 * pre-Tavily era. These tests pin the runtime's real behaviour:
 * every tool executes honestly, web_search runs through the
 * configured provider AND the shared free-quota ledger, and the
 * not-configured states report honestly instead of faking results.
 * No network: the search provider is swapped for a fake through
 * the exported SEARCH_PROVIDERS registry + a test env key.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openDb, registerUser, type Db } from '../db.js';
import { runTool, logToolRun, toolInstruction, extractToolCall, validTools } from '../tools.js';
import { SEARCH_PROVIDERS, initSearchQuota, recordSearchUse, searchQuota, type SearchProvider } from '../search.js';

let db: Db;
let userId: number;

const realProviders = [...SEARCH_PROVIDERS];
const ENV_KEYS = ['TAVILY_API_KEY', 'SERPER_API_KEY', 'BRAVE_SEARCH_API_KEY', 'TEST_SEARCH_KEY', 'SEARCH_FREE_MONTHLY_CAP'];
const savedEnv: Record<string, string | undefined> = {};

const fakeProvider: SearchProvider = {
  id: 'fake', envKey: 'TEST_SEARCH_KEY',
  async search(query: string, limit: number) {
    return [
      { title: 'Fake result about ' + query, url: 'https://example.com/a', snippet: 'Snippet A' },
      { title: 'Second result', url: 'https://example.com/b', snippet: 'Snippet B' },
    ].slice(0, limit);
  },
};

function useFakeProvider() {
  SEARCH_PROVIDERS.splice(0, SEARCH_PROVIDERS.length, fakeProvider);
  process.env.TEST_SEARCH_KEY = 'test-key';
}
function useNoProvider() {
  SEARCH_PROVIDERS.splice(0, SEARCH_PROVIDERS.length, ...realProviders);
  for (const k of ['TAVILY_API_KEY', 'SERPER_API_KEY', 'BRAVE_SEARCH_API_KEY', 'TEST_SEARCH_KEY']) delete process.env[k];
}

beforeEach(() => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  db = openDb(':memory:');
  const u = registerUser(db, { telegramId: 990001, username: 'tooltester', firstName: 'Tool' });
  userId = u.id;
  initSearchQuota(db);
});
afterEach(() => {
  SEARCH_PROVIDERS.splice(0, SEARCH_PROVIDERS.length, ...realProviders);
  for (const k of ENV_KEYS) { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; }
  db.close();
});

describe('agent tool runtime — local tools really execute', () => {
  it('calculator computes exact arithmetic (incl. precedence, functions, parentheses)', async () => {
    expect(await runTool(db, 'calculator', { expression: '2 + 3 * 4' }, { userId })).toEqual({ ok: true, text: '2 + 3 * 4 = 14' });
    expect((await runTool(db, 'calculator', { expression: 'sqrt(144) + (10 % 3)' }, { userId })).text).toContain('= 13');
    expect((await runTool(db, 'calculator', { expression: '1250 * 0.85 + 40' }, { userId })).text).toContain('= 1102.5');
  });

  it('calculator refuses garbage and code injection honestly (no eval)', async () => {
    const bad = await runTool(db, 'calculator', { expression: 'process.exit(1)' }, { userId });
    expect(bad.ok).toBe(false);
    const div0 = await runTool(db, 'calculator', { expression: '1/0' }, { userId });
    expect(div0.ok).toBe(false);
  });

  it('current_time reports Dhaka + UTC', async () => {
    const r = await runTool(db, 'current_time', {}, { userId });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('(Asia/Dhaka)');
    expect(r.text).toContain('(UTC)');
  });

  it('code_check flags broken JS and passes clean JS', async () => {
    const good = await runTool(db, 'code_check', { path: 'a.js', content: 'const x = 1 + 2;\nconsole.log(x);' }, { userId });
    expect(good.ok).toBe(true);
    expect(good.text).toContain('no syntax problems');
    const bad = await runTool(db, 'code_check', { path: 'b.js', content: 'const x = ;' }, { userId });
    expect(bad.text).toContain('problems found');
  });

  it('unknown tools fail honestly', async () => {
    const r = await runTool(db, 'teleport', {}, { userId });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('Unknown tool');
  });

  it('logToolRun persists a run row', async () => {
    const res = await runTool(db, 'calculator', { expression: '1+1' }, { userId });
    logToolRun(db, 42, userId, 'calculator', { expression: '1+1' }, res);
    const row = db.prepare('SELECT tool, ok FROM agent_tool_runs WHERE agent_id = 42').get() as any;
    expect(row.tool).toBe('calculator');
    expect(row.ok).toBe(1);
  });
});

describe('agent tool runtime — kb_search reads the chatting user\'s own KB only', () => {
  function seedKb(uid: number, title: string, text: string) {
    const f = db.prepare(`INSERT INTO files (user_id, kind, original_name, mime, size, storage_name) VALUES (?, 'document', 'doc.txt', 'text/plain', 10, ?)`)
      .run(uid, 'stor-' + uid + '-' + Math.random().toString(36).slice(2));
    const d = db.prepare('INSERT INTO kb_documents (user_id, file_id, title, chunk_count) VALUES (?, ?, ?, 1)').run(uid, Number(f.lastInsertRowid), title);
    db.prepare('INSERT INTO kb_chunks (kb_document_id, user_id, chunk_index, text) VALUES (?, ?, 0, ?)').run(Number(d.lastInsertRowid), uid, text);
  }

  it('finds passages in the user\'s documents and cites the source title', async () => {
    seedKb(userId, 'Refund Policy', 'Our refund policy allows returns within 30 days of purchase with a receipt.');
    const r = await runTool(db, 'kb_search', { query: 'refund policy' }, { userId });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('Refund Policy');
    expect(r.text).toContain('30 days');
  });

  it('never leaks another user\'s documents', async () => {
    const other = registerUser(db, { telegramId: 990002, username: 'other', firstName: 'Other' });
    seedKb(other.id, 'Secret Doc', 'The secret launch date is Friday.');
    const r = await runTool(db, 'kb_search', { query: 'secret launch date' }, { userId });
    expect(r.text).toContain('No matching passages');
  });

  it('empty KB answers honestly', async () => {
    const r = await runTool(db, 'kb_search', { query: 'anything' }, { userId });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('No matching passages');
  });
});

describe('agent tool runtime — web_search via the configured provider + shared quota', () => {
  it('returns formatted results with the provider named, and records quota use', async () => {
    useFakeProvider();
    const before = searchQuota();
    expect(before?.provider).toBe('fake');
    const r = await runTool(db, 'web_search', { query: 'Dhaka metro schedule' }, { userId });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('[1] Fake result about Dhaka metro schedule');
    expect(r.text).toContain('https://example.com/a');
    expect(r.text).toContain('(provider: fake)');
    expect(searchQuota()?.used).toBe((before?.used ?? 0) + 1);
  });

  it('with NO provider configured it honestly reports unavailability (never invents results)', async () => {
    useNoProvider();
    const r = await runTool(db, 'web_search', { query: 'anything' }, { userId });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('NOT available on this server');
  });

  it('when the shared monthly free quota is exhausted, the tool stops (no paid fallback)', async () => {
    useFakeProvider();
    process.env.SEARCH_FREE_MONTHLY_CAP = '1';
    recordSearchUse('fake', 1);
    const r = await runTool(db, 'web_search', { query: 'anything' }, { userId });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('free monthly web-search limit');
  });

  it('extract_url without Tavily configured reports honestly', async () => {
    useNoProvider();
    const r = await runTool(db, 'extract_url', { url: 'https://example.com/x' }, { userId });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('NOT available on this server');
  });
});

describe('tool protocol helpers', () => {
  it('toolInstruction lists only the granted tools', () => {
    const s = toolInstruction(['calculator', 'web_search']);
    expect(s).toContain('calculator');
    expect(s).toContain('web_search');
    expect(s).not.toContain('code_check');
    expect(toolInstruction([])).toBe('');
  });

  it('extractToolCall parses a real call and rejects fakes', () => {
    expect(extractToolCall('{"tool":"calculator","args":{"expression":"1+1"}}')).toEqual({ tool: 'calculator', args: { expression: '1+1' } });
    expect(extractToolCall('{"tool":"teleport","args":{}}')).toBeNull();
    expect(extractToolCall('just some prose')).toBeNull();
  });

  it('validTools filters to the catalog and dedupes', () => {
    expect(validTools(['calculator', 'nope', 'calculator', 'web_search'])).toEqual(['calculator', 'web_search']);
    expect(validTools('calculator')).toEqual([]);
  });
});
