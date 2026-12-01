import { inflateRawSync } from 'node:zlib';
import type { Db } from './db.js';
import { getStudioProject } from './ecosystem.js';

/**
 * Onno Studio Pro: multi-file projects, version history with rollback,
 * ZIP export/import, and static quality checks. Generation produces
 * real files; nothing here executes generated code (execution stays
 * INFRASTRUCTURE REQUIRED — never on the API host).
 */
export interface StudioFile { path: string; content: string }
export const MAX_FILES = 40;
export const MAX_FILE_CHARS = 200_000;
export const MAX_TOTAL_CHARS = 800_000;

export function safePath(p: string): string | null {
  const path = String(p ?? '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!path || path.includes('..') || path.length > 120) return null;
  if (!/^[A-Za-z0-9._\-/]+$/.test(path)) return null;
  return path;
}

export function getProjectFiles(db: Db, userId: number, projectId: number): StudioFile[] | null {
  const project = getStudioProject(db, userId, projectId);
  if (!project) return null;
  const rows = db.prepare('SELECT path, content FROM studio_files WHERE project_id = ? ORDER BY path').all(projectId) as any[];
  if (rows.length) return rows.map((r) => ({ path: r.path, content: r.content }));
  // v1 single-file project: surface its html as index.html.
  return project.html ? [{ path: 'index.html', content: project.html }] : [];
}

export function saveProjectFiles(db: Db, userId: number, projectId: number, files: StudioFile[], label = ''): { ok: boolean; error?: string; versionId?: number } {
  const project = getStudioProject(db, userId, projectId);
  if (!project) return { ok: false, error: 'Project not found.' };
  const clean: StudioFile[] = [];
  let total = 0;
  for (const f of files.slice(0, MAX_FILES)) {
    const path = safePath(f.path);
    if (!path) return { ok: false, error: `Invalid file path: ${f.path}` };
    const content = String(f.content ?? '').slice(0, MAX_FILE_CHARS);
    total += content.length;
    clean.push({ path, content });
  }
  if (total > MAX_TOTAL_CHARS) return { ok: false, error: 'Project is too large.' };
  if (!clean.some((f) => f.path === 'index.html')) return { ok: false, error: 'A project needs an index.html entry page.' };
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM studio_files WHERE project_id = ?').run(projectId);
    const ins = db.prepare('INSERT INTO studio_files (project_id, path, content) VALUES (?, ?, ?)');
    for (const f of clean) ins.run(projectId, f.path, f.content);
    const v = db.prepare('INSERT INTO studio_versions (project_id, label, snapshot_json) VALUES (?, ?, ?)')
      .run(projectId, label.slice(0, 80), JSON.stringify(clean));
    // Keep the v1 html column in sync with index.html for older surfaces.
    const index = clean.find((f) => f.path === 'index.html');
    if (index) db.prepare(`UPDATE studio_projects SET html = ?, updated_at = datetime('now') WHERE id = ?`).run(index.content, projectId);
    db.exec('COMMIT');
    return { ok: true, versionId: Number(v.lastInsertRowid) };
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function listVersions(db: Db, userId: number, projectId: number): any[] | null {
  if (!getStudioProject(db, userId, projectId)) return null;
  return db.prepare('SELECT id, label, created_at FROM studio_versions WHERE project_id = ? ORDER BY id DESC LIMIT 50').all(projectId) as any[];
}
export function rollbackToVersion(db: Db, userId: number, projectId: number, versionId: number): boolean {
  const v = db.prepare('SELECT snapshot_json FROM studio_versions WHERE id = ? AND project_id = ?').get(versionId, projectId) as any;
  if (!v) return false;
  const files = JSON.parse(v.snapshot_json) as StudioFile[];
  const r = saveProjectFiles(db, userId, projectId, files, 'rollback');
  return r.ok;
}

/* ---------------- ZIP (STORE write / STORE+DEFLATE read, pure Node) ---------------- */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function zipStore(files: StudioFile[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.path, 'utf8');
    const data = Buffer.from(f.content, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(offset, 42);
    central.push(cen, name);
    offset += 30 + name.length + data.length;
  }
  const centralSize = central.reduce((a, b) => a + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...central, end]);
}
export function unzipFiles(buf: Buffer): StudioFile[] | null {
  const files: StudioFile[] = [];
  let i = 0;
  try {
    while (i + 30 <= buf.length && buf.readUInt32LE(i) === 0x04034b50) {
      const method = buf.readUInt16LE(i + 8);
      const compSize = buf.readUInt32LE(i + 18);
      const nameLen = buf.readUInt16LE(i + 26);
      const extraLen = buf.readUInt16LE(i + 28);
      const name = buf.subarray(i + 30, i + 30 + nameLen).toString('utf8');
      const dataStart = i + 30 + nameLen + extraLen;
      const comp = buf.subarray(dataStart, dataStart + compSize);
      let content: Buffer;
      if (method === 0) content = Buffer.from(comp);
      else if (method === 8) content = inflateRawSync(comp);
      else return null;
      const path = safePath(name);
      if (path && !name.endsWith('/')) files.push({ path, content: content.toString('utf8') });
      i = dataStart + compSize;
    }
  } catch { return null; }
  return files.length ? files : null;
}

/* ---------------- static quality checks (labelled as static) ---------------- */
export interface CheckResult { id: string; ok: boolean; detail: string }
export function staticChecks(files: StudioFile[]): CheckResult[] {
  const index = files.find((f) => f.path === 'index.html');
  const html = index?.content ?? '';
  const out: CheckResult[] = [];
  const has = (re: RegExp) => re.test(html);
  out.push({ id: 'title', ok: has(/<title>[^<]{3,}<\/title>/i), detail: 'index.html has a non-empty <title>' });
  out.push({ id: 'meta_description', ok: has(/<meta[^>]+name=["']description["']/i), detail: 'Meta description present (SEO)' });
  out.push({ id: 'viewport', ok: has(/<meta[^>]+name=["']viewport["']/i), detail: 'Responsive viewport meta present' });
  out.push({ id: 'lang', ok: has(/<html[^>]+lang=/i), detail: '<html lang> set (accessibility)' });
  out.push({ id: 'single_h1', ok: (html.match(/<h1[\s>]/gi) ?? []).length === 1, detail: 'Exactly one <h1> (structure/SEO)' });
  const imgs = html.match(/<img\b[^>]*>/gi) ?? [];
  const withAlt = imgs.filter((t) => /alt\s*=/.test(t)).length;
  out.push({ id: 'img_alt', ok: imgs.length === 0 || withAlt === imgs.length, detail: `Images with alt text: ${withAlt}/${imgs.length} (accessibility)` });
  out.push({ id: 'no_inline_handlers', ok: !/\son\w+\s*=\s*["']/.test(html), detail: 'No inline event handlers (security hygiene)' });
  out.push({ id: 'size', ok: html.length <= 200_000, detail: `index.html size ${html.length} chars (performance)` });
  return out;
}

/* ---------------- generation prompt ---------------- */
export const STUDIO_PRO_SYSTEM_PROMPT = `You are Onno Studio, an expert website and app builder. Reply with ONLY a JSON object, no markdown fences, in exactly this shape:
{"files":[{"path":"index.html","content":"..."}, ...], "summary":"one sentence"}
Rules:
- Build a complete, functional, multi-file project. Always include index.html. Link pages relatively (about.html, etc.) and share styles via styles.css and logic via app.js when useful.
- Real functionality only: working navigation between pages, working forms with client-side validation, interactive elements that actually do something in JavaScript. No placeholder buttons.
- Modern, responsive design (mobile/tablet/desktop), semantic HTML, accessible (labels, alt text), SEO basics (title, meta description per page).
- No external accounts, no fake backends: if data is needed, use localStorage and say so in the summary.
- Keep each file under 60000 characters; keep the whole project under 10 files unless asked for more.`;
export function parseGeneratedProject(text: string): { files: StudioFile[]; summary: string } | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const obj = JSON.parse(text.slice(start, end + 1));
    if (!Array.isArray(obj.files)) return null;
    const files: StudioFile[] = [];
    for (const f of obj.files) {
      const path = safePath(String(f?.path ?? ''));
      if (!path) continue;
      files.push({ path, content: String(f?.content ?? '').slice(0, MAX_FILE_CHARS) });
    }
    if (!files.some((f) => f.path === 'index.html')) return null;
    return { files, summary: String(obj.summary ?? '').slice(0, 300) };
  } catch { return null; }
}
