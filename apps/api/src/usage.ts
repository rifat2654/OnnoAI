/**
 * Phase 1 — Persistent AI usage accounting + atomic admission (Phase 0 §B1,
 * §B8, §B9, §B11; correction C-1 applied).
 *
 * THE MODEL (one, consistent):
 *  - One logical user AI request = one `ai_usage` row + its
 *    `ai_usage_attempts` rows. The row is created at ADMISSION (before any
 *    provider call) with status 'in_progress' and finalized exactly once
 *    per generation cycle to 'ok' | 'error' | 'cancelled'.
 *  - `request_id` is PERMANENT for the life of a send: a clientMessageId
 *    maps permanently to one request_id (UNIQUE(user_id, conversation_id,
 *    client_message_id)); retries re-open the SAME row via a guarded
 *    transition — the id never changes and attempt history accumulates
 *    under it (UNIQUE(request_id, attempt_no)).
 *  - Tokens/cost live only on the request row, taken from the single
 *    successful attempt; attempts are diagnostics, never summed.
 *  - Quota: the in_progress row IS the reservation. Admission counts
 *    today's (Asia/Dhaka, by admission timestamp) 'ok' + 'in_progress'
 *    chat rows inside the same BEGIN IMMEDIATE transaction, so the cap
 *    can never be exceeded under concurrency. error/cancelled releases
 *    the reservation automatically. This is an OPERATIONAL limit only —
 *    no plan/tier logic exists in Phase 1.
 *  - Config (limits + quota) is read from app_config on EVERY admission
 *    (§B10: no cache on the enforcement path) — a Dashboard change is
 *    honored by the very next accepted request.
 */
import { randomUUID } from 'node:crypto';
import type { Db } from './db.js';
import { getConfigValue, setConfigValue } from './db.js';
import { getModel } from './ai/registry.js';

export type UsageTaskType = 'chat' | 'summarization' | 'owner_test' | 'image_generation' | 'research' | 'code' | 'automation';
export type TerminalStatus = 'ok' | 'error' | 'cancelled';

export interface AttemptRecord {
  provider?: string;
  model: string;
  keyIndex?: number | null;
  httpStatus?: number | null;
  errorKind?: string | null;
  latencyMs?: number | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  decision?: 'primary' | 'retry' | 'fallback' | 'key_rotation';
}

export interface UsageRow {
  id: number; request_id: string; client_message_id: string | null;
  user_id: number | null; agent_id: number | null; conversation_id: number | null;
  task_type: UsageTaskType; status: 'in_progress' | TerminalStatus;
  final_provider: string | null; final_model: string | null;
  prompt_tokens: number | null; completion_tokens: number | null;
  cost_microusd: number | null; routing_reason: string | null;
  created_at: string; completed_at: string | null;
}

/* ---------------- time helpers (Asia/Dhaka quota day) ---------------- */
function sqliteUtc(d: Date): string {
  return d.toISOString().replace('T', ' ').slice(0, 19);
}
/** Start of the current Asia/Dhaka calendar day, as a UTC SQLite string.
 *  Asia/Dhaka is UTC+6 year-round (no DST), so the conversion is exact. */
export function dhakaDayStartUtc(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const startUtcMs = Date.UTC(get('year'), get('month') - 1, get('day')) - 6 * 3600 * 1000;
  return sqliteUtc(new Date(startUtcMs));
}

/* ---------------- limits + quota config (app_config, uncached) -------- */
export interface AiLimits { chatPerMinUser: number; chatPerMinIp: number; authPerMinIp: number; dailyCap: number }
export const AI_LIMIT_DEFAULTS: AiLimits = { chatPerMinUser: 30, chatPerMinIp: 120, authPerMinIp: 300, dailyCap: 300 };
const LIMIT_KEYS: Record<keyof AiLimits, string> = {
  chatPerMinUser: 'rate.chat_per_min_user',
  chatPerMinIp: 'rate.chat_per_min_ip',
  authPerMinIp: 'rate.auth_per_min_ip',
  dailyCap: 'quota.general_chat_daily',
};
function parseLimit(raw: string | null, fallback: number): number {
  if (raw == null || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}
export function getAiLimits(db: Db): AiLimits {
  return {
    chatPerMinUser: parseLimit(getConfigValue(db, LIMIT_KEYS.chatPerMinUser), AI_LIMIT_DEFAULTS.chatPerMinUser),
    chatPerMinIp: parseLimit(getConfigValue(db, LIMIT_KEYS.chatPerMinIp), AI_LIMIT_DEFAULTS.chatPerMinIp),
    authPerMinIp: parseLimit(getConfigValue(db, LIMIT_KEYS.authPerMinIp), AI_LIMIT_DEFAULTS.authPerMinIp),
    dailyCap: parseLimit(getConfigValue(db, LIMIT_KEYS.dailyCap), AI_LIMIT_DEFAULTS.dailyCap),
  };
}
export function setAiLimits(db: Db, patch: Partial<AiLimits>): AiLimits {
  (Object.keys(LIMIT_KEYS) as (keyof AiLimits)[]).forEach((k) => {
    if (patch[k] != null) setConfigValue(db, LIMIT_KEYS[k], String(patch[k]));
  });
  return getAiLimits(db);
}

/* ---------------- quota counting -------------------------------------- */
/* The Phase 1 quota counts GENERAL CHAT only (§B3: exactly one quota in
 * Phase 1) — i.e. chat rows belonging to the Onno Chat system agent.
 * Agent chats are recorded in the same ledger but never consume quota. */
export function countQuotaCommitted(db: Db, userId: number): number {
  const row = db.prepare(`SELECT COUNT(*) AS c FROM ai_usage
    WHERE user_id = ? AND task_type = 'chat' AND status IN ('ok','in_progress') AND created_at >= ?
      AND agent_id = (SELECT id FROM agents WHERE slug = 'onno')`)
    .get(userId, dhakaDayStartUtc()) as unknown as { c: number };
  return row.c;
}
export function countQuotaUsed(db: Db, userId: number): number {
  const row = db.prepare(`SELECT COUNT(*) AS c FROM ai_usage
    WHERE user_id = ? AND task_type = 'chat' AND status = 'ok' AND created_at >= ?
      AND agent_id = (SELECT id FROM agents WHERE slug = 'onno')`)
    .get(userId, dhakaDayStartUtc()) as unknown as { c: number };
  return row.c;
}

/* ---------------- cost (registry-verified pricing only) --------------- */
export function computeCostMicrousd(model: string | null, promptTokens: number | null, completionTokens: number | null): number | null {
  if (!model || promptTokens == null || completionTokens == null) return null;
  const pricing = getModel(model)?.pricing;
  if (!pricing) return null;
  // prices are USD per 1M tokens; cost in micro-USD = tokens × price.
  return Math.round(promptTokens * pricing.inputPer1M + completionTokens * pricing.outputPer1M);
}

/* ---------------- stale-request sweep --------------------------------- */
const STALE_AFTER_SECONDS = 120;
/** A request still 'in_progress' long past the ~60s generation deadline
 *  belongs to a dead process/client: sweep it to error/interrupted so it
 *  can never block a retry or hold a quota reservation forever. */
export function sweepStaleRequests(db: Db): void {
  db.prepare(`UPDATE ai_usage SET status = 'error', completed_at = datetime('now')
    WHERE status = 'in_progress' AND created_at < datetime('now', ?)`)
    .run(`-${STALE_AFTER_SECONDS} seconds`);
}

/* ---------------- admission (§B8 + §B9, one transaction) -------------- */
export type AdmitResult =
  | { kind: 'generate'; requestId: string }
  | { kind: 'stored'; requestId: string }
  | { kind: 'in_progress'; requestId: string }
  | { kind: 'quota' };

export function admit(db: Db, input: {
  userId: number; agentId: number; conversationId: number;
  clientMessageId: string; taskType: UsageTaskType; enforceQuota: boolean;
  routeMode?: 'manual' | 'auto'; routingReason?: string | null;
}): AdmitResult {
  db.exec('BEGIN IMMEDIATE');
  try {
    sweepStaleRequests(db);
    const requestId = randomUUID();
    const ins = db.prepare(`INSERT OR IGNORE INTO ai_usage
      (request_id, client_message_id, user_id, agent_id, conversation_id, task_type, route_mode, routing_reason)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(requestId, input.clientMessageId, input.userId, input.agentId, input.conversationId, input.taskType,
        input.routeMode ?? 'manual', input.routingReason ?? null);
    if (Number(ins.changes) === 1) {
      // Fresh send: our in_progress row is the reservation — if it pushed
      // the committed count past the cap, roll the row back out.
      if (input.enforceQuota) {
        const cap = getAiLimits(db).dailyCap;
        if (cap > 0 && countQuotaCommitted(db, input.userId) > cap) {
          db.prepare('DELETE FROM ai_usage WHERE request_id = ?').run(requestId);
          db.exec('COMMIT');
          return { kind: 'quota' };
        }
      }
      db.exec('COMMIT');
      return { kind: 'generate', requestId };
    }
    const row = db.prepare(`SELECT * FROM ai_usage
      WHERE user_id = ? AND conversation_id = ? AND client_message_id = ?`)
      .get(input.userId, input.conversationId, input.clientMessageId) as unknown as UsageRow | undefined;
    if (!row) { db.exec('COMMIT'); return { kind: 'in_progress', requestId: '' }; }
    if (row.status === 'ok') { db.exec('COMMIT'); return { kind: 'stored', requestId: row.request_id }; }
    if (row.status === 'in_progress') { db.exec('COMMIT'); return { kind: 'in_progress', requestId: row.request_id }; }
    // error / cancelled → retry of the same send: re-open the SAME row
    // under the SAME request_id (C-1). Quota is re-checked for the
    // current day first: the re-opened row would add one committed row.
    if (input.enforceQuota) {
      const cap = getAiLimits(db).dailyCap;
      if (cap > 0 && countQuotaCommitted(db, input.userId) + 1 > cap) {
        db.exec('COMMIT');
        return { kind: 'quota' };
      }
    }
    const upd = db.prepare(`UPDATE ai_usage SET status = 'in_progress', completed_at = NULL,
        route_mode = ?, routing_reason = ?
      WHERE request_id = ? AND status IN ('error','cancelled')`)
      .run(input.routeMode ?? 'manual', input.routingReason ?? null, row.request_id);
    db.exec('COMMIT');
    return Number(upd.changes) === 1
      ? { kind: 'generate', requestId: row.request_id }
      : { kind: 'in_progress', requestId: row.request_id };
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* no transaction open */ }
    throw e;
  }
}

/* ---------------- finalization (§B11 single finalizer) ---------------- */
export interface FinalizeResult { finalized: boolean; userMessageId?: number; assistantMessageId?: number }

/** The ONLY writer of a request's terminal state. The guarded UPDATE
 *  (…WHERE status='in_progress') makes exactly one finalizer win per
 *  generation cycle; the loser discards its outcome entirely — no
 *  attempts, no message pair, no accounting trace. On 'ok' with a pair,
 *  the message pair is persisted in the SAME transaction, so a stored
 *  answer and its accounting can never disagree. */
export function finalize(db: Db, requestId: string, terminal: TerminalStatus, opts: {
  provider?: string; model?: string | null;
  promptTokens?: number | null; completionTokens?: number | null;
  routingReason?: string | null;
  attempts?: AttemptRecord[];
  pair?: {
    userId: number; agentId: number; conversationId: number;
    userContent: string; assistantContent: string; clientMessageId: string;
    userTokenCount?: number | null; assistantTokenCount?: number | null;
    /** Phase 3: file attached to the user message (image/document). */
    fileId?: number | null;
  };
} = {}): FinalizeResult {
  db.exec('BEGIN IMMEDIATE');
  try {
    const cost = computeCostMicrousd(opts.model ?? null, opts.promptTokens ?? null, opts.completionTokens ?? null);
    const upd = db.prepare(`UPDATE ai_usage SET status = ?, completed_at = datetime('now'),
      final_provider = ?, final_model = ?, prompt_tokens = ?, completion_tokens = ?,
      cost_microusd = ?, routing_reason = COALESCE(?, routing_reason)
      WHERE request_id = ? AND status = 'in_progress'`)
      .run(terminal, opts.provider ?? 'gemini', opts.model ?? null,
        opts.promptTokens ?? null, opts.completionTokens ?? null, cost,
        opts.routingReason ?? null, requestId);
    if (Number(upd.changes) !== 1) { db.exec('COMMIT'); return { finalized: false }; }
    insertAttempts(db, requestId, opts.attempts ?? []);
    if (opts.attempts?.length) {
      const owner = db.prepare('SELECT user_id FROM ai_usage WHERE request_id = ?').get(requestId) as { user_id: number | null } | undefined;
      recordFallbackEvents(db, requestId, owner?.user_id ?? null, opts.attempts);
    }
    let pair: { userMessageId: number; assistantMessageId: number } | undefined;
    if (terminal === 'ok' && opts.pair) {
      const p = opts.pair;
      const ru = db.prepare(`INSERT INTO agent_messages
        (user_id, agent_id, role, content, conversation_id, kind, token_count, client_message_id, file_id)
        VALUES (?, ?, 'user', ?, ?, 'chat', ?, ?, ?)`)
        .run(p.userId, p.agentId, p.userContent, p.conversationId, p.userTokenCount ?? null, p.clientMessageId, p.fileId ?? null);
      const ra = db.prepare(`INSERT INTO agent_messages
        (user_id, agent_id, role, content, conversation_id, kind, token_count)
        VALUES (?, ?, 'assistant', ?, ?, 'chat', ?)`)
        .run(p.userId, p.agentId, p.assistantContent, p.conversationId, p.assistantTokenCount ?? null);
      db.prepare("UPDATE agent_conversations SET updated_at = datetime('now') WHERE id = ? AND user_id = ? AND agent_id = ?")
        .run(p.conversationId, p.userId, p.agentId);
      pair = { userMessageId: Number(ru.lastInsertRowid), assistantMessageId: Number(ra.lastInsertRowid) };
    }
    db.exec('COMMIT');
    return { finalized: true, ...pair };
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* no transaction open */ }
    throw e;
  }
}

/** Phase 2: one fallback_events row per model-to-model transition in the
 *  attempt walk (the reliability layer moving primary → fallback). The
 *  reason carries the HTTP status/kind that ended the previous model. */
export function recordFallbackEvents(db: Db, requestId: string, userId: number | null, attempts: AttemptRecord[]): void {
  const ins = db.prepare(`INSERT INTO fallback_events (request_id, user_id, from_model, to_model, reason)
    VALUES (?, ?, ?, ?, ?)`);
  for (let i = 1; i < attempts.length; i++) {
    const prev = attempts[i - 1];
    const next = attempts[i];
    if (prev.model && next.model && prev.model !== next.model) {
      const reason = prev.errorKind ?? (prev.httpStatus != null ? `http_${prev.httpStatus}` : 'attempt_failed');
      ins.run(requestId, userId, prev.model, next.model, reason);
    }
  }
}

function insertAttempts(db: Db, requestId: string, attempts: AttemptRecord[]): void {
  if (!attempts.length) return;
  const row = db.prepare('SELECT COALESCE(MAX(attempt_no), 0) AS m FROM ai_usage_attempts WHERE request_id = ?')
    .get(requestId) as unknown as { m: number };
  let n = row.m;
  const ins = db.prepare(`INSERT INTO ai_usage_attempts
    (request_id, attempt_no, provider, model, key_index, http_status, error_kind, latency_ms, prompt_tokens, completion_tokens, decision)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const a of attempts) {
    ins.run(requestId, ++n, a.provider ?? 'gemini', a.model, a.keyIndex ?? null,
      a.httpStatus ?? null, a.errorKind ?? null, a.latencyMs ?? null,
      a.promptTokens ?? null, a.completionTokens ?? null, a.decision ?? 'primary');
  }
}

/** The persisted answer for a completed send (§B8 stored path). */
export function getStoredPair(db: Db, conversationId: number, clientMessageId: string):
  { userMessageId: number; assistantMessageId: number; reply: string } | null {
  const u = db.prepare(`SELECT id FROM agent_messages
    WHERE conversation_id = ? AND client_message_id = ? AND role = 'user' AND kind = 'chat'`)
    .get(conversationId, clientMessageId) as { id: number } | undefined;
  if (!u) return null;
  const a = db.prepare(`SELECT id, content FROM agent_messages
    WHERE conversation_id = ? AND kind = 'chat' AND role = 'assistant' AND id > ? ORDER BY id ASC LIMIT 1`)
    .get(conversationId, u.id) as { id: number; content: string } | undefined;
  if (!a) return null;
  return { userMessageId: u.id, assistantMessageId: a.id, reply: a.content };
}

export function getUsageRow(db: Db, requestId: string): UsageRow | undefined {
  return db.prepare('SELECT * FROM ai_usage WHERE request_id = ?').get(requestId) as unknown as UsageRow | undefined;
}
export function listAttempts(db: Db, requestId: string): Array<Record<string, unknown>> {
  return db.prepare('SELECT * FROM ai_usage_attempts WHERE request_id = ? ORDER BY attempt_no ASC')
    .all(requestId) as unknown as Array<Record<string, unknown>>;
}

/* ---------------- direct recording (summarization, owner test) -------- */
/** Non-admission call paths: the call already happened under the caller's
 *  control, so its row is written complete in one transaction. Still the
 *  same tables and the same counting rules — one writer discipline. */
export function recordDirect(db: Db, input: {
  userId: number | null; agentId?: number | null; conversationId?: number | null;
  taskType: UsageTaskType; status: TerminalStatus;
  provider?: string; model?: string | null;
  promptTokens?: number | null; completionTokens?: number | null;
  routingReason?: string | null; attempts?: AttemptRecord[];
}): string {
  const requestId = randomUUID();
  db.exec('BEGIN IMMEDIATE');
  try {
    const cost = computeCostMicrousd(input.model ?? null, input.promptTokens ?? null, input.completionTokens ?? null);
    db.prepare(`INSERT INTO ai_usage
      (request_id, client_message_id, user_id, agent_id, conversation_id, task_type, status,
       final_provider, final_model, prompt_tokens, completion_tokens, cost_microusd, routing_reason, completed_at)
      VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`)
      .run(requestId, input.userId, input.agentId ?? null, input.conversationId ?? null,
        input.taskType, input.status, input.provider ?? 'gemini', input.model ?? null,
        input.promptTokens ?? null, input.completionTokens ?? null, cost, input.routingReason ?? null);
    insertAttempts(db, requestId, input.attempts ?? []);
    if (input.attempts?.length) recordFallbackEvents(db, requestId, input.userId, input.attempts);
    db.exec('COMMIT');
    return requestId;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* no transaction open */ }
    throw e;
  }
}

/* ---------------- summaries for users + owner ------------------------- */
export function getUsageSummary(db: Db, userId: number) {
  const dayStart = dhakaDayStartUtc();
  const today = db.prepare(`SELECT
      COUNT(*) AS requests,
      COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
      COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
      COALESCE(SUM(cost_microusd), 0) AS cost_microusd
    FROM ai_usage WHERE user_id = ? AND task_type = 'chat' AND status = 'ok' AND created_at >= ?`)
    .get(userId, dayStart) as unknown as { requests: number; prompt_tokens: number; completion_tokens: number; cost_microusd: number };
  const committed = countQuotaCommitted(db, userId);
  const used = countQuotaUsed(db, userId);
  const cap = getAiLimits(db).dailyCap;
  const last30 = db.prepare(`SELECT
      COUNT(*) AS requests,
      COALESCE(SUM(prompt_tokens), 0) + COALESCE(SUM(completion_tokens), 0) AS tokens
    FROM ai_usage WHERE user_id = ? AND task_type = 'chat' AND status = 'ok' AND created_at >= datetime('now', '-30 days')`)
    .get(userId) as unknown as { requests: number; tokens: number };
  const byModel = db.prepare(`SELECT final_model AS model, COUNT(*) AS requests,
      COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens, COALESCE(SUM(completion_tokens), 0) AS completion_tokens
    FROM ai_usage WHERE user_id = ? AND task_type = 'chat' AND status = 'ok' AND created_at >= datetime('now', '-30 days')
    GROUP BY final_model ORDER BY requests DESC`)
    .all(userId) as unknown as Array<{ model: string | null; requests: number; prompt_tokens: number; completion_tokens: number }>;
  return {
    today: {
      requests: today.requests, promptTokens: today.prompt_tokens,
      completionTokens: today.completion_tokens, costMicrousd: today.cost_microusd,
    },
    quota: {
      cap, used, inProgress: committed - used,
      remaining: cap > 0 ? Math.max(0, cap - committed) : null,
    },
    last30Days: { requests: last30.requests, tokens: last30.tokens },
    byModel: byModel.map((m) => ({ model: m.model, requests: m.requests, promptTokens: m.prompt_tokens, completionTokens: m.completion_tokens })),
  };
}

/** Phase 2 Control Center v1: owner usage analytics over a window.
 *  Request-row counting rules (§B1) — attempts are never summed. */
export function getOwnerAnalytics(db: Db, days = 30) {
  const since = `-${Math.max(1, Math.min(365, Math.floor(days)))} days`;
  const totals = db.prepare(`SELECT
      COUNT(*) AS requests,
      SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok,
      SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errors,
      SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
      COALESCE(SUM(CASE WHEN status = 'ok' THEN COALESCE(prompt_tokens, 0) + COALESCE(completion_tokens, 0) ELSE 0 END), 0) AS tokens,
      COALESCE(SUM(CASE WHEN status = 'ok' THEN COALESCE(cost_microusd, 0) ELSE 0 END), 0) AS cost_microusd,
      COUNT(DISTINCT user_id) AS active_users
    FROM ai_usage WHERE created_at >= datetime('now', ?)`)
    .get(since) as unknown as { requests: number; ok: number | null; errors: number | null; cancelled: number | null; tokens: number; cost_microusd: number; active_users: number };
  const byModel = db.prepare(`SELECT COALESCE(final_model, 'unknown') AS model, COALESCE(final_provider, 'unknown') AS provider,
      COUNT(*) AS requests,
      COALESCE(SUM(COALESCE(prompt_tokens, 0) + COALESCE(completion_tokens, 0)), 0) AS tokens,
      COALESCE(SUM(COALESCE(cost_microusd, 0)), 0) AS cost_microusd
    FROM ai_usage WHERE created_at >= datetime('now', ?) AND status = 'ok'
    GROUP BY final_model, final_provider ORDER BY requests DESC`)
    .all(since) as unknown as Array<Record<string, unknown>>;
  const byDay = db.prepare(`SELECT date(created_at, '+6 hours') AS day, COUNT(*) AS requests,
      SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok
    FROM ai_usage WHERE created_at >= datetime('now', ?) GROUP BY day ORDER BY day ASC`)
    .all(since) as unknown as Array<Record<string, unknown>>;
  const topUsers = db.prepare(`SELECT user_id, COUNT(*) AS requests,
      COALESCE(SUM(COALESCE(prompt_tokens, 0) + COALESCE(completion_tokens, 0)), 0) AS tokens
    FROM ai_usage WHERE created_at >= datetime('now', ?) AND status = 'ok' AND user_id IS NOT NULL
    GROUP BY user_id ORDER BY requests DESC LIMIT 10`)
    .all(since) as unknown as Array<Record<string, unknown>>;
  const fb = db.prepare(`SELECT COUNT(*) AS c FROM fallback_events WHERE created_at >= datetime('now', ?)`)
    .get(since) as unknown as { c: number };
  return {
    days,
    totals: {
      requests: totals.requests, ok: totals.ok ?? 0, errors: totals.errors ?? 0,
      cancelled: totals.cancelled ?? 0, tokens: totals.tokens,
      costMicrousd: totals.cost_microusd, activeUsers: totals.active_users,
    },
    byModel, byDay, topUsers,
    fallbackEvents: fb.c,
  };
}

export function getOwnerUsageTotals(db: Db) {
  const dayStart = dhakaDayStartUtc();
  const row = db.prepare(`SELECT
      SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok,
      SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errors,
      SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
      COALESCE(SUM(CASE WHEN status = 'ok' THEN COALESCE(prompt_tokens, 0) + COALESCE(completion_tokens, 0) ELSE 0 END), 0) AS tokens,
      COALESCE(SUM(CASE WHEN status = 'ok' THEN COALESCE(cost_microusd, 0) ELSE 0 END), 0) AS cost_microusd
    FROM ai_usage WHERE created_at >= ?`)
    .get(dayStart) as unknown as { ok: number | null; errors: number | null; cancelled: number | null; tokens: number; cost_microusd: number };
  return {
    todayOk: row.ok ?? 0, todayErrors: row.errors ?? 0, todayCancelled: row.cancelled ?? 0,
    todayTokens: row.tokens, todayCostMicrousd: row.cost_microusd,
  };
}
