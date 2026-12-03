/**
 * WooCommerce connector (Agents Stage 2, step 5) — read-first,
 * then owner-approved writes.
 *
 * Credentials come ONLY from the Secure Credential Vault
 * (src/vault.ts): the caller resolves the decrypted payload
 * server-side and hands it here; nothing is read from env, and no
 * credential ever reaches a client or a log. Talks to the store's
 * real REST API (wp-json/wc/v3) over HTTPS with the consumer
 * key/secret as Basic auth.
 *
 * Order shaping deliberately minimizes PII: customers' emails,
 * phone numbers and addresses are never returned — an order is
 * its number, status, totals and line items. Writes are limited
 * to order-status changes and are only ever invoked from the
 * owner's own confirmed UI action (see app.ts) — never by an
 * agent autonomously.
 */
export interface WooCred { storeUrl: string; consumerKey: string; consumerSecret: string }

export class WooError extends Error {
  code: 'AUTH_FAILED' | 'UNREACHABLE' | 'BAD_RESPONSE' | 'NOT_FOUND';
  constructor(code: WooError['code'], message: string) { super(message); this.code = code; }
}

type FetchFn = (url: string, init?: any) => Promise<any>;
let fetchImpl: FetchFn = (url, init) => fetch(url, init);
/** Test seam (same pattern as setChatProvider): swap the network. */
export function setWooFetch(fn: FetchFn): void { fetchImpl = fn; }

function baseOf(cred: WooCred): string {
  return String(cred.storeUrl || '').trim().replace(/\/+$/, '');
}

async function wooFetch(cred: WooCred, path: string, params: Record<string, string | number> = {}, init: any = {}): Promise<{ data: any; total: number | null }> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const url = `${baseOf(cred)}/wp-json/wc/v3${path}${qs.toString() ? '?' + qs.toString() : ''}`;
  const auth = 'Basic ' + Buffer.from(`${cred.consumerKey}:${cred.consumerSecret}`).toString('base64');
  let res: any;
  try {
    res = await fetchImpl(url, {
      ...init,
      headers: { Authorization: auth, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new WooError('UNREACHABLE', 'Could not reach the store. Check the store URL and that the site is online.');
  }
  if (res.status === 401 || res.status === 403) throw new WooError('AUTH_FAILED', 'The store rejected the Consumer Key / Secret. Create a new key in WooCommerce → Settings → Advanced → REST API and reconnect.');
  if (res.status === 404) throw new WooError('NOT_FOUND', 'The store did not find that resource (404).');
  if (!res.ok) throw new WooError('BAD_RESPONSE', `The store answered with an error (HTTP ${res.status}).`);
  let data: any;
  try { data = await res.json(); } catch { throw new WooError('BAD_RESPONSE', 'The store returned a response that was not valid JSON.'); }
  const totalRaw = typeof res.headers?.get === 'function' ? res.headers.get('x-wp-total') : null;
  return { data, total: totalRaw != null ? Number(totalRaw) : null };
}

/** Prove the credentials work against the real store. */
export async function wooTestConnection(cred: WooCred): Promise<{ ok: true; siteUrl: string; wooVersion: string | null; wordpressVersion: string | null }> {
  const { data } = await wooFetch(cred, '/system_status');
  const env = (data && typeof data === 'object' && data.environment) || {};
  return {
    ok: true,
    siteUrl: String(env.site_url || env.home_url || baseOf(cred)),
    wooVersion: env.version ? String(env.version) : null,
    wordpressVersion: env.wp_version ? String(env.wp_version) : null,
  };
}

export interface WooProduct {
  id: number; name: string; price: string; regularPrice: string; salePrice: string;
  currency: string | null; stockStatus: string; stockQuantity: number | null;
  permalink: string; image: string | null; sku: string;
}
function shapeProduct(p: any): WooProduct {
  return {
    id: Number(p.id), name: String(p.name ?? ''), price: String(p.price ?? ''),
    regularPrice: String(p.regular_price ?? ''), salePrice: String(p.sale_price ?? ''),
    currency: null, stockStatus: String(p.stock_status ?? ''), stockQuantity: p.stock_quantity == null ? null : Number(p.stock_quantity),
    permalink: String(p.permalink ?? ''), image: Array.isArray(p.images) && p.images[0]?.src ? String(p.images[0].src) : null,
    sku: String(p.sku ?? ''),
  };
}
export async function wooListProducts(cred: WooCred, opts: { search?: string; page?: number; perPage?: number } = {}): Promise<{ products: WooProduct[]; total: number | null }> {
  const params: Record<string, string | number> = { page: opts.page ?? 1, per_page: Math.min(50, Math.max(1, opts.perPage ?? 20)), orderby: 'date', order: 'desc' };
  if (opts.search) params.search = opts.search;
  const { data, total } = await wooFetch(cred, '/products', params);
  if (!Array.isArray(data)) throw new WooError('BAD_RESPONSE', 'The store returned an unexpected product list.');
  return { products: data.map(shapeProduct), total };
}
export async function wooGetProduct(cred: WooCred, id: number): Promise<WooProduct> {
  const { data } = await wooFetch(cred, `/products/${id}`);
  return shapeProduct(data);
}

export interface WooOrderItem { name: string; quantity: number; total: string }
export interface WooOrder {
  id: number; number: string; status: string; total: string; currency: string;
  dateCreated: string; customerName: string; items: WooOrderItem[]; itemCount: number;
  paymentMethod: string; shippingTotal: string;
}
function shapeOrder(o: any): WooOrder {
  const items: WooOrderItem[] = Array.isArray(o.line_items)
    ? o.line_items.map((li: any) => ({ name: String(li.name ?? ''), quantity: Number(li.quantity ?? 0), total: String(li.total ?? '') }))
    : [];
  const b = o.billing ?? {};
  return {
    id: Number(o.id), number: String(o.number ?? o.id ?? ''), status: String(o.status ?? ''),
    total: String(o.total ?? ''), currency: String(o.currency ?? ''), dateCreated: String(o.date_created ?? ''),
    customerName: [b.first_name, b.last_name].filter(Boolean).join(' ') || '—',
    items, itemCount: items.reduce((n, li) => n + li.quantity, 0),
    paymentMethod: String(o.payment_method_title ?? ''), shippingTotal: String(o.shipping_total ?? ''),
  };
}
export async function wooListOrders(cred: WooCred, opts: { status?: string; search?: string; page?: number; perPage?: number } = {}): Promise<{ orders: WooOrder[]; total: number | null }> {
  const params: Record<string, string | number> = { page: opts.page ?? 1, per_page: Math.min(50, Math.max(1, opts.perPage ?? 20)), orderby: 'date', order: 'desc' };
  if (opts.status) params.status = opts.status;
  if (opts.search) params.search = opts.search;
  const { data, total } = await wooFetch(cred, '/orders', params);
  if (!Array.isArray(data)) throw new WooError('BAD_RESPONSE', 'The store returned an unexpected order list.');
  return { orders: data.map(shapeOrder), total };
}
export async function wooGetOrder(cred: WooCred, id: number): Promise<WooOrder> {
  const { data } = await wooFetch(cred, `/orders/${id}`);
  return shapeOrder(data);
}

/** Writes in this connector (each invoked exclusively from the
 *  store owner's own confirmed UI action): order-status changes
 *  and coupon creation (Product Delivery build #2). */
export const WOO_ORDER_STATUSES = ['pending', 'processing', 'on-hold', 'completed', 'cancelled', 'refunded', 'failed'] as const;
export async function wooUpdateOrderStatus(cred: WooCred, id: number, status: string): Promise<WooOrder> {
  if (!(WOO_ORDER_STATUSES as readonly string[]).includes(status)) {
    throw new WooError('BAD_RESPONSE', `Unknown order status: ${status}`);
  }
  const { data } = await wooFetch(cred, `/orders/${id}`, {}, { method: 'PUT', body: JSON.stringify({ status }) });
  return shapeOrder(data);
}

/* ---------- Coupons (Product Delivery build #2: Promotions) ---------- */
export interface WooCoupon {
  id: number; code: string; amount: string; discountType: string; description: string;
  dateExpires: string | null; usageCount: number; usageLimit: number | null;
  minimumAmount: string; maximumAmount: string;
}
function shapeCoupon(c: any): WooCoupon {
  return {
    id: Number(c?.id ?? 0), code: String(c?.code ?? ''), amount: String(c?.amount ?? ''),
    discountType: String(c?.discount_type ?? ''), description: String(c?.description ?? ''),
    dateExpires: c?.date_expires ? String(c.date_expires) : null,
    usageCount: Number(c?.usage_count ?? 0),
    usageLimit: c?.usage_limit === null || c?.usage_limit === undefined ? null : Number(c.usage_limit),
    minimumAmount: String(c?.minimum_amount ?? ''), maximumAmount: String(c?.maximum_amount ?? ''),
  };
}
export async function wooListCoupons(cred: WooCred): Promise<{ coupons: WooCoupon[]; total: number | null }> {
  const { data, total } = await wooFetch(cred, '/coupons', { per_page: 50, page: 1, orderby: 'date', order: 'desc' });
  if (!Array.isArray(data)) throw new WooError('BAD_RESPONSE', 'The store returned an unexpected coupon list.');
  return { coupons: data.map(shapeCoupon), total };
}

export const WOO_DISCOUNT_TYPES = ['percent', 'fixed_cart', 'fixed_product'] as const;
export interface WooCouponInput {
  code: string; discountType: string; amount: number;
  description?: string; dateExpires?: string; usageLimit?: number;
  minimumAmount?: number; maximumAmount?: number;
}
export function validateWooCoupon(input: WooCouponInput): { code: string; discount_type: string; amount: string; description?: string; date_expires?: string; usage_limit?: number; minimum_amount?: string; maximum_amount?: string } {
  const code = String(input.code ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,50}$/.test(code)) throw new WooError('BAD_RESPONSE', 'Coupon code must be 3–50 characters: letters, numbers, dash or underscore.');
  if (!(WOO_DISCOUNT_TYPES as readonly string[]).includes(input.discountType)) throw new WooError('BAD_RESPONSE', 'Discount type must be percent, fixed_cart or fixed_product.');
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new WooError('BAD_RESPONSE', 'Discount amount must be a positive number.');
  if (input.discountType === 'percent' && amount > 100) throw new WooError('BAD_RESPONSE', 'A percent discount cannot exceed 100.');
  const body: Record<string, unknown> = { code, discount_type: input.discountType, amount: String(amount) };
  if (input.description) body.description = String(input.description).slice(0, 200);
  if (input.dateExpires) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dateExpires)) throw new WooError('BAD_RESPONSE', 'Expiry must be a date (YYYY-MM-DD).');
    body.date_expires = `${input.dateExpires}T23:59:59`;
  }
  if (input.usageLimit !== undefined) {
    if (!Number.isInteger(input.usageLimit) || input.usageLimit < 1) throw new WooError('BAD_RESPONSE', 'Usage limit must be a positive whole number.');
    body.usage_limit = input.usageLimit;
  }
  if (input.minimumAmount !== undefined) {
    if (!Number.isFinite(input.minimumAmount) || input.minimumAmount < 0) throw new WooError('BAD_RESPONSE', 'Minimum amount cannot be negative.');
    body.minimum_amount = String(input.minimumAmount);
  }
  if (input.maximumAmount !== undefined) {
    if (!Number.isFinite(input.maximumAmount) || input.maximumAmount < 0) throw new WooError('BAD_RESPONSE', 'Maximum amount cannot be negative.');
    body.maximum_amount = String(input.maximumAmount);
  }
  return body as any;
}
/** Owner-confirmed write #2: create a coupon in the owner's store. */
export async function wooCreateCoupon(cred: WooCred, input: WooCouponInput): Promise<WooCoupon> {
  const body = validateWooCoupon(input);
  const { data } = await wooFetch(cred, '/coupons', {}, { method: 'POST', body: JSON.stringify(body) });
  return shapeCoupon(data);
}
