import type { Db, User } from './db.js';
import { config } from './config.js';
import { evaluateCourseUnlock } from './courseUnlock.js';

/**
 * Referral + Premium campaign.
 * Owner's rules (binding): the campaign ships DISABLED; while disabled, referrals
 * are tracked but NO Premium is ever granted. Defaults: 5 verified referrals = 7
 * days Premium. A "verified referral" = a referred user who created an account
 * AND verified their email. Settings live in app_config and are owner-editable.
 */
export interface ReferralConfig { enabled: boolean; required: number; premiumDays: number }
const DEFAULTS: ReferralConfig = { enabled: false, required: 5, premiumDays: 7 };

function getCfg(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}
function setCfg(db: Db, key: string, value: string): void {
  db.prepare(`INSERT INTO app_config (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`).run(key, value);
}

export function getReferralConfig(db: Db): ReferralConfig {
  const required = Number(getCfg(db, 'referral_required'));
  const days = Number(getCfg(db, 'referral_premium_days'));
  return {
    enabled: getCfg(db, 'referral_campaign_enabled') === '1',
    required: Number.isInteger(required) && required >= 1 && required <= 1000 ? required : DEFAULTS.required,
    premiumDays: Number.isInteger(days) && days >= 1 && days <= 3650 ? days : DEFAULTS.premiumDays,
  };
}

export function setReferralConfig(db: Db, cfg: ReferralConfig): ReferralConfig {
  setCfg(db, 'referral_campaign_enabled', cfg.enabled ? '1' : '0');
  setCfg(db, 'referral_required', String(cfg.required));
  setCfg(db, 'referral_premium_days', String(cfg.premiumDays));
  const saved = getReferralConfig(db);
  // Switching the campaign ON settles everyone who already earned a grant.
  if (saved.enabled) sweepAllGrants(db);
  return saved;
}

/** First-touch attribution. Returns true when a new referral was recorded. */
export function recordReferral(db: Db, code: string, referredUserId: number): boolean {
  if (!code) return false;
  const referrer = db.prepare('SELECT id FROM users WHERE referral_code = ?').get(code) as { id: number } | undefined;
  if (!referrer || referrer.id === referredUserId) return false; // unknown code / self-referral
  const existing = db.prepare('SELECT id FROM referrals WHERE referred_user_id = ?').get(referredUserId);
  if (existing) return false; // already attributed to someone else
  db.prepare('INSERT INTO referrals (referrer_user_id, referred_user_id, code) VALUES (?, ?, ?)')
    .run(referrer.id, referredUserId, code);
  return true;
}

export function verifiedCount(db: Db, referrerUserId: number): number {
  const row = db.prepare("SELECT COUNT(*) AS c FROM referrals WHERE referrer_user_id = ? AND status = 'verified'")
    .get(referrerUserId) as unknown as { c: number };
  return row.c;
}

const sqlDate = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

/** Premium expiry stacks: new time extends from the later of now / current expiry. */
export function grantPremium(db: Db, userId: number, days: number): void {
  const cur = activePremiumExpiry(db, userId);
  const now = new Date();
  const base = cur && new Date(cur.replace(' ', 'T') + 'Z') > now ? new Date(cur.replace(' ', 'T') + 'Z') : now;
  const expires = new Date(base.getTime() + days * 86400000);
  db.prepare('INSERT INTO premium_grants (user_id, days, starts_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(userId, days, sqlDate(now), sqlDate(expires));
}

/**
 * Issues any grants a referrer has earned but not yet received.
 * Entitlement = floor(verified / required) grants over the campaign's lifetime;
 * grants already issued are counted, so nothing is ever granted twice — and
 * while the campaign is disabled this is a hard no-op.
 */
export function evaluateGrants(db: Db, referrerUserId: number): number {
  const cfg = getReferralConfig(db);
  if (!cfg.enabled) return 0;
  const entitled = Math.floor(verifiedCount(db, referrerUserId) / cfg.required);
  const issued = (db.prepare("SELECT COUNT(*) AS c FROM premium_grants WHERE user_id = ? AND source = 'referral_campaign'")
    .get(referrerUserId) as unknown as { c: number }).c;
  let made = 0;
  for (let i = issued; i < entitled; i++) { grantPremium(db, referrerUserId, cfg.premiumDays); made++; }
  return made;
}

export function sweepAllGrants(db: Db): void {
  const rows = db.prepare('SELECT DISTINCT referrer_user_id AS id FROM referrals').all() as unknown as Array<{ id: number }>;
  for (const r of rows) evaluateGrants(db, r.id);
}

/** Called when a user verifies their email: marks their referral verified, then settles the referrer. */
export function onEmailVerified(db: Db, userId: number): void {
  const row = db.prepare('SELECT id, referrer_user_id FROM referrals WHERE referred_user_id = ?').get(userId) as
    { id: number; referrer_user_id: number } | undefined;
  if (!row) return;
  db.prepare("UPDATE referrals SET status = 'verified', verified_at = datetime('now') WHERE id = ? AND status = 'pending'").run(row.id);
  evaluateGrants(db, row.referrer_user_id);
  // Academy referral-unlock track (independent of the Premium campaign):
  // a fresh verified referral may complete the referrer's unlock window.
  evaluateCourseUnlock(db, row.referrer_user_id);
}

export function activePremiumExpiry(db: Db, userId: number): string | null {
  const row = db.prepare("SELECT MAX(expires_at) AS e FROM premium_grants WHERE user_id = ? AND expires_at > datetime('now')")
    .get(userId) as { e: string | null };
  return row.e;
}

export function getReferralSummary(db: Db, u: User) {
  const cfg = getReferralConfig(db);
  const verified = verifiedCount(db, u.id);
  const pending = (db.prepare("SELECT COUNT(*) AS c FROM referrals WHERE referrer_user_id = ? AND status = 'pending'")
    .get(u.id) as unknown as { c: number }).c;
  const grants = db.prepare(`SELECT days, starts_at, expires_at,
      (CASE WHEN expires_at > datetime('now') THEN 1 ELSE 0 END) AS active
    FROM premium_grants WHERE user_id = ? ORDER BY id DESC LIMIT 20`).all(u.id) as unknown as
    Array<{ days: number; starts_at: string; expires_at: string; active: number }>;
  const code = u.referral_code ?? '';
  return {
    campaignEnabled: cfg.enabled,
    required: cfg.required,
    premiumDays: cfg.premiumDays,
    code,
    link: code ? `https://t.me/${config.botUsername}?start=ref_${code}` : '',
    verifiedCount: verified,
    pendingCount: pending,
    progressInCycle: cfg.required > 0 ? verified % cfg.required : 0,
    grants: grants.map((g) => ({ days: g.days, startsAt: g.starts_at, expiresAt: g.expires_at, active: !!g.active })),
  };
}

export function referralTotals(db: Db) {
  const one = (sql: string) => (db.prepare(sql).get() as unknown as { c: number }).c;
  return {
    totalReferrals: one('SELECT COUNT(*) AS c FROM referrals'),
    verifiedReferrals: one("SELECT COUNT(*) AS c FROM referrals WHERE status = 'verified'"),
    premiumUsers: one("SELECT COUNT(DISTINCT user_id) AS c FROM premium_grants WHERE expires_at > datetime('now')"),
    grantsIssued: one('SELECT COUNT(*) AS c FROM premium_grants'),
  };
}
