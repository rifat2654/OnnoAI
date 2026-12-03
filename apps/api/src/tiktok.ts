/**
 * TikTok connector — Agents Stage 2, step 8 (approval-gated).
 *
 * Approval-gated in TikTok's own sense: TikTok has NO
 * credential-only API. Every token comes from Login Kit OAuth
 * through a TikTok developer app, and broader access (Content
 * Posting beyond private-only, TikTok Shop) needs TikTok's
 * app audit / partner approval — an external approval that has
 * not been sought, so POSTING IS NOT BUILT and never claimed.
 * What works with the account owner's own token (stored in the
 * Secure Credential Vault): the Display API — profile + videos,
 * read-only.
 */
export interface TikTokCred { accessToken: string; refreshToken?: string; openId?: string }

export class TikTokError extends Error {
  code: 'AUTH_FAILED' | 'PERMISSION' | 'UNREACHABLE' | 'BAD_RESPONSE' | 'NOT_FOUND';
  constructor(code: TikTokError['code'], message: string) { super(message); this.code = code; }
}

const BASE = 'https://open.tiktokapis.com/v2';

type FetchFn = (url: string, init?: any) => Promise<any>;
let fetchImpl: FetchFn = (url, init) => fetch(url, init);
/** Test seam (same pattern as setWooFetch): swap the network. */
export function setTikTokFetch(fn: FetchFn): void { fetchImpl = fn; }

async function tiktokCall(cred: TikTokCred, path: string, init: any = {}): Promise<any> {
  let res: any;
  try {
    res = await fetchImpl(`${BASE}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${cred.accessToken}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new TikTokError('UNREACHABLE', 'Could not reach TikTok (open.tiktokapis.com). Please try again.');
  }
  let data: any = null;
  try { data = await res.json(); } catch { /* handled below */ }
  // TikTok reports many failures in the body's error object,
  // sometimes alongside HTTP 200 — check both channels.
  const ecode = String(data?.error?.code ?? '');
  if (!res.ok || (ecode && ecode !== 'ok')) {
    const emsg = String(data?.error?.message ?? '');
    if (ecode === 'access_token_invalid' || ecode === 'access_token_expired' || res.status === 401) {
      throw new TikTokError('AUTH_FAILED', 'TikTok rejected the access token (invalid or expired). Reconnect with a fresh token from your TikTok app.');
    }
    if (ecode === 'scope_not_authorized' || ecode === 'invalid_scope' || res.status === 403) {
      throw new TikTokError('PERMISSION', 'The token lacks the needed TikTok scope (user.info.basic / video.list). Reconnect with those scopes approved in your TikTok app.');
    }
    if (res.status === 404) throw new TikTokError('NOT_FOUND', 'TikTok did not find that resource.');
    if (ecode === 'rate_limit_exceeded' || res.status === 429) throw new TikTokError('BAD_RESPONSE', 'TikTok is rate-limiting requests right now. Please try again in a moment.');
    throw new TikTokError('BAD_RESPONSE', `TikTok answered with an error${emsg ? `: ${emsg}` : ` (HTTP ${res.status})`}.`);
  }
  return data?.data ?? {};
}

const USER_FIELDS = 'open_id,union_id,avatar_url,display_name,bio_description,profile_deep_link,is_verified,follower_count,following_count,likes_count,video_count';

export interface TikTokProfile {
  openId: string; displayName: string; bio: string; avatarUrl: string; profileLink: string;
  verified: boolean; followers: number | null; following: number | null; likes: number | null; videoCount: number | null;
}
function shapeProfile(u: any): TikTokProfile {
  return {
    openId: String(u.open_id ?? ''), displayName: String(u.display_name ?? ''), bio: String(u.bio_description ?? ''),
    avatarUrl: String(u.avatar_url ?? ''), profileLink: String(u.profile_deep_link ?? ''), verified: Boolean(u.is_verified),
    followers: u.follower_count == null ? null : Number(u.follower_count), following: u.following_count == null ? null : Number(u.following_count),
    likes: u.likes_count == null ? null : Number(u.likes_count), videoCount: u.video_count == null ? null : Number(u.video_count),
  };
}
/** Prove the token works + return the profile in one call. */
export async function tiktokTestConnection(cred: TikTokCred): Promise<{ ok: true; profile: TikTokProfile }> {
  return { ok: true, profile: await tiktokGetProfile(cred) };
}
export async function tiktokGetProfile(cred: TikTokCred): Promise<TikTokProfile> {
  const data = await tiktokCall(cred, `/user/info/?fields=${USER_FIELDS}`);
  if (!data?.user) throw new TikTokError('BAD_RESPONSE', 'TikTok returned an unexpected profile response.');
  return shapeProfile(data.user);
}

export interface TikTokVideo {
  id: string; title: string; description: string; duration: number; shareUrl: string; coverUrl: string;
  views: number; likes: number; comments: number; shares: number; createTime: number;
}
function shapeVideo(v: any): TikTokVideo {
  return {
    id: String(v.id ?? ''), title: String(v.title ?? ''), description: String(v.video_description ?? ''),
    duration: Number(v.duration ?? 0), shareUrl: String(v.share_url ?? ''), coverUrl: String(v.cover_image_url ?? ''),
    views: Number(v.view_count ?? 0), likes: Number(v.like_count ?? 0), comments: Number(v.comment_count ?? 0),
    shares: Number(v.share_count ?? 0), createTime: Number(v.create_time ?? 0),
  };
}
export async function tiktokListVideos(cred: TikTokCred, maxCount = 20): Promise<{ videos: TikTokVideo[]; hasMore: boolean }> {
  const data = await tiktokCall(cred, '/video/list/', {
    method: 'POST',
    body: JSON.stringify({ max_count: Math.min(20, Math.max(1, maxCount)) }),
  });
  const rows = Array.isArray(data?.videos) ? data.videos : [];
  return { videos: rows.map(shapeVideo), hasMore: Boolean(data?.has_more) };
}
