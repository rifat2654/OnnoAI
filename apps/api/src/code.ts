/**
 * Phase 5 — Onno Code workspace.
 *
 * Projects + files are stored in the database (content capped, own
 * projects only). Two kinds of help are offered, both REAL:
 *  - AI assist: the model reads the project and proposes an
 *    explanation + a full new version of one file; the user reviews
 *    and applies it explicitly (nothing is auto-written).
 *  - Static check: genuine syntax validation using real parsers that
 *    run in-process (V8 compile for JS, the TypeScript compiler for
 *    TS, JSON.parse for JSON, a basic tag-balance pass for HTML).
 *    This is NOT code execution and is never labelled as such.
 *
 * Code EXECUTION is deliberately absent: there is no secure sandbox
 * on this server, and running untrusted code on the production host
 * would endanger every user's data. The run endpoint answers an
 * honest 501 (IMPLEMENTED — INFRASTRUCTURE REQUIRED), never a
 * simulated result.
 */
import type { Db } from './db.js';

export interface CodeProject { id: number; user_id: number; name: string; created_at: string; updated_at: string }
export interface CodeFile { id: number; project_id: number; user_id: number; path: string; content: string; updated_at: string }

export const MAX_PROJECTS = 20;
export const MAX_FILES_PER_PROJECT = 50;
export const MAX_FILE_CHARS = 100_000;

export function createProject(db: Db, userId: number, name: string): CodeProject {
  const clean = name.trim().slice(0, 80);
  if (!clean) throw new Error('Give the project a name.');
  const count = db.prepare('SELECT COUNT(*) AS c FROM code_projects WHERE user_id = ?').get(userId) as unknown as { c: number };
  if (count.c >= MAX_PROJECTS) throw new Error(`You can have at most ${MAX_PROJECTS} code projects.`);
  const r = db.prepare('INSERT INTO code_projects (user_id, name) VALUES (?, ?)').run(userId, clean);
  return db.prepare('SELECT * FROM code_projects WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as CodeProject;
}
export function listProjects(db: Db, userId: number): CodeProject[] {
  return db.prepare('SELECT * FROM code_projects WHERE user_id = ? ORDER BY updated_at DESC').all(userId) as unknown as CodeProject[];
}
export function getProject(db: Db, userId: number, id: number): CodeProject | null {
  return (db.prepare('SELECT * FROM code_projects WHERE id = ? AND user_id = ?').get(id, userId) as unknown as CodeProject) ?? null;
}
export function deleteProject(db: Db, userId: number, id: number): boolean {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM code_files WHERE project_id = ? AND user_id = ?').run(id, userId);
    const r = db.prepare('DELETE FROM code_projects WHERE id = ? AND user_id = ?').run(id, userId);
    db.exec('COMMIT');
    return Number(r.changes) > 0;
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* noop */ } throw e; }
}
export function listCodeFiles(db: Db, userId: number, projectId: number): CodeFile[] {
  return db.prepare('SELECT * FROM code_files WHERE project_id = ? AND user_id = ? ORDER BY path').all(projectId, userId) as unknown as CodeFile[];
}
export function upsertCodeFile(db: Db, userId: number, projectId: number, path: string, content: string): CodeFile {
  const cleanPath = path.trim().replace(/^\/+/, '').slice(0, 200);
  if (!cleanPath || cleanPath.includes('..')) throw new Error('Invalid file path.');
  if (content.length > MAX_FILE_CHARS) throw new Error(`File is too large (max ${MAX_FILE_CHARS} characters).`);
  const count = db.prepare('SELECT COUNT(*) AS c FROM code_files WHERE project_id = ?').get(projectId) as unknown as { c: number };
  const existing = db.prepare('SELECT id FROM code_files WHERE project_id = ? AND path = ?').get(projectId, cleanPath) as { id: number } | undefined;
  if (!existing && count.c >= MAX_FILES_PER_PROJECT) throw new Error(`A project can have at most ${MAX_FILES_PER_PROJECT} files.`);
  db.prepare(`INSERT INTO code_files (project_id, user_id, path, content) VALUES (?, ?, ?, ?)
    ON CONFLICT(project_id, path) DO UPDATE SET content = excluded.content, updated_at = datetime('now')`)
    .run(projectId, userId, cleanPath, content);
  db.prepare("UPDATE code_projects SET updated_at = datetime('now') WHERE id = ?").run(projectId);
  return db.prepare('SELECT * FROM code_files WHERE project_id = ? AND path = ?').get(projectId, cleanPath) as unknown as CodeFile;
}
export function deleteCodeFile(db: Db, userId: number, projectId: number, fileId: number): boolean {
  const r = db.prepare('DELETE FROM code_files WHERE id = ? AND project_id = ? AND user_id = ?').run(fileId, projectId, userId);
  return Number(r.changes) > 0;
}

export function languageOf(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return ({ js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'typescript', jsx: 'javascript', py: 'python', json: 'json', html: 'html', htm: 'html', css: 'css', md: 'markdown' } as Record<string, string>)[ext] ?? 'text';
}

export interface CheckResult { path: string; language: string; ok: boolean; errors: string[]; note?: string }

/** REAL static checks. JS is compiled by V8 (parse only — the code is
 *  never executed), TS by the TypeScript compiler's transpile
 *  diagnostics, JSON by JSON.parse. Languages without an in-process
 *  parser say so honestly instead of pretending to check. */
export async function staticCheck(file: { path: string; content: string }): Promise<CheckResult> {
  const language = languageOf(file.path);
  const errors: string[] = [];
  try {
    if (language === 'javascript') {
      // Parse-only: constructing a Function compiles the source but
      // does NOT run it. A SyntaxError here is a real syntax error.
      new Function(file.content);
    } else if (language === 'typescript') {
      const ts = (await import('typescript')).default;
      const out = ts.transpileModule(file.content, {
        reportDiagnostics: true,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve },
        fileName: file.path,
      });
      for (const d of out.diagnostics ?? []) {
        if (d.category === ts.DiagnosticCategory.Error) {
          errors.push(ts.flattenDiagnosticMessageText(d.messageText, ' ').slice(0, 300));
        }
      }
    } else if (language === 'json') {
      JSON.parse(file.content);
    } else if (language === 'html') {
      const voids = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'area', 'base', 'col', 'embed', 'source', 'track', 'wbr']);
      const stack: string[] = [];
      for (const m of file.content.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g)) {
        const tag = m[1].toLowerCase();
        if (voids.has(tag) || m[0].endsWith('/>')) continue;
        if (m[0].startsWith('</')) {
          if (stack.pop() !== tag) errors.push(`Mismatched closing tag </${tag}>`);
        } else stack.push(tag);
      }
      if (stack.length) errors.push(`Unclosed tag(s): ${[...new Set(stack)].join(', ')}`);
      return { path: file.path, language, ok: errors.length === 0, errors, note: 'Basic tag-balance check only.' };
    } else {
      return { path: file.path, language, ok: false, errors: [], note: `No static checker is available on this server for ${language} yet — nothing was checked.` };
    }
  } catch (e: any) {
    errors.push(String(e?.message ?? 'Syntax error').slice(0, 300));
  }
  return { path: file.path, language, ok: errors.length === 0, errors };
}

/** Build the assist prompt material: file list + contents (capped). */
export function projectContext(files: CodeFile[], focusPath?: string | null): string {
  const MAX_TOTAL = 24_000;
  let used = 0;
  const parts: string[] = [];
  const ordered = [...files].sort((a, b) => (a.path === focusPath ? -1 : b.path === focusPath ? 1 : 0));
  for (const f of ordered) {
    const header = `\n--- FILE: ${f.path} (${languageOf(f.path)}) ---\n`;
    const room = MAX_TOTAL - used - header.length;
    if (room <= 0) { parts.push(`\n--- FILE: ${f.path} (content omitted, context limit) ---`); continue; }
    const body = f.content.slice(0, room);
    used += header.length + body.length;
    parts.push(header + body);
  }
  return parts.join('');
}

export const ASSIST_SYSTEM_PROMPT =
  'You are Onno Code Helper, an expert programming assistant inside the Onno Code workspace. ' +
  'The user is working on the project files provided. Follow their instruction. ' +
  'Reply with ONLY a JSON object (no markdown fences, no extra text) of the form: ' +
  '{"explanation": "what you did or suggest, briefly", "file": "path/of/the/file/to/update or null", "content": "the COMPLETE new content for that file, or null"}. ' +
  'When the instruction asks to create or change code, pick the single most relevant file and return its full new content. ' +
  'When it only asks a question, set "file" and "content" to null and answer in "explanation". ' +
  'Never claim you ran or tested the code — you cannot execute code.';

/** Parse the model's assist reply defensively. */
export function parseAssistReply(text: string): { explanation: string; file: string | null; content: string | null } {
  const m = text.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const j = JSON.parse(m[0]);
      if (typeof j?.explanation === 'string') {
        return {
          explanation: j.explanation,
          file: typeof j.file === 'string' ? j.file : null,
          content: typeof j.content === 'string' ? j.content : null,
        };
      }
    } catch { /* fall through to raw text */ }
  }
  return { explanation: text.slice(0, 4000), file: null, content: null };
}
