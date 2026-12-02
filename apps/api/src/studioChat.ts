import type { Db } from './db.js';
import { getStudioProject } from './ecosystem.js';

/**
 * Studio Phase 4 — per-project AI chat + uploaded assets.
 *
 * Chat: a persisted conversation per project (studio_messages). The
 * assistant's context is the project's REAL state — name, kind, file
 * list with sizes, asset paths and the current index.html (capped) —
 * never invented project data. File changes still go through AI Edit
 * (which versions them); the chat answers, plans and explains.
 *
 * Assets: user-uploaded files stored on the uploads volume, served to
 * the preview (and referenceable as assets/<name> in pages). Names are
 * sanitized to a safe slug; the stored filename is random.
 */

export interface StudioMessage { id: number; role: 'user' | 'assistant'; content: string; createdAt: string }

export function listStudioMessages(db: Db, userId: number, projectId: number, limit = 100): StudioMessage[] | null {
  if (!getStudioProject(db, userId, projectId)) return null;
  const rows = db.prepare('SELECT id, role, content, created_at FROM studio_messages WHERE project_id = ? AND user_id = ? ORDER BY id ASC LIMIT ?')
    .all(projectId, userId, limit) as any[];
  return rows.map((r) => ({ id: Number(r.id), role: r.role as 'user' | 'assistant', content: String(r.content), createdAt: String(r.created_at) }));
}

export function addStudioMessage(db: Db, userId: number, projectId: number, role: 'user' | 'assistant', content: string): void {
  db.prepare('INSERT INTO studio_messages (project_id, user_id, role, content) VALUES (?, ?, ?, ?)')
    .run(projectId, userId, role, content.slice(0, 20_000));
}

/* ---------------- assets ---------------- */

export interface StudioAsset { id: number; name: string; mime: string; size: number; createdAt: string }

export function sanitizeAssetName(raw: string): string {
  const base = String(raw ?? '').split(/[\\/]/).pop() ?? '';
  const clean = base.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return clean || 'asset';
}

export function listStudioAssets(db: Db, userId: number, projectId: number): StudioAsset[] | null {
  if (!getStudioProject(db, userId, projectId)) return null;
  const rows = db.prepare('SELECT id, name, mime, size, created_at FROM studio_assets WHERE project_id = ? AND user_id = ? ORDER BY id ASC')
    .all(projectId, userId) as any[];
  return rows.map((r) => ({ id: Number(r.id), name: String(r.name), mime: String(r.mime), size: Number(r.size), createdAt: String(r.created_at) }));
}

export function addStudioAsset(db: Db, userId: number, projectId: number, input: { name: string; mime: string; size: number; storedName: string }): StudioAsset {
  db.prepare('INSERT INTO studio_assets (project_id, user_id, name, mime, size, stored_name) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(project_id, name) DO UPDATE SET mime = excluded.mime, size = excluded.size, stored_name = excluded.stored_name')
    .run(projectId, userId, input.name, input.mime, input.size, input.storedName);
  const r = db.prepare('SELECT id, name, mime, size, created_at FROM studio_assets WHERE project_id = ? AND name = ?').get(projectId, input.name) as any;
  return { id: Number(r.id), name: String(r.name), mime: String(r.mime), size: Number(r.size), createdAt: String(r.created_at) };
}

export function getStudioAssetByName(db: Db, userId: number, projectId: number, name: string): { storedName: string; mime: string } | null {
  const r = db.prepare('SELECT stored_name, mime FROM studio_assets WHERE project_id = ? AND user_id = ? AND name = ?').get(projectId, userId, name) as any;
  return r ? { storedName: String(r.stored_name), mime: String(r.mime) } : null;
}

export function deleteStudioAsset(db: Db, userId: number, projectId: number, assetId: number): { storedName: string } | null {
  const r = db.prepare('SELECT stored_name FROM studio_assets WHERE id = ? AND project_id = ? AND user_id = ?').get(assetId, projectId, userId) as any;
  if (!r) return null;
  db.prepare('DELETE FROM studio_assets WHERE id = ?').run(assetId);
  return { storedName: String(r.stored_name) };
}
