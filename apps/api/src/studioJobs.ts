import type { Db } from './db.js';

/**
 * Studio workspace Phase 1 — PERSISTED generation jobs + build-log events.
 *
 * Until 2026-12-02 generation jobs lived in an in-memory Map in app.ts:
 * a server restart or deploy silently deleted running jobs, there was
 * no cancel, no history, and (with the old bare catch) no evidence when
 * a job failed. Jobs now live in `studio_jobs`; every stage transition
 * writes a `studio_job_events` row (the honest build log); a job found
 * still "running" at boot is marked failed with the true reason
 * (interrupted by a restart) instead of vanishing.
 */

export type StudioJobStatus = 'planning' | 'generating' | 'done' | 'failed' | 'cancelled';

export interface StudioJob {
  id: string;
  userId: number;
  projectId: number | null;
  kind: string;
  status: StudioJobStatus;
  prompt: string;
  name: string;
  projectKind: string;
  projectType: string;
  doneFiles: string[];
  pendingFiles: string[];
  missing: string[];
  summary: string;
  error: string | null;
  errorKind: string | null;
  cancelRequested: boolean;
  retryOf: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

const TERMINAL: StudioJobStatus[] = ['done', 'failed', 'cancelled'];

function rowToJob(r: any): StudioJob {
  const arr = (s: string): string[] => { try { const v = JSON.parse(s ?? '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
  return {
    id: String(r.id), userId: Number(r.user_id), projectId: r.project_id == null ? null : Number(r.project_id),
    kind: String(r.kind), status: r.status as StudioJobStatus,
    prompt: String(r.prompt ?? ''), name: String(r.name ?? ''), projectKind: String(r.project_kind ?? 'website'),
    projectType: String(r.project_type ?? ''),
    doneFiles: arr(r.done_files_json), pendingFiles: arr(r.pending_files_json), missing: arr(r.missing_json),
    summary: String(r.summary ?? ''), error: r.error ?? null, errorKind: r.error_kind ?? null,
    cancelRequested: !!r.cancel_requested, retryOf: r.retry_of ?? null,
    createdAt: String(r.created_at), updatedAt: String(r.updated_at), finishedAt: r.finished_at ?? null,
  };
}

export function newJobId(): string {
  return 'job_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function createStudioJob(db: Db, input: {
  id: string; userId: number; kind?: string; prompt: string; name: string;
  projectKind: string; projectType?: string; retryOf?: string | null;
}): StudioJob {
  db.prepare(`INSERT INTO studio_jobs (id, user_id, kind, status, prompt, name, project_kind, project_type, retry_of)
    VALUES (?, ?, ?, 'planning', ?, ?, ?, ?, ?)`)
    .run(input.id, input.userId, input.kind ?? 'generate_multi', input.prompt, input.name, input.projectKind, input.projectType ?? '', input.retryOf ?? null);
  logJobEvent(db, input.id, 'queue', 'info', 'Generation job created.');
  return getStudioJob(db, input.userId, input.id)!;
}

/** Owner-scoped read: another user's job is indistinguishable from missing. */
export function getStudioJob(db: Db, userId: number, jobId: string): StudioJob | null {
  const r = db.prepare('SELECT * FROM studio_jobs WHERE id = ? AND user_id = ?').get(jobId, userId) as any;
  return r ? rowToJob(r) : null;
}

export function listStudioJobs(db: Db, userId: number, limit = 20): StudioJob[] {
  const rows = db.prepare('SELECT * FROM studio_jobs WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?').all(userId, limit) as any[];
  return rows.map(rowToJob);
}

export function updateStudioJob(db: Db, jobId: string, patch: Partial<{
  status: StudioJobStatus; projectId: number | null; doneFiles: string[]; pendingFiles: string[];
  missing: string[]; summary: string; error: string | null; errorKind: string | null;
}>): void {
  const sets: string[] = ["updated_at = datetime('now')"];
  const vals: any[] = [];
  if (patch.status !== undefined) {
    sets.push('status = ?'); vals.push(patch.status);
    if (TERMINAL.includes(patch.status)) sets.push("finished_at = datetime('now')");
  }
  if (patch.projectId !== undefined) { sets.push('project_id = ?'); vals.push(patch.projectId); }
  if (patch.doneFiles !== undefined) { sets.push('done_files_json = ?'); vals.push(JSON.stringify(patch.doneFiles)); }
  if (patch.pendingFiles !== undefined) { sets.push('pending_files_json = ?'); vals.push(JSON.stringify(patch.pendingFiles)); }
  if (patch.missing !== undefined) { sets.push('missing_json = ?'); vals.push(JSON.stringify(patch.missing)); }
  if (patch.summary !== undefined) { sets.push('summary = ?'); vals.push(patch.summary); }
  if (patch.error !== undefined) { sets.push('error = ?'); vals.push(patch.error); }
  if (patch.errorKind !== undefined) { sets.push('error_kind = ?'); vals.push(patch.errorKind); }
  db.prepare(`UPDATE studio_jobs SET ${sets.join(', ')} WHERE id = ?`).run(...vals, jobId);
}

export function requestJobCancel(db: Db, userId: number, jobId: string): StudioJob | null {
  const job = getStudioJob(db, userId, jobId);
  if (!job) return null;
  if (TERMINAL.includes(job.status)) return job; // already finished — nothing to cancel
  db.prepare("UPDATE studio_jobs SET cancel_requested = 1, updated_at = datetime('now') WHERE id = ?").run(jobId);
  logJobEvent(db, jobId, 'cancel', 'warn', 'Cancellation requested by the user.');
  return getStudioJob(db, userId, jobId);
}

export function isCancelRequested(db: Db, jobId: string): boolean {
  const r = db.prepare('SELECT cancel_requested FROM studio_jobs WHERE id = ?').get(jobId) as any;
  return !!r?.cancel_requested;
}

export function logJobEvent(db: Db, jobId: string, stage: string, level: 'info' | 'warn' | 'error', message: string): void {
  db.prepare('INSERT INTO studio_job_events (job_id, stage, level, message) VALUES (?, ?, ?, ?)')
    .run(jobId, stage.slice(0, 40), level, message.slice(0, 500));
}

export function listJobEvents(db: Db, jobId: string, limit = 200): Array<{ id: number; stage: string; level: string; message: string; createdAt: string }> {
  const rows = db.prepare('SELECT id, stage, level, message, created_at FROM studio_job_events WHERE job_id = ? ORDER BY id ASC LIMIT ?').all(jobId, limit) as any[];
  return rows.map((r) => ({ id: Number(r.id), stage: String(r.stage), level: String(r.level), message: String(r.message), createdAt: String(r.created_at) }));
}

/**
 * Boot sweep: any job left in a running state by a previous process was
 * interrupted by the restart/deploy. Mark it failed with the TRUE reason
 * (and log it) — never leave it "running" forever, never delete it.
 * Returns how many jobs were marked.
 */
export function markInterruptedJobs(db: Db): number {
  const rows = db.prepare("SELECT id FROM studio_jobs WHERE status IN ('planning', 'generating')").all() as any[];
  for (const r of rows) {
    updateStudioJob(db, String(r.id), { status: 'failed', error: 'Interrupted by a server restart — please retry.', errorKind: 'interrupted' });
    logJobEvent(db, String(r.id), 'restart', 'error', 'Job was interrupted by a server restart and could not resume.');
  }
  return rows.length;
}

/** The poll response shape the Mini App has always consumed. */
export function toClientJob(job: StudioJob) {
  return {
    status: job.status, doneFiles: job.doneFiles, pendingFiles: job.pendingFiles,
    projectId: job.projectId, missing: job.missing, summary: job.summary, error: job.error,
  };
}
