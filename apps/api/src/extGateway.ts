import type { Db } from './db.js';
import { getConfigValue, setConfigValue } from './db.js';
import { effectivePlan } from './billing.js';

/* External AI Tool Gateway (owner program, 2026-12-02).
 *
 * Onno AI does NOT generate video/music/images or separate vocals for these
 * tools — it LAUNCHES the user to a verified external platform
 * where the processing happens. Every surface says so. This module
 * owns: the editable provider registry, the shared daily launch
 * quota, and the allowlist that keeps destinations safe.
 *
 * Quota rules (owner spec): ONE counter per user per day shared by
 * all four tools — Free 3, Pro 10, Business 20 (Enterprise maps to
 * the top tier, 20). Server-side only. Reservation is atomic: the
 * count check and the insert happen in one synchronous SQLite
 * transaction, and the UNIQUE idempotency key means a duplicate
 * click/retry returns the original launch without counting again.
 * Blocked or invalid requests never insert, so they never count.
 * The day boundary is UTC — no reliable per-user timezone exists in
 * the account data, which the spec allows as the fallback. Plan
 * changes apply immediately because the limit is read from the
 * CURRENT plan on every request while usage rows are untouched.
 */

export interface ExtProvider {
  toolId: string;
  name: string;
  url: string;
  enabled: boolean;
  noteEn: string;
  noteBn: string;
}

const DEFAULT_PROVIDERS: ExtProvider[] = [
  {
    toolId: 'text2video', name: 'Google Flow', url: 'https://labs.google/flow', enabled: true,
    noteEn: 'Google Flow creates videos with Veo from your text prompt. A free Google account gets daily Flow credits; some modes and higher quality need a paid Google AI plan.',
    noteBn: 'Google Flow আপনার লেখা prompt থেকে Veo দিয়ে ভিডিও বানায়। Free Google account-এ প্রতিদিন Flow credits মেলে; কিছু mode ও বেশি quality-র জন্য paid Google AI plan লাগতে পারে।',
  },
  {
    toolId: 'video-ai-pro', name: 'Google Flow', url: 'https://labs.google/flow', enabled: true,
    noteEn: 'Google Flow’s advanced studio: Ingredients to Video, Frames to Video and the highest-quality Veo modes. A free Google account gets daily Flow credits; advanced modes may need a paid Google AI plan.',
    noteBn: 'Google Flow-এর advanced studio: Ingredients to Video, Frames to Video ও সর্বোচ্চ quality-র Veo mode। Free Google account-এ প্রতিদিন Flow credits মেলে; advanced mode-এর জন্য paid Google AI plan লাগতে পারে।',
  },
  {
    toolId: 'text2img', name: 'Google Flow', url: 'https://labs.google/flow', enabled: true,
    noteEn: 'Google Flow creates images from your text prompt with Nano Banana. A free Google account gets daily Flow credits; some modes may need a paid Google AI plan.',
    noteBn: 'Google Flow আপনার লেখা prompt থেকে Nano Banana দিয়ে ছবি বানায়। Free Google account-এ প্রতিদিন Flow credits মেলে; কিছু mode-এর জন্য paid Google AI plan লাগতে পারে।',
  },
  {
    toolId: 'img2img', name: 'Google Flow', url: 'https://labs.google/flow', enabled: true,
    noteEn: 'Google Flow restyles and transforms your uploaded image with Nano Banana. A free Google account gets daily Flow credits; some modes may need a paid Google AI plan.',
    noteBn: 'Google Flow আপনার আপলোড করা ছবিকে Nano Banana দিয়ে নতুন রূপ দেয়। Free Google account-এ প্রতিদিন Flow credits মেলে; কিছু mode-এর জন্য paid Google AI plan লাগতে পারে।',
  },
  {
    toolId: 'img-edit', name: 'Google Flow', url: 'https://labs.google/flow', enabled: true,
    noteEn: 'Google Flow edits your image from a written instruction with Nano Banana (add/remove objects, change style, relight). A free Google account gets daily Flow credits; some modes may need a paid Google AI plan.',
    noteBn: 'Google Flow লিখিত নির্দেশ অনুযায়ী Nano Banana দিয়ে আপনার ছবি edit করে (জিনিস যোগ/বাদ, style বদল, আলো বদল)। Free Google account-এ প্রতিদিন Flow credits মেলে; কিছু mode-এর জন্য paid Google AI plan লাগতে পারে।',
  },
  {
    toolId: 'vocal-remove', name: 'Vocal Remover', url: 'https://vocalremover.org', enabled: true,
    noteEn: 'VocalRemover.org separates a song into vocal and instrumental tracks with AI. Free, no account needed; processing happens on their site.',
    noteBn: 'VocalRemover.org AI দিয়ে গানকে vocal ও instrumental track-এ আলাদা করে। Free, account লাগে না; processing হয় তাদের site-এ।',
  },
  {
    toolId: 'music-gen', name: 'Suno', url: 'https://suno.com', enabled: true,
    noteEn: 'Suno creates full songs from a text description. The free plan gives 50 credits a day (about 10 songs) for personal use — downloads and commercial use need a paid Suno plan.',
    noteBn: 'Suno লেখা বর্ণনা থেকে পুরো গান তৈরি করে। Free plan-এ প্রতিদিন 50 credits (প্রায় 10টি গান) personal ব্যবহারের জন্য — download ও commercial ব্যবহারের জন্য paid Suno plan লাগে।',
  },
];

/** Destinations an owner edit may point to — nothing else, ever. */
export const EXT_HOST_ALLOWLIST = new Set([
  'labs.google', 'labs.google.com', 'flow.google.com', 'gemini.google.com',
  'vocalremover.org', 'suno.com', 'www.suno.com',
  'runwayml.com', 'www.runwayml.com', 'udio.com', 'www.udio.com',
  'klingai.com', 'www.klingai.com',
]);

export const EXT_TOOL_IDS = DEFAULT_PROVIDERS.map((p) => p.toolId);
export const EXT_QUOTA_BY_PLAN: Record<string, number> = { free: 3, pro: 10, business: 20, enterprise: 20 };
const CONFIG_KEY = 'extgw_providers';

/* Module-level snapshot so db-less readers (the catalog loader) can
 * reflect a disabled provider. Refreshed on every db-backed read. */
let providersSnapshot: ExtProvider[] = DEFAULT_PROVIDERS.map((p) => ({ ...p }));

export function extProviderEnabled(toolId: string): boolean {
  const p = providersSnapshot.find((x) => x.toolId === toolId);
  return !!p && p.enabled && isAllowedExtUrl(p.url);
}

export function getExtProviders(db: Db): ExtProvider[] {
  let overrides: Record<string, Partial<ExtProvider>> = {};
  try {
    const raw = getConfigValue(db, CONFIG_KEY);
    if (raw) overrides = JSON.parse(raw) as Record<string, Partial<ExtProvider>>;
  } catch { /* corrupt config falls back to defaults */ }
  const out = DEFAULT_PROVIDERS.map((d) => {
    const o = overrides[d.toolId];
    if (!o) return { ...d };
    const merged = { ...d, ...o, toolId: d.toolId };
    // An override may never smuggle in a non-allowlisted destination:
    // a bad stored URL falls back to the verified default address.
    if (!isAllowedExtUrl(merged.url)) return { ...d, name: merged.name, noteEn: merged.noteEn, noteBn: merged.noteBn, enabled: merged.enabled };
    return merged;
  });
  providersSnapshot = out;
  return out;
}

export function getExtProvider(db: Db, toolId: string): ExtProvider | null {
  return getExtProviders(db).find((p) => p.toolId === toolId) ?? null;
}

export function isAllowedExtUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && EXT_HOST_ALLOWLIST.has(u.hostname);
  } catch {
    return false;
  }
}

/** Owner edit of one provider. Throws Error('EXT_URL_NOT_ALLOWED') for
 * any destination outside the allowlist — no open redirects, ever. */
export function setExtProvider(db: Db, toolId: string, patch: Partial<Pick<ExtProvider, 'name' | 'url' | 'enabled' | 'noteEn' | 'noteBn'>>): ExtProvider {
  if (!EXT_TOOL_IDS.includes(toolId)) throw new Error('EXT_UNKNOWN_TOOL');
  if (patch.url !== undefined && !isAllowedExtUrl(patch.url)) throw new Error('EXT_URL_NOT_ALLOWED');
  let overrides: Record<string, Partial<ExtProvider>> = {};
  try {
    const raw = getConfigValue(db, CONFIG_KEY);
    if (raw) overrides = JSON.parse(raw) as Record<string, Partial<ExtProvider>>;
  } catch { /* start fresh */ }
  overrides[toolId] = { ...(overrides[toolId] ?? {}), ...patch };
  setConfigValue(db, CONFIG_KEY, JSON.stringify(overrides));
  db.prepare('INSERT INTO audit_log (actor, actor_user_id, action, target, detail) VALUES (?, ?, ?, ?, ?)')
    .run('owner', null, 'extgw.provider_update', toolId, JSON.stringify(patch).slice(0, 500));
  return getExtProvider(db, toolId)!;
}

export function extDayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10); // UTC YYYY-MM-DD
}

export function extResetsAt(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return d.toISOString();
}

export interface ExtQuota {
  planId: string;
  limit: number;
  used: number;
  remaining: number;
  dayKey: string;
  resetsAt: string;
}

export function extQuotaStatus(db: Db, userId: number, now = new Date()): ExtQuota {
  const plan = effectivePlan(db, userId);
  const limit = EXT_QUOTA_BY_PLAN[plan.id] ?? EXT_QUOTA_BY_PLAN.free;
  const dayKey = extDayKey(now);
  const row = db.prepare('SELECT COUNT(*) AS n FROM ext_launches WHERE user_id = ? AND day_key = ?').get(userId, dayKey) as { n: number };
  const used = Number(row.n);
  return { planId: plan.id, limit, used, remaining: Math.max(0, limit - used), dayKey, resetsAt: extResetsAt(now) };
}

export type ExtLaunchResult =
  | { ok: true; url: string; provider: string; duplicate: boolean; quota: ExtQuota }
  | { ok: false; reason: 'unknown_tool' | 'provider_unavailable' | 'quota_exhausted'; quota: ExtQuota };

/** Reserve one launch. Atomic + idempotent; failures never count. */
export function reserveExtLaunch(db: Db, userId: number, toolId: string, idemKey: string, now = new Date()): ExtLaunchResult {
  const provider = getExtProvider(db, toolId);
  const quotaBefore = extQuotaStatus(db, userId, now);
  if (!provider) return { ok: false, reason: 'unknown_tool', quota: quotaBefore };
  if (!provider.enabled || !isAllowedExtUrl(provider.url)) return { ok: false, reason: 'provider_unavailable', quota: quotaBefore };
  const dayKey = extDayKey(now);
  // One synchronous transaction: node:sqlite runs this without
  // interleaving, so concurrent requests cannot slip past the count.
  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db.prepare('SELECT tool_id FROM ext_launches WHERE idem_key = ?').get(idemKey) as { tool_id: string } | undefined;
    if (existing) {
      db.exec('COMMIT');
      const p2 = getExtProvider(db, existing.tool_id) ?? provider;
      return { ok: true, url: p2.url, provider: p2.name, duplicate: true, quota: extQuotaStatus(db, userId, now) };
    }
    const row = db.prepare('SELECT COUNT(*) AS n FROM ext_launches WHERE user_id = ? AND day_key = ?').get(userId, dayKey) as { n: number };
    if (Number(row.n) >= quotaBefore.limit) {
      db.exec('COMMIT');
      return { ok: false, reason: 'quota_exhausted', quota: extQuotaStatus(db, userId, now) };
    }
    db.prepare('INSERT INTO ext_launches (user_id, tool_id, idem_key, day_key) VALUES (?, ?, ?, ?)').run(userId, toolId, idemKey, dayKey);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* nothing to roll back */ }
    throw e;
  }
  markToolUsedSafe(db, userId, toolId);
  return { ok: true, url: provider.url, provider: provider.name, duplicate: false, quota: extQuotaStatus(db, userId, now) };
}

function markToolUsedSafe(db: Db, userId: number, toolId: string): void {
  try {
    db.prepare(`INSERT INTO user_tool_prefs (user_id, tool_id, favorite, last_used_at) VALUES (?, ?, 0, strftime('%Y-%m-%d %H:%M:%f', 'now'))
      ON CONFLICT(user_id, tool_id) DO UPDATE SET last_used_at = strftime('%Y-%m-%d %H:%M:%f', 'now')`).run(userId, toolId);
  } catch { /* recents are cosmetic; the launch already counted */ }
}
