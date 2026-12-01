import { randomBytes } from 'node:crypto';
import type { Db } from './db.js';
import { getProjectFiles, saveProjectFiles, type StudioFile } from './studioPro.js';
import { effectivePlan } from './billing.js';

/**
 * Native Onno AI Hosting (static): a published project is served from
 * an immutable version snapshot at /hosted/<slug>/... Deployment
 * history is preserved; rollback publishes an older snapshot under
 * the same stable slug. Full-stack runtimes are NOT faked here —
 * executing generated backends needs isolated runtime infrastructure
 * that this single-service deployment does not have.
 */
export interface Deployment {
  id: number; userId: number; projectId: number; kind: string; provider: string | null;
  versionId: number | null; slug: string | null; url: string | null; status: string; createdAt: string;
}
const row = (r: any): Deployment => ({ id: r.id, userId: r.user_id, projectId: r.project_id, kind: r.kind, provider: r.provider,
  versionId: r.version_id, slug: r.slug, url: r.url, status: r.status, createdAt: r.created_at });

export function publishNative(db: Db, userId: number, projectId: number, versionId?: number): { ok: boolean; error?: string; deployment?: Deployment } {
  const files = getProjectFiles(db, userId, projectId);
  if (!files) return { ok: false, error: 'Project not found.' };
  if (!files.length) return { ok: false, error: 'Project has no files yet.' };
  const plan = effectivePlan(db, userId);
  const liveCount = (db.prepare(`SELECT COUNT(DISTINCT project_id) AS c FROM deployments WHERE user_id = ? AND kind = 'native' AND status = 'live'`).get(userId) as any).c as number;
  const alreadyLive = db.prepare(`SELECT id FROM deployments WHERE user_id = ? AND project_id = ? AND kind = 'native' AND status = 'live'`).get(userId, projectId);
  if (!alreadyLive && liveCount >= plan.quotas.deployments) {
    return { ok: false, error: `Your ${plan.name} plan allows ${plan.quotas.deployments} hosted projects. Upgrade to host more.` };
  }
  // Ensure a version snapshot exists to pin this deployment to.
  let vid = versionId;
  if (!vid) {
    const latest = db.prepare('SELECT id FROM studio_versions WHERE project_id = ? ORDER BY id DESC LIMIT 1').get(projectId) as any;
    if (latest) vid = latest.id;
    else { const saved = saveProjectFiles(db, userId, projectId, files, 'publish'); if (!saved.ok) return { ok: false, error: saved.error }; vid = saved.versionId; }
  } else {
    const v = db.prepare('SELECT id FROM studio_versions WHERE id = ? AND project_id = ?').get(vid, projectId);
    if (!v) return { ok: false, error: 'Version not found.' };
  }
  const existing = db.prepare('SELECT slug FROM deployments WHERE project_id = ? AND slug IS NOT NULL ORDER BY id DESC LIMIT 1').get(projectId) as any;
  const slug: string = existing?.slug ?? `p${projectId}-${randomBytes(4).toString('hex')}`;
  const pinnedVersion: number = vid as number;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`UPDATE deployments SET status = 'stopped', slug = NULL WHERE project_id = ? AND kind = 'native' AND status = 'live'`).run(projectId);
    const r = db.prepare(`INSERT INTO deployments (user_id, project_id, kind, version_id, slug, url, status) VALUES (?, ?, 'native', ?, ?, ?, 'live')`)
      .run(userId, projectId, pinnedVersion, slug, `/hosted/${slug}/`);
    db.exec('COMMIT');
    const dep = db.prepare('SELECT * FROM deployments WHERE id = ?').get(Number(r.lastInsertRowid)) as any;
    return { ok: true, deployment: row(dep) };
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function stopDeployment(db: Db, userId: number, deploymentId: number): boolean {
  const r = db.prepare(`UPDATE deployments SET status = 'stopped', slug = NULL WHERE id = ? AND user_id = ? AND status = 'live'`).run(deploymentId, userId);
  return Number(r.changes) === 1;
}
export function listDeployments(db: Db, userId: number): Deployment[] {
  return (db.prepare('SELECT * FROM deployments WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(userId) as any[]).map(row);
}
export function recordExternalDeployment(db: Db, userId: number, projectId: number, provider: string, url: string): { ok: boolean; error?: string; deployment?: Deployment } {
  const files = getProjectFiles(db, userId, projectId);
  if (!files) return { ok: false, error: 'Project not found.' };
  if (!['vercel', 'netlify', 'github-pages'].includes(provider)) return { ok: false, error: 'Unknown provider.' };
  if (!/^https:\/\/[^\s]+$/.test(url)) return { ok: false, error: 'A valid https deployment URL is required.' };
  const r = db.prepare(`INSERT INTO deployments (user_id, project_id, kind, provider, url, status) VALUES (?, ?, 'external', ?, ?, 'live')`)
    .run(userId, projectId, provider, url);
  const dep = db.prepare('SELECT * FROM deployments WHERE id = ?').get(Number(r.lastInsertRowid)) as any;
  return { ok: true, deployment: row(dep) };
}

/** Public serving: resolve a slug to its pinned snapshot files. */
export function resolveHosted(db: Db, slug: string, relPath: string): { content: string; path: string } | null {
  const dep = db.prepare(`SELECT * FROM deployments WHERE slug = ? AND kind = 'native' AND status = 'live'`).get(slug) as any;
  if (!dep || dep.version_id == null) return null;
  const v = db.prepare('SELECT snapshot_json FROM studio_versions WHERE id = ?').get(dep.version_id) as any;
  if (!v) return null;
  const files = JSON.parse(v.snapshot_json) as StudioFile[];
  const wanted = relPath === '' || relPath === '/' ? 'index.html' : relPath.replace(/^\//, '');
  const exact = files.find((f) => f.path === wanted);
  if (exact) return { content: exact.content, path: exact.path };
  const index = files.find((f) => f.path === 'index.html');
  return index ? { content: index.content, path: 'index.html' } : null;
}

export function externalProvidersStatus(): Array<{ id: string; name: string; configured: boolean; note: string }> {
  const has = (k: string) => !!process.env[k];
  return [
    { id: 'vercel', name: 'Vercel', configured: has('VERCEL_OAUTH_CLIENT_ID'), note: 'OAuth app required from the owner; until then use ZIP export + manual deploy, then record the URL here.' },
    { id: 'netlify', name: 'Netlify', configured: has('NETLIFY_OAUTH_CLIENT_ID'), note: 'OAuth app required from the owner; until then use ZIP export + manual deploy, then record the URL here.' },
    { id: 'github-pages', name: 'GitHub Pages', configured: has('GITHUB_OAUTH_CLIENT_ID'), note: 'OAuth app required from the owner; until then use ZIP export + manual deploy, then record the URL here.' },
  ];
}
