/**
 * URL Analyzer (Universal Workspace, Stage 7): fetch a public web page
 * server-side and summarize it with the AI engine.
 *
 * SSRF discipline: http/https only; the hostname must not be a private,
 * loopback, link-local or reserved IP literal, and DNS results are
 * checked the same way before fetching. Redirects are followed
 * manually (max 3) and every hop is re-validated. Response size is
 * capped; non-HTML content is refused.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const p = ip.split('.').map(Number);
    if (p[0] === 10 || p[0] === 127 || p[0] === 0) return true;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true;
    if (p[0] === 169 && p[1] === 254) return true;
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true; // CGNAT
    if (p[0] >= 224) return true; // multicast/reserved
    return false;
  }
  if (isIP(ip) === 6) {
    const low = ip.toLowerCase();
    return low === '::1' || low.startsWith('fe8') || low.startsWith('fe9') || low.startsWith('fea') || low.startsWith('feb') || low.startsWith('fc') || low.startsWith('fd') || low.startsWith('::ffff:127.') || low.startsWith('::ffff:10.') || low.startsWith('::ffff:192.168.');
  }
  return true; // not an IP at all → treat as unsafe in IP context
}

export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('That does not look like a valid URL.'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Only http:// and https:// URLs can be analyzed.');
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Local addresses cannot be analyzed.');
  }
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Private or local addresses cannot be analyzed.');
    return url;
  }
  const results = await lookup(host, { all: true }).catch(() => []);
  if (!results.length) throw new Error('That host could not be resolved.');
  for (const r of results) if (isPrivateIp(r.address)) throw new Error('That host resolves to a private address and cannot be analyzed.');
  return url;
}

export interface PageExtract {
  title: string;
  description: string;
  headings: string[];
  text: string;
  wordCount: number;
}

function decodeEntities(s: string): string {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ');
}

export function extractPage(html: string): PageExtract {
  const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleM ? decodeEntities(titleM[1].replace(/\s+/g, ' ').trim()) : '';
  const descM = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i)
    || html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i);
  const description = descM ? decodeEntities(descM[1].trim()) : '';
  const headings: string[] = [];
  const hRe = /<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi;
  let hm: RegExpExecArray | null;
  while ((hm = hRe.exec(html)) && headings.length < 12) {
    const h = decodeEntities(hm[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    if (h) headings.push(h.slice(0, 140));
  }
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  const text = decodeEntities(body).replace(/\s+/g, ' ').trim();
  return {
    title: title.slice(0, 300),
    description: description.slice(0, 500),
    headings,
    text: text.slice(0, 6000),
    wordCount: text ? text.split(/\s+/).length : 0,
  };
}

export async function fetchPublicPage(rawUrl: string): Promise<{ finalUrl: string; extract: PageExtract }> {
  let current = rawUrl;
  for (let hop = 0; hop <= 3; hop++) {
    const url = await assertPublicUrl(current);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12_000);
    let resp: Response;
    try {
      resp = await fetch(url, {
        signal: ctrl.signal,
        redirect: 'manual',
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; OnnoAI-URL-Analyzer/1.0)', accept: 'text/html,application/xhtml+xml' },
      });
    } finally { clearTimeout(timer); }
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc || hop === 3) throw new Error('Too many redirects.');
      current = new URL(loc, url).toString();
      continue;
    }
    if (!resp.ok) throw new Error('The site answered HTTP ' + resp.status + '.');
    const ctype = resp.headers.get('content-type') || '';
    if (!/text\/html|application\/xhtml/i.test(ctype)) throw new Error('That URL is not an HTML page (' + (ctype.split(';')[0] || 'unknown type') + ').');
    const buf = await resp.arrayBuffer();
    if (buf.byteLength > 1_500_000) throw new Error('That page is too large to analyze (over ~1.5 MB).');
    const html = new TextDecoder('utf-8').decode(buf);
    return { finalUrl: url.toString(), extract: extractPage(html) };
  }
  throw new Error('Too many redirects.');
}
