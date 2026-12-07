/**
 * Daily News v2 — sent-story memory for the web_search tool.
 *
 * A daily news workflow must never re-send the same story day after
 * day (owner requirement, 2026-12-07). When a workflow's web_search
 * step opts in with `dedupe: true`, every result it returns is
 * recorded in flow_news_sent (per workflow + per user). On later
 * runs, a result whose URL fingerprint was already sent within the
 * last 7 days is dropped — UNLESS its headline has changed, which
 * means the story has developed: it is allowed through and the
 * stored record is refreshed (so the next run compares against the
 * newest headline).
 *
 * Fingerprint = lowercase host + path, no scheme, no query, no
 * fragment, no trailing slash — the same article re-shared with
 * tracking parameters still matches.
 */
import type { Db } from './db.js';
import type { SearchResult } from './search.js';

export const NEWS_DEDUPE_WINDOW_DAYS = 7;

export function normalizeUrlFingerprint(rawUrl: string): string {
  const raw = String(rawUrl ?? '').trim();
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    const port = u.port ? `:${u.port}` : '';
    const path = u.pathname.replace(/\/+$/, '');
    return `${host}${port}${path}`;
  } catch {
    return raw.toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '');
  }
}

function normalizeTitle(title: string): string {
  return String(title ?? '').trim().replace(/\s+/g, ' ');
}

/**
 * Dedupe only makes sense for ARTICLE URLs. Listing/index pages
 * (jugantor.com/latest, a section front, a homepage) change content
 * constantly under one stable URL — recording them would starve the
 * next run of genuinely new headlines (found in the first live test,
 * 2026-12-07: the Jugantor /latest page was recorded once and then
 * filtered forever). Heuristic: an article URL has a deep path
 * (>= 2 segments) or one long/id-like segment; a listing page has
 * zero segments or a single short word segment.
 */
export function isArticleUrl(rawUrl: string): boolean {
  try {
    const u = new URL(String(rawUrl ?? '').trim());
    const segs = u.pathname.split('/').filter((s) => s.length > 0);
    if (segs.length >= 2) return true;
    if (segs.length === 1) return segs[0].length >= 12 || /\d/.test(segs[0]);
    return false;
  } catch {
    return false;
  }
}

/**
 * Filter `results` against this workflow's sent-story memory and
 * record the survivors. Returns the results that may be shown.
 * Scoped by workflow_id AND user_id, so one workflow's (or one
 * user's) memory can never filter another's.
 */
export function applyNewsDedupe(db: Db, workflowId: number, userId: number, results: SearchResult[]): SearchResult[] {
  const sent = db.prepare(
    `SELECT url_fingerprint, title FROM flow_news_sent
     WHERE workflow_id = ? AND user_id = ? AND sent_at >= datetime('now', ?)`,
  ).all(workflowId, userId, `-${NEWS_DEDUPE_WINDOW_DAYS} days`) as unknown as Array<{ url_fingerprint: string; title: string }>;
  const seen = new Map(sent.map((r) => [r.url_fingerprint, normalizeTitle(r.title)]));
  const upsert = db.prepare(
    `INSERT INTO flow_news_sent (workflow_id, user_id, url_fingerprint, url, title, sent_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(workflow_id, url_fingerprint) DO UPDATE SET url = excluded.url, title = excluded.title, sent_at = datetime('now')`,
  );
  const survivors: SearchResult[] = [];
  for (const r of results) {
    if (!isArticleUrl(r.url)) { survivors.push(r); continue; } // listing/index page: never filtered, never recorded
    const fp = normalizeUrlFingerprint(r.url);
    const title = normalizeTitle(r.title);
    const previousTitle = seen.get(fp);
    if (previousTitle !== undefined && previousTitle === title) continue; // already sent, unchanged
    survivors.push(r);
    // Record immediately: a repeat of the same URL inside this very
    // result set is then dropped too (same headline), while a second
    // copy with a changed headline still counts as an update.
    seen.set(fp, title);
    upsert.run(workflowId, userId, fp, r.url, r.title);
  }
  return survivors;
}
