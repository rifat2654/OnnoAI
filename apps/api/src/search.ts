/**
 * Phase 4 — Web search providers.
 *
 * One normalized interface, three real providers (Tavily, Serper,
 * Brave). A provider is usable only when its API key exists in server
 * env — none is configured today, so search reports NOT CONFIGURED
 * honestly and Deep Research's web mode waits on the same key (a
 * WAITING FOR OWNER INPUT item). Keys are read at call time from env
 * only; results are normalized to {title, url, snippet}.
 */

import { getConfigValue, setConfigValue, type Db } from './db.js';

export interface SearchResult { title: string; url: string; snippet: string }
export interface SearchProvider {
  id: string;
  envKey: string;
  search(query: string, limit: number): Promise<SearchResult[]>;
}

function keyOf(envKey: string): string {
  return (process.env[envKey] ?? '').trim();
}

const tavily: SearchProvider = {
  id: 'tavily', envKey: 'TAVILY_API_KEY',
  async search(query, limit) {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: keyOf(this.envKey), query, max_results: limit, search_depth: 'basic' }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Tavily error ${res.status}`);
    const data = (await res.json()) as any;
    return (data.results ?? []).map((r: any) => ({ title: String(r.title ?? ''), url: String(r.url ?? ''), snippet: String(r.content ?? '').slice(0, 600) }));
  },
};

const serper: SearchProvider = {
  id: 'serper', envKey: 'SERPER_API_KEY',
  async search(query, limit) {
    const res = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-KEY': keyOf(this.envKey) },
      body: JSON.stringify({ q: query, num: limit }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Serper error ${res.status}`);
    const data = (await res.json()) as any;
    return (data.organic ?? []).map((r: any) => ({ title: String(r.title ?? ''), url: String(r.link ?? ''), snippet: String(r.snippet ?? '').slice(0, 600) }));
  },
};

const brave: SearchProvider = {
  id: 'brave', envKey: 'BRAVE_SEARCH_API_KEY',
  async search(query, limit) {
    const res = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${limit}`, {
      headers: { Accept: 'application/json', 'X-Subscription-Token': keyOf(this.envKey) },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Brave Search error ${res.status}`);
    const data = (await res.json()) as any;
    return (data.web?.results ?? []).map((r: any) => ({ title: String(r.title ?? ''), url: String(r.url ?? ''), snippet: String(r.description ?? '').slice(0, 600) }));
  },
};

export const SEARCH_PROVIDERS: SearchProvider[] = [tavily, serper, brave];

/** The first provider with a server-side key, or null (WAITING state). */
export function activeSearchProvider(): SearchProvider | null {
  return SEARCH_PROVIDERS.find((p) => keyOf(p.envKey).length > 0) ?? null;
}

export function searchStatus(): { configured: boolean; provider: string | null; waitingFor: string[]; quota: ReturnType<typeof searchQuota>; verified: boolean } {
  const active = activeSearchProvider();
  return {
    configured: !!active,
    provider: active?.id ?? null,
    waitingFor: SEARCH_PROVIDERS.map((p) => p.envKey),
    quota: searchQuota(),
    verified: searchVerified(),
  };
}

/* ---- Stage 9D: free-tier quota guard (owner rule: when the free
 * quota ends, calls STOP — there is no paid fallback anywhere). ---- */
let quotaDb: Db | null = null;
export function initSearchQuota(db: Db): void { quotaDb = db; }

export function searchMonthlyCap(): number {
  const n = parseInt(process.env.SEARCH_FREE_MONTHLY_CAP || '900', 10);
  return Number.isFinite(n) && n > 0 ? n : 900;
}

function quotaKey(provider: string): string {
  const d = new Date();
  return `search_used:${provider}:${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function searchQuota(): { provider: string; used: number; cap: number; remaining: number } | null {
  const p = activeSearchProvider();
  if (!p || !quotaDb) return null;
  const used = parseInt(getConfigValue(quotaDb, quotaKey(p.id)) || '0', 10) || 0;
  const cap = searchMonthlyCap();
  return { provider: p.id, used, cap, remaining: Math.max(0, cap - used) };
}

/** True only after at least one REAL search succeeded end-to-end. */
export function searchVerified(): boolean {
  return !!quotaDb && getConfigValue(quotaDb, 'search_verified') === '1';
}

export async function webSearch(query: string, limit = 6): Promise<{ provider: string; results: SearchResult[] }> {
  const provider = activeSearchProvider();
  if (!provider) {
    const err = new Error('No web search provider is configured on the server.');
    (err as any).code = 'SEARCH_NOT_CONFIGURED';
    throw err;
  }
  if (quotaDb) {
    const used = parseInt(getConfigValue(quotaDb, quotaKey(provider.id)) || '0', 10) || 0;
    if (used >= searchMonthlyCap()) {
      const err = new Error('The free monthly web-search limit is reached. It resets next month — no paid search is used instead.');
      (err as any).code = 'SEARCH_FREE_QUOTA_EXHAUSTED';
      throw err;
    }
  }
  const results = await provider.search(query, limit);
  if (quotaDb) {
    const key = quotaKey(provider.id);
    const used = parseInt(getConfigValue(quotaDb, key) || '0', 10) || 0;
    setConfigValue(quotaDb, key, String(used + 1));
    if (getConfigValue(quotaDb, 'search_verified') !== '1') setConfigValue(quotaDb, 'search_verified', '1');
  }
  return { provider: provider.id, results };
}
