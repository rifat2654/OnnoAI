/**
 * Phase 6 — Agent Tool Execution Runtime.
 *
 * A small catalog of REAL, safe, server-side tools an agent may be
 * granted (per-agent tools list, set in the builder or by template
 * tier). The model requests a tool by replying with a JSON object
 * {"tool": "<id>", "args": {...}} — the server executes it, logs the
 * run (agent_tool_runs), and makes one follow-up call with the real
 * result. Nothing about a tool is simulated: the calculator really
 * computes (a hand-written parser — no eval), kb_search really
 * retrieves, web_search really calls the configured provider (and
 * honestly reports when none is configured), code_check really parses.
 */
import type { Db } from './db.js';
import { retrieveKb, retrieveKbScoped } from './kb.js';
import { webSearch, type SearchOpts } from './search.js';
import { applyNewsDedupe } from './newsSent.js';
import { tavilyExtract } from './tavily.js';
import { staticCheck } from './code.js';
import { findCredential, getCredentialPayload } from './vault.js';
import { wooListProducts, wooListOrders, wooGetOrder, WooError } from './woocommerce.js';
import { metaGetPage, metaListPosts, metaGetInstagram, metaListIgMedia, MetaError } from './meta.js';
import { shopifyListProducts, shopifyListOrders, shopifyGetOrder, ShopifyError } from './shopify.js';
import { tiktokGetProfile, tiktokListVideos, TikTokError } from './tiktok.js';

export interface ToolDef { id: string; name: string; description: string; argsHint: string }
export const TOOL_CATALOG: ToolDef[] = [
  { id: 'calculator', name: 'Calculator', description: 'Exact arithmetic: + - * / % ^, parentheses, sqrt/abs/round.', argsHint: '{"expression": "1250 * 0.85 + 40"}' },
  { id: 'current_time', name: 'Current time', description: 'The current date and time (Dhaka + UTC).', argsHint: '{}' },
  { id: 'kb_search', name: 'Knowledge Base search', description: "Search the chatting user's own Knowledge Base documents.", argsHint: '{"query": "refund policy"}' },
  { id: 'web_search', name: 'Web search', description: 'Search the live web (only works when a search provider is configured on the server). Optional args: "newsFresh": true restricts to news from the last 24 hours and adds each result\'s date; "domains": ["site.com", ...] restricts results to those sites; "dedupe": true (workflows only) skips stories this workflow already sent in the last 7 days unless the headline changed.', argsHint: '{"query": "Dhaka metro rail new schedule"} or, for a daily news workflow: {"query": "Bangladesh top news today", "newsFresh": true, "domains": ["prothomalo.com", "thedailystar.net"], "dedupe": true}' },
  { id: 'extract_url', name: 'Extract URL content', description: 'Extract the clean readable content of one web page via Tavily (only works when Tavily is configured on the server).', argsHint: '{"url": "https://example.com/article"}' },
  { id: 'code_check', name: 'Code check', description: 'Static syntax check for JavaScript / TypeScript / JSON / HTML snippets.', argsHint: '{"path": "main.js", "content": "...code..."}' },
  { id: 'store_lookup', name: 'Store lookup (WooCommerce / Shopify)', description: 'Look up products and orders in the store (WooCommerce or Shopify) connected by the agent\'s owner. Read-only.', argsHint: '{"type": "products", "query": "t-shirt"} or {"type": "orders"} or {"type": "order", "orderId": 123}' },
  { id: 'social_lookup', name: 'Social lookup (Facebook / Instagram)', description: 'Read the Facebook Page and Instagram content connected by the agent\'s owner: type=page (profile), type=posts (recent Page posts with engagement), type=instagram (profile), type=media (recent Instagram media). Read-only; customer conversations are never exposed.', argsHint: '{"type": "posts"}' },
  { id: 'social_lookup_tiktok', name: 'TikTok lookup', description: 'Read the TikTok profile and recent videos of the account connected by the agent\'s owner. Read-only.', argsHint: '{}' },
];
export const TOOL_IDS = new Set(TOOL_CATALOG.map((t) => t.id));
export function validTools(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return [...new Set(input.filter((x): x is string => typeof x === 'string' && TOOL_IDS.has(x)))];
}

/* ---- Safe arithmetic evaluator (recursive descent; NO eval) ---- */
export function evaluateExpression(input: string): number {
  const src = String(input ?? '').slice(0, 500);
  let i = 0;
  const peek = () => src[i];
  const eat = (ch?: string) => { while (src[i] === ' ') i++; if (ch && src[i] === ch) { i++; return true; } return false; };
  function parseExpr(): number {
    let v = parseTerm();
    for (;;) { if (eat('+')) v += parseTerm(); else if (eat('-')) v -= parseTerm(); else return v; }
  }
  function parseTerm(): number {
    let v = parseFactor();
    for (;;) { if (eat('*')) v *= parseFactor(); else if (eat('/')) v /= parseFactor(); else if (eat('%')) v %= parseFactor(); else return v; }
  }
  function parseFactor(): number {
    let base = parseUnary();
    if (eat('^')) base = Math.pow(base, parseFactor());
    return base;
  }
  function parseUnary(): number {
    if (eat('-')) return -parseUnary();
    if (eat('+')) return parseUnary();
    return parseAtom();
  }
  function parseAtom(): number {
    while (src[i] === ' ') i++;
    if (peek() === '(') { i++; const v = parseExpr(); if (!eat(')')) throw new Error('Missing closing parenthesis'); return v; }
    const num = /^[0-9]*\.?[0-9]+/.exec(src.slice(i));
    if (num) { i += num[0].length; return parseFloat(num[0]); }
    const fn = /^(sqrt|abs|round|floor|ceil)\b/.exec(src.slice(i));
    if (fn) {
      i += fn[0].length;
      if (!eat('(')) throw new Error('Expected ( after function');
      const v = parseExpr();
      if (!eat(')')) throw new Error('Missing closing parenthesis');
      return { sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil }[fn[1] as 'sqrt'](v);
    }
    throw new Error(`Unexpected character: ${peek() ?? 'end of input'}`);
  }
  const value = parseExpr();
  while (src[i] === ' ') i++;
  if (i < src.length) throw new Error(`Unexpected trailing input: ${src.slice(i)}`);
  if (!Number.isFinite(value)) throw new Error('The result is not a finite number.');
  return value;
}

/* ---- Tool protocol ---- */
export function toolInstruction(tools: string[]): string {
  if (!tools.length) return '';
  const lines = TOOL_CATALOG.filter((t) => tools.includes(t.id))
    .map((t) => `- ${t.id}: ${t.description} Args example: ${t.argsHint}`).join('\n');
  return `\n\nYou have tools. When a tool would give a more accurate answer, reply with ONLY a JSON object ` +
    `{"tool": "<id>", "args": {...}} and nothing else — the system will run it and give you the real result, then you answer the user. ` +
    `Never invent tool results. Available tools:\n${lines}`;
}

export function extractToolCall(text: string): { tool: string; args: Record<string, unknown> } | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    if (j && typeof j.tool === 'string' && TOOL_IDS.has(j.tool)) {
      return { tool: j.tool, args: (j.args && typeof j.args === 'object') ? j.args : {} };
    }
  } catch { /* not a tool call */ }
  return null;
}

/* ---- Execution ---- */
export interface ToolRunResult { ok: boolean; text: string }

/** Validate a web_search `domains` argument: plain hostnames only.
 *  Protocols, paths, queries and junk entries are stripped/dropped;
 *  at most 20 domains are kept. Returns [] for anything unusable,
 *  which the caller treats as "no domain restriction". */
export function sanitizeSearchDomains(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    let d = raw.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
    d = d.split(/[/?#]/)[0].replace(/:\d+$/, '').replace(/\.+$/, '');
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d)) continue;
    if (!out.includes(d)) out.push(d);
    if (out.length >= 20) break;
  }
  return out;
}

export async function runTool(db: Db, toolId: string, args: Record<string, unknown>, ctx: { userId: number; kbDocIds?: number[]; kbUserId?: number; storeOwnerId?: number; workflowId?: number }): Promise<ToolRunResult> {
  try {
    switch (toolId) {
      case 'calculator': {
        const value = evaluateExpression(String(args.expression ?? ''));
        return { ok: true, text: `${String(args.expression)} = ${Math.round(value * 1e10) / 1e10}` };
      }
      case 'current_time': {
        const now = new Date();
        const dhaka = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'full', timeStyle: 'short' }).format(now);
        return { ok: true, text: `Now: ${dhaka} (Asia/Dhaka) · ${now.toISOString()} (UTC)` };
      }
      case 'kb_search': {
        // Per-Agent KB (Stage 2 step 3): when the chatting agent has
        // documents attached, the tool searches ONLY those; otherwise
        // it searches the user's Knowledge Base as before.
        const hits = ctx.kbDocIds
          ? retrieveKbScoped(db, ctx.kbUserId ?? ctx.userId, ctx.kbDocIds, String(args.query ?? ''), 4)
          : retrieveKb(db, ctx.userId, String(args.query ?? ''), 4);
        if (!hits.length) return { ok: true, text: ctx.kbDocIds ? 'No matching passages were found in this agent\'s Knowledge Base documents.' : 'No matching passages were found in the Knowledge Base.' };
        return { ok: true, text: hits.map((h, i) => `[${i + 1}] (from "${h.title}", part ${h.chunkIndex + 1}) ${h.text}`).join('\n\n') };
      }
      case 'store_lookup': {
        // Store lookups (Stage 2 steps 5+7): reads the AGENT
        // OWNER's connected store — WooCommerce first, then
        // Shopify (like the agent's KB — the store belongs to
        // the agent, not to whoever is chatting). Read-only.
        const ownerId = ctx.storeOwnerId ?? ctx.userId;
        const meta = findCredential(db, ownerId, 'woocommerce');
        if (!meta) {
          const shopMeta = findCredential(db, ownerId, 'shopify');
          if (!shopMeta) return { ok: false, text: 'No store (WooCommerce or Shopify) is connected for this agent. Tell the user the store is not connected, so you cannot look up products or orders.' };
          let sp: Record<string, string> | null;
          try { sp = getCredentialPayload(db, ownerId, shopMeta.id); } catch { return { ok: false, text: 'The store credentials could not be read (secure storage unavailable). Tell the user store lookup is unavailable right now.' }; }
          if (!sp) return { ok: false, text: 'No store is connected for this agent.' };
          const sCred = { shopDomain: sp.shopDomain, accessToken: sp.accessToken };
          const sType = String(args.type ?? 'products');
          try {
            if (sType === 'orders') {
              const { orders } = await shopifyListOrders(sCred, { limit: 10 });
              if (!orders.length) return { ok: true, text: 'The store has no orders matching that.' };
              return { ok: true, text: orders.map((o) => `Order ${o.name} — ${o.financialStatus}/${o.fulfillmentStatus} — ${o.currency} ${o.total} — ${o.customerName} — ${o.items.map((i) => `${i.title} ×${i.quantity}`).join(', ')} (${o.createdAt.slice(0, 10)})`).join('\n') };
            }
            if (sType === 'order') {
              const id = Number(args.orderId ?? args.query);
              if (!Number.isInteger(id) || id <= 0) return { ok: false, text: 'For a single order lookup, provide its numeric order id as orderId.' };
              const o = await shopifyGetOrder(sCred, id);
              return { ok: true, text: `Order ${o.name} — payment: ${o.financialStatus}, fulfillment: ${o.fulfillmentStatus} — total: ${o.currency} ${o.total} — customer: ${o.customerName} — items: ${o.items.map((i) => `${i.title} ×${i.quantity} (${o.currency} ${i.price})`).join(', ')} — placed ${o.createdAt.slice(0, 10)}` };
            }
            const { products } = await shopifyListProducts(sCred, { search: args.query ? String(args.query) : undefined, limit: 10 });
            if (!products.length) return { ok: true, text: 'No products matched that in the store.' };
            return { ok: true, text: products.map((p) => `${p.title} — price ${p.price}${p.compareAtPrice ? ` (compare at ${p.compareAtPrice})` : ''} — status: ${p.status}${p.inventory != null ? ` — inventory ${p.inventory}` : ''}`).join('\n') };
          } catch (e: any) {
            if (e instanceof ShopifyError) return { ok: false, text: `Store lookup failed: ${e.message} Tell the user the store could not be reached or answered.` };
            throw e;
          }
        }
        let payload: Record<string, string> | null;
        try { payload = getCredentialPayload(db, ownerId, meta.id); } catch { return { ok: false, text: 'The store credentials could not be read (secure storage unavailable). Tell the user store lookup is unavailable right now.' }; }
        if (!payload) return { ok: false, text: 'No WooCommerce store is connected for this agent.' };
        const cred = { storeUrl: payload.storeUrl, consumerKey: payload.consumerKey, consumerSecret: payload.consumerSecret };
        const type = String(args.type ?? 'products');
        try {
          if (type === 'orders') {
            const { orders } = await wooListOrders(cred, { status: args.status ? String(args.status) : undefined, search: args.query ? String(args.query) : undefined, perPage: 10 });
            if (!orders.length) return { ok: true, text: 'The store has no orders matching that.' };
            return { ok: true, text: orders.map((o) => `Order #${o.number} — ${o.status} — ${o.currency} ${o.total} — ${o.customerName} — ${o.items.map((i) => `${i.name} ×${i.quantity}`).join(', ')} (${o.dateCreated.slice(0, 10)})`).join('\n') };
          }
          if (type === 'order') {
            const id = Number(args.orderId ?? args.query);
            if (!Number.isInteger(id) || id <= 0) return { ok: false, text: 'For a single order lookup, provide its numeric order id as orderId.' };
            const o = await wooGetOrder(cred, id);
            return { ok: true, text: `Order #${o.number} — status: ${o.status} — total: ${o.currency} ${o.total} (shipping ${o.shippingTotal}, ${o.paymentMethod}) — customer: ${o.customerName} — items: ${o.items.map((i) => `${i.name} ×${i.quantity} (${o.currency} ${i.total})`).join(', ')} — placed ${o.dateCreated.slice(0, 10)}` };
          }
          const { products } = await wooListProducts(cred, { search: args.query ? String(args.query) : undefined, perPage: 10 });
          if (!products.length) return { ok: true, text: 'No products matched that in the store.' };
          return { ok: true, text: products.map((p) => `${p.name} — price ${p.price}${p.salePrice ? ` (sale ${p.salePrice}, regular ${p.regularPrice})` : ''} — stock: ${p.stockStatus}${p.stockQuantity != null ? ` (${p.stockQuantity})` : ''}${p.sku ? ` — SKU ${p.sku}` : ''}`).join('\n') };
        } catch (e: any) {
          if (e instanceof WooError) return { ok: false, text: `Store lookup failed: ${e.message} Tell the user the store could not be reached or answered.` };
          throw e;
        }
      }
      case 'social_lookup': {
        // Meta (Stage 2 step 6): PUBLIC content of the AGENT
        // OWNER's connected Page/Instagram only — conversations
        // are never exposed to agents, and nothing can be written.
        const ownerId = ctx.storeOwnerId ?? ctx.userId;
        const meta = findCredential(db, ownerId, 'meta');
        if (!meta) return { ok: false, text: 'No Facebook/Instagram account is connected for this agent. Tell the user social lookup is unavailable until they connect Meta in My Account.' };
        let payload: Record<string, string> | null;
        try { payload = getCredentialPayload(db, ownerId, meta.id); } catch { return { ok: false, text: 'The Meta credentials could not be read (secure storage unavailable). Tell the user social lookup is unavailable right now.' }; }
        if (!payload) return { ok: false, text: 'No Facebook/Instagram account is connected for this agent.' };
        const cred = { accessToken: payload.accessToken, pageId: payload.pageId || undefined, igUserId: payload.igUserId || undefined };
        const type = String(args.type ?? 'posts');
        try {
          if (type === 'page') {
            const p = await metaGetPage(cred);
            return { ok: true, text: `Facebook Page "${p.name}" — ${p.followers ?? '?'} followers, ${p.likes ?? '?'} likes.${p.about ? ' About: ' + p.about : ''}` };
          }
          if (type === 'instagram') {
            const ig = await metaGetInstagram(cred);
            return { ok: true, text: `Instagram @${ig.username} — ${ig.followers ?? '?'} followers, ${ig.mediaCount ?? '?'} posts.` };
          }
          if (type === 'media') {
            const media = await metaListIgMedia(cred, 10);
            if (!media.length) return { ok: true, text: 'No Instagram media found.' };
            return { ok: true, text: media.map((m) => `[${m.mediaType}] ${m.caption.slice(0, 120) || '(no caption)'} — ♥ ${m.likes}, 💬 ${m.comments} — ${m.timestamp.slice(0, 10)}`).join('\n') };
          }
          const posts = await metaListPosts(cred, 10);
          if (!posts.length) return { ok: true, text: 'No recent Page posts found.' };
          return { ok: true, text: posts.map((p) => `${p.createdTime.slice(0, 10)} — "${p.message.slice(0, 160)}" — ♥ ${p.likes}, 💬 ${p.comments}, ↗ ${p.shares}`).join('\n') };
        } catch (e: any) {
          if (e instanceof MetaError) return { ok: false, text: `Social lookup failed: ${e.message} Tell the user the connected account could not be read right now.` };
          throw e;
        }
      }
      case 'social_lookup_tiktok': {
        // TikTok (Stage 2 step 8): the agent owner's own account
        // profile + recent videos, read-only (Display API).
        const ownerId = ctx.storeOwnerId ?? ctx.userId;
        const tt = findCredential(db, ownerId, 'tiktok');
        if (!tt) return { ok: false, text: 'No TikTok account is connected for this agent. Tell the user TikTok lookup is unavailable until they connect TikTok in My Account.' };
        let payload: Record<string, string> | null;
        try { payload = getCredentialPayload(db, ownerId, tt.id); } catch { return { ok: false, text: 'The TikTok credentials could not be read (secure storage unavailable). Tell the user TikTok lookup is unavailable right now.' }; }
        if (!payload) return { ok: false, text: 'No TikTok account is connected for this agent.' };
        const cred = { accessToken: payload.accessToken, refreshToken: payload.refreshToken || undefined, openId: payload.openId || undefined };
        try {
          const profile = await tiktokGetProfile(cred);
          const { videos } = await tiktokListVideos(cred, 5);
          const head = `TikTok "${profile.displayName}" — ${profile.followers ?? '?'} followers, ${profile.likes ?? '?'} total likes, ${profile.videoCount ?? '?'} videos.`;
          if (!videos.length) return { ok: true, text: head + ' No videos found.' };
          return { ok: true, text: head + '\nRecent videos:\n' + videos.map((v) => `"${(v.title || v.description).slice(0, 100)}" — ▶ ${v.views}, ♥ ${v.likes}, 💬 ${v.comments}`).join('\n') };
        } catch (e: any) {
          if (e instanceof TikTokError) return { ok: false, text: `TikTok lookup failed: ${e.message} Tell the user the connected account could not be read right now.` };
          throw e;
        }
      }
      case 'web_search': {
        try {
          // Daily News v2 optional args — all opt-in; without them
          // this call is byte-identical to the historical behaviour.
          const domains = sanitizeSearchDomains(args.domains);
          const opts: SearchOpts | undefined = (args.newsFresh === true || domains.length)
            ? {
                ...(args.newsFresh === true ? { topic: 'news' as const, timeRange: 'day' as const } : {}),
                ...(domains.length ? { includeDomains: domains } : {}),
              }
            : undefined;
          const { provider, results } = await webSearch(String(args.query ?? ''), 5, opts);
          if (!results.length) return { ok: true, text: 'The web search returned no results.' };
          let shown = results;
          if (args.dedupe === true && ctx.workflowId) {
            // Sent-story memory applies only inside a workflow run
            // (ctx.workflowId is set by the Flow engine alone).
            shown = applyNewsDedupe(db, ctx.workflowId, ctx.userId, results);
            if (!shown.length) return { ok: true, text: 'All stories found by this search were already sent by this workflow within the last 7 days, so there is nothing new to report.' };
          }
          return { ok: true, text: shown.map((r, i) => `[${i + 1}] ${r.title}${r.publishedDate ? ` (${r.publishedDate})` : ''}\n${r.url}\n${r.snippet}`).join('\n\n') + `\n(provider: ${provider})` };
        } catch (e: any) {
          if (e?.code === 'SEARCH_NOT_CONFIGURED') {
            return { ok: false, text: 'Web search is NOT available on this server (no search provider is configured). Tell the user you cannot check the live web right now.' };
          }
          throw e;
        }
      }
      case 'extract_url': {
        try {
          const { pages, failed } = await tavilyExtract([String(args.url ?? '')]);
          if (!pages.length) return { ok: false, text: `Tavily could not extract content from that URL${failed.length ? ` (${failed.join(', ')})` : ''}.` };
          return { ok: true, text: pages.map((p) => `${p.url}\n${p.content.slice(0, 6000)}`).join('\n\n') };
        } catch (e: any) {
          if (e?.code === 'SEARCH_NOT_CONFIGURED') {
            return { ok: false, text: 'URL extraction is NOT available on this server (Tavily is not configured). Tell the user you cannot fetch page content right now.' };
          }
          throw e;
        }
      }
      case 'code_check': {
        const r = await staticCheck({ path: String(args.path ?? 'snippet.js'), content: String(args.content ?? '') });
        if (r.note && !r.errors.length && !r.ok) return { ok: false, text: r.note };
        return { ok: true, text: r.ok ? `${r.path}: no syntax problems found (${r.language}).` : `${r.path}: problems found — ${r.errors.join('; ')}` };
      }
      default:
        return { ok: false, text: `Unknown tool: ${toolId}` };
    }
  } catch (e: any) {
    return { ok: false, text: `Tool ${toolId} failed: ${String(e?.message ?? 'unknown error').slice(0, 300)}` };
  }
}

export function logToolRun(db: Db, agentId: number, userId: number, tool: string, args: unknown, result: ToolRunResult): void {
  db.prepare('INSERT INTO agent_tool_runs (agent_id, user_id, tool, args_json, ok, result_preview) VALUES (?, ?, ?, ?, ?, ?)')
    .run(agentId, userId, tool, JSON.stringify(args).slice(0, 1000), result.ok ? 1 : 0, result.text.slice(0, 500));
}
