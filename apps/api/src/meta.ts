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
