/**
 * Phase 8 — Ecosystem: unified listings, reviews, Academy, Studio.
 *
 * - Listings unify what already exists (Owner products in Market/
 *   Books, public approved agents, published courses) behind one
 *   catalog endpoint with real average ratings. Nothing new is
 *   invented or faked: empty sources simply contribute nothing.
 * - Reviews are one per user per target (a re-review replaces),
 *   ratings 1–5, comments optional.
 * - Academy: Owner-created courses with lessons; users enroll free
 *   (payments OFF — paid courses display their price but cannot be
 *   bought, exactly like Market products), track lesson progress,
 *   and earn a certificate with a public verification code at 100%.
 * - Studio v1: the AI generates a complete single-file HTML page
 *   from a description; the project is stored and previewable. It is
 *   a generator + preview, NOT a hosting service — nothing is
 *   published to the public internet, and the UI says so.
 */
import { randomBytes } from 'node:crypto';
import type { Db } from './db.js';

/* ---------------- Reviews ---------------- */

export type ReviewTarget = 'product' | 'agent' | 'course';
export function upsertReview(db: Db, userId: number, targetType: ReviewTarget, targetId: number, rating: number, comment: string) {
  db.prepare(`INSERT INTO reviews (user_id, target_type, target_id, rating, comment) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, target_type, target_id) DO UPDATE SET rating = excluded.rating, comment = excluded.comment, created_at = datetime('now')`)
    .run(userId, targetType, targetId, rating, comment.slice(0, 1000));
  return getReviewSummary(db, targetType, targetId);
}
export function getReviewSummary(db: Db, targetType: ReviewTarget, targetId: number) {
  const agg = db.prepare('SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE target_type = ? AND target_id = ?')
    .get(targetType, targetId) as unknown as { n: number; avg: number | null };
  const rows = db.prepare(`SELECT r.id, r.rating, r.comment, r.created_at, u.first_name AS author
    FROM reviews r JOIN users u ON u.id = r.user_id
    WHERE r.target_type = ? AND r.target_id = ? ORDER BY r.id DESC LIMIT 30`).all(targetType, targetId);
  return { count: agg.n, average: agg.avg ? Math.round(agg.avg * 10) / 10 : null, reviews: rows };
}

/* ---------------- Academy ---------------- */

export interface Course { id: number; title: string; description: string; price_taka: number | null; cover_file: string | null; cover_mime: string | null; highlights_json: string | null; title_en: string | null; status: string; created_at: string }
export interface Lesson { id: number; course_id: number; title: string; content: string; sort: number }

export function createCourse(db: Db, input: { title: string; description: string; priceTaka: number | null }): Course {
  const r = db.prepare('INSERT INTO courses (title, description, price_taka) VALUES (?, ?, ?)')
    .run(input.title.trim().slice(0, 160), input.description.slice(0, 2000), input.priceTaka);
  return db.prepare('SELECT * FROM courses WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as Course;
}
export function addLesson(db: Db, courseId: number, input: { title: string; content: string }): Lesson {
  const max = db.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM lessons WHERE course_id = ?').get(courseId) as unknown as { m: number };
  const r = db.prepare('INSERT INTO lessons (course_id, title, content, sort) VALUES (?, ?, ?, ?)')
    .run(courseId, input.title.trim().slice(0, 200), input.content.slice(0, 50_000), max.m + 1);
  return db.prepare('SELECT * FROM lessons WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as Lesson;
}
export function listCourses(db: Db, publishedOnly: boolean): Course[] {
  return db.prepare(`SELECT * FROM courses ${publishedOnly ? "WHERE status = 'published'" : ''} ORDER BY id DESC`).all() as unknown as Course[];
}
export function getCourse(db: Db, id: number): Course | null {
  return (db.prepare('SELECT * FROM courses WHERE id = ?').get(id) as unknown as Course) ?? null;
}
/** Partial course edit (owner): only the fields present are changed.
 * highlights: an array stores JSON; null clears; undefined leaves as-is. */
export function updateCourse(db: Db, id: number, input: { title?: string; description?: string; priceTaka?: number | null; highlights?: string[] | null; titleEn?: string | null }): Course | null {
  const cur = getCourse(db, id);
  if (!cur) return null;
  const title = input.title !== undefined ? input.title.trim().slice(0, 160) : cur.title;
  const description = input.description !== undefined ? input.description.slice(0, 2000) : cur.description;
  const price = input.priceTaka !== undefined ? input.priceTaka : cur.price_taka;
  const highlightsJson = input.highlights !== undefined
    ? (input.highlights === null ? null : JSON.stringify(input.highlights.map((h) => h.trim())))
    : cur.highlights_json;
  const titleEn = input.titleEn !== undefined ? (input.titleEn === null ? null : input.titleEn.trim().slice(0, 160) || null) : cur.title_en;
  db.prepare('UPDATE courses SET title = ?, description = ?, price_taka = ?, highlights_json = ?, title_en = ? WHERE id = ?').run(title, description, price, highlightsJson, titleEn, id);
  return getCourse(db, id);
}
/** Set/replace a course's cover image (mirrors setProductFiles). */
export function setCourseCover(db: Db, id: number, fields: { cover_file: string | null; cover_mime: string | null }): Course | null {
  const cur = getCourse(db, id);
  if (!cur) return null;
  db.prepare('UPDATE courses SET cover_file = ?, cover_mime = ? WHERE id = ?').run(fields.cover_file, fields.cover_mime, id);
  return getCourse(db, id);
}
export function listLessons(db: Db, courseId: number): Lesson[] {
  return db.prepare('SELECT * FROM lessons WHERE course_id = ? ORDER BY sort, id').all(courseId) as unknown as Lesson[];
}
export function getLesson(db: Db, courseId: number, lessonId: number): Lesson | null {
  return (db.prepare('SELECT * FROM lessons WHERE course_id = ? AND id = ?').get(courseId, lessonId) as unknown as Lesson) ?? null;
}
/** Partial lesson edit (owner): only the fields present are changed. Reordering is a sort change — other lessons are never touched. */
export function updateLesson(db: Db, courseId: number, lessonId: number, input: { title?: string; content?: string; sort?: number }): Lesson | null {
  const cur = getLesson(db, courseId, lessonId);
  if (!cur) return null;
  const title = input.title !== undefined ? input.title.trim().slice(0, 200) : cur.title;
  const content = input.content !== undefined ? input.content.slice(0, 50_000) : cur.content;
  const sort = input.sort !== undefined ? input.sort : cur.sort;
  db.prepare('UPDATE lessons SET title = ?, content = ?, sort = ? WHERE id = ?').run(title, content, sort, lessonId);
  return getLesson(db, courseId, lessonId);
}
export function enroll(db: Db, userId: number, courseId: number): void {
  db.prepare('INSERT OR IGNORE INTO enrollments (user_id, course_id) VALUES (?, ?)').run(userId, courseId);
}
export function isEnrolled(db: Db, userId: number, courseId: number): boolean {
  return !!db.prepare('SELECT 1 AS x FROM enrollments WHERE user_id = ? AND course_id = ?').get(userId, courseId);
}
export function markLessonDone(db: Db, userId: number, lessonId: number): void {
  db.prepare('INSERT OR IGNORE INTO lesson_progress (user_id, lesson_id) VALUES (?, ?)').run(userId, lessonId);
}
export function courseProgress(db: Db, userId: number, courseId: number): { total: number; done: number; percent: number } {
  const total = (db.prepare('SELECT COUNT(*) AS c FROM lessons WHERE course_id = ?').get(courseId) as unknown as { c: number }).c;
  const done = (db.prepare(`SELECT COUNT(*) AS c FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id
    WHERE p.user_id = ? AND l.course_id = ?`).get(userId, courseId) as unknown as { c: number }).c;
  return { total, done, percent: total ? Math.round((done / total) * 100) : 0 };
}
/** Issue a certificate at 100% completion (idempotent per user+course). */
export function issueCertificate(db: Db, userId: number, courseId: number): { code: string } | null {
  const p = courseProgress(db, userId, courseId);
  if (p.total === 0 || p.percent < 100) return null;
  const existing = db.prepare('SELECT code FROM certificates WHERE user_id = ? AND course_id = ?').get(userId, courseId) as { code: string } | undefined;
  if (existing) return existing;
  const code = 'ONNO-' + randomBytes(5).toString('hex').toUpperCase();
  db.prepare('INSERT INTO certificates (user_id, course_id, code) VALUES (?, ?, ?)').run(userId, courseId, code);
  return { code };
}
/** The course title as printed on a certificate. Certificates are
 *  English-only documents (owner decision 2026-12-07: no Bengali text on
 *  the certificate — it weakens it). Preference: the course's English
 *  title (title_en, owner-set); then the stored title if it has no
 *  Bengali script; last resort, the stored title with Bengali script
 *  removed and separators tidied. */
export function certificateCourseTitle(title: string, titleEn: string | null | undefined): string {
  const en = (titleEn ?? '').trim();
  if (en) return en;
  const bengali = /[\u0980-\u09FF]/;
  if (!bengali.test(title)) return title;
  const stripped = title.replace(/[\u0980-\u09FF]/g, '').replace(/\s{2,}/g, ' ').replace(/[\s:–—-]+$/g, '').replace(/^[\s:–—-]+/g, '').trim();
  return stripped || 'Onno Academy Course';
}
export function verifyCertificate(db: Db, code: string) {
  // The student name is the account's CURRENT full profile name
  // (first + last, as edited in My Account) — so a corrected/completed
  // profile name shows on the certificate too, never a stale short name
  // frozen at issue time. Falls back to the username if no name is set.
  const row = db.prepare(`SELECT c.code, c.created_at,
      TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS student,
      u.username AS username, co.title AS course, co.title_en AS course_en
    FROM certificates c JOIN users u ON u.id = c.user_id JOIN courses co ON co.id = c.course_id
    WHERE c.code = ?`).get(code.toUpperCase()) as Record<string, unknown> | undefined;
  if (row && (!row.student || String(row.student).trim() === '')) row.student = row.username ?? 'Onno Academy Student';
  if (row) row.courseTitle = certificateCourseTitle(String(row.course ?? ''), (row.course_en as string | null) ?? null);
  return row;
}
/** The viewer's own earned certificate for a course, if any (drives the
 *  permanent certificate button on the course page). */
export function getUserCertificate(db: Db, userId: number, courseId: number): { code: string } | null {
  const row = db.prepare('SELECT code FROM certificates WHERE user_id = ? AND course_id = ?').get(userId, courseId) as { code: string } | undefined;
  return row ?? null;
}

/* ---------------- Studio ---------------- */

export interface StudioProject { id: number; user_id: number; name: string; prompt: string; kind: string; html: string; created_at: string; updated_at: string }
export const MAX_STUDIO_PROJECTS = 20;
export const MAX_STUDIO_HTML = 200_000;
export const STUDIO_SYSTEM_PROMPT =
  'You are Onno Studio, an expert front-end developer. The user describes a website or app idea. ' +
  'Reply with ONLY one complete, self-contained HTML document (starting with <!DOCTYPE html>) — all CSS and JavaScript inline, no external files except public CDN libraries when genuinely needed. ' +
  'Make it polished, responsive and mobile-first, with real working interactions (buttons, forms, calculators, tabs — whatever the idea needs). ' +
  'Use the user\'s language for visible text. Do not add explanations, markdown fences, or commentary — output the HTML only.';

export function extractHtml(text: string): string | null {
  const fenced = text.match(/```(?:html)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : text;
  const start = raw.indexOf('<!DOCTYPE html');
  const alt = raw.toLowerCase().indexOf('<html');
  const from = start >= 0 ? start : alt;
  if (from < 0) return null;
  const end = raw.toLowerCase().lastIndexOf('</html>');
  if (end < 0) return null;
  const html = raw.slice(from, end + 7);
  return html.length <= MAX_STUDIO_HTML ? html : html.slice(0, MAX_STUDIO_HTML);
}
export function saveStudioProject(db: Db, userId: number, input: { name: string; prompt: string; kind: string; html: string }): StudioProject {
  const count = db.prepare('SELECT COUNT(*) AS c FROM studio_projects WHERE user_id = ?').get(userId) as unknown as { c: number };
  if (count.c >= MAX_STUDIO_PROJECTS) throw new Error(`You can have at most ${MAX_STUDIO_PROJECTS} Studio projects.`);
  const r = db.prepare('INSERT INTO studio_projects (user_id, name, prompt, kind, html) VALUES (?, ?, ?, ?, ?)')
    .run(userId, input.name.trim().slice(0, 100), input.prompt.slice(0, 2000), input.kind, input.html);
  return db.prepare('SELECT * FROM studio_projects WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as StudioProject;
}
export function listStudioProjects(db: Db, userId: number): Array<Omit<StudioProject, 'html'>> {
  return db.prepare('SELECT id, user_id, name, prompt, kind, created_at, updated_at FROM studio_projects WHERE user_id = ? ORDER BY updated_at DESC')
    .all(userId) as unknown as Array<Omit<StudioProject, 'html'>>;
}
export function getStudioProject(db: Db, userId: number, id: number): StudioProject | null {
  return (db.prepare('SELECT * FROM studio_projects WHERE id = ? AND user_id = ?').get(id, userId) as unknown as StudioProject) ?? null;
}
export function renameStudioProject(db: Db, userId: number, id: number, name: string): StudioProject | null {
  const clean = name.trim().slice(0, 100);
  if (!clean) return null;
  const r = db.prepare("UPDATE studio_projects SET name = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(clean, id, userId);
  if (Number(r.changes) !== 1) return null;
  return getStudioProject(db, userId, id);
}
