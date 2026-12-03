/**
 * Meta (Facebook Page + Instagram) connector — Agents Stage 2,
 * step 6. Read-first, then owner-approved writes.
 *
 * Credentials come ONLY from the Secure Credential Vault: the
 * stored access token (a user token or a Page token) plus the
 * optional Page ID / IG user ID. When a Page ID is set, the Page
 * access token is resolved from it per call, server-side; tokens
 * never reach a client or a log.
 *
 * Boundaries, deliberately:
 * - Agents get READ-ONLY lookups of public Page/IG content
 *   (profile, posts, media) via the social_lookup tool.
 *   Conversations are NEVER exposed to agents.
 * - The two writes (publish a Page post, reply in a Page
 *   conversation) are owner-initiated from the Mini App with a
 *   confirmation each time — never agent-autonomous.
 * - Automated replies belong to Onno Flow + webhooks (the single
 *   automation center), not to this connector.
 * - Conversation shaping keeps Meta's own list metadata
 *   (participants, snippet, counts) — full message bodies are
 *   not pulled in this step.
 */
export interface MetaCred { accessToken: string; pageId?: string; igUserId?: string }

export class MetaError extends Error {
  code: 'AUTH_FAILED' | 'PERMISSION' | 'UNREACHABLE' | 'BAD_RESPONSE' | 'NOT_FOUND' | 'NOT_CONFIGURED';
  constructor(code: MetaError['code'], message: string) { super(message); this.code = code; }
}

const GRAPH = 'https://graph.facebook.com/v21.0';

type FetchFn = (url: string, init?: any) => Promise<any>;
let fetchImpl: FetchFn = (url, init) => fetch(url, init);
/** Test seam (same pattern as setWooFetch): swap the network. */
export function setMetaFetch(fn: FetchFn): void { fetchImpl = fn; }

async function graph(cred: MetaCred, path: string, params: Record<string, string> = {}, init: any = {}, tokenOverride?: string): Promise<any> {
  const qs = new URLSearchParams({ access_token: tokenOverride ?? cred.accessToken, ...params });
  let res: any;
  try {
    res = await fetchImpl(`${GRAPH}${path}?${qs.toString()}`, { ...init, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new MetaError('UNREACHABLE', 'Could not reach Meta (graph.facebook.com). Please try again.');
  }
  let data: any = null;
  try { data = await res.json(); } catch { /* handled below */ }
  if (!res.ok || (data && data.error)) {
    const e = (data && data.error) || {};
    const code = Number(e.code ?? 0);
    if (code === 190 || code === 102) throw new MetaError('AUTH_FAILED', 'Meta rejected the access token (expired or invalid). Reconnect with a fresh token.');
    if (code === 200 || code === 10 || code === 283) throw new MetaError('PERMISSION', `Meta refused this request for lack of permission (${e.message ?? 'missing permission'}). The token needs the matching Page/Instagram permission.`);
    if (res.status === 404 || code === 100) throw new MetaError('NOT_FOUND', 'Meta did not find that Page, account or conversation.');
    throw new MetaError('BAD_RESPONSE', `Meta answered with an error${e.message ? `: ${e.message}` : ` (HTTP ${res.status})`}.`);
  }
  return data;
}

/** Resolve the Page access token for the configured Page ID
 *  (works whether the stored token is a user token or already
 *  the Page token). Returns null when no Page ID is configured. */
async function pageToken(cred: MetaCred): Promise<string | null> {
  if (!cred.pageId) return null;
  const data = await graph(cred, `/${cred.pageId}`, { fields: 'access_token' });
  const tok = data?.access_token;
  if (typeof tok !== 'string' || !tok) throw new MetaError('AUTH_FAILED', 'Meta did not return a Page access token for this Page — the stored token may not manage that Page.');
  return tok;
}

function requirePage(cred: MetaCred): string {
  if (!cred.pageId) throw new MetaError('NOT_CONFIGURED', 'No Facebook Page ID is set on this connection. Reconnect with the Page ID filled in.');
  return cred.pageId;
}
function requireIg(cred: MetaCred): string {
  if (!cred.igUserId) throw new MetaError('NOT_CONFIGURED', 'No Instagram user ID is set on this connection. Reconnect with the IG user ID filled in.');
  return cred.igUserId;
}

/** Prove the connection works: token identity + page summary. */
export async function metaTestConnection(cred: MetaCred): Promise<{ ok: true; tokenName: string | null; page: { id: string; name: string; followers: number | null } | null; instagram: { id: string; username: string | null } | null }> {
  const me = await graph(cred, '/me', { fields: 'id,name' });
  let page: { id: string; name: string; followers: number | null } | null = null;
  if (cred.pageId) {
    const tok = await pageToken(cred);
    const p = await graph(cred, `/${cred.pageId}`, { fields: 'name,followers_count' }, {}, tok!);
    page = { id: cred.pageId, name: String(p.name ?? ''), followers: p.followers_count == null ? null : Number(p.followers_count) };
  }
  let instagram: { id: string; username: string | null } | null = null;
  if (cred.igUserId) {
    const ig = await graph(cred, `/${cred.igUserId}`, { fields: 'username' });
    instagram = { id: cred.igUserId, username: ig.username ? String(ig.username) : null };
  }
  return { ok: true, tokenName: me?.name ? String(me.name) : null, page, instagram };
}

export interface MetaPage { id: string; name: string; about: string; followers: number | null; likes: number | null }
export async function metaGetPage(cred: MetaCred): Promise<MetaPage> {
  const pageId = requirePage(cred);
  const tok = await pageToken(cred);
  const p = await graph(cred, `/${pageId}`, { fields: 'name,about,followers_count,fan_count' }, {}, tok!);
  return { id: pageId, name: String(p.name ?? ''), about: String(p.about ?? ''), followers: p.followers_count == null ? null : Number(p.followers_count), likes: p.fan_count == null ? null : Number(p.fan_count) };
}

export interface MetaPost { id: string; message: string; createdTime: string; permalink: string; likes: number; comments: number; shares: number }
export async function metaListPosts(cred: MetaCred, limit = 15): Promise<MetaPost[]> {
  const pageId = requirePage(cred);
  const tok = await pageToken(cred);
  const data = await graph(cred, `/${pageId}/posts`, {
    fields: 'message,created_time,permalink_url,likes.summary(true).limit(0),comments.summary(true).limit(0),shares',
    limit: String(Math.min(50, Math.max(1, limit))),
  }, {}, tok!);
  const rows = Array.isArray(data?.data) ? data.data : [];
  return rows.map((r: any) => ({
    id: String(r.id), message: String(r.message ?? ''), createdTime: String(r.created_time ?? ''),
    permalink: String(r.permalink_url ?? ''), likes: Number(r.likes?.summary?.total_count ?? 0),
    comments: Number(r.comments?.summary?.total_count ?? 0), shares: Number(r.shares?.count ?? 0),
  }));
}

/** The approved write #1: publish a post to the Page — invoked
 *  only from the owner's confirmed UI action. */
export async function metaPublishPost(cred: MetaCred, message: string): Promise<{ id: string }> {
  const pageId = requirePage(cred);
  const tok = await pageToken(cred);
  const text = String(message ?? '').trim();
  if (!text) throw new MetaError('BAD_RESPONSE', 'Write the post text first.');
  if (text.length > 5000) throw new MetaError('BAD_RESPONSE', 'That post is too long (max 5000 characters).');
  const data = await graph(cred, `/${pageId}/feed`, {}, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ message: text }).toString(),
  }, tok!);
  if (!data?.id) throw new MetaError('BAD_RESPONSE', 'Meta did not confirm the post was published.');
  return { id: String(data.id) };
}

export interface MetaConversation { id: string; participants: string[]; updatedTime: string; messageCount: number; unreadCount: number; snippet: string }
export async function metaListConversations(cred: MetaCred, limit = 15): Promise<MetaConversation[]> {
  const pageId = requirePage(cred);
  const tok = await pageToken(cred);
  const data = await graph(cred, `/${pageId}/conversations`, {
    fields: 'participants,updated_time,message_count,unread_count,snippet',
    limit: String(Math.min(50, Math.max(1, limit))),
  }, {}, tok!);
  const rows = Array.isArray(data?.data) ? data.data : [];
  return rows.map((r: any) => ({
    id: String(r.id),
    participants: Array.isArray(r.participants?.data) ? r.participants.data.map((p: any) => String(p.name ?? '')).filter(Boolean) : [],
    updatedTime: String(r.updated_time ?? ''), messageCount: Number(r.message_count ?? 0),
    unreadCount: Number(r.unread_count ?? 0), snippet: String(r.snippet ?? ''),
  }));
}

/** The approved write #2: reply inside one Page conversation —
 *  owner-initiated and confirmed per message in the UI. */
export async function metaReplyToConversation(cred: MetaCred, conversationId: string, message: string): Promise<{ ok: true }> {
  requirePage(cred);
  const tok = await pageToken(cred);
  const text = String(message ?? '').trim();
  if (!text) throw new MetaError('BAD_RESPONSE', 'Write the reply first.');
  if (text.length > 2000) throw new MetaError('BAD_RESPONSE', 'That reply is too long (max 2000 characters).');
  await graph(cred, `/${conversationId}/messages`, {}, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ message: text }).toString(),
  }, tok!);
  return { ok: true };
}

/* ---------- Social Commerce automation (Phase A) ----------
 * Webhook verification/parsing, the Send API, and comment APIs.
 * These are the pieces automatic replies are built on; nothing
 * here sends anything on its own — the Phase B pipeline decides. */
import { createHmac, timingSafeEqual } from 'node:crypto';

/** Verify Meta's X-Hub-Signature-256 over the RAW request body. */
export function verifyMetaSignature(rawBody: Buffer | string, signatureHeader: string | null | undefined, appSecret: string): boolean {
  if (!signatureHeader || !appSecret) return false;
  const expected = 'sha256=' + createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(String(signatureHeader));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type MetaWebhookEvent =
  | { kind: 'message'; targetId: string; channel: 'messenger' | 'instagram'; senderId: string; mid: string | null; text: string; timestamp: number; isEcho: boolean }
  | { kind: 'comment'; targetId: string; channel: 'fb_comment' | 'ig_comment'; postId: string; commentId: string; fromId: string; fromName: string; text: string; parentId: string | null; timestamp: number };

/** Normalize a Meta webhook payload (Page or Instagram object)
 *  into events. Unknown shapes yield no events, never a throw. */
export function parseMetaWebhook(body: any): MetaWebhookEvent[] {
  const events: MetaWebhookEvent[] = [];
  if (!body || !Array.isArray(body.entry)) return events;
  const isIg = body.object === 'instagram';
  for (const entry of body.entry) {
    const targetId = String(entry?.id ?? '');
    if (!targetId) continue;
    if (Array.isArray(entry.messaging)) {
      for (const m of entry.messaging) {
        const msg = m?.message;
        if (!msg || typeof msg.text !== 'string') continue;
        events.push({
          kind: 'message', targetId, channel: isIg ? 'instagram' : 'messenger',
          senderId: String(m.sender?.id ?? ''), mid: msg.mid ? String(msg.mid) : null,
          text: String(msg.text), timestamp: Number(m.timestamp ?? 0), isEcho: Boolean(msg.is_echo),
        });
      }
    }
    if (Array.isArray(entry.changes)) {
      for (const ch of entry.changes) {
        const v = ch?.value ?? {};
        if (!isIg && ch.field === 'feed' && v.item === 'comment' && v.verb === 'add' && v.comment_id) {
          events.push({
            kind: 'comment', targetId, channel: 'fb_comment',
            postId: String(v.post_id ?? ''), commentId: String(v.comment_id),
            fromId: String(v.from?.id ?? ''), fromName: String(v.from?.name ?? ''),
            text: String(v.message ?? ''), parentId: v.parent_id ? String(v.parent_id) : null,
            timestamp: Number(v.created_time ?? 0) * 1000,
          });
        }
        if (isIg && ch.field === 'comments' && v.id) {
          events.push({
            kind: 'comment', targetId, channel: 'ig_comment',
            postId: String(v.media?.id ?? ''), commentId: String(v.id),
            fromId: String(v.from?.id ?? ''), fromName: String(v.from?.username ?? ''),
            text: String(v.text ?? ''), parentId: null, timestamp: 0,
          });
        }
      }
    }
  }
  return events;
}

/** Send a Messenger/IG DM via the Send API (Page token). */
export async function metaSendMessage(cred: MetaCred, recipientId: string, text: string): Promise<{ messageId: string | null }> {
  const pageId = requirePage(cred);
  const tok = await pageToken(cred);
  const body = String(text ?? '').trim();
  if (!body) throw new MetaError('BAD_RESPONSE', 'Write the message first.');
  const data = await graph(cred, `/${pageId}/messages`, {}, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: { id: recipientId }, messaging_type: 'RESPONSE', message: { text: body.slice(0, 2000) } }),
  }, tok!);
  return { messageId: data?.message_id ? String(data.message_id) : null };
}

export interface MetaComment { id: string; fromName: string; fromId: string; message: string; createdTime: string; likeCount: number }
export async function metaListComments(cred: MetaCred, postId: string, limit = 25): Promise<MetaComment[]> {
  const tok = await pageToken(cred);
  const data = await graph(cred, `/${postId}/comments`, {
    fields: 'from,message,created_time,like_count', order: 'reverse_chronological',
    limit: String(Math.min(50, Math.max(1, limit))),
  }, {}, tok ?? undefined);
  const rows = Array.isArray(data?.data) ? data.data : [];
  return rows.map((r: any) => ({
    id: String(r.id), fromName: String(r.from?.name ?? ''), fromId: String(r.from?.id ?? ''),
    message: String(r.message ?? ''), createdTime: String(r.created_time ?? ''), likeCount: Number(r.like_count ?? 0),
  }));
}

/** Reply publicly to a comment (FB post comment or IG comment). */
export async function metaReplyToComment(cred: MetaCred, commentId: string, text: string): Promise<{ id: string }> {
  const body = String(text ?? '').trim();
  if (!body) throw new MetaError('BAD_RESPONSE', 'Write the reply first.');
  const isPage = Boolean(cred.pageId);
  const tok = isPage ? await pageToken(cred) : null;
  const data = await graph(cred, `/${commentId}/replies`, {}, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ message: body.slice(0, 1000) }).toString(),
  }, tok ?? undefined);
  if (!data?.id) throw new MetaError('BAD_RESPONSE', 'Meta did not confirm the comment reply.');
  return { id: String(data.id) };
}

/** Hide or unhide a comment (spam/abuse handling). */
export async function metaSetCommentHidden(cred: MetaCred, commentId: string, hidden: boolean): Promise<{ ok: true }> {
  const tok = cred.pageId ? await pageToken(cred) : null;
  await graph(cred, `/${commentId}`, {}, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ is_hidden: hidden ? 'true' : 'false' }).toString(),
  }, tok ?? undefined);
  return { ok: true };
}

/** Send a private DM reply to a comment's author (FB). */
export async function metaPrivateReplyToComment(cred: MetaCred, commentId: string, text: string): Promise<{ messageId: string | null }> {
  const pageId = requirePage(cred);
  const tok = await pageToken(cred);
  const body = String(text ?? '').trim();
  if (!body) throw new MetaError('BAD_RESPONSE', 'Write the message first.');
  const data = await graph(cred, `/${pageId}/messages`, {}, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: { comment_id: commentId }, messaging_type: 'RESPONSE', message: { text: body.slice(0, 2000) } }),
  }, tok!);
  return { messageId: data?.message_id ? String(data.message_id) : null };
}

/* ---------- Meta OAuth (official connection flow) ----------
 * The real "Connect Facebook Page" experience. It exists only
 * when the platform's own Meta app is configured
 * (META_APP_ID + META_APP_SECRET in the server environment) —
 * until then the routes answer an honest 503 and the UI shows
 * the blocker; no fake connected state is ever produced. With
 * the app configured: dialog → code → user token → long-lived
 * token → the user's Pages (with Page tokens + linked IG
 * business accounts), each stored in the Vault as its own
 * connection. Serving OTHER businesses at scale additionally
 * needs Meta App Review + Advanced Access (external approval). */
export const META_OAUTH_SCOPES = [
  'pages_show_list', 'pages_read_engagement', 'pages_messaging', 'pages_manage_engagement',
  'instagram_basic', 'instagram_manage_messages', 'instagram_manage_comments',
].join(',');

export function metaOAuthConfigured(): boolean {
  return Boolean((process.env.META_APP_ID || '').trim() && (process.env.META_APP_SECRET || '').trim());
}
export function metaOAuthUrl(state: string, redirectUri: string): string {
  const appId = (process.env.META_APP_ID || '').trim();
  const q = new URLSearchParams({ client_id: appId, redirect_uri: redirectUri, state, scope: META_OAUTH_SCOPES, response_type: 'code' });
  return `https://www.facebook.com/v21.0/dialog/oauth?${q.toString()}`;
}

async function oauthCall(path: string, params: Record<string, string>): Promise<any> {
  let res: any;
  try {
    res = await fetchImpl(`${GRAPH}${path}?${new URLSearchParams(params).toString()}`, { signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new MetaError('UNREACHABLE', 'Could not reach Meta (graph.facebook.com). Please try again.');
  }
  let data: any = null;
  try { data = await res.json(); } catch { /* handled below */ }
  if (!res.ok || data?.error) {
    const e = data?.error ?? {};
    throw new MetaError(e.code === 190 ? 'AUTH_FAILED' : 'BAD_RESPONSE', `Meta OAuth failed: ${String(e.message ?? `HTTP ${res.status}`)}`);
  }
  return data;
}

/** code → short-lived user token → long-lived user token. */
export async function metaExchangeCode(code: string, redirectUri: string): Promise<string> {
  const appId = (process.env.META_APP_ID || '').trim();
  const appSecret = (process.env.META_APP_SECRET || '').trim();
  const short = await oauthCall('/oauth/access_token', { client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code });
  if (!short?.access_token) throw new MetaError('BAD_RESPONSE', 'Meta did not return an access token for the authorization code.');
  const long = await oauthCall('/oauth/access_token', { grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: short.access_token });
  return String(long?.access_token ?? short.access_token);
}

/** Embedded Signup (WhatsApp) code exchange: the JS SDK flow
 *  returns a code that is exchanged WITHOUT a redirect_uri for
 *  the business access token. */
export async function metaExchangeBusinessToken(code: string): Promise<string> {
  const appId = (process.env.META_APP_ID || '').trim();
  const appSecret = (process.env.META_APP_SECRET || '').trim();
  const data = await oauthCall('/oauth/access_token', { client_id: appId, client_secret: appSecret, code });
  if (!data?.access_token) throw new MetaError('BAD_RESPONSE', 'Meta did not return an access token for the signup code.');
  return String(data.access_token);
}

/** The phone numbers shared with a WhatsApp Business Account
 *  during Embedded Signup. */
export async function metaListWabaPhones(token: string, wabaId: string): Promise<{ phoneNumberId: string; displayPhone: string; verifiedName: string }[]> {
  const data = await oauthCall(`/${wabaId}/phone_numbers`, { access_token: token, fields: 'id,display_phone_number,verified_name', limit: '100' });
  const rows = Array.isArray(data?.data) ? data.data : [];
  return rows.filter((r: any) => r?.id).map((r: any) => ({
    phoneNumberId: String(r.id), displayPhone: String(r.display_phone_number ?? ''), verifiedName: String(r.verified_name ?? ''),
  }));
}

export interface MetaUserPage { pageId: string; name: string; pageAccessToken: string; igUserId: string | null; igUsername: string | null }
export async function metaListUserPages(userToken: string): Promise<MetaUserPage[]> {
  const data = await oauthCall('/me/accounts', { access_token: userToken, fields: 'name,access_token,instagram_business_account{id,username}', limit: '100' });
  const rows = Array.isArray(data?.data) ? data.data : [];
  return rows.filter((r: any) => r?.id && r?.access_token).map((r: any) => ({
    pageId: String(r.id), name: String(r.name ?? ''), pageAccessToken: String(r.access_token),
    igUserId: r.instagram_business_account?.id ? String(r.instagram_business_account.id) : null,
    igUsername: r.instagram_business_account?.username ? String(r.instagram_business_account.username) : null,
  }));
}

export interface MetaIgProfile { id: string; username: string; followers: number | null; mediaCount: number | null }
export async function metaGetInstagram(cred: MetaCred): Promise<MetaIgProfile> {
  const igId = requireIg(cred);
  const p = await graph(cred, `/${igId}`, { fields: 'username,followers_count,media_count' });
  return { id: igId, username: String(p.username ?? ''), followers: p.followers_count == null ? null : Number(p.followers_count), mediaCount: p.media_count == null ? null : Number(p.media_count) };
}

export interface MetaIgMedia { id: string; caption: string; mediaType: string; permalink: string; timestamp: string; likes: number; comments: number }
export async function metaListIgMedia(cred: MetaCred, limit = 15): Promise<MetaIgMedia[]> {
  const igId = requireIg(cred);
  const data = await graph(cred, `/${igId}/media`, {
    fields: 'caption,media_type,permalink,timestamp,like_count,comments_count',
    limit: String(Math.min(50, Math.max(1, limit))),
  });
  const rows = Array.isArray(data?.data) ? data.data : [];
  return rows.map((r: any) => ({
    id: String(r.id), caption: String(r.caption ?? ''), mediaType: String(r.media_type ?? ''),
    permalink: String(r.permalink ?? ''), timestamp: String(r.timestamp ?? ''),
    likes: Number(r.like_count ?? 0), comments: Number(r.comments_count ?? 0),
  }));
}
