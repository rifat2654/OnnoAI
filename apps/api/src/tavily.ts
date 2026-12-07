/**
 * Tavily SDK integration (owner task 2026-12-02, following the
 * official guidance at tavily.com/agent-setup/SKILL.md, Path B —
 * application integration via the official @tavily/core SDK).
 *
 * Capabilities: Search, Extract, Map, Crawl, Deep Research — all
 * through ONE module so every surface (Chat toggle, /api/search,
 * Deep Research, agent/Flow tools) shares the same client, error
 * vocabulary and free-tier quota guard.
 *
 * Safety contract (owner's hard rules):
 *  - The API key is read from the TAVILY_API_KEY environment
 *    variable ONLY — never logged, never returned, never in errors.
 *  - FREE TIER ONLY: no paid fallback, no silent provider swap.
 *    The shared monthly guard (registered from search.ts) stops
 *    calls BEFORE they happen when the free allowance is used up.
 *  - Credit weights against the shared cap: search 1, extract 1,
 *    map 1, crawl 2, research 10 (research costs more credits at
 *    the provider; counting it heavier keeps us inside the free
 *    tier — the cap defaults to 900 of the 1,000 free credits).
 *  - Every call is timeout-bounded; failures are normalized to a
 *    small error-code vocabulary and never contain the key.
 */
import { tavily, type TavilyClient } from '@tavily/core';
import type { SearchResult, SearchOpts } from './search.js';

export class TavilyError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function tavilyConfigured(): boolean {
  return (process.env.TAVILY_API_KEY ?? '').trim().length > 0;
}

/* Quota hooks are registered by search.ts (initSearchQuota) so this
 * module stays free of import cycles. Without registration (unit
 * contexts) the guard is a no-op and search.ts's own guard still
 * covers webSearch(). */
let quotaGuard: (providerId: string, units: number) => void = () => {};
let quotaRecord: (providerId: string, units: number) => void = () => {};
export function initTavilyQuotaHooks(guard: typeof quotaGuard, record: typeof quotaRecord): void {
  quotaGuard = guard;
  quotaRecord = record;
}

/* Client factory — injectable for tests. */
let clientFactory: ((apiKey: string) => TavilyClient) | null = null;
export function setTavilyClientFactory(f: ((apiKey: string) => TavilyClient) | null): void {
  clientFactory = f;
}

function client(): TavilyClient {
  const key = (process.env.TAVILY_API_KEY ?? '').trim();
  if (!key) throw new TavilyError('SEARCH_NOT_CONFIGURED', 'Tavily is not configured on the server (TAVILY_API_KEY is not set).');
  return clientFactory ? clientFactory(key) : tavily({ apiKey: key });
}

/** Map any SDK/provider failure onto the public error vocabulary.
 *  Messages are deliberately generic — provider payloads can echo
 *  request details and are never forwarded (key safety). */
export function normalizeTavilyError(e: unknown): TavilyError {
  if (e instanceof TavilyError) return e;
  const anyE = e as { status?: number; response?: { status?: number }; name?: string; message?: string };
  const status = anyE?.status ?? anyE?.response?.status;
  const msg = String(anyE?.message ?? '');
  if (status === 401 || status === 403 || /unauthorized|invalid api key|forbidden/i.test(msg)) {
    return new TavilyError('TAVILY_KEY_INVALID', 'The server\'s Tavily API key was rejected. The owner needs to check the key in the server settings.');
  }
  if (status === 429 || /rate limit|quota|credit/i.test(msg)) {
    return new TavilyError('TAVILY_CREDITS_EXHAUSTED', 'Tavily\'s free credits are used up for now. Web features will work again when the free allowance resets — no paid plan is used instead.');
  }
  if (anyE?.name === 'AbortError' || anyE?.name === 'TimeoutError' || /timeout|timed out/i.test(msg)) {
    return new TavilyError('TAVILY_TIMEOUT', 'Tavily did not answer in time. Please try again.');
  }
  return new TavilyError('TAVILY_ERROR', 'Tavily could not complete the request just now. Please try again.');
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('Tavily request timed out');
      err.name = 'TimeoutError';
      reject(err);
    }, ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Guard → call → record, with normalized errors. */
async function run<T>(units: number, ms: number, fn: (c: TavilyClient) => Promise<T>): Promise<T> {
  quotaGuard('tavily', units);
  try {
    const out = await withTimeout(fn(client()), ms);
    quotaRecord('tavily', units);
    return out;
  } catch (e) {
    throw normalizeTavilyError(e);
  }
}

/* ---------------- Search (used by search.ts's Tavily provider) --- */
/* No quota accounting here: webSearch() in search.ts owns the guard
 * + record for the search path, so a search is counted exactly once. */
export async function tavilySearchRaw(query: string, limit = 6, opts?: SearchOpts): Promise<SearchResult[]> {
  try {
    const res = await withTimeout(client().search(query, {
      maxResults: Math.max(1, Math.min(limit, 10)),
      searchDepth: 'basic',
      includeAnswer: false,
      // News-mode options (Daily News v2): each is forwarded ONLY
      // when the caller provided it, so a no-opts call sends the
      // exact same request as before this parameter existed.
      ...(opts?.topic ? { topic: opts.topic } : {}),
      ...(opts?.timeRange ? { timeRange: opts.timeRange } : {}),
      ...(opts?.includeDomains?.length ? { includeDomains: opts.includeDomains } : {}),
    }), 30_000);
    return (res.results ?? []).map((r) => {
      // Tavily reports a published date per result; keep only the
      // YYYY-MM-DD part and only when a real value came back, so
      // dateless results stay byte-identical to the old mapping.
      const pdRaw = typeof r.publishedDate === 'string' ? r.publishedDate : '';
      const pdDate = pdRaw ? new Date(pdRaw) : null;
      const pd = pdDate && !isNaN(pdDate.getTime()) ? pdDate.toISOString().slice(0, 10) : '';
      return {
        title: String(r.title ?? ''), url: String(r.url ?? ''), snippet: String(r.content ?? '').slice(0, 600),
        ...(pd ? { publishedDate: pd } : {}),
      };
    });
  } catch (e) {
    throw normalizeTavilyError(e);
  }
}

/* ---------------- Extract ---------------------------------------- */
export interface ExtractedPage { url: string; content: string }
export async function tavilyExtract(urls: string[]): Promise<{ pages: ExtractedPage[]; failed: string[] }> {
  const clean = [...new Set(urls.map((u) => String(u || '').trim()).filter((u) => /^https?:\/\//i.test(u)))].slice(0, 5);
  if (!clean.length) throw new TavilyError('INVALID_URL', 'Provide at least one http(s) URL to extract.');
  const res = await run(1, 60_000, (c) => c.extract(clean, { extractDepth: 'basic', format: 'markdown' }));
  return {
    pages: (res.results ?? []).map((r) => ({ url: String(r.url ?? ''), content: String(r.rawContent ?? '').slice(0, 20_000) })),
    failed: (res.failedResults ?? []).map((f) => String(f.url ?? '')),
  };
}

/* ---------------- Map -------------------------------------------- */
export async function tavilyMap(url: string, limit = 30): Promise<{ baseUrl: string; urls: string[] }> {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) throw new TavilyError('INVALID_URL', 'Provide a valid http(s) site URL to map.');
  const res = await run(1, 60_000, (c) => c.map(u, { limit: Math.max(1, Math.min(limit, 50)), maxDepth: 2, maxBreadth: 20 }));
  return { baseUrl: String(res.baseUrl ?? u), urls: (res.results ?? []).slice(0, 50) };
}

/* ---------------- Crawl (permitted pages only) ------------------ */
/* Tavily Crawl follows the site's own link graph from the given
 * root and respects the provider's crawling rules; we additionally
 * bound it hard (pages + depth) so a crawl can never run away. */
export async function tavilyCrawl(url: string, opts?: { limit?: number; instructions?: string }): Promise<{ pages: ExtractedPage[] }> {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) throw new TavilyError('INVALID_URL', 'Provide a valid http(s) site URL to crawl.');
  const limit = Math.max(1, Math.min(opts?.limit ?? 10, 20));
  const res = await run(2, 120_000, (c) => c.crawl(u, {
    limit, maxDepth: 2, maxBreadth: 10, extractDepth: 'basic', format: 'markdown',
    ...(opts?.instructions ? { instructions: opts.instructions.slice(0, 300) } : {}),
  }));
  return {
    pages: (res.results ?? []).map((r) => ({ url: String(r.url ?? ''), content: String(r.rawContent ?? '').slice(0, 12_000) })),
  };
}

/* ---------------- Deep Research ----------------------------------- */
export interface TavilyResearchResult { content: string; sources: Array<{ title: string; url: string }> }
export async function tavilyResearch(question: string): Promise<TavilyResearchResult> {
  const started = await run(10, 60_000, (c) => c.research(question.slice(0, 500), {
    model: 'mini', citationFormat: 'numbered',
  }));
  if ((started as any)?.[Symbol.asyncIterator]) {
    throw new TavilyError('TAVILY_ERROR', 'Unexpected streaming research response.');
  }
  const requestId = (started as { requestId: string }).requestId;
  // Poll until completed/failed or the overall budget (4 min) ends.
  const deadline = Date.now() + 240_000;
  let first = true;
  for (;;) {
    await new Promise((r) => setTimeout(r, first ? 400 : 3_000));
    first = false;
    let status: any;
    try {
      status = await withTimeout(client().getResearch(requestId), 30_000);
    } catch (e) {
      throw normalizeTavilyError(e);
    }
    if (status.status === 'completed') {
      return {
        content: typeof status.content === 'string' ? status.content : JSON.stringify(status.content),
        sources: (status.sources ?? []).map((s: any) => ({ title: String(s.title ?? ''), url: String(s.url ?? '') })),
      };
    }
    if (status.status === 'failed' || status.status === 'error') {
      throw new TavilyError('TAVILY_ERROR', 'The Tavily research task failed. Please try again.');
    }
    if (Date.now() > deadline) {
      throw new TavilyError('TAVILY_TIMEOUT', 'The research task is taking longer than expected. Please try again.');
    }
  }
}
