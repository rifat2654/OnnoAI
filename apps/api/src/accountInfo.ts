import type { Db, User } from './db.js';
import { getAccountByUserId, publicAccount } from './auth.js';
import { isOwner } from './config.js';
import { getReferralSummary, activePremiumExpiry } from './referrals.js';
import { agentBillingStatus } from './agentBilling.js';

/**
 * THE canonical My Account summary — the Telegram bot and the Mini App both read
 * from this one function, so they always show the same information.
 * Everything here is REAL data from the database. Where a system does not exist
 * yet (premium plans, referrals), the summary says so honestly instead of
 * inventing numbers.
 */
export type AppLanguage = 'en' | 'bn' | 'hi' | 'ar';
export type ResponseLanguage = 'auto' | 'bn' | 'en';
export interface UserSettings {
  theme: 'auto' | 'dark' | 'light'; notifications: boolean; language: AppLanguage;
  /** Independent AI response language (§C1 #6): 'auto' mirrors the
   *  language of the user's message; 'bn'/'en' force one. */
  responseLanguage: ResponseLanguage;
  /** Phase 4: use the personal Knowledge Base in Onno Chat. */
  kbChatEnabled: boolean;
  /** Phase 4: Memory Engine master switch (saved memories feed chats). */
  memoryEnabled: boolean;
}

export function getSettings(db: Db, userId: number): UserSettings {
  const row = db.prepare('SELECT theme, notifications, language, response_language, kb_chat_enabled, memory_enabled FROM user_settings WHERE user_id = ?')
    .get(userId) as { theme: string; notifications: number; language: string; response_language?: string; kb_chat_enabled?: number; memory_enabled?: number } | undefined;
  if (!row) return { theme: 'auto', notifications: true, language: 'en', responseLanguage: 'auto', kbChatEnabled: false, memoryEnabled: true };
  return {
    theme: (['auto', 'dark', 'light'].includes(row.theme) ? row.theme : 'auto') as UserSettings['theme'],
    notifications: !!row.notifications,
    language: (['bn', 'hi', 'ar'].includes(row.language) ? row.language : 'en') as AppLanguage,
    responseLanguage: (['bn', 'en'].includes(row.response_language ?? '') ? row.response_language : 'auto') as ResponseLanguage,
    kbChatEnabled: !!row.kb_chat_enabled,
    memoryEnabled: row.memory_enabled == null ? true : !!row.memory_enabled,
  };
}

export function saveSettings(db: Db, userId: number, s: UserSettings): UserSettings {
  db.prepare(`INSERT INTO user_settings (user_id, theme, notifications, language, response_language, kb_chat_enabled, memory_enabled) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET theme = excluded.theme, notifications = excluded.notifications,
    language = excluded.language, response_language = excluded.response_language,
    kb_chat_enabled = excluded.kb_chat_enabled, memory_enabled = excluded.memory_enabled, updated_at = datetime('now')`)
    .run(userId, s.theme, s.notifications ? 1 : 0, s.language, s.responseLanguage, s.kbChatEnabled ? 1 : 0, s.memoryEnabled ? 1 : 0);
  return getSettings(db, userId);
}

export function getAccountSummary(db: Db, u: User) {
  const acc = getAccountByUserId(db, u.id);
  const orders = db.prepare(
    `SELECT o.id, o.product_id, o.amount_taka, o.status, o.created_at, o.paid_at, p.title AS product_title, p.section AS product_section,
            (CASE WHEN o.status = 'paid' AND p.digital_file IS NOT NULL THEN 1 ELSE 0 END) AS download_available
     FROM orders o JOIN products p ON p.id = o.product_id WHERE o.user_id = ? ORDER BY o.id DESC LIMIT 50`,
  ).all(u.id) as unknown as Array<Record<string, unknown>>;
  const sessions = acc
    ? (db.prepare("SELECT id, created_at, expires_at FROM sessions WHERE account_id = ? AND expires_at > datetime('now') ORDER BY id DESC")
        .all(acc.id) as unknown as Array<{ id: number; created_at: string; expires_at: string }>)
    : [];
  const deletion = db.prepare("SELECT status, created_at FROM deletion_requests WHERE user_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1")
    .get(u.id) as { status: string; created_at: string } | undefined;
  return {
    profile: {
      name: `${u.first_name}${u.last_name ? ' ' + u.last_name : ''}`,
      firstName: u.first_name, lastName: u.last_name ?? '',
      username: u.username ?? null, telegramId: u.telegram_id,
      role: isOwner(u.telegram_id) ? 'Owner' : 'Customer',
      memberSince: String(u.created_at).slice(0, 10),
      // Priority: custom upload → imported Telegram photo → null (Mini App then
      // tries the Telegram photo_url, then initials).
      avatarUrl: u.avatar_file ? `/api/avatars/${u.avatar_file}` : (u.telegram_photo_file ? `/api/avatars/${u.telegram_photo_file}` : null),
      hasCustomAvatar: !!u.avatar_file,
    },
    account: acc ? publicAccount(acc) : null,
    // Premium is REAL only when a premium_grants row is active (earned via the
    // referral campaign). Otherwise the user is genuinely on Free.
    membership: (() => {
      const exp = activePremiumExpiry(db, u.id);
      return exp
        ? { tier: 'Premium' as const, status: 'Active', expiresAt: exp, premiumAvailable: true }
        : { tier: 'Free' as const, status: 'Active', expiresAt: null as string | null, premiumAvailable: false };
    })(),
    referral: getReferralSummary(db, u),
    // Onno Agents trial/subscription status — the SAME source the
    // Mini App and Website read (agentBillingStatus), so the bot's
    // My Account can never disagree with them.
    agentsBilling: agentBillingStatus(db, u),
    purchases: orders.map((o) => ({
      id: o.id, productId: o.product_id, productTitle: o.product_title, section: o.product_section,
      amountTaka: o.amount_taka, status: o.status, createdAt: o.created_at, paidAt: o.paid_at,
      downloadAvailable: !!o.download_available,
    })),
    sessions: { count: sessions.length, list: sessions.map((s) => ({ id: s.id, createdAt: s.created_at, expiresAt: s.expires_at })) },
    settings: getSettings(db, u.id),
    deletionRequest: deletion ? { status: deletion.status, createdAt: deletion.created_at } : null,
  };
}
