/**
 * Social Commerce storage (Step 6 extension, Phase A) — the
 * Unified Inbox data layer: which business owns which Page,
 * stored conversations and messages across Messenger,
 * Instagram, and post comments.
 *
 * Ingestion is idempotent: Meta retries webhook deliveries, so
 * every stored message carries its Meta id in a UNIQUE column
 * and duplicates are ignored, never double-stored (and, in
 * Phase B, never double-answered). Data isolation is structural:
 * every row is owned by exactly one Onno user (the business),
 * resolved from the Page/IG routing map — never from payload
 * claims.
 */
import type { Db } from './db.js';

export type SocialChannel = 'messenger' | 'instagram' | 'fb_comment' | 'ig_comment' | 'whatsapp';

export interface SocialPage { pageId: string; userId: number; credentialId: number; igUserId: string | null; pageName: string }

/** Record (or refresh) the Page → business routing. Called when
 *  a Meta connection is tested/used successfully. */
export function registerSocialPage(db: Db, userId: number, credentialId: number, pageId: string, igUserId: string | null, pageName: string): void {
  db.prepare(`INSERT INTO social_pages (page_id, user_id, credential_id, ig_user_id, page_name)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(page_id) DO UPDATE SET user_id = excluded.user_id, credential_id = excluded.credential_id,
      ig_user_id = excluded.ig_user_id, page_name = excluded.page_name, updated_at = datetime('now')`)
    .run(pageId, userId, credentialId, igUserId, pageName);
}

function rowToPage(r: any): SocialPage {
  return { pageId: r.page_id, userId: r.user_id, credentialId: r.credential_id, igUserId: r.ig_user_id ?? null, pageName: r.page_name ?? '' };
}
/** Resolve an incoming webhook target: a Facebook Page ID, or an
 *  Instagram user ID (IG webhooks address the IG account). */
export function findSocialPage(db: Db, externalId: string): SocialPage | null {
  const byPage = db.prepare('SELECT * FROM social_pages WHERE page_id = ?').get(externalId) as any;
  if (byPage) return rowToPage(byPage);
  const byIg = db.prepare('SELECT * FROM social_pages WHERE ig_user_id = ?').get(externalId) as any;
  return byIg ? rowToPage(byIg) : null;
}

export interface SocialConversation {
  id: number; userId: number; credentialId: number; channel: SocialChannel;
  threadKey: string; peerId: string; peerName: string; postId: string | null;
  mode: 'ai' | 'human'; followUp: boolean; unreadCount: number; lastMessageAt: string | null;
  lastInboundAt: string | null; optedOut: boolean;
}
function rowToConv(r: any): SocialConversation {
  return {
    id: r.id, userId: r.user_id, credentialId: r.credential_id, channel: r.channel,
    threadKey: r.thread_key, peerId: r.peer_id ?? '', peerName: r.peer_name ?? '', postId: r.post_id ?? null,
    mode: r.mode, followUp: Boolean(r.follow_up), unreadCount: r.unread_count, lastMessageAt: r.last_message_at ?? null,
    lastInboundAt: r.last_inbound_at ?? null, optedOut: Boolean(r.opted_out),
  };
}
export function setConversationFollowUp(db: Db, userId: number, conversationId: number, followUp: boolean): boolean {
  const r = db.prepare('UPDATE social_conversations SET follow_up = ? WHERE id = ? AND user_id = ?').run(followUp ? 1 : 0, conversationId, userId);
  return r.changes > 0;
}

export function getOrCreateConversation(db: Db, input: {
  userId: number; credentialId: number; channel: SocialChannel; threadKey: string;
  peerId?: string; peerName?: string; postId?: string | null;
}): SocialConversation {
  db.prepare(`INSERT OR IGNORE INTO social_conversations (user_id, credential_id, channel, thread_key, peer_id, peer_name, post_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(input.userId, input.credentialId, input.channel, input.threadKey, input.peerId ?? '', input.peerName ?? '', input.postId ?? null);
  const row = db.prepare('SELECT * FROM social_conversations WHERE user_id = ? AND channel = ? AND thread_key = ?')
    .get(input.userId, input.channel, input.threadKey) as any;
  // Keep the freshest peer name we have seen.
  if (input.peerName && row.peer_name !== input.peerName) {
    db.prepare('UPDATE social_conversations SET peer_name = ? WHERE id = ?').run(input.peerName, row.id);
    row.peer_name = input.peerName;
  }
  return rowToConv(row);
}

export interface IngestResult { stored: boolean; conversation: SocialConversation; messageId: number | null }

/** Store one incoming customer message/comment. Returns
 *  stored=false when this exact Meta event was already ingested
 *  (webhook retry) — callers must not act on duplicates. */
export function ingestIncoming(db: Db, input: {
  page: SocialPage; channel: SocialChannel; threadKey: string; peerId?: string; peerName?: string;
  postId?: string | null; body: string; externalId: string | null; atIso?: string;
}): IngestResult {
  return ingestIncomingRouted(db, {
    userId: input.page.userId, credentialId: input.page.credentialId, channel: input.channel,
    threadKey: input.threadKey, peerId: input.peerId, peerName: input.peerName, postId: input.postId,
    body: input.body, externalId: input.externalId, atIso: input.atIso,
  });
}

/** Same ingest, routed by explicit owner + credential (the
 *  WhatsApp path — routing there is by phone_number_id, not by
 *  a social_pages row). Also stamps last_inbound_at, which the
 *  WhatsApp 24-hour service window is measured from. */
export function ingestIncomingRouted(db: Db, input: {
  userId: number; credentialId: number; channel: SocialChannel; threadKey: string; peerId?: string; peerName?: string;
  postId?: string | null; body: string; externalId: string | null; atIso?: string;
}): IngestResult {
  const conv = getOrCreateConversation(db, {
    userId: input.userId, credentialId: input.credentialId, channel: input.channel,
    threadKey: input.threadKey, peerId: input.peerId, peerName: input.peerName, postId: input.postId,
  });
  const ins = db.prepare(`INSERT OR IGNORE INTO social_messages (conversation_id, direction, origin, body, external_id)
    VALUES (?, 'in', 'customer', ?, ?)`).run(conv.id, input.body, input.externalId);
  if (ins.changes === 0) return { stored: false, conversation: conv, messageId: null };
  const at = input.atIso ?? new Date().toISOString();
  db.prepare(`UPDATE social_conversations SET unread_count = unread_count + 1, last_message_at = ?, last_inbound_at = ? WHERE id = ?`)
    .run(at, at, conv.id);
  return { stored: true, conversation: { ...conv, unreadCount: conv.unreadCount + 1, lastInboundAt: at }, messageId: Number(ins.lastInsertRowid) };
}

/* ---------- WhatsApp number routing (Phase A) ---------- */
export interface WhatsAppNumber {
  phoneNumberId: string; userId: number; credentialId: number;
  wabaId: string | null; displayPhone: string; businessName: string;
}
export function registerWhatsAppNumber(db: Db, userId: number, credentialId: number, phoneNumberId: string, wabaId: string | null, displayPhone: string, businessName: string): void {
  db.prepare(`INSERT INTO whatsapp_numbers (phone_number_id, user_id, credential_id, waba_id, display_phone, business_name)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(phone_number_id) DO UPDATE SET user_id = excluded.user_id, credential_id = excluded.credential_id,
      waba_id = excluded.waba_id, display_phone = excluded.display_phone, business_name = excluded.business_name, updated_at = datetime('now')`)
    .run(phoneNumberId, userId, credentialId, wabaId, displayPhone, businessName);
}
export function findWhatsAppNumber(db: Db, phoneNumberId: string): WhatsAppNumber | null {
  const r = db.prepare('SELECT * FROM whatsapp_numbers WHERE phone_number_id = ?').get(phoneNumberId) as any;
  if (!r) return null;
  return { phoneNumberId: r.phone_number_id, userId: r.user_id, credentialId: r.credential_id, wabaId: r.waba_id ?? null, displayPhone: r.display_phone ?? '', businessName: r.business_name ?? '' };
}

/** Customer consent (WhatsApp Phase H): an opt-out blocks AI
 *  replies and template sends until the customer opts back in
 *  by messaging again with an opt-in keyword (handled by the
 *  pipeline) — an explicit STOP always wins immediately. */
export function setConversationOptedOut(db: Db, userId: number, conversationId: number, optedOut: boolean): boolean {
  const r = db.prepare('UPDATE social_conversations SET opted_out = ? WHERE id = ? AND user_id = ?').run(optedOut ? 1 : 0, conversationId, userId);
  return r.changes > 0;
}

/** Delivery status progression for outgoing messages (WhatsApp
 *  status webhooks): sent → delivered → read, never backwards;
 *  'failed' always lands. Unknown ids are ignored. */
const STATUS_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3 };
export function updateMessageStatus(db: Db, externalId: string, status: 'sent' | 'delivered' | 'read' | 'failed'): boolean {
  const row = db.prepare('SELECT id, status FROM social_messages WHERE external_id = ?').get(externalId) as any;
  if (!row) return false;
  if (status !== 'failed' && (STATUS_RANK[status] ?? 0) <= (STATUS_RANK[row.status] ?? 0)) return false;
  db.prepare('UPDATE social_messages SET status = ? WHERE id = ?').run(status, row.id);
  return true;
}

/** Store an outgoing message (AI or human). status 'failed'
 *  records a send the platform rejected/never confirmed, so the
 *  inbox can show the failure instead of pretending it sent. */
export function recordOutgoing(db: Db, conversationId: number, origin: 'ai' | 'human' | 'page', body: string, externalId: string | null, status: 'sent' | 'failed' = 'sent'): number {
  const ins = db.prepare(`INSERT OR IGNORE INTO social_messages (conversation_id, direction, origin, body, external_id, status)
    VALUES (?, 'out', ?, ?, ?, ?)`).run(conversationId, origin, body, externalId, status);
  db.prepare('UPDATE social_conversations SET last_message_at = ? WHERE id = ?').run(new Date().toISOString(), conversationId);
  return Number(ins.lastInsertRowid);
}

export function listConversations(db: Db, userId: number, limit = 50): SocialConversation[] {
  const rows = db.prepare('SELECT * FROM social_conversations WHERE user_id = ? ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT ?')
    .all(userId, limit) as any[];
  return rows.map(rowToConv);
}

export interface SocialMessage { id: number; direction: 'in' | 'out'; origin: string; body: string; externalId: string | null; status: string; createdAt: string }
export function listMessages(db: Db, userId: number, conversationId: number, limit = 100): SocialMessage[] | null {
  const conv = db.prepare('SELECT * FROM social_conversations WHERE id = ? AND user_id = ?').get(conversationId, userId) as any;
  if (!conv) return null;
  const rows = db.prepare('SELECT * FROM social_messages WHERE conversation_id = ? ORDER BY id ASC LIMIT ?').all(conversationId, limit) as any[];
  return rows.map((r) => ({ id: r.id, direction: r.direction, origin: r.origin, body: r.body, externalId: r.external_id ?? null, status: r.status ?? 'sent', createdAt: r.created_at }));
}

export interface ConversationWithPreview extends SocialConversation { lastMessage: string; agentName: string | null }
export function listConversationsWithPreview(db: Db, userId: number, limit = 50): ConversationWithPreview[] {
  const rows = db.prepare(
    `SELECT c.*, (SELECT body FROM social_messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_body,
       (SELECT a.name FROM agent_social_config sc JOIN agents a ON a.id = sc.agent_id WHERE sc.credential_id = c.credential_id) AS agent_name
     FROM social_conversations c WHERE c.user_id = ? ORDER BY COALESCE(c.last_message_at, c.created_at) DESC LIMIT ?`,
  ).all(userId, limit) as any[];
  return rows.map((r) => ({ ...rowToConv(r), lastMessage: r.last_body ?? '', agentName: r.agent_name ?? null }));
}

export function getConversation(db: Db, userId: number, conversationId: number): SocialConversation | null {
  const row = db.prepare('SELECT * FROM social_conversations WHERE id = ? AND user_id = ?').get(conversationId, userId) as any;
  return row ? rowToConv(row) : null;
}

export function setConversationMode(db: Db, userId: number, conversationId: number, mode: 'ai' | 'human'): boolean {
  const r = db.prepare('UPDATE social_conversations SET mode = ? WHERE id = ? AND user_id = ?').run(mode, conversationId, userId);
  return r.changes > 0;
}

export function markConversationRead(db: Db, userId: number, conversationId: number): void {
  db.prepare('UPDATE social_conversations SET unread_count = 0 WHERE id = ? AND user_id = ?').run(conversationId, userId);
}

/* ---------------- Per-agent social configuration ---------------- */

export interface AgentSocialConfig {
  agentId: number; credentialId: number;
  autoMessages: boolean; autoComments: boolean; hideSpam: boolean;
  handoverKeywords: string;
  tone: 'friendly' | 'formal' | 'casual';
  language: 'auto' | 'bn' | 'en';
}
function rowToSocialConfig(r: any): AgentSocialConfig {
  return {
    agentId: r.agent_id, credentialId: r.credential_id,
    autoMessages: Boolean(r.auto_messages), autoComments: Boolean(r.auto_comments),
    hideSpam: Boolean(r.hide_spam), handoverKeywords: r.handover_keywords ?? '',
    tone: (['friendly', 'formal', 'casual'].includes(r.tone) ? r.tone : 'friendly') as AgentSocialConfig['tone'],
    language: (['auto', 'bn', 'en'].includes(r.language) ? r.language : 'auto') as AgentSocialConfig['language'],
  };
}
export function getSocialConfig(db: Db, agentId: number): AgentSocialConfig | null {
  const row = db.prepare('SELECT * FROM agent_social_config WHERE agent_id = ?').get(agentId) as any;
  return row ? rowToSocialConfig(row) : null;
}
/** The config answering a given Meta connection, if any. */
export function getSocialConfigByCredential(db: Db, credentialId: number): AgentSocialConfig | null {
  const row = db.prepare('SELECT * FROM agent_social_config WHERE credential_id = ?').get(credentialId) as any;
  return row ? rowToSocialConfig(row) : null;
}
export function setSocialConfig(db: Db, agentId: number, patch: Omit<AgentSocialConfig, 'agentId'>): AgentSocialConfig {
  // One agent per connected account: assigning an account to
  // this agent unassigns it from any other agent, so it is
  // always unambiguous which agent answers a Page.
  db.prepare('DELETE FROM agent_social_config WHERE credential_id = ? AND agent_id != ?').run(patch.credentialId, agentId);
  db.prepare(`INSERT INTO agent_social_config (agent_id, credential_id, auto_messages, auto_comments, hide_spam, handover_keywords, tone, language)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(agent_id) DO UPDATE SET credential_id = excluded.credential_id, auto_messages = excluded.auto_messages,
      auto_comments = excluded.auto_comments, hide_spam = excluded.hide_spam, handover_keywords = excluded.handover_keywords,
      tone = excluded.tone, language = excluded.language, updated_at = datetime('now')`)
    .run(agentId, patch.credentialId, patch.autoMessages ? 1 : 0, patch.autoComments ? 1 : 0, patch.hideSpam ? 1 : 0,
      patch.handoverKeywords.slice(0, 500), patch.tone, patch.language);
  return getSocialConfig(db, agentId)!;
}
export function deleteSocialConfig(db: Db, agentId: number): void {
  db.prepare('DELETE FROM agent_social_config WHERE agent_id = ?').run(agentId);
}
