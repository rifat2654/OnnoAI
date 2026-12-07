import type { Db } from './db.js';
import { getConfigValue, writeAudit } from './db.js';
import { enroll, getCourse } from './ecosystem.js';
import { config } from './config.js';

/**
 * Academy referral-unlock challenge (owner's rule, 2026-12-07).
 *
 * ONE tracked course (app_config `referral_unlock_course_id`, seeded to
 * course 1 — the owner's AI Automation course) unlocks FREE, permanently,
 * when a user reaches `referral_unlock_required` (default 10) VERIFIED
 * referrals inside a window of `referral_unlock_window_days` (default 10)
 * days. A "verified referral" is the same one the Premium campaign counts:
 * referrals.status = 'verified' (set when the referred user verifies email).
 *
 * Windows are computed over the user's FULL verified history (mirrors the
 * Premium campaign's retroactive-settle precedent): the first verified
 * referral opens a window [start, start + windowDays); referrals at or
 * after the window end open the next window. Reaching the required count
 * inside any window unlocks at once — one course_unlocks row, an
 * enrollment, and an audit entry; every later evaluation is a no-op.
 *
 * This track is INDEPENDENT of the Premium referral campaign: it never
 * reads or changes the campaign config and never grants Premium.
 */

export interface ReferralUnlockConfig { courseId: number | null; required: number; windowDays: number }
const DEFAULT_REQUIRED = 10;
const DEFAULT_WINDOW_DAYS = 10;

export function getReferralUnlockConfig(db: Db): ReferralUnlockConfig {
  const rawId = getConfigValue(db, 'referral_unlock_course_id');
  const idNum = rawId == null ? NaN : Number(rawId);
  const req = Number(getConfigValue(db, 'referral_unlock_required'));
  const days = Number(getConfigValue(db, 'referral_unlock_window_days'));
  return {
    courseId: Number.isInteger(idNum) && idNum > 0 ? idNum : null,
    required: Number.isInteger(req) && req >= 1 && req <= 1000 ? req : DEFAULT_REQUIRED,
    windowDays: Number.isInteger(days) && days >= 1 && days <= 365 ? days : DEFAULT_WINDOW_DAYS,
  };
}

/** The course this challenge tracks, or null when none is configured. */
export function trackedCourseId(db: Db): number | null {
  return getReferralUnlockConfig(db).courseId;
}

export function hasCourseUnlock(db: Db, userId: number, courseId: number): boolean {
  return !!db.prepare('SELECT 1 AS x FROM course_unlocks WHERE user_id = ? AND course_id = ?').get(userId, courseId);
}

interface UnlockWindow { start: number; end: number; count: number }

/** Verified-referral timestamps (ms, ascending) for one referrer. */
function verifiedTimes(db: Db, userId: number): number[] {
  const rows = db.prepare(`SELECT verified_at FROM referrals
    WHERE referrer_user_id = ? AND status = 'verified' AND verified_at IS NOT NULL
    ORDER BY verified_at ASC, id ASC`).all(userId) as unknown as Array<{ verified_at: string }>;
  return rows
    .map((r) => new Date(r.verified_at.replace(' ', 'T') + 'Z').getTime())
    .filter((t) => Number.isFinite(t));
}

/** Split ascending timestamps into consecutive windows of `windowDays`. */
function walkWindows(times: number[], windowDays: number): UnlockWindow[] {
  const span = windowDays * 86400000;
  const windows: UnlockWindow[] = [];
  let i = 0;
  while (i < times.length) {
    const start = times[i];
    const end = start + span;
    let count = 0;
    while (i + count < times.length && times[i + count] < end) count++;
    windows.push({ start, end, count });
    i += count;
  }
  return windows;
}

const sqlDate = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

/**
 * Settles the unlock for one referrer. Returns true when the tracked
 * course is unlocked for them (already, or newly by this call). Never
 * throws for missing config: no tracked course (or a tracked id whose
 * course row does not exist) simply returns false.
 */
export function evaluateCourseUnlock(db: Db, userId: number): boolean {
  const cfg = getReferralUnlockConfig(db);
  if (cfg.courseId == null) return false;
  if (hasCourseUnlock(db, userId, cfg.courseId)) return true;
  if (!getCourse(db, cfg.courseId)) return false; // cannot unlock a course that does not exist
  const windows = walkWindows(verifiedTimes(db, userId), cfg.windowDays);
  if (!windows.some((w) => w.count >= cfg.required)) return false;
  db.prepare('INSERT OR IGNORE INTO course_unlocks (user_id, course_id) VALUES (?, ?)').run(userId, cfg.courseId);
  enroll(db, userId, cfg.courseId);
  writeAudit(db, 'system', 'course.referral_unlock', {
    actorUserId: userId, target: `course:${cfg.courseId}`,
    detail: { required: cfg.required, windowDays: cfg.windowDays },
  });
  return true;
}

/**
 * Unlock state for one user+course: true when a course_unlocks row
 * exists; for the tracked course it first runs the (idempotent)
 * evaluation so a historical qualifier unlocks on any check.
 */
export function isCourseUnlocked(db: Db, userId: number, courseId: number): boolean {
  if (hasCourseUnlock(db, userId, courseId)) return true;
  if (trackedCourseId(db) === courseId) {
    evaluateCourseUnlock(db, userId);
    return hasCourseUnlock(db, userId, courseId);
  }
  return false;
}

export interface CourseUnlockProgress {
  courseId: number; required: number; windowDays: number; unlocked: boolean;
  verifiedInWindow: number; windowEndsAt: string | null; daysLeft: number | null; link: string;
}

/** Progress for the Mini App card; null when no course is tracked. */
export function courseUnlockProgress(db: Db, userId: number): CourseUnlockProgress | null {
  const cfg = getReferralUnlockConfig(db);
  if (cfg.courseId == null) return null;
  const unlocked = hasCourseUnlock(db, userId, cfg.courseId);
  const windows = walkWindows(verifiedTimes(db, userId), cfg.windowDays);
  const latest = windows.length ? windows[windows.length - 1] : null;
  const now = Date.now();
  const open = latest && latest.end > now ? latest : null;
  const user = db.prepare('SELECT referral_code FROM users WHERE id = ?').get(userId) as { referral_code: string | null } | undefined;
  const code = user?.referral_code ?? '';
  return {
    courseId: cfg.courseId,
    required: cfg.required,
    windowDays: cfg.windowDays,
    unlocked,
    verifiedInWindow: open ? open.count : 0,
    windowEndsAt: open ? sqlDate(new Date(open.end)) : null,
    daysLeft: open ? Math.ceil((open.end - now) / 86400000) : null,
    link: code ? `https://t.me/${config.botUsername}?start=ref_${code}` : '',
  };
}
