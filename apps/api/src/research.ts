/**
 * Phase 4 — Deep Research jobs.
 *
 * A research job synthesizes a cited report from real sources:
 *  - mode 'kb': the user's own Knowledge Base (works today, no
 *    external key) — chunks are retrieved and cited as [n].
 *  - mode 'web': live web search (Tavily/Serper/Brave). Without a
 *    provider key the job ends in an honest SEARCH_NOT_CONFIGURED
 *    error — the pipeline is complete, the key is the WAITING item.
 *
 * Jobs run in-process and are polled by the client. Every synthesis
 * call is recorded in ai_usage with task_type 'research'.
 */
import type { Db } from './db.js';
import { retrieveKb } from './kb.js';
import { webSearch, activeSearchProvider, type SearchResult } from './search.js';
import { tavilyConfigured, tavilyResearch } from './tavily.js';
import { engineComplete } from './ai/engine.js';
import { recordDirect } from './usage.js';

export interface ResearchJob {
  id: number; user_id: number; question: string; mode: 'kb' | 'web';
  status: 'queued' | 'running' | 'done' | 'error';
  report_text: string | null; sources_json: string | null; error: string | null;
  created_at: string; completed_at: string | null;
}

export function createResearchJob(db: Db, userId: number, question: string, mode: 'kb' | 'web'): ResearchJob {
  const r = db.prepare('INSERT INTO research_jobs (user_id, question, mode) VALUES (?, ?, ?)')
    .run(userId, question.trim().slice(0, 500), mode);
  return getResearchJob(db, Number(r.lastInsertRowid))!;
}

export function getResearchJob(db: Db, id: number): ResearchJob | null {
  return (db.prepare('SELECT * FROM research_jobs WHERE id = ?').get(id) as unknown as ResearchJob) ?? null;
}

export function listResearchJobs(db: Db, userId: number): ResearchJob[] {
  return db.prepare('SELECT * FROM research_jobs WHERE user_id = ? ORDER BY id DESC LIMIT 30')
    .all(userId) as unknown as ResearchJob[];
}

function finish(db: Db, id: number, patch: Partial<ResearchJob>): void {
  db.prepare(`UPDATE research_jobs SET status = ?, report_text = ?, sources_json = ?, error = ?,
    completed_at = datetime('now') WHERE id = ? AND status IN ('queued','running')`)
    .run(patch.status ?? 'done', patch.report_text ?? null, patch.sources_json ?? null, patch.error ?? null, id);
}

const LANG_NOTE: Record<string, string> = {
  bn: '\n\nWrite the report in Bengali (বাংলা).',
  en: '\n\nWrite the report in English.',
  auto: '\n\nWrite the report in the same language as the research question.',
};

async function synthesize(db: Db, job: ResearchJob, material: string, lang: string): Promise<string> {
  const res = await engineComplete(db, {
    systemPrompt:
      'You are Onno Research. Write a clear, structured research report that answers the question using ONLY the numbered sources below. ' +
      'Cite sources inline like [1], [2] after the claims they support. Use headings and short paragraphs. ' +
      'If the sources do not cover part of the question, say so plainly — never invent facts.' +
      (LANG_NOTE[lang] ?? LANG_NOTE.auto),
    message: `Research question: ${job.question}\n\nSources:\n${material}`,
    history: [],
  });
  recordDirect(db, {
    userId: job.user_id, taskType: 'research', status: 'ok',
    provider: res.provider, model: res.model,
    promptTokens: res.usage?.promptTokens ?? null, completionTokens: res.usage?.completionTokens ?? null,
    routingReason: 'research',
  });
  return res.text;
}

/** Search + synthesize pipeline (any configured provider): plan up
 *  to 3 queries, dedupe results, synthesize a cited report. Returns
 *  null when the search produced nothing. */
async function synthesizeFromSearch(db: Db, job: ResearchJob, responseLanguage: string): Promise<{ text: string; sources: Array<{ title: string; url: string }> } | null> {
  let queries = [job.question];
  try {
    const plan = await engineComplete(db, {
      systemPrompt: 'Reply with ONLY a JSON array of 3 short web search queries (strings) that together research the user question well.',
      message: job.question, history: [],
    });
    const m = plan.text.match(/\[[\s\S]*\]/);
    if (m) {
      const parsed = JSON.parse(m[0]);
      if (Array.isArray(parsed) && parsed.every((x) => typeof x === 'string') && parsed.length) queries = parsed.slice(0, 3);
    }
  } catch { /* planning is best-effort; the raw question still works */ }
  const seen = new Set<string>();
  const results: SearchResult[] = [];
  for (const q of queries) {
    const { results: rs } = await webSearch(q, 5);
    for (const r of rs) {
      if (r.url && !seen.has(r.url)) { seen.add(r.url); results.push(r); }
    }
  }
  if (!results.length) return null;
  const material = results.map((r, i) => `[${i + 1}] ${r.title}\n${r.url}\n${r.snippet}`).join('\n\n');
  const text = await synthesize(db, job, material, responseLanguage);
  return { text, sources: results.map((r) => ({ title: r.title, url: r.url })) };
}

/** Execute a job (fire-and-forget from the route; errors land on the
 *  job row, never as silent failures). */
export async function runResearchJob(db: Db, jobId: number, responseLanguage = 'auto'): Promise<void> {
  const job = getResearchJob(db, jobId);
  if (!job || job.status !== 'queued') return;
  db.prepare("UPDATE research_jobs SET status = 'running' WHERE id = ? AND status = 'queued'").run(jobId);
  try {
    if (job.mode === 'kb') {
      const hits = retrieveKb(db, job.user_id, job.question, 8);
      if (!hits.length) {
        finish(db, jobId, {
          status: 'error',
          error: 'No matching content was found in your Knowledge Base for this question. Add relevant documents first.',
        });
        return;
      }
      const material = hits.map((h, i) => `[${i + 1}] (from "${h.title}", part ${h.chunkIndex + 1})\n${h.text}`).join('\n\n');
      const report = await synthesize(db, job, material, responseLanguage);
      finish(db, jobId, {
        status: 'done', report_text: report,
        sources_json: JSON.stringify(hits.map((h) => ({ title: h.title, fileId: h.fileId, chunkIndex: h.chunkIndex }))),
      });
      return;
    }
    // web mode
    if (!activeSearchProvider()) {
      finish(db, jobId, {
        status: 'error',
        error: 'SEARCH_NOT_CONFIGURED: Web research needs a search provider key on the server (Tavily, Serper or Brave). Knowledge Base research works now.',
      });
      return;
    }
    // Tavily SDK integration: when Tavily is the configured
    // provider, its Deep Research API produces the cited report
    // directly. If that call fails, we fall back — LABELED in the
    // report itself — to the search + synthesis pipeline below
    // (same provider; never a silent swap to another provider).
    if (tavilyConfigured()) {
      try {
        const tr = await tavilyResearch(job.question);
        recordDirect(db, {
          userId: job.user_id, taskType: 'research', status: 'ok',
          provider: 'tavily', model: 'research-mini',
          promptTokens: null, completionTokens: null,
          routingReason: 'research:tavily',
        });
        finish(db, jobId, {
          status: 'done', report_text: tr.content,
          sources_json: JSON.stringify(tr.sources),
        });
        return;
      } catch { /* labeled fallback below */ }
      const fallbackNote = '_Note: the Tavily Research API was unavailable for this run, so this report was compiled from live Tavily search results instead._\n\n';
      const report = await synthesizeFromSearch(db, job, responseLanguage);
      if (report) {
        finish(db, jobId, { status: 'done', report_text: fallbackNote + report.text, sources_json: JSON.stringify(report.sources) });
        return;
      }
      finish(db, jobId, { status: 'error', error: 'The web search returned no results for this question.' });
      return;
    }
    const report = await synthesizeFromSearch(db, job, responseLanguage);
    if (!report) {
      finish(db, jobId, { status: 'error', error: 'The web search returned no results for this question.' });
      return;
    }
    finish(db, jobId, {
      status: 'done', report_text: report.text,
      sources_json: JSON.stringify(report.sources),
    });
  } catch (e: any) {
    finish(db, jobId, { status: 'error', error: String(e?.message ?? 'Research failed.').slice(0, 400) });
  }
}
