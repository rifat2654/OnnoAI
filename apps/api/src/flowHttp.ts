/**
 * Step B — the Flow HTTP step's transport: an SSRF-guarded HTTPS
 * client (see ~/workspace/onno-flow-audit/STEPB_PROGRESS.md, B2).
 *
 * Safety model, in order, before any byte leaves the server:
 *   1. The URL must be https:// and carry no embedded credentials.
 *   2. The host is resolved (dns.lookup, ALL addresses) and EVERY
 *      address is checked against the blocked ranges below — one bad
 *      address blocks the whole request. IP-literal hosts are checked
 *      directly.
 *   3. The connection is PINNED to a validated address via a custom
 *      lookup, so DNS cannot be re-answered differently between the
 *      check and the connect (no TOCTOU / rebinding window). TLS
 *      still verifies against the real hostname.
 *   4. Redirects are never followed — a 3xx is returned as the
 *      result, so a redirect can never hop to a private target.
 *   5. 10s total timeout; the response body is read up to 64 KB from
 *      the wire and stored capped at 20,000 chars (truncation is
 *      reported, never silent).
 */
import { lookup as dnsLookup } from 'node:dns';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';

export const FLOW_HTTP_TIMEOUT_MS = 10_000;
export const FLOW_HTTP_BODY_CAP = 20_000;
const WIRE_CAP_BYTES = 64 * 1024;

export class FlowHttpBlockedError extends Error {
  code = 'FLOW_HTTP_BLOCKED';
  constructor(message: string) { super(message); this.name = 'FlowHttpBlockedError'; }
}
export class FlowHttpError extends Error {
  code = 'FLOW_HTTP_FAILED';
  constructor(message: string) { super(message); this.name = 'FlowHttpError'; }
}

/* ---------------- blocked-address policy ---------------- */

function ipv4Blocked(a: number, b: number): boolean {
  if (a === 0) return true;                        // 0.0.0.0/8 "this host on this network"
  if (a === 10) return true;                       // 10.0.0.0/8 private
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT shared space
  if (a === 127) return true;                      // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true;         // 169.254.0.0/16 link-local
  if (a === 172 && b >= 16 && b <= 31) return true;  // 172.16.0.0/12 private
  if (a === 192 && b === 0) return true;           // 192.0.0.0/16 — holds 192.0.0.0/24 (protocol assignments) + 192.0.2.0/24 (TEST-NET-1); the rest is special-purpose/unallocated, so the whole block fails closed
  if (a === 192 && b === 88) return true;          // 192.88.99.0/24 6to4 relay (deprecated)
  if (a === 192 && b === 168) return true;         // 192.168.0.0/16 private
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51) return true;          // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0) return true;           // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true;                       // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved (incl. broadcast)
  return false;
}

/** Expand an IPv6 address to its 8 numeric groups, or null if it is
 *  not parseable. A trailing dotted-quad (mapped/compatible forms)
 *  is converted to its two groups. */
function ipv6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase();
  const lastColon = s.lastIndexOf(':');
  if (lastColon >= 0 && s.slice(lastColon + 1).includes('.')) {
    const v4 = s.slice(lastColon + 1).split('.').map(Number);
    if (v4.length !== 4 || v4.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    s = s.slice(0, lastColon + 1) + ((v4[0] << 8) | v4[1]).toString(16) + ':' + ((v4[2] << 8) | v4[3]).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 ? (halves[1] ? halves[1].split(':') : []) : null;
  const parse = (parts: string[]): number[] | null => {
    const out: number[] = [];
    for (const p of parts) {
      if (!/^[0-9a-f]{1,4}$/.test(p)) return null;
      out.push(parseInt(p, 16));
    }
    return out;
  };
  const h = parse(head); if (!h) return null;
  if (tail === null) return h.length === 8 ? h : null;
  const t = parse(tail); if (!t) return null;
  if (h.length + t.length > 7) return null;
  return [...h, ...Array(8 - h.length - t.length).fill(0), ...t];
}

export function isBlockedIp(ip: string): boolean {
  const fam = isIP(ip);
  if (fam === 4) {
    const [a, b] = ip.split('.').map(Number);
    return ipv4Blocked(a, b);
  }
  if (fam === 6) {
    const g = ipv6Groups(ip);
    if (!g) return true; // unparseable → fail closed
    // ::ffff:a.b.c.d — IPv4-mapped: judge the embedded IPv4 address.
    if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
      return ipv4Blocked(g[6] >> 8, g[6] & 0xff);
    }
    if (g.every((n) => n === 0)) return true;                    // :: unspecified
    if (g[7] === 1 && g.slice(0, 7).every((n) => n === 0)) return true; // ::1 loopback
    if ((g[0] & 0xffc0) === 0xfe80) return true;                 // fe80::/10 link-local
    if ((g[0] & 0xfe00) === 0xfc00) return true;                 // fc00::/7 unique-local
    if ((g[0] & 0xff00) === 0xff00) return true;                 // ff00::/8 multicast
    if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // 100::/64 discard-only
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true;         // 2001:db8::/32 documentation
    if (g[0] === 0x2001 && g[1] === 0x0000) return true;         // 2001::/32 Teredo (embeds an IPv4)
    if (g[0] === 0x0064 && g[1] === 0xff9b) return true;         // 64:ff9b::/96 + 64:ff9b:1::/48 NAT64 (embeds an IPv4)
    return false;
  }
  return true; // not an IP at all → fail closed
}

/* ---------------- URL validation + DNS check ---------------- */

export interface ResolvedAddress { address: string; family: number }
export type FlowLookupFn = (hostname: string) => Promise<ResolvedAddress[]>;

export const defaultFlowLookup: FlowLookupFn = (hostname) =>
  new Promise((resolve, reject) => {
    dnsLookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err) reject(err);
      else resolve((addresses as unknown as ResolvedAddress[]).map((a) => ({ address: a.address, family: a.family })));
    });
  });

/** Validate the (already interpolated) step URL and resolve its host,
 *  failing closed on anything non-public. Returns the URL, the bare
 *  host (IPv6 brackets stripped — `new URL()` keeps them, which
 *  would otherwise smuggle a literal past the IP check into a DNS
 *  lookup), and the validated addresses the transport may pin to. */
export async function assertFlowUrlAllowed(rawUrl: string, lookupFn: FlowLookupFn = defaultFlowLookup): Promise<{ url: URL; host: string; addresses: ResolvedAddress[] }> {
  let url: URL;
  try { url = new URL(rawUrl); } catch { throw new FlowHttpError(`The HTTP step URL is not a valid URL: ${rawUrl.slice(0, 120)}`); }
  if (url.protocol !== 'https:') {
    throw new FlowHttpBlockedError(`HTTP step blocked: only https:// URLs are allowed (got ${url.protocol}//).`);
  }
  if (url.username || url.password) {
    throw new FlowHttpBlockedError('HTTP step blocked: URLs with embedded credentials (user:password@) are not allowed.');
  }
  const host = url.hostname.startsWith('[') && url.hostname.endsWith(']') ? url.hostname.slice(1, -1) : url.hostname;
  if (!host) throw new FlowHttpError('The HTTP step URL has no host.');
  if (isIP(host)) {
    if (isBlockedIp(host)) {
      throw new FlowHttpBlockedError(`HTTP step blocked: ${host} is a private, loopback or reserved address — workflow HTTP steps may only call public https APIs.`);
    }
    return { url, host, addresses: [{ address: host, family: isIP(host) }] };
  }
  let addresses: ResolvedAddress[];
  try {
    addresses = await lookupFn(host);
  } catch (e: any) {
    throw new FlowHttpError(`The HTTP step could not resolve ${host}: ${String(e?.code ?? e?.message ?? 'DNS error').slice(0, 120)}`);
  }
  if (!addresses.length) throw new FlowHttpError(`The HTTP step could not resolve ${host}: no addresses returned.`);
  for (const a of addresses) {
    if (isBlockedIp(a.address)) {
      throw new FlowHttpBlockedError(`HTTP step blocked: ${host} resolves to ${a.address}, a private, loopback or reserved address — workflow HTTP steps may only call public https APIs.`);
    }
  }
  return { url, host, addresses };
}

/* ---------------- the pinned HTTPS transport ---------------- */

export interface FlowHttpRequestInput {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
}
export interface FlowHttpResult {
  status: number;
  statusText: string;
  body: string;
  truncated: boolean;
}

/** Read a response body with the wire cap + context cap applied.
 *  Breaking out of the loop destroys the source stream, so an
 *  oversized download is cut off at the wire cap instead of being
 *  buffered whole. Truncation is reported, never silent. */
export async function readFlowHttpBody(stream: AsyncIterable<Buffer>): Promise<{ body: string; truncated: boolean }> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  let wireTruncated = false;
  for await (const chunk of stream) {
    bytes += chunk.length;
    if (bytes <= WIRE_CAP_BYTES) chunks.push(chunk);
    else { wireTruncated = true; break; }
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return { body: text.slice(0, FLOW_HTTP_BODY_CAP), truncated: wireTruncated || text.length > FLOW_HTTP_BODY_CAP };
}
export type FlowHttpImpl = (input: FlowHttpRequestInput, opts?: { timeoutMs?: number; lookupFn?: FlowLookupFn }) => Promise<FlowHttpResult>;

/** The production implementation: validate + resolve, then a pinned
 *  https.request. Never follows redirects. */
export const flowHttpRequest: FlowHttpImpl = async (input, opts = {}) => {
  const timeoutMs = opts.timeoutMs ?? FLOW_HTTP_TIMEOUT_MS;
  const { url, host, addresses } = await assertFlowUrlAllowed(input.url, opts.lookupFn ?? defaultFlowLookup);
  const pinned = addresses[0];
  const headers: Record<string, string> = { ...(input.headers ?? {}) };
  let bodyBuf: Buffer | undefined;
  if (input.body !== undefined && input.body !== '') {
    bodyBuf = Buffer.from(input.body, 'utf8');
    if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
      const t = input.body.trimStart();
      headers['content-type'] = (t.startsWith('{') || t.startsWith('[')) ? 'application/json' : 'text/plain; charset=utf-8';
    }
    headers['content-length'] = String(bodyBuf.length);
  }
  return new Promise<FlowHttpResult>((resolve, reject) => {
    const req = httpsRequest({
      method: input.method,
      hostname: host,
      port: url.port ? Number(url.port) : 443,
      path: `${url.pathname}${url.search}`,
      headers,
      timeout: timeoutMs,
      // Pin the connection to the pre-validated address: this custom
      // lookup answers ONLY that address, whatever name was asked
      // for, so the socket cannot land anywhere the guard did not
      // approve. TLS SNI + certificate checks still use the hostname.
      lookup: ((_hostname: string, options: any, cb: any) => {
        if (options?.all) cb(null, [{ address: pinned.address, family: pinned.family }]);
        else cb(null, pinned.address, pinned.family);
      }) as any,
    }, (res) => {
      readFlowHttpBody(res).then(
        ({ body, truncated }) => resolve({ status: res.statusCode ?? 0, statusText: res.statusMessage ?? '', body, truncated }),
        (e: any) => reject(new FlowHttpError(`The HTTP request to ${url.host} failed while reading the response: ${String(e?.message ?? 'stream error').slice(0, 200)}`)),
      );
    });
    req.on('timeout', () => {
      req.destroy(new FlowHttpError(`The HTTP request to ${url.host} timed out after ${timeoutMs} ms.`));
    });
    req.on('error', (e) => {
      if (e instanceof FlowHttpError || e instanceof FlowHttpBlockedError) reject(e);
      else reject(new FlowHttpError(`The HTTP request to ${url.host} failed: ${e.message}`));
    });
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
};
