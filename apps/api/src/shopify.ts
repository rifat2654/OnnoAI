/**
 * Shopify connector — Agents Stage 2, step 7 (approval-gated).
 *
 * "Approval-gated" is Shopify's own reality: a store owner's
 * custom-app Admin API token (shpat_…) works for THEIR store
 * with no Shopify review; serving other merchants publicly
 * would need Shopify's public-app review + OAuth, which is a
 * separate, owner-approved program — not built here and never
 * claimed.
 *
 * Credentials come ONLY from the Secure Credential Vault
 * (shopDomain + accessToken). Read-first: shop profile,
 * products, orders. The single write — updating an order's
 * tags/note — is owner-initiated and confirmed in the UI,
 * never agent-autonomous. Order shaping minimizes PII exactly
 * like the WooCommerce connector: no customer email, phone or
 * address ever leaves this module.
 */
export interface ShopifyCred { shopDomain: string; accessToken: string }

export class ShopifyError extends Error {
  code: 'AUTH_FAILED' | 'PERMISSION' | 'UNREACHABLE' | 'BAD_RESPONSE' | 'NOT_FOUND';
  constructor(code: ShopifyError['code'], message: string) { super(message); this.code = code; }
}

const API_VERSION = '2024-10';

type FetchFn = (url: string, init?: any) => Promise<any>;
let fetchImpl: FetchFn = (url, init) => fetch(url, init);
/** Test seam (same pattern as setWooFetch): swap the network. */
export function setShopifyFetch(fn: FetchFn): void { fetchImpl = fn; }

/** Normalize whatever the owner pasted ("https://x.myshopify.com/",
 *  "x.myshopify.com") to the bare Admin API host. */
export function shopifyHost(cred: ShopifyCred): string {
  return String(cred.shopDomain || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
}

async function shopifyFetch(cred: ShopifyCred, path: string, params: Record<string, string | number> = {}, init: any = {}): Promise<any> {
  const host = shopifyHost(cred);
  if (!host || /\s/.test(host)) throw new ShopifyError('BAD_RESPONSE', 'The stored shop domain looks invalid. Reconnect with the store\'s myshopify.com domain.');
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const url = `https://${host}/admin/api/${API_VERSION}${path}${qs.toString() ? '?' + qs.toString() : ''}`;
  let res: any;
  try {
    res = await fetchImpl(url, {
      ...init,
      headers: { 'X-Shopify-Access-Token': cred.accessToken, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ShopifyError('UNREACHABLE', 'Could not reach the Shopify store. Check the shop domain and that the store is online.');
  }
  if (res.status === 401) throw new ShopifyError('AUTH_FAILED', 'Shopify rejected the access token. Create a new custom-app token in Shopify Admin → Settings → Apps and reconnect.');
  if (res.status === 403) throw new ShopifyError('PERMISSION', 'Shopify refused this request — the custom app token is missing the needed scope (read_products / read_orders).');
  if (res.status === 404) throw new ShopifyError('NOT_FOUND', 'Shopify did not find that resource (404).');
  if (res.status === 429) throw new ShopifyError('BAD_RESPONSE', 'Shopify is rate-limiting requests right now. Please try again in a moment.');
  if (!res.ok) throw new ShopifyError('BAD_RESPONSE', `Shopify answered with an error (HTTP ${res.status}).`);
  try { return await res.json(); } catch { throw new ShopifyError('BAD_RESPONSE', 'Shopify returned a response that was not valid JSON.'); }
}

export interface ShopifyShop { name: string; domain: string; currency: string; planName: string }
/** Prove the credentials work against the real store. */
export async function shopifyTestConnection(cred: ShopifyCred): Promise<{ ok: true; shop: ShopifyShop }> {
  const data = await shopifyFetch(cred, '/shop.json');
  const s = data?.shop ?? {};
  return { ok: true, shop: { name: String(s.name ?? ''), domain: String(s.domain ?? shopifyHost(cred)), currency: String(s.currency ?? ''), planName: String(s.plan_name ?? '') } };
}

export interface ShopifyProduct {
  id: number; title: string; status: string; price: string; compareAtPrice: string;
  inventory: number | null; image: string | null; handle: string; vendor: string;
}
function shapeProduct(p: any): ShopifyProduct {
  const variants = Array.isArray(p.variants) ? p.variants : [];
  const inv = variants.length && variants.every((v: any) => typeof v.inventory_quantity === 'number')
    ? variants.reduce((n: number, v: any) => n + v.inventory_quantity, 0) : null;
  return {
    id: Number(p.id), title: String(p.title ?? ''), status: String(p.status ?? ''),
    price: String(variants[0]?.price ?? ''), compareAtPrice: String(variants[0]?.compare_at_price ?? ''),
    inventory: inv, image: p.image?.src ? String(p.image.src) : (Array.isArray(p.images) && p.images[0]?.src ? String(p.images[0].src) : null),
    handle: String(p.handle ?? ''), vendor: String(p.vendor ?? ''),
  };
}
export async function shopifyListProducts(cred: ShopifyCred, opts: { search?: string; limit?: number } = {}): Promise<{ products: ShopifyProduct[] }> {
  const params: Record<string, string | number> = { limit: Math.min(50, Math.max(1, opts.limit ?? 20)), status: 'active' };
  if (opts.search) params.title = opts.search;
  const data = await shopifyFetch(cred, '/products.json', params);
  if (!Array.isArray(data?.products)) throw new ShopifyError('BAD_RESPONSE', 'Shopify returned an unexpected product list.');
  return { products: data.products.map(shapeProduct) };
}
export async function shopifyGetProduct(cred: ShopifyCred, id: number): Promise<ShopifyProduct> {
  const data = await shopifyFetch(cred, `/products/${id}.json`);
  return shapeProduct(data?.product ?? {});
}

export interface ShopifyOrderItem { title: string; quantity: number; price: string }
export interface ShopifyOrder {
  id: number; name: string; financialStatus: string; fulfillmentStatus: string;
  total: string; currency: string; createdAt: string; customerName: string;
  items: ShopifyOrderItem[]; itemCount: number; tags: string; note: string;
}
function shapeOrder(o: any): ShopifyOrder {
  const items: ShopifyOrderItem[] = Array.isArray(o.line_items)
    ? o.line_items.map((li: any) => ({ title: String(li.title ?? ''), quantity: Number(li.quantity ?? 0), price: String(li.price ?? '') }))
    : [];
  const c = o.customer ?? {};
  return {
    id: Number(o.id), name: String(o.name ?? ''), financialStatus: String(o.financial_status ?? ''),
    fulfillmentStatus: String(o.fulfillment_status ?? 'unfulfilled'),
    total: String(o.total_price ?? ''), currency: String(o.currency ?? ''), createdAt: String(o.created_at ?? ''),
    customerName: [c.first_name, c.last_name].filter(Boolean).join(' ') || '—',
    items, itemCount: items.reduce((n, li) => n + li.quantity, 0),
    tags: String(o.tags ?? ''), note: String(o.note ?? ''),
  };
}
export async function shopifyListOrders(cred: ShopifyCred, opts: { status?: string; limit?: number } = {}): Promise<{ orders: ShopifyOrder[] }> {
  const params: Record<string, string | number> = { limit: Math.min(50, Math.max(1, opts.limit ?? 20)), status: opts.status || 'any', order: 'created_at desc' };
  const data = await shopifyFetch(cred, '/orders.json', params);
  if (!Array.isArray(data?.orders)) throw new ShopifyError('BAD_RESPONSE', 'Shopify returned an unexpected order list.');
  return { orders: data.orders.map(shapeOrder) };
}
export async function shopifyGetOrder(cred: ShopifyCred, id: number): Promise<ShopifyOrder> {
  const data = await shopifyFetch(cred, `/orders/${id}.json`);
  return shapeOrder(data?.order ?? {});
}

/** Writes in this connector (each invoked exclusively from the
 *  store owner's own confirmed UI action): order tags/note and
 *  discount creation (Product Delivery build #2). */
/* ---------- Discounts (Product Delivery build #2: Promotions) ----------
 * Shopify models a discount as a price rule + a code on it. */
export interface ShopifyPriceRule {
  id: number; title: string; valueType: string; value: string;
  startsAt: string; endsAt: string | null; targetType: string;
}
function shapePriceRule(r: any): ShopifyPriceRule {
  return {
    id: Number(r?.id ?? 0), title: String(r?.title ?? ''), valueType: String(r?.value_type ?? ''),
    value: String(r?.value ?? ''), startsAt: String(r?.starts_at ?? ''),
    endsAt: r?.ends_at ? String(r.ends_at) : null, targetType: String(r?.target_type ?? ''),
  };
}
export async function shopifyListPriceRules(cred: ShopifyCred): Promise<{ priceRules: ShopifyPriceRule[] }> {
  const data = await shopifyFetch(cred, '/price_rules.json', { limit: 50 });
  if (!Array.isArray(data?.price_rules)) throw new ShopifyError('BAD_RESPONSE', 'Shopify returned an unexpected price-rule list.');
  return { priceRules: data.price_rules.map(shapePriceRule) };
}

export interface ShopifyDiscountInput { code: string; valueType: 'percentage' | 'fixed_amount'; value: number; endsAt?: string }
/** Pure validation + payload shaping (routes pre-validate with
 *  this so bad input is a 400 before the store is ever called). */
export function validateShopifyDiscount(input: ShopifyDiscountInput): { code: string; rule: Record<string, unknown> } {
  const code = String(input.code ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,50}$/.test(code)) throw new ShopifyError('BAD_RESPONSE', 'Discount code must be 3–50 characters: letters, numbers, dash or underscore.');
  if (input.valueType !== 'percentage' && input.valueType !== 'fixed_amount') throw new ShopifyError('BAD_RESPONSE', 'Discount type must be percentage or fixed_amount.');
  const value = Number(input.value);
  if (!Number.isFinite(value) || value <= 0) throw new ShopifyError('BAD_RESPONSE', 'Discount value must be a positive number.');
  if (input.valueType === 'percentage' && value > 100) throw new ShopifyError('BAD_RESPONSE', 'A percentage discount cannot exceed 100.');
  const rule: Record<string, unknown> = {
    title: code, target_type: 'line_item', target_selection: 'all', allocation_method: 'across',
    value_type: input.valueType, value: String(-value), customer_selection: 'all',
    starts_at: new Date().toISOString(),
  };
  if (input.endsAt) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.endsAt)) throw new ShopifyError('BAD_RESPONSE', 'End date must be a date (YYYY-MM-DD).');
    rule.ends_at = `${input.endsAt}T23:59:59Z`;
  }
  return { code, rule };
}
export async function shopifyCreateDiscount(cred: ShopifyCred, input: ShopifyDiscountInput): Promise<{ priceRule: ShopifyPriceRule; code: string }> {
  const { code, rule } = validateShopifyDiscount(input);
  const created = await shopifyFetch(cred, '/price_rules.json', {}, { method: 'POST', body: JSON.stringify({ price_rule: rule }) });
  const priceRule = shapePriceRule(created?.price_rule ?? {});
  if (!priceRule.id) throw new ShopifyError('BAD_RESPONSE', 'Shopify did not return the created price rule.');
  await shopifyFetch(cred, `/price_rules/${priceRule.id}/discount_codes.json`, {}, { method: 'POST', body: JSON.stringify({ discount_code: { code } }) });
  return { priceRule, code };
}

export async function shopifyUpdateOrderDetails(cred: ShopifyCred, id: number, patch: { tags?: string; note?: string }): Promise<ShopifyOrder> {
  const order: Record<string, unknown> = { id };
  if (patch.tags !== undefined) order.tags = String(patch.tags).slice(0, 255);
  if (patch.note !== undefined) order.note = String(patch.note).slice(0, 1000);
  if (Object.keys(order).length === 1) throw new ShopifyError('BAD_RESPONSE', 'Nothing to update — provide tags or a note.');
  const data = await shopifyFetch(cred, `/orders/${id}.json`, {}, { method: 'PUT', body: JSON.stringify({ order }) });
  return shapeOrder(data?.order ?? {});
}
