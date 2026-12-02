import type { Db } from './db.js';
import { getStudioProject } from './ecosystem.js';
import type { StudioFile } from './studioPro.js';

/**
 * Studio Phase 5 — editor drafts + AI Edit proposals.
 *
 * Drafts: the workspace editor autosaves the file being typed into
 * studio_editor_drafts so a closed Mini App / crashed phone never loses
 * work. A draft is NOT a save — the project's real files change only via
 * the normal save path, which clears the drafts it covers.
 *
 * Proposals: AI Edit v2 never applies directly. The AI's proposed file
 * set is stored here, the client shows a per-file diff, and the owner
 * applies or rejects explicitly. A proposal whose file set omits
 * existing files DELETES them on apply — the apply endpoint refuses
 * unless the client confirms the deletions by name (see app.ts).
 */

export interface EditorDraft { path: string; content: string; updatedAt: string }

export function getDrafts(db: Db, userId: number, projectId: number): EditorDraft[] | null {
  if (!getStudioProject(db, userId, projectId)) return null;
  const rows = db.prepare('SELECT path, content, updated_at FROM studio_editor_drafts WHERE project_id = ? AND user_id = ? ORDER BY path').all(projectId, userId) as any[];
  return rows.map((r) => ({ path: r.path, content: r.content, updatedAt: r.updated_at }));
}

/** Upsert a draft. When the content equals the saved file, the draft is
 * pointless — it is removed instead (returns 'cleared'). */
export function putDraft(db: Db, userId: number, projectId: number, path: string, content: string, savedContent: string | null): boolean {
  if (!getStudioProject(db, userId, projectId)) return false;
  if (savedContent !== null && savedContent === content) {
    db.prepare('DELETE FROM studio_editor_drafts WHERE project_id = ? AND user_id = ? AND path = ?').run(projectId, userId, path);
    return true;
  }
  db.prepare(`INSERT INTO studio_editor_drafts (project_id, user_id, path, content, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(project_id, user_id, path) DO UPDATE SET content = excluded.content, updated_at = datetime('now')`).run(projectId, userId, path, content);
  return true;
}

export function deleteDraft(db: Db, userId: number, projectId: number, path: string): boolean {
  if (!getStudioProject(db, userId, projectId)) return false;
  db.prepare('DELETE FROM studio_editor_drafts WHERE project_id = ? AND user_id = ? AND path = ?').run(projectId, userId, path);
  return true;
}

export function clearDraftsForPaths(db: Db, userId: number, projectId: number, paths: string[]): void {
  const del = db.prepare('DELETE FROM studio_editor_drafts WHERE project_id = ? AND user_id = ? AND path = ?');
  for (const p of paths) del.run(projectId, userId, p);
}

export interface EditProposal {
  id: number; projectId: number; instruction: string; summary: string;
  files: StudioFile[]; status: string; createdAt: string;
}

export function createProposal(db: Db, userId: number, projectId: number, instruction: string, summary: string, files: StudioFile[]): number {
  const info = db.prepare('INSERT INTO studio_edit_proposals (project_id, user_id, instruction, summary, files_json) VALUES (?, ?, ?, ?, ?)')
    .run(projectId, userId, instruction.slice(0, 10_000), summary.slice(0, 2_000), JSON.stringify(files)) as any;
  return Number(info.lastInsertRowid);
}

export function getProposal(db: Db, userId: number, projectId: number, proposalId: number): EditProposal | null {
  const r = db.prepare('SELECT * FROM studio_edit_proposals WHERE id = ? AND user_id = ? AND project_id = ?').get(proposalId, userId, projectId) as any;
  if (!r) return null;
  let files: StudioFile[] = [];
  try { files = JSON.parse(r.files_json); } catch { files = []; }
  return { id: r.id, projectId: r.project_id, instruction: r.instruction, summary: r.summary, files, status: r.status, createdAt: r.created_at };
}

export function resolveProposal(db: Db, userId: number, projectId: number, proposalId: number, status: 'applied' | 'rejected'): boolean {
  const info = db.prepare("UPDATE studio_edit_proposals SET status = ?, resolved_at = datetime('now') WHERE id = ? AND user_id = ? AND project_id = ? AND status = 'pending'")
    .run(status, proposalId, userId, projectId) as any;
  return Number(info.changes) > 0;
}
