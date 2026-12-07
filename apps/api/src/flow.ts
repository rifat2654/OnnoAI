/**
 * Phase 7 — Onno Flow: workflow engine, notifications, reminders.
 * Step A (engine core) extends it in place — see
 * ~/workspace/onno-flow-audit/STEPA_PROGRESS.md for the design record.
 *
 * Workflows are ordered step lists stored as JSON. Step types:
 *   ai        — a real model call (optionally through one of the
 *               user's agents), prompt supports {{input}} / {{stepN}};
 *               optional retries (on provider errors) and timeoutMs
 *   tool      — a Phase 6 runtime tool, executed for real; optional
 *               retries (on ok:false results) and timeoutMs
 *   condition — branch on a text match: when false, run elseSteps if
 *               present (then continue), else onFalse 'stop' (default,
 *               the original behaviour: end cleanly with a note) or
 *               'continue'
 *   notify    — sends the owner a notification (in-app + Telegram
 *               when their notification preference is on)
 *   approval  — pauses the run (status waiting_approval) until the
 *               owner approves or rejects it; expires after
 *               timeoutHours (default 72) via the maintenance sweep
 *   delay     — pauses the run (status waiting_delay + wake_at) for
 *               `minutes`; the maintenance sweep resumes it — never a
 *               blocking sleep
 *   email     — (Step B) sends a real email through the platform
 *               mailer (Brevo/SMTP) to the step's recipient, or to
 *               the workflow owner's account email when no recipient
 *               is set; fails honestly when email is not configured
 *               or the send fails — never a fake "sent"
 *   http      — (Step B) a real HTTPS request via the SSRF-guarded
 *               client in flowHttp.ts (public addresses only, DNS
 *               pinned, no redirects, 10s timeout, capped body); the
 *               status + body land in the run context
 * Runs persist after every step, so pauses, resumes and retries are
 * real state, not memory. Every step execution is also logged to
 * workflow_run_steps. Runs can be cancelled between steps, and
 * trigger calls may carry an Idempotency-Key so a duplicate call
 * returns the existing run instead of starting a new one.
 * Triggers: manual, schedule (interval, or daily/weekly/monthly at a
 * local time in an IANA timezone), and webhook (an unguessable
 * per-workflow token URL, looked up by its SHA-256 hash, rate-limited,
 * with an optional HMAC signature secret).
 *
 * Quota (Step A): the Agents plans' `automations` quota is the maximum
 * number of simultaneously ENABLED workflows. It gates workflow
 * creation and enabling; scheduled/webhook runs of non-grandfathered
 * workflows are blocked when the owner is over cap or not entitled.
 * Manual runs are never blocked (the owner's explicit action), and
 * workflows that predate the quota (quota_exempt = 1, backfilled by
 * the migration) always run. AI-step usage is recorded in the shared
 * ai_usage ledger via recordDirect (taskType 'automation'), as before.
 *
 * Notifications are stored in-app always; Telegram delivery goes
 * through an injected sender (wired in index.ts to the bot) and only
 * when the user's saved notification preference is ON — which makes
 * the Phase 1 preference real.
 */
import { randomBytes, createHash } from 'node:crypto';
import type { Db } from './db.js';
import { getAgent, canAccessAgent, getSystemAgent } from './db.js';
import { getSettings } from './accountInfo.js';
import { engineComplete } from './ai/engine.js';
import { recordDirect, getAiLimits, countQuotaUsed } from './usage.js';
import { runTool, validTools, TOOL_CATALOG } from './tools.js';
import { searchStatus } from './search.js';
import { agentEntitlement, startTrialIfEligible, type AgentEntitlement } from './agentBilling.js';
import { sendMail, mailerConfigured } from './mailer.js';
import { getAccountByUserId, validEmail } from './auth.js';
import { listCredentials, vaultConfigured, VAULT_PROVIDERS } from './vault.js';
import { flowHttpRequest, type FlowHttpImpl } from './flowHttp.js';

export interface Workflow {
  id: number; user_id: number; name: string;
  trigger_type: 'manual' | 'schedule' | 'webhook';
  trigger_config: string; steps_json: string; enabled: number;
  next_run_at: string | null; created_at: string; updated_at: string;
  token_hash: string | null; quota_exempt: number;
  /** Computed by listWorkflows (Step D sort/display); absent on rows
   *  fetched any other way. */
  run_count?: number;
}
export interface WorkflowRun {
  id: number; workflow_id: number; user_id: number; status: string;
  trigger: string; step_index: number; context_json: string;
  error: string | null; started_at: string; finished_at: string | null;
  wake_at: string | null; idempotency_key: string | null;
}
export interface WorkflowRunStep {
  id: number; run_id: number; workflow_id: number; user_id: number;
  step_index: number; step_path: string; step_type: string; status: string;
  output: string | null; error: string | null; attempts: number;
  started_at: string; finished_at: string | null;
}
export type FlowStep =
  | { type: 'ai'; prompt: string; agentId?: number | null; retries?: number; timeoutMs?: number }
  | { type: 'tool'; tool: string; args?: Record<string, unknown>; retries?: number; timeoutMs?: number }
  | { type: 'condition'; text: string; inStep?: number; onFalse?: 'stop' | 'continue'; elseSteps?: FlowStep[] }
  | { type: 'notify'; text: string }
  | { type: 'approval'; timeoutHours?: number }
  | { type: 'delay'; minutes: number }
  | { type: 'email'; to?: string; subject: string; body: string }
  | { type: 'http'; method: 'GET' | 'POST' | 'PUT' | 'DELETE'; url: string; headers?: Record<string, string>; body?: string };

export const MAX_WORKFLOWS = 20;
export const MAX_STEPS = 10;
export const MAX_TOTAL_STEPS = 30;
export const MAX_ELSE_DEPTH = 2;
export const DEFAULT_APPROVAL_TIMEOUT_HOURS = 72;
export const STUCK_RUN_AFTER_MS = 60 * 60_000;
export const DEFAULT_TIMEZONE = 'Asia/Dhaka';

const optInt = (v: unknown, min: number, max: number): number | undefined =>
  Number.isInteger(v) ? Math.min(max, Math.max(min, Number(v))) : undefined;

export function validateSteps(input: unknown): { steps?: FlowStep[]; error?: string } {
  const budget = { remaining: MAX_TOTAL_STEPS };
  return validateStepList(input, 0, budget);
}

function validateStepList(input: unknown, depth: number, budget: { remaining: number }): { steps?: FlowStep[]; error?: string } {
  if (!Array.isArray(input) || !input.length) return { error: 'A workflow needs at least one step.' };
  if (input.length > MAX_STEPS) return { error: `At most ${MAX_STEPS} steps per workflow.` };
  const steps: FlowStep[] = [];
  for (const raw of input) {
    if (--budget.remaining < 0) return { error: `At most ${MAX_TOTAL_STEPS} steps in total (including else branches).` };
    const st = raw as Record<string, unknown>;
    switch (st?.type) {
      case 'ai': {
        if (typeof st.prompt !== 'string' || !st.prompt.trim()) return { error: 'An AI step needs a prompt.' };
        const step: Extract<FlowStep, { type: 'ai' }> = { type: 'ai', prompt: st.prompt.slice(0, 4000), agentId: Number.isInteger(st.agentId) ? Number(st.agentId) : null };
        const retries = optInt(st.retries, 0, 3); if (retries !== undefined) step.retries = retries;
        const timeoutMs = optInt(st.timeoutMs, 1000, 600_000); if (timeoutMs !== undefined) step.timeoutMs = timeoutMs;
        steps.push(step);
        break;
      }
      case 'tool': {
        if (typeof st.tool !== 'string' || !validTools([st.tool]).length) return { error: 'A tool step needs a valid tool.' };
        const step: Extract<FlowStep, { type: 'tool' }> = { type: 'tool', tool: st.tool, args: (st.args && typeof st.args === 'object') ? st.args as Record<string, unknown> : {} };
        const retries = optInt(st.retries, 0, 3); if (retries !== undefined) step.retries = retries;
        const timeoutMs = optInt(st.timeoutMs, 1000, 600_000); if (timeoutMs !== undefined) step.timeoutMs = timeoutMs;
        steps.push(step);
        break;
      }
      case 'condition': {
        if (typeof st.text !== 'string' || !st.text.trim()) return { error: 'A condition step needs the text to look for.' };
        const step: Extract<FlowStep, { type: 'condition' }> = { type: 'condition', text: st.text.slice(0, 200), inStep: Number.isInteger(st.inStep) ? Number(st.inStep) : undefined };
        if (st.onFalse !== undefined) {
          if (st.onFalse !== 'stop' && st.onFalse !== 'continue') return { error: "A condition's onFalse must be 'stop' or 'continue'." };
          step.onFalse = st.onFalse;
        }
        if (st.elseSteps !== undefined) {
          if (depth >= MAX_ELSE_DEPTH) return { error: 'Else branches are nested too deeply.' };
          const sub = validateStepList(st.elseSteps, depth + 1, budget);
          if (sub.error) return { error: sub.error };
          step.elseSteps = sub.steps;
        }
        steps.push(step);
        break;
      }
      case 'notify':
        if (typeof st.text !== 'string' || !st.text.trim()) return { error: 'A notify step needs a message.' };
        steps.push({ type: 'notify', text: st.text.slice(0, 1000) });
        break;
      case 'approval': {
        const step: Extract<FlowStep, { type: 'approval' }> = { type: 'approval' };
        const timeoutHours = optInt(st.timeoutHours, 1, 720); if (timeoutHours !== undefined) step.timeoutHours = timeoutHours;
        steps.push(step);
        break;
      }
      case 'delay': {
        const minutes = optInt(st.minutes, 1, 7 * 24 * 60);
        if (minutes === undefined) return { error: 'A delay step needs minutes between 1 and 10080.' };
        steps.push({ type: 'delay', minutes });
        break;
      }
      case 'email': {
        if (typeof st.subject !== 'string' || !st.subject.trim()) return { error: 'An email step needs a subject.' };
        if (typeof st.body !== 'string') return { error: 'An email step needs a body (it may be built from {{input}} / {{stepN}}).' };
        const step: Extract<FlowStep, { type: 'email' }> = { type: 'email', subject: st.subject.slice(0, 300), body: st.body.slice(0, 5000) };
        if (st.to !== undefined && st.to !== null && st.to !== '') {
          if (typeof st.to !== 'string') return { error: 'The email step recipient must be an email address.' };
          const to = st.to.trim().slice(0, 254);
          // A literal address is validated now; one containing a
          // {{template}} can only be validated after interpolation,
          // which the engine does at runtime before sending.
          if (to && !to.includes('{{') && !validEmail(to)) return { error: 'The email step recipient is not a valid email address.' };
          if (to) step.to = to;
        }
        steps.push(step);
        break;
      }
      case 'http': {
        if (typeof st.url !== 'string' || !st.url.trim()) return { error: 'An HTTP step needs a URL.' };
        const url = st.url.trim().slice(0, 2000);
        if (!url.includes('{{')) {
          // Literal URL: check the scheme now (the runtime guard
          // re-checks the interpolated URL before connecting anyway).
          if (/^http:\/\//i.test(url)) return { error: 'HTTP step URLs must use https:// — plain http:// is not allowed.' };
          try {
            const u = new URL(url);
            if (u.protocol !== 'https:') return { error: 'HTTP step URLs must use https://.' };
          } catch { return { error: 'The HTTP step URL is not a valid URL.' }; }
        } else if (/^http:\/\//i.test(url)) {
          return { error: 'HTTP step URLs must use https:// — plain http:// is not allowed.' };
        }
        const methodRaw = typeof st.method === 'string' ? st.method.toUpperCase() : 'GET';
        if (!['GET', 'POST', 'PUT', 'DELETE'].includes(methodRaw)) return { error: "An HTTP step method must be GET, POST, PUT or DELETE." };
        const step: Extract<FlowStep, { type: 'http' }> = { type: 'http', method: methodRaw as 'GET' | 'POST' | 'PUT' | 'DELETE', url };
        if (st.headers !== undefined && st.headers !== null) {
          if (typeof st.headers !== 'object' || Array.isArray(st.headers)) return { error: 'HTTP step headers must be an object of name: value pairs.' };
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(st.headers as Record<string, unknown>)) {
            if (typeof v !== 'string') return { error: 'HTTP step header values must be text.' };
            // The transport sets these itself; a user copy would be
            // wrong (host) or a lie (content-length).
            if (k.toLowerCase() === 'host' || k.toLowerCase() === 'content-length') continue;
            headers[k.slice(0, 100)] = v.slice(0, 1000);
            if (Object.keys(headers).length > 20) return { error: 'An HTTP step can send at most 20 headers.' };
          }
          if (Object.keys(headers).length) step.headers = headers;
        }
        if (st.body !== undefined && st.body !== null) {
          if (typeof st.body !== 'string') return { error: 'An HTTP step body must be text.' };
          step.body = st.body.slice(0, 20_000);
        }
        steps.push(step);
        break;
      }
      default:
        return { error: `Unknown step type: ${String(st?.type)}` };
    }
  }
  return { steps };
}

export function parseSteps(w: Workflow): FlowStep[] {
  try { return JSON.parse(w.steps_json) as FlowStep[]; } catch { return []; }
}
export function parseConfig(w: Workflow): Record<string, any> {
  try { return JSON.parse(w.trigger_config); } catch { return {}; }
}

/* ---------------- Trigger config + calendar math ---------------- */

export interface TriggerInput {
  triggerType?: string;
  intervalMinutes?: number;
  scheduleKind?: string;
  time?: string;
  timezone?: string;
  weekday?: number;
  dayOfMonth?: number;
  webhookSecret?: string | null;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtfFor(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    dtfCache.set(tz, f);
  }
  return f;
}
export function isValidTimezone(tz: string): boolean {
  try { dtfFor(tz); return true; } catch { return false; }
}
function localParts(tz: string, instant: Date): { y: number; mo: number; d: number; h: number; mi: number; s: number } {
  const parts: Record<string, number> = {};
  for (const p of dtfFor(tz).formatToParts(instant)) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  return { y: parts.year, mo: parts.month, d: parts.day, h: parts.hour % 24, mi: parts.minute, s: parts.second };
}
/** Offset (local − UTC) of `tz` at `instant`, in ms. */
function tzOffsetMs(tz: string, instant: Date): number {
  const p = localParts(tz, instant);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}
/** The UTC instant whose wall-clock time in `tz` is y-mo-d h:mi. */
function zonedToUtcMs(tz: string, y: number, mo: number, d: number, h: number, mi: number): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const t1 = guess - tzOffsetMs(tz, new Date(guess));
  const t2 = guess - tzOffsetMs(tz, new Date(t1));
  return t2;
}
function addLocalDays(y: number, mo: number, d: number, days: number): { y: number; mo: number; d: number } {
  const t = new Date(Date.UTC(y, mo - 1, d + days));
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
function daysInMonth(y: number, mo: number): number {
  return new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** Next fire time (ISO UTC) for a calendar schedule config, strictly
 *  after `from`. Because it is always computed from `from`, a scheduler
 *  that was down across several occurrences fires ONCE and re-bases —
 *  never a catch-up burst. */
export function computeNextRunAt(cfg: Record<string, any>, from: Date = new Date()): string {
  const tz = typeof cfg.timezone === 'string' && isValidTimezone(cfg.timezone) ? cfg.timezone : DEFAULT_TIMEZONE;
  const [hh, mm] = String(cfg.time ?? '09:00').split(':').map((n) => Number(n));
  const h = Number.isInteger(hh) && hh >= 0 && hh < 24 ? hh : 9;
  const mi = Number.isInteger(mm) && mm >= 0 && mm < 60 ? mm : 0;
  const lp = localParts(tz, from);
  if (cfg.scheduleKind === 'daily') {
    let cand = zonedToUtcMs(tz, lp.y, lp.mo, lp.d, h, mi);
    if (cand <= from.getTime()) {
      const n = addLocalDays(lp.y, lp.mo, lp.d, 1);
      cand = zonedToUtcMs(tz, n.y, n.mo, n.d, h, mi);
    }
    return new Date(cand).toISOString();
  }
  if (cfg.scheduleKind === 'weekly') {
    const weekday = Number.isInteger(cfg.weekday) ? Math.min(6, Math.max(0, Number(cfg.weekday))) : 1;
    for (let k = 0; k <= 7; k++) {
      const date = addLocalDays(lp.y, lp.mo, lp.d, k);
      if (new Date(Date.UTC(date.y, date.mo - 1, date.d)).getUTCDay() !== weekday) continue;
      const cand = zonedToUtcMs(tz, date.y, date.mo, date.d, h, mi);
      if (cand > from.getTime()) return new Date(cand).toISOString();
    }
    // Unreachable in practice (k = 7 always yields a future slot).
    const n = addLocalDays(lp.y, lp.mo, lp.d, 7);
    return new Date(zonedToUtcMs(tz, n.y, n.mo, n.d, h, mi)).toISOString();
  }
  if (cfg.scheduleKind === 'monthly') {
    const dom = Number.isInteger(cfg.dayOfMonth) ? Math.min(31, Math.max(1, Number(cfg.dayOfMonth))) : 1;
    for (let k = 0; k <= 2; k++) {
      const base = new Date(Date.UTC(lp.y, lp.mo - 1 + k, 1));
      const y = base.getUTCFullYear(); const mo = base.getUTCMonth() + 1;
      const day = Math.min(dom, daysInMonth(y, mo));
      const cand = zonedToUtcMs(tz, y, mo, day, h, mi);
      if (cand > from.getTime()) return new Date(cand).toISOString();
    }
  }
  // Interval (legacy + fallback).
  const mins = Math.min(24 * 60, Math.max(5, Number(cfg.intervalMinutes ?? 60)));
  return new Date(from.getTime() + mins * 60_000).toISOString();
}

/** Build the trigger_config + next_run_at for a trigger type, merging
 *  over an existing config (so edits keep the webhook token, etc.).
 *  Throws Error with a user-facing message on invalid input. */
export function buildTriggerConfig(existing: Record<string, any> | null, triggerType: string, input: TriggerInput, now: Date = new Date()): { config: Record<string, unknown>; nextRunAt: string | null } {
  const ex = existing ?? {};
  if (triggerType === 'webhook') {
    const config: Record<string, unknown> = { token: typeof ex.token === 'string' && ex.token ? ex.token : randomBytes(16).toString('hex') };
    if (input.webhookSecret === null) {
      // explicitly cleared
    } else if (typeof input.webhookSecret === 'string') {
      const s = input.webhookSecret.trim();
      if (s.length < 8 || s.length > 200) throw new Error('A webhook secret must be 8–200 characters.');
      config.hmacSecret = s;
    } else if (typeof ex.hmacSecret === 'string') {
      config.hmacSecret = ex.hmacSecret;
    }
    return { config, nextRunAt: null };
  }
  if (triggerType === 'schedule') {
    const kind = typeof input.scheduleKind === 'string' ? input.scheduleKind
      : typeof ex.scheduleKind === 'string' ? ex.scheduleKind : 'interval';
    if (kind === 'interval' || !['daily', 'weekly', 'monthly'].includes(kind)) {
      const mins = Math.min(24 * 60, Math.max(5, Math.floor(input.intervalMinutes ?? ex.intervalMinutes ?? 60)));
      const config = { scheduleKind: 'interval', intervalMinutes: mins };
      return { config, nextRunAt: new Date(now.getTime() + mins * 60_000).toISOString() };
    }
    const time = typeof input.time === 'string' ? input.time : typeof ex.time === 'string' ? ex.time : '09:00';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Schedule time must be HH:MM (24-hour).');
    const timezone = typeof input.timezone === 'string' ? input.timezone : typeof ex.timezone === 'string' ? ex.timezone : DEFAULT_TIMEZONE;
    if (!isValidTimezone(timezone)) throw new Error(`Unknown timezone: ${timezone}`);
    const config: Record<string, unknown> = { scheduleKind: kind, time, timezone };
    if (kind === 'weekly') config.weekday = optInt(input.weekday ?? ex.weekday, 0, 6) ?? 1;
    if (kind === 'monthly') config.dayOfMonth = optInt(input.dayOfMonth ?? ex.dayOfMonth, 1, 31) ?? 1;
    return { config, nextRunAt: computeNextRunAt(config, now) };
  }
  return { config: {}, nextRunAt: null };
}

export function hashHookToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/* ---------------- Quota (automations) ---------------- */

export class FlowQuotaError extends Error {
  code = 'FLOW_QUOTA';
  constructor(message: string) { super(message); this.name = 'FlowQuotaError'; }
}

export interface FlowQuotaInfo {
  entitlement: AgentEntitlement;
  /** Max simultaneously enabled workflows; null = unlimited (owner). */
  limit: number | null;
  enabledCount: number;
}

function flowUser(db: Db, userId: number): { id: number; telegram_id: number | null } {
  return (db.prepare('SELECT id, telegram_id FROM users WHERE id = ?').get(userId) as { id: number; telegram_id: number | null } | undefined)
    ?? { id: userId, telegram_id: null };
}

/** Resolve the owner's Agents entitlement for Flow purposes. With
 *  `activate`, a first-time user starts the standard one-time trial —
 *  the same activation pattern Agents uses (never re-grants). */
export function flowQuotaInfo(db: Db, userId: number, activate: boolean): FlowQuotaInfo {
  if (activate) { try { startTrialIfEligible(db, userId); } catch { /* entitlement resolution must not break on trial bookkeeping */ } }
  const entitlement = agentEntitlement(db, flowUser(db, userId));
  const limit = entitlement.state === 'owner' ? null
    : entitlement.plan ? entitlement.plan.quotas.automations : 0;
  const row = db.prepare('SELECT COUNT(*) AS c FROM workflows WHERE user_id = ? AND enabled = 1').get(userId) as unknown as { c: number };
  return { entitlement, limit, enabledCount: row.c };
}

function quotaMessage(info: FlowQuotaInfo): string {
  if (!info.entitlement.canUse) {
    return 'Your plan does not currently include automations (your trial or subscription has ended). Existing workflows keep running.';
  }
  return `Your plan allows up to ${info.limit} enabled workflows (automations) and you already have ${info.enabledCount} enabled. Disable or delete one first.`;
}

/** Gate for creating a NEW workflow (it starts enabled). */
export function assertCanCreateWorkflow(db: Db, userId: number): FlowQuotaInfo {
  const info = flowQuotaInfo(db, userId, true);
  if (info.limit !== null && info.enabledCount >= info.limit) throw new FlowQuotaError(quotaMessage(info));
  return info;
}

/** Gate for enabling an existing (currently disabled) workflow. */
export function assertCanEnableWorkflow(db: Db, userId: number, workflowId: number): FlowQuotaInfo {
  const info = flowQuotaInfo(db, userId, true);
  if (info.limit === null) return info;
  const row = db.prepare('SELECT COUNT(*) AS c FROM workflows WHERE user_id = ? AND enabled = 1 AND id != ?').get(userId, workflowId) as unknown as { c: number };
  if (row.c >= info.limit) throw new FlowQuotaError(quotaMessage(info));
  return info;
}

/** Run gate. Manual runs (and retries — the same explicit owner action)
 *  are never blocked. Scheduled/webhook runs of grandfathered workflows
 *  (quota_exempt = 1) always run. Otherwise the owner must be entitled
 *  and not over the enabled-workflow cap. */
export function flowRunGate(db: Db, w: Workflow, trigger: string): { allowed: boolean; reason?: string } {
  if (trigger === 'manual' || trigger === 'retry') return { allowed: true };
  if (Number(w.quota_exempt) === 1) return { allowed: true };
  const info = flowQuotaInfo(db, w.user_id, false);
  if (info.limit === null) return { allowed: true };
  if (!info.entitlement.canUse) return { allowed: false, reason: 'not_entitled' };
  if (info.enabledCount > info.limit) return { allowed: false, reason: 'over_cap' };
  return { allowed: true };
}

/* ---------------- Workflow CRUD ---------------- */

export interface WorkflowInput extends TriggerInput { name: string; triggerType: string; steps: FlowStep[] }

export function createWorkflow(db: Db, userId: number, input: WorkflowInput): Workflow {
  const count = db.prepare('SELECT COUNT(*) AS c FROM workflows WHERE user_id = ?').get(userId) as unknown as { c: number };
  if (count.c >= MAX_WORKFLOWS) throw new Error(`You can have at most ${MAX_WORKFLOWS} workflows.`);
  const triggerType = ['manual', 'schedule', 'webhook'].includes(input.triggerType) ? input.triggerType : 'manual';
  const { config, nextRunAt } = buildTriggerConfig(null, triggerType, input);
  const tokenHash = triggerType === 'webhook' ? hashHookToken(String(config.token)) : null;
  const r = db.prepare('INSERT INTO workflows (user_id, name, trigger_type, trigger_config, steps_json, next_run_at, token_hash, quota_exempt) VALUES (?, ?, ?, ?, ?, ?, ?, 0)')
    .run(userId, input.name.trim().slice(0, 80), triggerType, JSON.stringify(config), JSON.stringify(input.steps), nextRunAt, tokenHash);
  return db.prepare('SELECT * FROM workflows WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as Workflow;
}
export function listWorkflows(db: Db, userId: number): Workflow[] {
  return db.prepare(`SELECT w.*, (SELECT COUNT(*) FROM workflow_runs r WHERE r.workflow_id = w.id) AS run_count
    FROM workflows w WHERE w.user_id = ? ORDER BY w.updated_at DESC`).all(userId) as unknown as Workflow[];
}
export function getWorkflow(db: Db, userId: number, id: number): Workflow | null {
  return (db.prepare('SELECT * FROM workflows WHERE id = ? AND user_id = ?').get(id, userId) as unknown as Workflow) ?? null;
}

export interface WorkflowPatch extends TriggerInput {
  name?: string;
  steps?: FlowStep[];
  enabled?: boolean;
  /** Set true when any trigger field (or triggerType) is being changed. */
  triggerChanged?: boolean;
}

export function updateWorkflow(db: Db, userId: number, id: number, patch: WorkflowPatch): Workflow | null {
  const w = getWorkflow(db, userId, id);
  if (!w) return null;
  let name = w.name;
  if (patch.name !== undefined) {
    name = patch.name.trim().slice(0, 80);
    if (!name) throw new Error('Give the workflow a name.');
  }
  let stepsJson = w.steps_json;
  if (patch.steps !== undefined) {
    const v = validateSteps(patch.steps);
    if (v.error) throw new Error(v.error);
    stepsJson = JSON.stringify(v.steps);
  }
  let enabled = w.enabled;
  if (patch.enabled !== undefined && Boolean(patch.enabled) !== Boolean(w.enabled)) {
    if (patch.enabled) {
      assertCanEnableWorkflow(db, userId, id); // throws FlowQuotaError when at cap / not entitled
      enabled = 1;
    } else {
      enabled = 0;
    }
  }
  let triggerType = w.trigger_type;
  let configJson = w.trigger_config;
  let nextRunAt = w.next_run_at;
  let tokenHash = w.token_hash;
  if (patch.triggerChanged) {
    triggerType = (['manual', 'schedule', 'webhook'].includes(String(patch.triggerType)) ? String(patch.triggerType) : w.trigger_type) as Workflow['trigger_type'];
    const built = buildTriggerConfig(parseConfig(w), triggerType, patch);
    configJson = JSON.stringify(built.config);
    nextRunAt = built.nextRunAt;
    tokenHash = triggerType === 'webhook' ? hashHookToken(String(built.config.token)) : null;
  } else if (enabled === 1 && w.enabled === 0 && triggerType === 'schedule') {
    // Re-enabling a scheduled workflow whose slot has passed: re-base
    // to the next future occurrence instead of firing immediately.
    const cfg = parseConfig(w);
    if (!nextRunAt || nextRunAt <= new Date().toISOString()) nextRunAt = computeNextRunAt(cfg, new Date());
  }
  db.prepare(`UPDATE workflows SET name = ?, steps_json = ?, enabled = ?, trigger_type = ?, trigger_config = ?, next_run_at = ?, token_hash = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`)
    .run(name, stepsJson, enabled, triggerType, configJson, nextRunAt, tokenHash, id, userId);
  return getWorkflow(db, userId, id);
}

export function deleteWorkflow(db: Db, userId: number, id: number): boolean {
  const w = getWorkflow(db, userId, id);
  if (!w) return false;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM workflow_run_steps WHERE workflow_id = ?').run(id);
    db.prepare('DELETE FROM workflow_runs WHERE workflow_id = ?').run(id);
    db.prepare('DELETE FROM workflows WHERE id = ? AND user_id = ?').run(id, userId);
    db.exec('COMMIT');
    return true;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* already closed */ }
    throw e;
  }
}

export function findWorkflowByToken(db: Db, token: string): Workflow | null {
  const byHash = db.prepare("SELECT * FROM workflows WHERE trigger_type = 'webhook' AND enabled = 1 AND token_hash = ?")
    .get(hashHookToken(token)) as unknown as Workflow | undefined;
  if (byHash) return byHash;
  // Legacy fallback: a row the migration could not backfill (unparseable
  // config). Find it by the old scan once and backfill its hash.
  const rows = db.prepare("SELECT * FROM workflows WHERE trigger_type = 'webhook' AND enabled = 1").all() as unknown as Workflow[];
  const found = rows.find((w) => parseConfig(w).token === token) ?? null;
  if (found && !found.token_hash) {
    db.prepare('UPDATE workflows SET token_hash = ? WHERE id = ?').run(hashHookToken(token), found.id);
    found.token_hash = hashHookToken(token);
  }
  return found;
}

/* ---------------- Integrations directory (Step B) ---------------- */

export interface FlowIntegrationConnection { id: number; label: string; secretHint: string; lastUsedAt: string | null }
export interface FlowIntegration {
  id: string;
  name: string;
  kind: 'action' | 'connector';
  /** Honest live state: for actions, whether the capability is
   *  usable on this server; for connectors, whether the user has a
   *  credential saved in the vault — the platform's existing
   *  definition of a connection (the Agents routes return saved
   *  credentials as `connections`). Live verification of a saved
   *  credential stays with the per-connector test routes; nothing
   *  here decrypts or re-verifies. */
  connected: boolean;
  /** Whether a Flow step can actually use this today. */
  flowUsable: boolean;
  detail: string;
  connections?: FlowIntegrationConnection[];
}

/** The data source for the Step D integrations UI: everything a Flow
 *  step can use, with its real per-user state. Read-only; metadata
 *  only — no credential value ever leaves the vault. */
export function flowIntegrations(db: Db, userId: number): { vaultConfigured: boolean; integrations: FlowIntegration[] } {
  const integrations: FlowIntegration[] = [];
  const mailReady = mailerConfigured();
  integrations.push({
    id: 'email', name: 'Email (send)', kind: 'action',
    connected: mailReady, flowUsable: true,
    detail: mailReady
      ? 'Email sending is configured on this server — the Email step can send.'
      : 'Email sending is not configured on this server yet — the Email step will fail until the server owner sets up the email service.',
  });
  integrations.push({
    id: 'http', name: 'HTTP request', kind: 'action',
    connected: true, flowUsable: true,
    detail: 'Built in — the HTTP step can call public https APIs. Private, loopback and reserved addresses are blocked for safety, and redirects are not followed.',
  });
  const creds = listCredentials(db, userId);
  const lookupNote = 'Usable in Flow today through the existing lookup tool steps.';
  for (const providerId of ['woocommerce', 'meta', 'shopify', 'tiktok', 'whatsapp']) {
    const def = VAULT_PROVIDERS.find((p) => p.id === providerId);
    const mine = creds.filter((c) => c.provider === providerId);
    const isWhatsApp = providerId === 'whatsapp';
    integrations.push({
      id: providerId,
      name: def?.name ?? providerId,
      kind: 'connector',
      connected: mine.length > 0,
      flowUsable: !isWhatsApp,
      detail: isWhatsApp
        ? 'Credential state only — no Flow step can send WhatsApp messages yet, so this connection cannot be used by a workflow today.'
        : lookupNote,
      connections: mine.map((c) => ({ id: c.id, label: c.label, secretHint: c.secretHint, lastUsedAt: c.lastUsedAt })),
    });
  }
  return { vaultConfigured: vaultConfigured(), integrations };
}

/* ---------------- AI Flow Builder (Step C) ---------------- */

/** Typed failure for the AI builder: the route maps it to
 *  { error, code? } with this HTTP status — the FlowQuotaError
 *  pattern, extended with a status because the builder can fail
 *  with 429 (quota), 422 (invalid draft) or 502 (provider). */
export class AiBuildError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'AiBuildError';
    this.status = status;
    this.code = code;
  }
}

/** A validated workflow draft in exactly the shape POST
 *  /api/workflows accepts, so the client can review/edit it and
 *  submit it unchanged. A draft is NEVER persisted by the builder. */
export interface FlowDraft {
  name: string;
  triggerType: 'manual' | 'schedule' | 'webhook';
  scheduleKind?: string;
  time?: string;
  timezone?: string;
  weekday?: number;
  dayOfMonth?: number;
  intervalMinutes?: number;
  steps: FlowStep[];
}

/** The strict builder prompt. The tool list is rendered from
 *  TOOL_CATALOG itself, so the schema the model is told about can
 *  never drift from the tools that actually exist. */
function aiBuildSystemPrompt(): string {
  const tools = TOOL_CATALOG.map((t) => `  - "${t.id}": ${t.description} Args example: ${t.argsHint}`).join('\n');
  return [
    'You design Onno Flow workflows. Reply with ONLY a JSON object in exactly this shape — no prose, no explanation, no markdown fences:',
    '{"name": "<short workflow name>", "triggerType": "manual", "steps": [ ... ]}',
    '',
    'TRIGGER — "triggerType" is one of "manual", "schedule", "webhook":',
    '- manual: no extra fields.',
    '- webhook: no extra fields (the webhook URL is created when the user saves the workflow).',
    '- schedule: add "scheduleKind": "interval" | "daily" | "weekly" | "monthly".',
    '  - interval: add "intervalMinutes" (number, 5–1440).',
    '  - daily / weekly / monthly: add "time" ("HH:MM", 24-hour) and "timezone" (IANA name; default "Asia/Dhaka"). weekly also adds "weekday" (0–6, 0 = Sunday). monthly also adds "dayOfMonth" (1–31).',
    '',
    'STEPS — 1 to 10 steps, executed in order. Each step is an object with a "type":',
    '- {"type": "ai", "prompt": "..."} — an AI writes or answers. The prompt may embed {{input}} (what the run was started with) and {{stepN}} (the output of step N, 1-based). Optional "retries" (0–3) and "timeoutMs" (1000–600000).',
    '- {"type": "tool", "tool": "<tool id>", "args": {...}} — runs a real tool. Optional "retries" and "timeoutMs" as above. Tool ids (use ONLY these):',
    tools,
    '- {"type": "condition", "text": "...", "inStep": <optional step number>, "onFalse": "stop" | "continue", "elseSteps": [...]} — checks whether "text" appears in the run input plus all previous step outputs (or only in step inStep\'s output). If it does not appear: "elseSteps" (a nested list of steps in this same format) runs when present; otherwise the workflow stops cleanly ("stop", the default) or carries on ("continue").',
    '- {"type": "notify", "text": "..."} — sends the workflow owner a notification. {{input}} / {{stepN}} allowed.',
    '- {"type": "approval", "timeoutHours": 72} — pauses the run until the owner approves or rejects it. "timeoutHours" is optional (1–720, default 72).',
    '- {"type": "delay", "minutes": 30} — pauses the run for that many minutes (1–10080), then continues automatically.',
    '- {"type": "email", "to": "optional address", "subject": "...", "body": "..."} — sends a real email. Omit "to" to email the workflow owner. {{input}} / {{stepN}} allowed in subject and body.',
    '- {"type": "http", "method": "GET", "url": "https://...", "headers": {"Name": "value"}, "body": "..."} — calls a public https API; the step output is "HTTP <status>" plus the response body. Only https:// URLs; private or loopback addresses are blocked. "headers" and "body" are optional.',
    '',
    'RULES:',
    '- Never invent step types or tool ids. Use the fewest steps that fully do the job.',
    '- Give the workflow a short, clear name (match the language of the request).',
    '- If the request cannot be done exactly with these steps, return the closest valid workflow instead of explaining.',
  ].join('\n');
}

/** Defensive JSON extraction: unwrap a ```json fence if present,
 *  then take the outermost {...} span, then parse. */
function parseDraftJson(text: string): { raw?: unknown; error?: string } {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) t = t.slice(start, end + 1);
  try { return { raw: JSON.parse(t) }; } catch { return { error: 'The AI reply was not valid JSON.' }; }
}

function numOrUndef(v: unknown): number | undefined {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : undefined;
}

/** Validate + normalize a draft's trigger through the SAME
 *  buildTriggerConfig that workflow creation/update use — bad
 *  HH:MM, unknown timezones etc. surface with the platform's own
 *  messages. The normalized fields are read back out of the built
 *  config, so a calendar draft always carries its timezone
 *  (default Asia/Dhaka) and clamped weekday/dayOfMonth. */
function validateDraftTrigger(o: Record<string, unknown>): { trigger?: Partial<FlowDraft>; error?: string } {
  const nested = (o.trigger && typeof o.trigger === 'object' && !Array.isArray(o.trigger))
    ? o.trigger as Record<string, unknown> : {};
  const src: Record<string, unknown> = { ...o, ...nested };
  const typeRaw = String(src.triggerType ?? src.type ?? 'manual');
  if (!['manual', 'schedule', 'webhook'].includes(typeRaw)) {
    return { error: `The draft has an unknown trigger type: ${typeRaw}` };
  }
  const triggerType = typeRaw as FlowDraft['triggerType'];
  // A model-supplied webhook secret/token is dropped on purpose:
  // the token is minted by createWorkflow when the user saves.
  if (triggerType !== 'schedule') return { trigger: { triggerType } };
  const input: TriggerInput = {
    scheduleKind: typeof src.scheduleKind === 'string' ? src.scheduleKind : undefined,
    time: typeof src.time === 'string' ? src.time : undefined,
    timezone: typeof src.timezone === 'string' ? src.timezone : undefined,
    weekday: numOrUndef(src.weekday),
    dayOfMonth: numOrUndef(src.dayOfMonth),
    intervalMinutes: numOrUndef(src.intervalMinutes),
  };
  let built: ReturnType<typeof buildTriggerConfig>;
  try {
    built = buildTriggerConfig(null, 'schedule', input);
  } catch (e: any) {
    return { error: String(e?.message ?? 'The draft schedule is invalid.') };
  }
  const cfg = built.config as Record<string, unknown>;
  const trigger: Partial<FlowDraft> = { triggerType, scheduleKind: String(cfg.scheduleKind) };
  if (cfg.scheduleKind === 'interval') {
    trigger.intervalMinutes = Number(cfg.intervalMinutes);
  } else {
    trigger.time = String(cfg.time);
    trigger.timezone = String(cfg.timezone);
    if (cfg.scheduleKind === 'weekly') trigger.weekday = Number(cfg.weekday);
    if (cfg.scheduleKind === 'monthly') trigger.dayOfMonth = Number(cfg.dayOfMonth);
  }
  return { trigger };
}

/** The builder has no knowledge of the user's agents, so an
 *  invented agentId must never bind a draft to an arbitrary agent:
 *  drafts always use the platform default assistant (the user can
 *  edit the saved workflow later). */
function stripDraftAgentIds(steps: FlowStep[]): void {
  for (const s of steps) {
    if (s.type === 'ai') s.agentId = null;
    if (s.type === 'condition' && s.elseSteps) stripDraftAgentIds(s.elseSteps);
  }
}

function validateDraft(raw: unknown): { draft?: FlowDraft; error?: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'The draft is not a JSON object.' };
  const o = raw as Record<string, unknown>;
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, 80) : '';
  if (!name) return { error: 'The draft needs a workflow name.' };
  const v = validateSteps(o.steps);
  if (v.error) return { error: v.error };
  const t = validateDraftTrigger(o);
  if (t.error) return { error: t.error };
  stripDraftAgentIds(v.steps!);
  return { draft: { name, ...t.trigger, steps: v.steps! } as FlowDraft };
}

function collectDraftSteps(steps: FlowStep[], out: FlowStep[] = []): FlowStep[] {
  for (const s of steps) {
    out.push(s);
    if (s.type === 'condition' && s.elseSteps) collectDraftSteps(s.elseSteps, out);
  }
  return out;
}

/** Honest heads-ups for the review screen, computed from the
 *  validated draft against the Step B integrations state (plus the
 *  search layer's own configured checks). English, like every other
 *  Flow API string — localization lives in the Mini App client. */
export function draftWarnings(db: Db, userId: number, draft: FlowDraft): string[] {
  const warnings: string[] = [];
  const { integrations } = flowIntegrations(db, userId);
  const byId = new Map(integrations.map((i) => [i.id, i]));
  const all = collectDraftSteps(draft.steps);
  if (all.some((s) => s.type === 'email') && !byId.get('email')?.connected) {
    warnings.push(byId.get('email')!.detail);
  }
  const toolsUsed = new Set(all.filter((s) => s.type === 'tool').map((s) => (s as Extract<FlowStep, { type: 'tool' }>).tool));
  if (toolsUsed.has('store_lookup') && !byId.get('woocommerce')?.connected && !byId.get('shopify')?.connected) {
    warnings.push('This draft uses the Store lookup tool, but no store (WooCommerce or Shopify) is connected in your account — that step will report the store is not connected until you connect one.');
  }
  if (toolsUsed.has('social_lookup') && !byId.get('meta')?.connected) {
    warnings.push('This draft uses the Social lookup tool, but no Facebook/Instagram account is connected in your account — that step cannot read your Page or Instagram until you connect Meta.');
  }
  if (toolsUsed.has('social_lookup_tiktok') && !byId.get('tiktok')?.connected) {
    warnings.push('This draft uses the TikTok lookup tool, but no TikTok account is connected in your account — that step cannot read your TikTok profile until you connect it.');
  }
  if (toolsUsed.has('web_search') && !searchStatus().configured) {
    warnings.push('This draft uses Web search, but no search provider is configured on this server — that step will report web search is unavailable.');
  }
  if (toolsUsed.has('extract_url') && !(process.env.TAVILY_API_KEY ?? '').trim()) {
    warnings.push('This draft uses URL extraction, but it is not configured on this server (Tavily) — that step will report extraction is unavailable.');
  }
  if (draft.triggerType === 'webhook') {
    warnings.push('This workflow uses a webhook trigger — its unique webhook URL will be created when you save it.');
  }
  return warnings;
}

/**
 * Turn a plain-language request into a validated workflow DRAFT.
 * Never saves, never executes — the caller reviews/edits the draft
 * and saves it through POST /api/workflows.
 *
 * Quota: gated BEFORE any provider call by the identical predicate
 * the platform's other non-conversation AI endpoints use (app.ts
 * quotaGate: dailyCap vs countQuotaUsed), with the same 429 error
 * shape. Every generation call is recorded in the shared ai_usage
 * ledger via recordDirect taskType 'automation' — the path Flow ai
 * steps already use.
 *
 * Repair: a parse/validation failure earns exactly ONE retry whose
 * message carries the exact validation error; a second failure is
 * an honest 422. A provider throw is a 502, not a repair case.
 */
export async function generateWorkflowDraft(db: Db, userId: number, prompt: string): Promise<{ draft: FlowDraft; warnings: string[] }> {
  const limits = getAiLimits(db);
  if (limits.dailyCap > 0 && countQuotaUsed(db, userId) >= limits.dailyCap) {
    throw new AiBuildError(429, "You've reached today's message limit. It resets at midnight (Dhaka time).", 'QUOTA');
  }
  const systemPrompt = aiBuildSystemPrompt();
  let lastError = 'The AI did not return a workflow draft.';
  let previousText = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const routingReason = attempt === 0 ? 'flow_ai_build' : 'flow_ai_build_repair';
    const message = attempt === 0 ? prompt : [
      'Your previous answer was not a valid workflow draft.',
      `Validation error: ${lastError}`,
      'Your previous answer:',
      previousText.slice(0, 6000),
      'Reply with ONLY the corrected JSON object — no prose, no markdown fences.',
    ].join('\n');
    let r: Awaited<ReturnType<typeof engineComplete>>;
    try {
      r = await engineComplete(db, { systemPrompt, history: [], message, temperature: 0.2 });
    } catch {
      recordDirect(db, { userId, taskType: 'automation', status: 'error', routingReason });
      throw new AiBuildError(502, 'The AI could not generate a workflow draft just now. Please try again.');
    }
    recordDirect(db, {
      userId, taskType: 'automation', status: 'ok', provider: r.provider, model: r.model,
      promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null,
      routingReason,
    });
    previousText = r.text;
    const parsed = parseDraftJson(r.text);
    if (parsed.error) { lastError = parsed.error; continue; }
    const v = validateDraft(parsed.raw);
    if (v.draft) return { draft: v.draft, warnings: draftWarnings(db, userId, v.draft) };
    lastError = v.error!;
  }
  throw new AiBuildError(422, lastError);
}

/* ---------------- Notifications ---------------- */

type TelegramSender = (telegramId: number, text: string) => Promise<void>;
let telegramSender: TelegramSender | null = null;
export function setFlowNotifier(fn: TelegramSender | null): void { telegramSender = fn; }

export function notifyUser(db: Db, userId: number, note: { kind: string; title: string; body: string }): void {
  db.prepare('INSERT INTO notifications (user_id, kind, title, body) VALUES (?, ?, ?, ?)')
    .run(userId, note.kind.slice(0, 40), note.title.slice(0, 200), note.body.slice(0, 2000));
  try {
    if (!getSettings(db, userId).notifications) return; // the saved preference is real
    if (!telegramSender) return;
    const u = db.prepare('SELECT telegram_id FROM users WHERE id = ?').get(userId) as { telegram_id: number } | undefined;
    if (u?.telegram_id) {
      void telegramSender(u.telegram_id, `🔔 ${note.title}\n${note.body}`.slice(0, 3500))
        .catch((e) => console.error('[flow] telegram notify failed:', e instanceof Error ? e.message : e));
    }
  } catch { /* delivery must never break the caller */ }
}
export function listNotifications(db: Db, userId: number, limit = 30) {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, limit);
  const unread = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read_at IS NULL').get(userId) as unknown as { c: number };
  return { notifications: rows, unread: unread.c };
}
export function markNotificationsRead(db: Db, userId: number): void {
  db.prepare("UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL").run(userId);
}

/* ---------------- Reminders ---------------- */

export interface Reminder { id: number; user_id: number; text: string; due_at: string; done_at: string | null; notified_at: string | null }
export function listReminders(db: Db, userId: number): Reminder[] {
  return db.prepare('SELECT * FROM reminders WHERE user_id = ? ORDER BY (done_at IS NOT NULL), due_at').all(userId) as unknown as Reminder[];
}
export function createReminder(db: Db, userId: number, text: string, dueAtIso: string): Reminder {
  const r = db.prepare('INSERT INTO reminders (user_id, text, due_at) VALUES (?, ?, ?)')
    .run(userId, text.trim().slice(0, 500), dueAtIso);
  return db.prepare('SELECT * FROM reminders WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as Reminder;
}
export function runDueReminders(db: Db): number {
  const now = new Date().toISOString();
  const due = db.prepare('SELECT * FROM reminders WHERE done_at IS NULL AND notified_at IS NULL AND due_at <= ?').all(now) as unknown as Reminder[];
  for (const r of due) {
    notifyUser(db, r.user_id, { kind: 'reminder', title: 'Reminder', body: r.text });
    db.prepare("UPDATE reminders SET notified_at = datetime('now') WHERE id = ?").run(r.id);
  }
  return due.length;
}

/* ---------------- Run engine ---------------- */

interface RunContext { input: string; steps: string[]; note?: string; branchResume?: { chain: number[]; resumeAt: number } }
function renderTemplate(tpl: string, ctx: RunContext): string {
  return tpl.replace(/\{\{input\}\}/g, ctx.input).replace(/\{\{step(\d+)\}\}/g, (_m, n) => ctx.steps[Number(n) - 1] ?? '');
}
function saveRun(db: Db, run: WorkflowRun): void {
  db.prepare('UPDATE workflow_runs SET status = ?, step_index = ?, context_json = ?, error = ?, finished_at = ?, wake_at = ? WHERE id = ?')
    .run(run.status, run.step_index, run.context_json, run.error, run.finished_at, run.wake_at, run.id);
}
/** Progress save that deliberately does NOT write the status column:
 *  a cancellation landing while a step executes must never be
 *  clobbered back to 'running' by the engine's bookkeeping saves. */
function saveRunProgress(db: Db, run: WorkflowRun): void {
  db.prepare('UPDATE workflow_runs SET step_index = ?, context_json = ?, wake_at = ? WHERE id = ?')
    .run(run.step_index, run.context_json, run.wake_at, run.id);
}
export function createRun(db: Db, w: Workflow, trigger: string, input: string): WorkflowRun {
  const r = db.prepare('INSERT INTO workflow_runs (workflow_id, user_id, status, trigger, context_json) VALUES (?, ?, ?, ?, ?)')
    .run(w.id, w.user_id, 'running', trigger, JSON.stringify({ input: input.slice(0, 4000), steps: [] } satisfies RunContext));
  return db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as WorkflowRun;
}
/** Create a run under an idempotency key: a second call with the same
 *  (workflow, key) returns the EXISTING run with created=false instead
 *  of starting a duplicate. The partial unique index is the backstop. */
export function createRunIdempotent(db: Db, w: Workflow, trigger: string, input: string, key: string): { run: WorkflowRun; created: boolean } {
  const clean = key.slice(0, 200);
  const existing = db.prepare('SELECT * FROM workflow_runs WHERE workflow_id = ? AND idempotency_key = ?').get(w.id, clean) as unknown as WorkflowRun | undefined;
  if (existing) return { run: existing, created: false };
  try {
    const r = db.prepare('INSERT INTO workflow_runs (workflow_id, user_id, status, trigger, context_json, idempotency_key) VALUES (?, ?, ?, ?, ?, ?)')
      .run(w.id, w.user_id, 'running', trigger, JSON.stringify({ input: input.slice(0, 4000), steps: [] } satisfies RunContext), clean);
    return { run: db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as WorkflowRun, created: true };
  } catch (e: any) {
    if (String(e?.message ?? '').includes('UNIQUE constraint')) {
      const raced = db.prepare('SELECT * FROM workflow_runs WHERE workflow_id = ? AND idempotency_key = ?').get(w.id, clean) as unknown as WorkflowRun | undefined;
      if (raced) return { run: raced, created: false };
    }
    throw e;
  }
}
export function getRun(db: Db, userId: number, runId: number): WorkflowRun | null {
  return (db.prepare('SELECT * FROM workflow_runs WHERE id = ? AND user_id = ?').get(runId, userId) as unknown as WorkflowRun) ?? null;
}
export function listRuns(db: Db, userId: number, limit = 20): WorkflowRun[] {
  return db.prepare('SELECT * FROM workflow_runs WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, limit) as unknown as WorkflowRun[];
}

/* ---------------- Dashboard stats + history (Step D) ---------------- */

export interface FlowStats {
  total: number;
  enabled: number;
  runsLast7d: number;
  finishedLast7d: number;
  succeededLast7d: number;
  /** done / finished over the last 7 days, 0–100 rounded; null when
   *  no run has finished in the window (the UI shows a dash, never a
   *  fabricated 0% or 100%). */
  successRate: number | null;
}

/** Real aggregates for the Step D dashboard cards — every number is
 *  computed from the workflows / workflow_runs tables, nothing is
 *  estimated or cached. */
export function flowStats(db: Db, userId: number): FlowStats {
  const wf = db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(enabled), 0) AS enabled FROM workflows WHERE user_id = ?')
    .get(userId) as unknown as { total: number; enabled: number };
  const runs = db.prepare(`SELECT COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END), 0) AS done,
      COALESCE(SUM(CASE WHEN finished_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS finished
    FROM workflow_runs WHERE user_id = ? AND started_at >= datetime('now', '-7 days')`)
    .get(userId) as unknown as { total: number; done: number; finished: number };
  return {
    total: wf.total,
    enabled: wf.enabled,
    runsLast7d: runs.total,
    finishedLast7d: runs.finished,
    succeededLast7d: runs.done,
    successRate: runs.finished > 0 ? Math.round((runs.done / runs.finished) * 100) : null,
  };
}

export interface FlowRunListItem extends WorkflowRun { workflow_name: string | null }
export interface ListRunsFilteredOpts { workflowId?: number; status?: string; limit?: number; offset?: number }

/** Filtered, paginated run history for the Step D History tab. The
 *  old unfiltered listRuns (last 20) stays untouched for its existing
 *  consumers. Statuses are validated against the run-status vocabulary
 *  the engine actually writes; an unknown status simply matches
 *  nothing instead of erroring. */
export function listRunsFiltered(db: Db, userId: number, opts: ListRunsFilteredOpts = {}): { runs: FlowRunListItem[]; total: number } {
  const limit = Math.min(100, Math.max(1, Math.floor(opts.limit ?? 20)));
  const offset = Math.max(0, Math.floor(opts.offset ?? 0));
  const where: string[] = ['r.user_id = ?'];
  const params: Array<number | string> = [userId];
  if (opts.workflowId !== undefined && Number.isInteger(opts.workflowId)) { where.push('r.workflow_id = ?'); params.push(opts.workflowId); }
  if (opts.status) { where.push('r.status = ?'); params.push(String(opts.status).slice(0, 40)); }
  const clause = where.join(' AND ');
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM workflow_runs r WHERE ${clause}`).get(...params) as unknown as { c: number }).c;
  const runs = db.prepare(`SELECT r.*, w.name AS workflow_name FROM workflow_runs r
    LEFT JOIN workflows w ON w.id = r.workflow_id WHERE ${clause} ORDER BY r.id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset) as unknown as FlowRunListItem[];
  return { runs, total };
}
export function listRunSteps(db: Db, userId: number, runId: number): WorkflowRunStep[] {
  return db.prepare(`SELECT s.* FROM workflow_run_steps s JOIN workflow_runs r ON r.id = s.run_id
    WHERE s.run_id = ? AND r.user_id = ? ORDER BY s.id`).all(runId, userId) as unknown as WorkflowRunStep[];
}

/* Per-step log rows: one per step invocation, so a run's history shows
 * exactly which step produced what, failed where, and after how many
 * attempts — the run row alone only ever held a single error string. */
function startStepLog(db: Db, w: Workflow, run: WorkflowRun, topIndex: number, path: string, stepType: string): number {
  const r = db.prepare('INSERT INTO workflow_run_steps (run_id, workflow_id, user_id, step_index, step_path, step_type, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(run.id, w.id, w.user_id, topIndex, path, stepType, 'running');
  return Number(r.lastInsertRowid);
}
function finishStepLog(db: Db, logId: number, status: string, output?: string, error?: string, attempts?: number): void {
  // Conditional on the row still being open, so an unwind path can
  // never overwrite a row a nested call already finished.
  db.prepare('UPDATE workflow_run_steps SET status = ?, output = ?, error = ?, attempts = ?, finished_at = datetime(\'now\') WHERE id = ? AND status = \'running\'')
    .run(status, output !== undefined ? output.slice(0, 4000) : null, error !== undefined ? error.slice(0, 500) : null, attempts ?? 1, logId);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const backoffMs = (attempt: number) => Math.min(2000, 200 * 2 ** (attempt - 1));

/** Bounded wait: engineComplete takes no AbortSignal, so a timed-out
 *  provider call may still finish in the background (its usage records
 *  through the normal path) — but the step, and the run, move on. */
async function withTimeout<T>(p: Promise<T>, timeoutMs: number | undefined, label: string): Promise<T> {
  if (!timeoutMs) return p;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs} ms.`)), timeoutMs);
  });
  try { return await Promise.race([p, timeout]); } finally { if (timer) clearTimeout(timer); }
}

async function runAiStep(db: Db, w: Workflow, step: Extract<FlowStep, { type: 'ai' }>, ctx: RunContext): Promise<{ output: string; attempts: number }> {
  let systemPrompt = getSystemAgent(db).system_prompt;
  let model: string | undefined;
  if (step.agentId) {
    const a = getAgent(db, step.agentId);
    if (a && canAccessAgent(a, w.user_id)) { systemPrompt = a.system_prompt; model = a.model ?? undefined; }
  }
  const retries = step.retries ?? 0;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 1 + retries; attempt++) {
    try {
      const r = await withTimeout(
        engineComplete(db, { systemPrompt, history: [], message: renderTemplate(step.prompt, ctx), agentModel: model }),
        step.timeoutMs, 'AI step',
      );
      recordDirect(db, { userId: w.user_id, agentId: step.agentId ?? null, taskType: 'automation', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'workflow_step' });
      return { output: r.text.slice(0, 4000), attempts: attempt };
    } catch (e) {
      lastErr = e;
      if (attempt <= retries) await sleep(backoffMs(attempt));
    }
  }
  throw lastErr;
}

async function runToolStep(db: Db, w: Workflow, step: Extract<FlowStep, { type: 'tool' }>, ctx: RunContext): Promise<{ output: string; attempts: number }> {
  const args: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(step.args ?? {})) args[k] = typeof v === 'string' ? renderTemplate(v, ctx) : v;
  const retries = step.retries ?? 0;
  let lastFailure = 'Tool step failed.';
  for (let attempt = 1; attempt <= 1 + retries; attempt++) {
    try {
      const r = await withTimeout(runTool(db, step.tool, args, { userId: w.user_id, storeOwnerId: w.user_id, workflowId: w.id }), step.timeoutMs, 'Tool step');
      if (r.ok || retries === 0) return { output: r.text.slice(0, 4000), attempts: attempt };
      // runTool reports failures as { ok: false } instead of throwing.
      // With retries configured the step opts into real failure
      // semantics: retry, then fail the run with the tool's own text.
      // With retries = 0 the historical behaviour is untouched (the
      // failure text is simply the step's output).
      lastFailure = r.text.slice(0, 500);
    } catch (e: any) {
      lastFailure = String(e?.message ?? 'Tool step failed.').slice(0, 500);
    }
    if (attempt <= retries) await sleep(backoffMs(attempt));
  }
  throw new Error(lastFailure);
}

async function runEmailStep(db: Db, w: Workflow, step: Extract<FlowStep, { type: 'email' }>, ctx: RunContext): Promise<{ output: string }> {
  // Recipient: the step's own (interpolated) address wins; without
  // one, the workflow owner's registered account email is used. No
  // recipient anywhere → the step fails honestly instead of
  // pretending to send.
  const stepTo = step.to ? renderTemplate(step.to, ctx).trim() : '';
  const to = stepTo || getAccountByUserId(db, w.user_id)?.email || '';
  if (!to) {
    throw new Error('The email step has no recipient: set a recipient address in the step, or add an email address to your Onno AI account.');
  }
  if (!validEmail(to)) {
    throw new Error(`The email step recipient is not a valid email address: ${to.slice(0, 80)}`);
  }
  if (!mailerConfigured()) {
    throw new Error('Email sending is not configured on this server yet, so the email step cannot send. (The server owner needs to set up the email service first.)');
  }
  const subject = renderTemplate(step.subject, ctx);
  const body = renderTemplate(step.body, ctx);
  const sent = await sendMail(to, subject, body);
  if (!sent) {
    throw new Error(`The email to ${to} could not be sent — the mail service failed or rejected it. Nothing was delivered.`);
  }
  return { output: `Email sent to ${to} — subject: "${subject.slice(0, 80)}"` };
}

/* The HTTP step's request implementation. Production always uses
 * flowHttpRequest (the SSRF-guarded pinned client in flowHttp.ts);
 * the setter exists so tests can substitute a transport double —
 * the same injection pattern as setFlowNotifier above and
 * setChatProvider in the chat layer. It is inert in production:
 * nothing outside tests calls it. */
let flowHttpImpl: FlowHttpImpl = flowHttpRequest;
export function setFlowHttpRequestForTests(fn: FlowHttpImpl | null): void {
  flowHttpImpl = fn ?? flowHttpRequest;
}

async function runHttpStep(step: Extract<FlowStep, { type: 'http' }>, ctx: RunContext): Promise<{ output: string }> {
  const url = renderTemplate(step.url, ctx).trim();
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(step.headers ?? {})) headers[k] = renderTemplate(v, ctx);
  const body = step.body !== undefined ? renderTemplate(step.body, ctx) : undefined;
  const r = await flowHttpImpl({ method: step.method, url, headers, body });
  const head = `HTTP ${r.status}${r.statusText ? ` ${r.statusText}` : ''}`;
  return { output: r.truncated ? `${head}\n${r.body}\n[response truncated]` : `${head}\n${r.body}` };
}

class RunCancelledError extends Error { constructor() { super('Run cancelled.'); } }
class RunStoppedError extends Error { constructor() { super('Run stopped by a condition.'); } }

type ExecEnv = {
  db: Db; w: Workflow; run: WorkflowRun; ctx: RunContext;
  isCancelled: () => boolean;
};

/** Persist + return for a pause (approval / delay). The caller has
 *  already set status, wake_at and step bookkeeping on the run. */
function persistPause(env: ExecEnv, logId: number): 'paused' {
  const { db, run, ctx } = env;
  const fresh = db.prepare('SELECT status FROM workflow_runs WHERE id = ?').get(run.id) as { status: string } | undefined;
  if (fresh?.status === 'cancelled') { finishStepLog(db, logId, 'skipped'); throw new RunCancelledError(); }
  run.context_json = JSON.stringify(ctx);
  saveRun(db, run);
  finishStepLog(db, logId, 'waiting');
  return 'paused';
}

/**
 * Execute one step list. Returns 'done' when every step in the list
 * completed, 'paused' when an approval/delay step persisted a waiting
 * state. Throws on step failure (the caller marks the run 'error'),
 * RunStoppedError when a condition gate stops the whole run, and
 * RunCancelledError when the run was cancelled between steps.
 *
 * `pathOf`/`topIndexOf` map a list position to its display path
 * ('3', '3.else.1', …) and to its top-level step number (1-based).
 * `chain` holds the condition indexes (0-based, per list) of the
 * else-branches enclosing this list — at pause time it is stored in
 * ctx.branchResume so a resume re-enters exactly the same nesting.
 * A branch step's output lands in the parent condition's top-level
 * {{stepN}} slot; full per-step outputs live in workflow_run_steps.
 */
async function execList(
  env: ExecEnv,
  list: FlowStep[],
  startAt: number,
  pathOf: (idx: number) => string,
  topIndexOf: (idx: number) => number,
  depth: number,
  chain: number[],
): Promise<'done' | 'paused'> {
  const { db, w, run, ctx } = env;
  for (let idx = startAt; idx < list.length; idx++) {
    if (env.isCancelled()) throw new RunCancelledError();
    const step = list[idx];
    const path = pathOf(idx);
    const topIndex = topIndexOf(idx);
    const logId = startStepLog(db, w, run, topIndex, path, step.type);
    try {
      if (step.type === 'approval' || step.type === 'delay') {
        if (chain.length === 0) {
          run.step_index = idx + 1; // resume AFTER this step
        } else {
          ctx.branchResume = { chain: [...chain], resumeAt: idx + 1 };
          run.step_index = chain[0] + 1;
        }
        if (step.type === 'approval') {
          const hours = step.timeoutHours ?? DEFAULT_APPROVAL_TIMEOUT_HOURS;
          run.status = 'waiting_approval';
          run.wake_at = new Date(Date.now() + hours * 3600_000).toISOString();
          const out = persistPause(env, logId);
          notifyUser(db, w.user_id, { kind: 'workflow', title: `Approval needed: ${w.name}`, body: `Workflow "${w.name}" is waiting for your approval at step ${path}. Open Onno Flow to approve or reject it.` });
          return out;
        }
        run.status = 'waiting_delay';
        run.wake_at = new Date(Date.now() + step.minutes * 60_000).toISOString();
        return persistPause(env, logId);
      }
      if (step.type === 'condition') {
        const hay = (step.inStep ? ctx.steps[step.inStep - 1] ?? '' : ctx.input + '\n' + ctx.steps.join('\n')).toLowerCase();
        if (hay.includes(step.text.toLowerCase())) {
          const out = `Condition met: "${step.text}" found.`;
          if (depth === 0) ctx.steps[idx] = out;
          finishStepLog(db, logId, 'done', out);
        } else if (step.elseSteps && step.elseSteps.length) {
          finishStepLog(db, logId, 'done', `Condition not met: "${step.text}" not found — running the else branch.`);
          const out = await execList(env, step.elseSteps, 0, (j) => `${path}.else.${j + 1}`, () => topIndex, depth + 1, [...chain, idx]);
          if (out === 'paused') return out;
        } else if (step.onFalse === 'continue') {
          const out = `Condition not met: "${step.text}" not found — continuing.`;
          if (depth === 0) ctx.steps[idx] = out;
          finishStepLog(db, logId, 'done', out);
        } else {
          const note = `Stopped at step ${path}: condition not met ("${step.text}" not found).`;
          ctx.note = note;
          if (depth === 0) ctx.steps[idx] = note;
          finishStepLog(db, logId, 'done', note);
          throw new RunStoppedError();
        }
      } else if (step.type === 'ai') {
        const r = await runAiStep(db, w, step, ctx);
        ctx.steps[depth === 0 ? idx : topIndex - 1] = r.output;
        finishStepLog(db, logId, 'done', r.output, undefined, r.attempts);
      } else if (step.type === 'tool') {
        const r = await runToolStep(db, w, step, ctx);
        ctx.steps[depth === 0 ? idx : topIndex - 1] = r.output;
        finishStepLog(db, logId, 'done', r.output, undefined, r.attempts);
      } else if (step.type === 'notify') {
        notifyUser(db, w.user_id, { kind: 'workflow', title: w.name, body: renderTemplate(step.text, ctx) });
        if (depth === 0) ctx.steps[idx] = 'Notification sent.';
        finishStepLog(db, logId, 'done', 'Notification sent.');
      } else if (step.type === 'email') {
        const r = await runEmailStep(db, w, step, ctx);
        ctx.steps[depth === 0 ? idx : topIndex - 1] = r.output;
        finishStepLog(db, logId, 'done', r.output);
      } else if (step.type === 'http') {
        const r = await runHttpStep(step, ctx);
        ctx.steps[depth === 0 ? idx : topIndex - 1] = r.output;
        finishStepLog(db, logId, 'done', r.output);
      }
    } catch (e) {
      if (e instanceof RunStoppedError) throw e; // the gate's row was finished before the throw
      if (e instanceof RunCancelledError) { finishStepLog(db, logId, 'skipped'); throw e; }
      finishStepLog(db, logId, 'error', undefined, String((e as any)?.message ?? 'Step failed'));
      throw e;
    }
    if (depth === 0) run.step_index = idx + 1;
    run.context_json = JSON.stringify(ctx);
    saveRunProgress(db, run);
  }
  return 'done';
}

/**
 * Resume a run that paused inside nested else branches: re-enter the
 * branch chain recorded in ctx.branchResume (without re-evaluating
 * the conditions — their outcomes were already decided), finish the
 * deepest list, then continue each enclosing list after its
 * condition, exactly as an uninterrupted execution would.
 */
async function resumeBranch(
  env: ExecEnv,
  list: FlowStep[],
  chain: number[],
  resumeAt: number,
  pathOf: (idx: number) => string,
  topIndexOf: (idx: number) => number,
  depth: number,
  enclosing: number[],
): Promise<'done' | 'paused'> {
  const condIdx = chain[0];
  const cond = list[condIdx];
  if (cond?.type !== 'condition' || !cond.elseSteps?.length) return 'done'; // workflow edited meanwhile — abandon the branch
  const branchPathOf = (j: number) => `${pathOf(condIdx)}.else.${j + 1}`;
  const branchTopOf = () => topIndexOf(condIdx);
  let out: 'done' | 'paused';
  if (chain.length === 1) {
    out = await execList(env, cond.elseSteps, resumeAt, branchPathOf, branchTopOf, depth + 1, [...enclosing, condIdx]);
  } else {
    out = await resumeBranch(env, cond.elseSteps, chain.slice(1), resumeAt, branchPathOf, branchTopOf, depth + 1, [...enclosing, condIdx]);
  }
  if (out === 'paused') return out;
  return execList(env, list, condIdx + 1, pathOf, topIndexOf, depth, enclosing);
}

/** Runs currently executing in THIS process — the stuck-run reaper
 *  must never reap a run that is merely long, only abandoned ones. */
const activeRuns = new Set<number>();
const TERMINAL_RUN_STATUSES = new Set(['done', 'error', 'rejected', 'cancelled', 'expired', 'interrupted']);

export async function executeWorkflowRun(db: Db, runId: number): Promise<WorkflowRun> {
  const run = db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(runId) as unknown as WorkflowRun;
  if (!run) throw new Error('Run not found.');
  if (TERMINAL_RUN_STATUSES.has(run.status)) return run;
  if (run.status === 'waiting_delay' && run.wake_at && run.wake_at > new Date().toISOString()) return run; // not due yet
  const w = db.prepare('SELECT * FROM workflows WHERE id = ?').get(run.workflow_id) as unknown as Workflow | undefined;
  if (!w) {
    run.status = 'error';
    run.error = 'The workflow no longer exists.';
    run.finished_at = new Date().toISOString();
    saveRun(db, run);
    return run;
  }
  const steps = parseSteps(w);
  const ctx = JSON.parse(run.context_json) as RunContext;
  run.status = 'running';
  run.wake_at = null;
  run.error = null;
  activeRuns.add(runId);
  const env: ExecEnv = {
    db, w, run, ctx,
    isCancelled: () => {
      const row = db.prepare('SELECT status FROM workflow_runs WHERE id = ?').get(runId) as { status: string } | undefined;
      return row?.status === 'cancelled';
    },
  };
  try {
    // Resume inside an else branch first, if a pause left us there.
    if (ctx.branchResume) {
      const { chain, resumeAt } = ctx.branchResume;
      ctx.branchResume = undefined;
      const out = await resumeBranch(env, steps, chain, resumeAt, (i) => `${i + 1}`, (i) => i + 1, 0, []);
      if (out === 'paused') return run;
    }
    const out = await execList(env, steps, run.step_index, (i) => `${i + 1}`, (i) => i + 1, 0, []);
    if (out === 'paused') return run;
    // A cancellation that landed during the final step wins over
    // marking the run done.
    const freshDone = db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(runId) as unknown as WorkflowRun;
    if (freshDone.status === 'cancelled') {
      freshDone.context_json = JSON.stringify(ctx);
      if (!freshDone.finished_at) freshDone.finished_at = new Date().toISOString();
      saveRun(db, freshDone);
      return freshDone;
    }
    run.status = 'done';
    run.finished_at = new Date().toISOString();
    run.context_json = JSON.stringify(ctx);
    saveRun(db, run);
    return run;
  } catch (e: any) {
    if (e instanceof RunStoppedError) {
      // A condition gate ended the run cleanly (today's semantics) —
      // unless a cancellation landed meanwhile; that wins.
      const freshStop = db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(runId) as unknown as WorkflowRun;
      if (freshStop.status === 'cancelled') {
        freshStop.context_json = JSON.stringify(ctx);
        if (!freshStop.finished_at) freshStop.finished_at = new Date().toISOString();
        saveRun(db, freshStop);
        return freshStop;
      }
      run.status = 'done';
      run.finished_at = new Date().toISOString();
      run.context_json = JSON.stringify(ctx);
      saveRun(db, run);
      return run;
    }
    if (e instanceof RunCancelledError) {
      const fresh = db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(runId) as unknown as WorkflowRun;
      fresh.context_json = JSON.stringify(ctx);
      if (!fresh.finished_at) fresh.finished_at = new Date().toISOString();
      saveRun(db, fresh);
      return fresh;
    }
    const fresh = db.prepare('SELECT status FROM workflow_runs WHERE id = ?').get(runId) as { status: string } | undefined;
    if (fresh?.status === 'cancelled') {
      // Cancelled while a step was failing — cancellation wins.
      const row = db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(runId) as unknown as WorkflowRun;
      row.context_json = JSON.stringify(ctx);
      if (!row.finished_at) row.finished_at = new Date().toISOString();
      saveRun(db, row);
      return row;
    }
    run.status = 'error';
    run.error = String(e?.message ?? 'Step failed').slice(0, 500);
    run.finished_at = new Date().toISOString();
    run.context_json = JSON.stringify(ctx);
    saveRun(db, run);
    return run;
  } finally {
    activeRuns.delete(runId);
  }
}

export async function decideRun(db: Db, runId: number, approve: boolean): Promise<WorkflowRun> {
  const run = db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(runId) as unknown as WorkflowRun;
  if (!run || run.status !== 'waiting_approval') return run;
  if (!approve) {
    run.status = 'rejected';
    run.wake_at = null;
    run.finished_at = new Date().toISOString();
    saveRun(db, run);
    return run;
  }
  return executeWorkflowRun(db, runId);
}

/** Cancel a run that is running or paused. The engine also notices
 *  the status change at its next step boundary and stops cleanly. */
export function cancelRun(db: Db, userId: number, runId: number): WorkflowRun | null {
  const run = getRun(db, userId, runId);
  if (!run) return null;
  if (!['running', 'waiting_approval', 'waiting_delay'].includes(run.status)) return run;
  run.status = 'cancelled';
  run.wake_at = null;
  run.finished_at = new Date().toISOString();
  saveRun(db, run);
  return run;
}

/** Scheduler tick: fire due scheduled workflows. Called every minute
 *  from index.ts; also directly testable. The next occurrence is
 *  always computed from NOW before firing, so missed occurrences
 *  collapse into a single run — never a catch-up burst. */
export async function runDueWorkflows(db: Db): Promise<number> {
  const now = new Date().toISOString();
  const due = db.prepare("SELECT * FROM workflows WHERE enabled = 1 AND trigger_type = 'schedule' AND next_run_at IS NOT NULL AND next_run_at <= ?").all(now) as unknown as Workflow[];
  let fired = 0;
  for (const w of due) {
    const cfg = parseConfig(w);
    db.prepare('UPDATE workflows SET next_run_at = ? WHERE id = ?').run(computeNextRunAt(cfg, new Date()), w.id);
    const gate = flowRunGate(db, w, 'schedule');
    if (!gate.allowed) {
      console.warn(`[flow] schedule skipped for workflow ${w.id} (${w.name}): quota gate (${gate.reason})`);
      continue;
    }
    const run = createRun(db, w, 'schedule', '');
    await executeWorkflowRun(db, run.id).catch(() => undefined);
    fired++;
  }
  return fired;
}

function parseDbTime(s: string): number {
  // workflow_runs timestamps come in two shapes: SQLite datetime('now')
  // ('YYYY-MM-DD HH:MM:SS', UTC) and JS ISO strings. Normalise both.
  const t = Date.parse(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
  return Number.isNaN(t) ? 0 : t;
}

/** Maintenance sweep (wired in index.ts at boot + every minute):
 *  reaps abandoned 'running' runs, expires stale approvals, resumes
 *  due delays. Returns counts for observability/tests. */
export async function runFlowMaintenance(db: Db, now: Date = new Date()): Promise<{ reaped: number; expired: number; resumed: number }> {
  let reaped = 0; let expired = 0; let resumed = 0;
  const nowIso = now.toISOString();
  // 1) Stuck-run reaper: 'running' far beyond any sane execution, and
  //    not executing in this process right now.
  const running = db.prepare("SELECT * FROM workflow_runs WHERE status = 'running'").all() as unknown as WorkflowRun[];
  for (const r of running) {
    if (activeRuns.has(r.id)) continue;
    if (now.getTime() - parseDbTime(r.started_at) > STUCK_RUN_AFTER_MS) {
      const upd = db.prepare("UPDATE workflow_runs SET status = 'interrupted', error = ?, finished_at = ? WHERE id = ? AND status = 'running'")
        .run('Run interrupted — it stopped making progress (server restart or stall) and was closed automatically.', nowIso, r.id);
      if (Number(upd.changes) > 0) reaped++;
    }
  }
  // 2) Approval expiry: deadline = wake_at (set at pause from the
  //    step's timeoutHours), falling back to started_at + default for
  //    runs paused before wake_at existed.
  const waiting = db.prepare(`SELECT r.*, w.name AS wf_name FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id
    WHERE r.status = 'waiting_approval'`).all() as unknown as Array<WorkflowRun & { wf_name: string }>;
  for (const r of waiting) {
    const deadline = r.wake_at ? parseDbTime(r.wake_at) : parseDbTime(r.started_at) + DEFAULT_APPROVAL_TIMEOUT_HOURS * 3600_000;
    if (deadline <= now.getTime()) {
      const upd = db.prepare("UPDATE workflow_runs SET status = 'expired', wake_at = NULL, finished_at = ? WHERE id = ? AND status = 'waiting_approval'")
        .run(nowIso, r.id);
      if (Number(upd.changes) > 0) {
        expired++;
        notifyUser(db, r.user_id, { kind: 'workflow', title: `Approval expired: ${r.wf_name}`, body: `A run of "${r.wf_name}" waited too long for approval and has expired. Run it again when you are ready.` });
      }
    }
  }
  // 3) Delay resume: a continuation of an already-admitted run, so it
  //    is not quota-gated (see STEPA_PROGRESS.md D4).
  const delays = db.prepare("SELECT * FROM workflow_runs WHERE status = 'waiting_delay' AND wake_at IS NOT NULL").all() as unknown as WorkflowRun[];
  for (const r of delays) {
    if (r.wake_at && parseDbTime(r.wake_at) <= now.getTime()) {
      await executeWorkflowRun(db, r.id).catch(() => undefined);
      resumed++;
    }
  }
  return { reaped, expired, resumed };
}
