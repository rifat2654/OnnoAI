/**
 * Phase 7 — Onno Flow: workflow engine, notifications, reminders.
 *
 * Workflows are ordered step lists stored as JSON. Step types:
 *   ai        — a real model call (optionally through one of the
 *               user's agents), prompt supports {{input}} / {{stepN}}
 *   tool      — a Phase 6 runtime tool, executed for real
 *   condition — continue only if a text is found in the input or a
 *               previous step's output; otherwise the run ends
 *               cleanly with a note (a real branch, not a fake pass)
 *   notify    — sends the owner a notification (in-app + Telegram
 *               when their notification preference is on)
 *   approval  — pauses the run (status waiting_approval) until the
 *               owner approves or rejects it in the app
 * Runs persist after every step, so pauses, resumes and retries are
 * real state, not memory. Triggers: manual, schedule (an interval
 * the server's scheduler loop polls), and webhook (an unguessable
 * per-workflow token URL).
 *
 * Notifications are stored in-app always; Telegram delivery goes
 * through an injected sender (wired in index.ts to the bot) and only
 * when the user's saved notification preference is ON — which makes
 * the Phase 1 preference real.
 */
import { randomBytes } from 'node:crypto';
import type { Db } from './db.js';
import { getAgent, canAccessAgent, getSystemAgent } from './db.js';
import { getSettings } from './accountInfo.js';
import { engineComplete } from './ai/engine.js';
import { recordDirect } from './usage.js';
import { runTool, validTools } from './tools.js';

export interface Workflow {
  id: number; user_id: number; name: string;
  trigger_type: 'manual' | 'schedule' | 'webhook';
  trigger_config: string; steps_json: string; enabled: number;
  next_run_at: string | null; created_at: string; updated_at: string;
}
export interface WorkflowRun {
  id: number; workflow_id: number; user_id: number; status: string;
  trigger: string; step_index: number; context_json: string;
  error: string | null; started_at: string; finished_at: string | null;
}
export type FlowStep =
  | { type: 'ai'; prompt: string; agentId?: number | null }
  | { type: 'tool'; tool: string; args?: Record<string, unknown> }
  | { type: 'condition'; text: string; inStep?: number }
  | { type: 'notify'; text: string }
  | { type: 'approval' };

export const MAX_WORKFLOWS = 20;
export const MAX_STEPS = 10;

export function validateSteps(input: unknown): { steps?: FlowStep[]; error?: string } {
  if (!Array.isArray(input) || !input.length) return { error: 'A workflow needs at least one step.' };
  if (input.length > MAX_STEPS) return { error: `At most ${MAX_STEPS} steps per workflow.` };
  const steps: FlowStep[] = [];
  for (const raw of input) {
    const st = raw as Record<string, unknown>;
    switch (st?.type) {
      case 'ai':
        if (typeof st.prompt !== 'string' || !st.prompt.trim()) return { error: 'An AI step needs a prompt.' };
        steps.push({ type: 'ai', prompt: st.prompt.slice(0, 4000), agentId: Number.isInteger(st.agentId) ? Number(st.agentId) : null });
        break;
      case 'tool':
        if (typeof st.tool !== 'string' || !validTools([st.tool]).length) return { error: 'A tool step needs a valid tool.' };
        steps.push({ type: 'tool', tool: st.tool, args: (st.args && typeof st.args === 'object') ? st.args as Record<string, unknown> : {} });
        break;
      case 'condition':
        if (typeof st.text !== 'string' || !st.text.trim()) return { error: 'A condition step needs the text to look for.' };
        steps.push({ type: 'condition', text: st.text.slice(0, 200), inStep: Number.isInteger(st.inStep) ? Number(st.inStep) : undefined });
        break;
      case 'notify':
        if (typeof st.text !== 'string' || !st.text.trim()) return { error: 'A notify step needs a message.' };
        steps.push({ type: 'notify', text: st.text.slice(0, 1000) });
        break;
      case 'approval':
        steps.push({ type: 'approval' });
        break;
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

export function createWorkflow(db: Db, userId: number, input: { name: string; triggerType: string; intervalMinutes?: number; steps: FlowStep[] }): Workflow {
  const count = db.prepare('SELECT COUNT(*) AS c FROM workflows WHERE user_id = ?').get(userId) as unknown as { c: number };
  if (count.c >= MAX_WORKFLOWS) throw new Error(`You can have at most ${MAX_WORKFLOWS} workflows.`);
  const triggerType = ['manual', 'schedule', 'webhook'].includes(input.triggerType) ? input.triggerType : 'manual';
  const config: Record<string, unknown> = {};
  let nextRun: string | null = null;
  if (triggerType === 'schedule') {
    const mins = Math.min(24 * 60, Math.max(5, Math.floor(input.intervalMinutes ?? 60)));
    config.intervalMinutes = mins;
    nextRun = new Date(Date.now() + mins * 60_000).toISOString();
  }
  if (triggerType === 'webhook') config.token = randomBytes(16).toString('hex');
  const r = db.prepare('INSERT INTO workflows (user_id, name, trigger_type, trigger_config, steps_json, next_run_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, input.name.trim().slice(0, 80), triggerType, JSON.stringify(config), JSON.stringify(input.steps), nextRun);
  return db.prepare('SELECT * FROM workflows WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as Workflow;
}
export function listWorkflows(db: Db, userId: number): Workflow[] {
  return db.prepare('SELECT * FROM workflows WHERE user_id = ? ORDER BY updated_at DESC').all(userId) as unknown as Workflow[];
}
export function getWorkflow(db: Db, userId: number, id: number): Workflow | null {
  return (db.prepare('SELECT * FROM workflows WHERE id = ? AND user_id = ?').get(id, userId) as unknown as Workflow) ?? null;
}
export function deleteWorkflow(db: Db, userId: number, id: number): boolean {
  const r = db.prepare('DELETE FROM workflows WHERE id = ? AND user_id = ?').run(id, userId);
  return Number(r.changes) > 0;
}
export function findWorkflowByToken(db: Db, token: string): Workflow | null {
  const rows = db.prepare("SELECT * FROM workflows WHERE trigger_type = 'webhook' AND enabled = 1").all() as unknown as Workflow[];
  return rows.find((w) => parseConfig(w).token === token) ?? null;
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

interface RunContext { input: string; steps: string[]; note?: string }
function renderTemplate(tpl: string, ctx: RunContext): string {
  return tpl.replace(/\{\{input\}\}/g, ctx.input).replace(/\{\{step(\d+)\}\}/g, (_m, n) => ctx.steps[Number(n) - 1] ?? '');
}
function saveRun(db: Db, run: WorkflowRun): void {
  db.prepare('UPDATE workflow_runs SET status = ?, step_index = ?, context_json = ?, error = ?, finished_at = ? WHERE id = ?')
    .run(run.status, run.step_index, run.context_json, run.error, run.finished_at, run.id);
}
export function createRun(db: Db, w: Workflow, trigger: string, input: string): WorkflowRun {
  const r = db.prepare('INSERT INTO workflow_runs (workflow_id, user_id, status, trigger, context_json) VALUES (?, ?, ?, ?, ?)')
    .run(w.id, w.user_id, 'running', trigger, JSON.stringify({ input: input.slice(0, 4000), steps: [] } satisfies RunContext));
  return db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as WorkflowRun;
}
export function getRun(db: Db, userId: number, runId: number): WorkflowRun | null {
  return (db.prepare('SELECT * FROM workflow_runs WHERE id = ? AND user_id = ?').get(runId, userId) as unknown as WorkflowRun) ?? null;
}
export function listRuns(db: Db, userId: number, limit = 20): WorkflowRun[] {
  return db.prepare('SELECT * FROM workflow_runs WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, limit) as unknown as WorkflowRun[];
}

export async function executeWorkflowRun(db: Db, runId: number): Promise<WorkflowRun> {
  const run = db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(runId) as unknown as WorkflowRun;
  const w = db.prepare('SELECT * FROM workflows WHERE id = ?').get(run.workflow_id) as unknown as Workflow;
  const steps = parseSteps(w);
  const ctx = JSON.parse(run.context_json) as RunContext;
  run.status = 'running';
  try {
    for (let i = run.step_index; i < steps.length; i++) {
      const step = steps[i];
      if (step.type === 'approval') {
        run.step_index = i + 1; // resume AFTER the approval step
        run.status = 'waiting_approval';
        run.context_json = JSON.stringify(ctx);
        saveRun(db, run);
        notifyUser(db, w.user_id, { kind: 'workflow', title: `Approval needed: ${w.name}`, body: `Workflow "${w.name}" is waiting for your approval at step ${i + 1}. Open Onno Flow to approve or reject it.` });
        return run;
      }
      if (step.type === 'ai') {
        let systemPrompt = getSystemAgent(db).system_prompt;
        let model: string | undefined;
        if (step.agentId) {
          const a = getAgent(db, step.agentId);
          if (a && canAccessAgent(a, w.user_id)) { systemPrompt = a.system_prompt; model = a.model ?? undefined; }
        }
        const r = await engineComplete(db, { systemPrompt, history: [], message: renderTemplate(step.prompt, ctx), agentModel: model });
        recordDirect(db, { userId: w.user_id, agentId: step.agentId ?? null, taskType: 'automation', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'workflow_step' });
        ctx.steps[i] = r.text.slice(0, 4000);
      } else if (step.type === 'tool') {
        const args: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(step.args ?? {})) args[k] = typeof v === 'string' ? renderTemplate(v, ctx) : v;
        const r = await runTool(db, step.tool, args, { userId: w.user_id, storeOwnerId: w.user_id });
        ctx.steps[i] = r.text.slice(0, 4000);
      } else if (step.type === 'condition') {
        const hay = (step.inStep ? ctx.steps[step.inStep - 1] ?? '' : ctx.input + '\n' + ctx.steps.join('\n')).toLowerCase();
        if (!hay.includes(step.text.toLowerCase())) {
          ctx.note = `Stopped at step ${i + 1}: condition not met ("${step.text}" not found).`;
          ctx.steps[i] = ctx.note;
          run.step_index = i + 1;
          run.status = 'done';
          run.finished_at = new Date().toISOString();
          run.context_json = JSON.stringify(ctx);
          saveRun(db, run);
          return run;
        }
        ctx.steps[i] = `Condition met: "${step.text}" found.`;
      } else if (step.type === 'notify') {
        notifyUser(db, w.user_id, { kind: 'workflow', title: w.name, body: renderTemplate(step.text, ctx) });
        ctx.steps[i] = 'Notification sent.';
      }
      run.step_index = i + 1;
      run.context_json = JSON.stringify(ctx);
      saveRun(db, run);
    }
    run.status = 'done';
    run.finished_at = new Date().toISOString();
    run.context_json = JSON.stringify(ctx);
    saveRun(db, run);
    return run;
  } catch (e: any) {
    run.status = 'error';
    run.error = String(e?.message ?? 'Step failed').slice(0, 500);
    run.finished_at = new Date().toISOString();
    run.context_json = JSON.stringify(ctx);
    saveRun(db, run);
    return run;
  }
}

export async function decideRun(db: Db, runId: number, approve: boolean): Promise<WorkflowRun> {
  const run = db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(runId) as unknown as WorkflowRun;
  if (run.status !== 'waiting_approval') return run;
  if (!approve) {
    run.status = 'rejected';
    run.finished_at = new Date().toISOString();
    saveRun(db, run);
    return run;
  }
  return executeWorkflowRun(db, runId);
}

/** Scheduler tick: fire due scheduled workflows. Called every minute
 *  from index.ts; also directly testable. */
export async function runDueWorkflows(db: Db): Promise<number> {
  const now = new Date().toISOString();
  const due = db.prepare("SELECT * FROM workflows WHERE enabled = 1 AND trigger_type = 'schedule' AND next_run_at IS NOT NULL AND next_run_at <= ?").all(now) as unknown as Workflow[];
  let fired = 0;
  for (const w of due) {
    const cfg = parseConfig(w);
    const mins = Math.min(24 * 60, Math.max(5, Number(cfg.intervalMinutes ?? 60)));
    db.prepare('UPDATE workflows SET next_run_at = ? WHERE id = ?').run(new Date(Date.now() + mins * 60_000).toISOString(), w.id);
    const run = createRun(db, w, 'schedule', '');
    await executeWorkflowRun(db, run.id).catch(() => undefined);
    fired++;
  }
  return fired;
}
