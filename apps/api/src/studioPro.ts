import { inflateRawSync } from 'node:zlib';
import type { Db } from './db.js';
import { getStudioProject, saveStudioProject } from './ecosystem.js';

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

/* Phase 5 — line diff + edit-change computation for AI Edit proposals.
 * diffLines uses an LCS over lines; for very large files (line product
 * above the cap) it falls back to a multiset comparison so counts stay
 * honest without an O(n·m) blow-up. */
export function diffLines(before: string, after: string): { added: number; removed: number } {
  const a = before.split('\n');
  const b = after.split('\n');
  if (a.length * b.length > 4_000_000) {
    const counts = new Map<string, number>();
    for (const line of a) counts.set(line, (counts.get(line) ?? 0) + 1);
    let common = 0;
    for (const line of b) { const c = counts.get(line) ?? 0; if (c > 0) { common++; counts.set(line, c - 1); } }
    return { added: b.length - common, removed: a.length - common };
  }
  const dp: number[] = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let prev = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  const common = dp[b.length];
  return { added: b.length - common, removed: a.length - common };
}

export interface EditChange {
  path: string;
  kind: 'added' | 'modified' | 'deleted' | 'unchanged';
  addedLines: number;
  removedLines: number;
  before?: string;
  after?: string;
  truncated?: boolean;
}

const CHANGE_CONTENT_CAP = 24_000;

/** Compare the current file set with a proposed one, per file. */
export function computeEditChanges(current: StudioFile[], proposed: StudioFile[]): EditChange[] {
  const cur = new Map(current.map((f) => [f.path, f.content]));
  const prop = new Map(proposed.map((f) => [f.path, f.content]));
  const out: EditChange[] = [];
  for (const [path, content] of prop) {
    if (!cur.has(path)) {
      out.push({ path, kind: 'added', addedLines: content.split('\n').length, removedLines: 0, after: content.slice(0, CHANGE_CONTENT_CAP), truncated: content.length > CHANGE_CONTENT_CAP });
    } else if (cur.get(path) !== content) {
      const d = diffLines(cur.get(path)!, content);
      out.push({ path, kind: 'modified', addedLines: d.added, removedLines: d.removed, before: cur.get(path)!.slice(0, CHANGE_CONTENT_CAP), after: content.slice(0, CHANGE_CONTENT_CAP), truncated: cur.get(path)!.length > CHANGE_CONTENT_CAP || content.length > CHANGE_CONTENT_CAP });
    } else {
      out.push({ path, kind: 'unchanged', addedLines: 0, removedLines: 0 });
    }
  }
  for (const [path, content] of cur) {
    if (!prop.has(path)) out.push({ path, kind: 'deleted', addedLines: 0, removedLines: content.split('\n').length, before: content.slice(0, CHANGE_CONTENT_CAP), truncated: content.length > CHANGE_CONTENT_CAP });
  }
  return out.sort((x, y) => x.path.localeCompare(y.path));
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
/* Phase 6 — full-project static audit. Extends the original index-only
 * checks to EVERY file, grouped into honestly-labelled STATIC scores
 * (heuristics over the source text — not a browser, not Lighthouse).
 * The original staticChecks() below is kept for compatibility. */
export interface AuditCheck extends CheckResult { category: 'seo' | 'performance' | 'security' | 'accessibility'; file: string }
export interface AuditReport {
  checks: AuditCheck[];
  scores: { seo: number; performance: number; security: number; accessibility: number; overall: number };
  failed: AuditCheck[];
  note: string;
}

export function auditProject(files: StudioFile[]): AuditReport {
  const checks: AuditCheck[] = [];
  const push = (category: AuditCheck['category'], file: string, id: string, ok: boolean, detail: string) => checks.push({ category, file, id, ok, detail });
  const htmlFiles = files.filter((f) => /\.html?$/i.test(f.path));
  for (const f of htmlFiles) {
    const html = f.content;
    const has = (re: RegExp) => re.test(html);
    push('seo', f.path, 'title', has(/<title>[^<]{3,}<\/title>/i), `${f.path}: non-empty <title>`);
    push('seo', f.path, 'meta_description', has(/<meta[^>]+name=["']description["']/i), `${f.path}: meta description present`);
    push('accessibility', f.path, 'viewport', has(/<meta[^>]+name=["']viewport["']/i), `${f.path}: responsive viewport meta present`);
    push('accessibility', f.path, 'lang', has(/<html[^>]+lang=/i), `${f.path}: <html lang> set`);
    push('seo', f.path, 'single_h1', (html.match(/<h1[\s>]/gi) ?? []).length === 1, `${f.path}: exactly one <h1>`);
    const imgs = html.match(/<img\b[^>]*>/gi) ?? [];
    const withAlt = imgs.filter((t) => /alt\s*=/.test(t)).length;
    push('accessibility', f.path, 'img_alt', imgs.length === 0 || withAlt === imgs.length, `${f.path}: images with alt text ${withAlt}/${imgs.length}`);
    push('security', f.path, 'no_inline_handlers', !/\son\w+\s*=\s*["']/.test(html), `${f.path}: no inline event handlers`);
    push('security', f.path, 'no_http_resources', !/(?:src|href)\s*=\s*["']http:\/\//i.test(html), `${f.path}: no insecure http:// resources`);
    push('performance', f.path, 'html_size', f.content.length <= 200_000, `${f.path}: size ${f.content.length} chars (≤200k)`);
  }
  const css = files.filter((f) => /\.css$/i.test(f.path));
  const js = files.filter((f) => /\.js$/i.test(f.path));
  if (htmlFiles.length) push('performance', '(project)', 'has_css', css.length > 0 || htmlFiles.some((f) => /<style[\s>]/i.test(f.content)), 'Project has styling (CSS file or <style>)');
  for (const f of js) {
    push('security', f.path, 'no_eval', !/\beval\s*\(/.test(f.content), `${f.path}: no eval()`);
    push('security', f.path, 'no_document_write', !/document\.write\s*\(/.test(f.content), `${f.path}: no document.write()`);
    push('performance', f.path, 'js_size', f.content.length <= 200_000, `${f.path}: size ${f.content.length} chars (≤200k)`);
  }
  const total = files.reduce((s, f) => s + f.content.length, 0);
  push('performance', '(project)', 'total_size', total <= 800_000, `Total project size ${total} chars (≤800k)`);
  const score = (cat: AuditCheck['category']) => {
    const inCat = checks.filter((c) => c.category === cat);
    if (!inCat.length) return 100;
    return Math.round((inCat.filter((c) => c.ok).length / inCat.length) * 100);
  };
  const scores = { seo: score('seo'), performance: score('performance'), security: score('security'), accessibility: score('accessibility'), overall: 0 };
  scores.overall = Math.round((scores.seo + scores.performance + scores.security + scores.accessibility) / 4);
  return { checks, scores, failed: checks.filter((c) => !c.ok), note: 'Static audit only — heuristic checks over the source files, not a browser or Lighthouse run.' };
}

/** Files of one stored version snapshot (owner-scoped), or null. */
export function getVersionFiles(db: Db, userId: number, projectId: number, versionId: number): StudioFile[] | null {
  if (!getStudioProject(db, userId, projectId)) return null;
  const v = db.prepare('SELECT snapshot_json FROM studio_versions WHERE id = ? AND project_id = ?').get(versionId, projectId) as any;
  if (!v) return null;
  try { return JSON.parse(v.snapshot_json) as StudioFile[]; } catch { return null; }
}

/** The version immediately older than versionId in the same project. */
export function getPreviousVersionFiles(db: Db, userId: number, projectId: number, versionId: number): StudioFile[] | null {
  if (!getStudioProject(db, userId, projectId)) return null;
  const v = db.prepare('SELECT snapshot_json FROM studio_versions WHERE project_id = ? AND id < ? ORDER BY id DESC LIMIT 1').get(projectId, versionId) as any;
  if (!v) return null;
  try { return JSON.parse(v.snapshot_json) as StudioFile[]; } catch { return null; }
}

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

/* ---------------- large prompts + multi-stage generation (2026-12-02) ----------------
 * Rules (owner spec): NEVER silently truncate a user prompt. Prompts up
 * to STUDIO_MAX_PROMPT_CHARS are accepted whole and stored whole; longer
 * ones are rejected with a clear error. Prompts above
 * STUDIO_MULTI_STAGE_THRESHOLD are built in stages — plan first, then
 * files in batches — with the FULL original prompt given to every stage,
 * and any planned file that could not be generated is reported as
 * missing instead of being silently skipped. */

export const STUDIO_MAX_PROMPT_CHARS = 50_000;
export const STUDIO_MULTI_STAGE_THRESHOLD = 3_500;

export interface ProjectPlanFile { path: string; purpose: string }
export interface ProjectDesign { palette: string[]; typography: string; layout: string; notes: string }
export interface ProjectPlan { summary: string; files: ProjectPlanFile[]; features: string[]; design?: ProjectDesign }

/** Render the planner's design brief as a real project file (DESIGN.md)
 * so the design stage leaves a visible, editable artifact in the tree. */
export function designToMarkdown(plan: ProjectPlan): string | null {
  const d = plan.design;
  if (!d) return null;
  const lines = [
    `# Design Brief — ${plan.summary || 'Project'}`,
    '',
    '## Color palette',
    ...(d.palette.length ? d.palette.map((c) => `- ${c}`) : ['- (not specified)']),
    '',
    '## Typography',
    d.typography || '(not specified)',
    '',
    '## Layout',
    d.layout || '(not specified)',
    '',
    '## Notes',
    d.notes || '(none)',
    '',
    '## Planned files',
    ...plan.files.map((f) => `- ${f.path} — ${f.purpose}`),
    '',
  ];
  return lines.join('\n');
}

export function designSummaryLine(plan: ProjectPlan): string {
  const d = plan.design;
  if (!d) return '';
  return `Design brief: palette ${d.palette.join(', ') || '—'}; typography ${d.typography || '—'}; layout ${d.layout || '—'}${d.notes ? `; notes ${d.notes}` : ''}`;
}

export const PLANNER_SYSTEM_PROMPT = `You are the planning stage of Onno Studio, an expert website and app builder. Read the user's complete project description and reply with ONLY a JSON object, no markdown fences, in exactly this shape:
{"summary":"one or two sentences","files":[{"path":"index.html","purpose":"what this file does"}, ...],"features":["feature the user asked for", ...],"design":{"palette":["#hex or color name", ...],"typography":"fonts and type style","layout":"layout approach","notes":"design notes"}}
Rules:
- Always include index.html. Plan every page, stylesheet, script and data file needed to cover ALL of the user's requirements — read the whole description carefully, including details near the end.
- Keep paths simple and relative (about.html, styles.css, app.js, data.js). At most 12 files.
- The features list must reflect what the user actually asked for, in their terms.
- The design brief must fit the user's brand, audience and any colors or style they mentioned.`;

export function parseProjectPlan(text: string): ProjectPlan | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const obj = JSON.parse(text.slice(start, end + 1));
    if (!Array.isArray(obj.files)) return null;
    const files: ProjectPlanFile[] = [];
    const seen = new Set<string>();
    for (const f of obj.files) {
      const path = safePath(String(f?.path ?? ''));
      if (!path || seen.has(path)) continue;
      seen.add(path);
      files.push({ path, purpose: String(f?.purpose ?? '').slice(0, 200) });
      if (files.length >= 12) break;
    }
    if (!files.length) return null;
    if (!seen.has('index.html')) files.unshift({ path: 'index.html', purpose: 'Main entry page' });
    const features = Array.isArray(obj.features) ? obj.features.map((x: any) => String(x).slice(0, 160)).filter(Boolean).slice(0, 30) : [];
    let design: ProjectDesign | undefined;
    if (obj.design && typeof obj.design === 'object') {
      const palette = Array.isArray(obj.design.palette) ? obj.design.palette.map((x: any) => String(x).slice(0, 60)).filter(Boolean).slice(0, 8) : [];
      design = {
        palette,
        typography: String(obj.design.typography ?? '').slice(0, 300),
        layout: String(obj.design.layout ?? '').slice(0, 300),
        notes: String(obj.design.notes ?? '').slice(0, 500),
      };
      if (!palette.length && !design.typography && !design.layout && !design.notes) design = undefined;
    }
    return { summary: String(obj.summary ?? '').slice(0, 400), files, features, design };
  } catch { return null; }
}

/** Batch layout: index.html first (alone — everything links to it), then the rest in groups of 3. */
export function planBatches(plan: ProjectPlan): string[][] {
  const paths = plan.files.map((f) => f.path);
  const batches: string[][] = [];
  if (paths.includes('index.html')) batches.push(['index.html']);
  const rest = paths.filter((p) => p !== 'index.html');
  for (let i = 0; i < rest.length; i += 3) batches.push(rest.slice(i, i + 3));
  return batches;
}

/** Parse a generation response that may contain any subset of files (no index.html requirement). */
export function parseFileBatch(text: string): StudioFile[] | null {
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
    return files.length ? files : null;
  } catch { return null; }
}

export type StudioCompleteFn = (systemPrompt: string, message: string) => Promise<string>;
export interface MultiStageProgress { stage: 'planning' | 'generating'; plan?: ProjectPlan; doneFiles: string[]; pendingFiles: string[] }
export interface MultiStageResult { files: StudioFile[]; summary: string; plan: ProjectPlan; missing: string[]; batchesRun: number; design?: string }

/** Map a generation failure to an honest, user-actionable message.
 * The generic string remains ONLY for truly unknown failures; known
 * causes (provider capacity, quota, the project limit, a server-side
 * configuration problem) are named so the user — and the owner — can
 * tell what actually happened instead of guessing. */
export function studioGenerationErrorMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e ?? '');
  if (msg.includes('at most')) return msg; // e.g. the Studio project limit — user-actionable, show verbatim
  const kind = (e as { kind?: string } | null)?.kind;
  if (kind === 'temporary_capacity' || kind === 'provider_error' || kind === 'network_or_unknown') {
    return 'The AI service is temporarily unavailable (provider capacity). Your description is still in the form — please try again in a few minutes.';
  }
  if (kind === 'quota_or_rate_limit') return 'The AI usage quota is exhausted right now. Please try again later.';
  if (kind === 'not_configured' || kind === 'key_problem' || kind === 'model_unavailable') {
    return 'The AI service is not configured correctly on the server. Please tell the owner.';
  }
  return 'Generation failed just now. Please try again.';
}

/** Thrown by runMultiStageGeneration when the caller reports (via
 * opts.shouldStop) that the job was cancelled. Distinct type so the job
 * runner can mark the job 'cancelled' instead of 'failed'. */
export class StudioJobCancelledError extends Error {
  constructor() { super('Generation cancelled by the user.'); this.name = 'StudioJobCancelledError'; }
}

export async function runMultiStageGeneration(
  complete: StudioCompleteFn,
  prompt: string,
  opts: { projectType?: string; onProgress?: (p: MultiStageProgress) => void; shouldStop?: () => boolean } = {},
): Promise<MultiStageResult | null> {
  const typeLine = opts.projectType ? `\nProject type requested by the user: ${opts.projectType}` : '';
  if (opts.shouldStop?.()) throw new StudioJobCancelledError();
  let planText: string;
  try {
    planText = await complete(PLANNER_SYSTEM_PROMPT, prompt + typeLine);
  } catch {
    // A provider failure at the planning stage must not kill the whole
    // job: returning null engages the caller's single-generation
    // fallback, which gets its own chance (and its own honest error).
    return null;
  }
  const plan = parseProjectPlan(planText);
  if (!plan) return null;
  const batches = planBatches(plan);
  const planned = plan.files.map((f) => f.path);
  opts.onProgress?.({ stage: 'generating', plan, doneFiles: [], pendingFiles: planned });
  const byPath = new Map<string, StudioFile>();
  let batchesRun = 0;
  for (const batch of batches) {
    if (opts.shouldStop?.()) throw new StudioJobCancelledError();
    const doneSoFar = [...byPath.keys()];
    const message =
      `Project plan: ${plan.summary}\nPlanned features: ${plan.features.join('; ') || '(see description)'}\n` +
      (designSummaryLine(plan) ? `${designSummaryLine(plan)}\n` : '') +
      `\n` +
      `The user's COMPLETE original description follows — build to all of it:\n${prompt}${typeLine}\n\n` +
      (doneSoFar.length ? `Already generated (do not repeat these): ${doneSoFar.join(', ')}\n` : '') +
      `Generate ONLY these files now, completely and functionally: ${batch.join(', ')}`;
    // One retry per batch. A provider THROW counts as a failed attempt,
    // exactly like an unparseable reply — one bad call must not discard
    // every file the other batches already produced.
    const tryBatch = async (): Promise<StudioFile[] | null> => {
      try { return parseFileBatch(await complete(STUDIO_PRO_SYSTEM_PROMPT, message)); }
      catch { return null; }
    };
    let files = await tryBatch();
    if (!files) files = await tryBatch();
    batchesRun++;
    if (files) for (const f of files) if (batch.includes(f.path)) byPath.set(f.path, f);
    opts.onProgress?.({ stage: 'generating', plan, doneFiles: [...byPath.keys()], pendingFiles: planned.filter((p) => !byPath.has(p)) });
  }
  const missing = planned.filter((p) => !byPath.has(p));
  const designMd = designToMarkdown(plan);
  const files = [...byPath.values()];
  if (designMd && !byPath.has('DESIGN.md')) files.push({ path: 'DESIGN.md', content: designMd });
  return { files, summary: plan.summary, plan, missing, batchesRun, design: designMd ?? undefined };
}

/** Studio Phase 3 — duplicate a project with all its current files.
 * The copy counts toward the same project limit (saveStudioProject
 * throws the honest limit error, surfaced to the caller). */
export function duplicateStudioProject(db: Db, userId: number, id: number): { ok: boolean; error?: string; projectId?: number } {
  const src = getStudioProject(db, userId, id);
  if (!src) return { ok: false, error: 'Project not found.' };
  const files = getProjectFiles(db, userId, id);
  let copy: ReturnType<typeof saveStudioProject>;
  try {
    copy = saveStudioProject(db, userId, { name: (src.name + ' (copy)').slice(0, 100), prompt: src.prompt, kind: src.kind, html: src.html });
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'Could not duplicate the project.' };
  }
  if (files && files.length) {
    const saved = saveProjectFiles(db, userId, copy.id, files, 'duplicate');
    if (!saved.ok) return { ok: false, error: saved.error ?? 'Could not copy the project files.' };
  }
  return { ok: true, projectId: copy.id };
}
