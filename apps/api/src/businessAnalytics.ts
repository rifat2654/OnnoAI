/**
 * Business analytics (Product Delivery build #1) — sales,
 * revenue and profit for the owner's REAL business, aggregated
 * live from their connected stores (WooCommerce + Shopify).
 * Nothing is invented: a store that is not connected or cannot
 * be read contributes an honest error entry, never fake zeros
 * presented as data. Expenses are the owner's own log entries;
 * profit = revenue − expenses, computed PER CURRENCY (amounts
 * in different currencies are never added together).
 *
 * Revenue counts orders the store reports as real sales:
 * cancelled / refunded / failed / voided orders are excluded.
 * Aggregation is bounded (WooCommerce: up to 4 pages × 50;
 * Shopify: one 50-order page — the client exposes no cursor);
 * when the cap is hit the result is marked truncated so the
 * owner knows the figures cover the most recent orders.
 */
import type { Db } from './db.js';
import { listCredentials, getCredentialPayload } from './vault.js';
import { wooListOrders, type WooCred } from './woocommerce.js';
import { shopifyListOrders, type ShopifyCred } from './shopify.js';

const num = (v: string | number | null | undefined): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface StoreAnalytics {
  credentialId: number; provider: 'woocommerce' | 'shopify'; label: string;
  currency: string; revenue: number; orders: number; aov: number;
  topProducts: { name: string; quantity: number; revenue: number }[];
  daily: { date: string; revenue: number; orders: number }[];
  truncated: boolean; error?: string;
}

const WOO_EXCLUDED = new Set(['cancelled', 'refunded', 'failed', 'trash', 'auto-draft']);
const SHOPIFY_EXCLUDED = new Set(['refunded', 'voided', 'partially_refunded']);

async function aggregateWoo(cred: WooCred, label: string, credentialId: number, cutoffIso: string): Promise<StoreAnalytics> {
  let revenue = 0; let orders = 0; let currency = '';
  const products = new Map<string, { quantity: number; revenue: number }>();
  const daily = new Map<string, { revenue: number; orders: number }>();
  let truncated = false;
  for (let page = 1; page <= 4; page++) {
    const { orders: rows, total } = await wooListOrders(cred, { page, perPage: 50 });
    for (const o of rows) {
      if (o.dateCreated && o.dateCreated < cutoffIso) continue;
      if (WOO_EXCLUDED.has(o.status)) continue;
      currency = currency || o.currency || '';
      const t = num(o.total);
      revenue += t; orders++;
      const day = (o.dateCreated || '').slice(0, 10);
      if (day) { const d = daily.get(day) ?? { revenue: 0, orders: 0 }; d.revenue += t; d.orders++; daily.set(day, d); }
      for (const it of o.items) {
        const p = products.get(it.name) ?? { quantity: 0, revenue: 0 };
        p.quantity += it.quantity; p.revenue += num(it.total);
        products.set(it.name, p);
      }
    }
    if (rows.length < 50) break;
    if (page === 4 && total !== null && total > 200) truncated = true;
    if (rows.length && rows[rows.length - 1].dateCreated < cutoffIso) break;
  }
  return {
    credentialId, provider: 'woocommerce', label, currency,
    revenue: round2(revenue), orders, aov: orders ? round2(revenue / orders) : 0,
    topProducts: [...products.entries()].map(([name, v]) => ({ name, quantity: v.quantity, revenue: round2(v.revenue) })).sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    daily: [...daily.entries()].map(([date, v]) => ({ date, revenue: round2(v.revenue), orders: v.orders })).sort((a, b) => a.date.localeCompare(b.date)),
    truncated,
  };
}

async function aggregateShopify(cred: ShopifyCred, label: string, credentialId: number, cutoffIso: string): Promise<StoreAnalytics> {
  const { orders: rows } = await shopifyListOrders(cred, { limit: 50 });
  let revenue = 0; let orders = 0; let currency = '';
  const products = new Map<string, { quantity: number; revenue: number }>();
  const daily = new Map<string, { revenue: number; orders: number }>();
  for (const o of rows) {
    if (o.createdAt && o.createdAt < cutoffIso) continue;
    if (SHOPIFY_EXCLUDED.has(o.financialStatus)) continue;
    currency = currency || o.currency || '';
    const t = num(o.total);
    revenue += t; orders++;
    const day = (o.createdAt || '').slice(0, 10);
    if (day) { const d = daily.get(day) ?? { revenue: 0, orders: 0 }; d.revenue += t; d.orders++; daily.set(day, d); }
    for (const it of o.items) {
      const p = products.get(it.title) ?? { quantity: 0, revenue: 0 };
      p.quantity += it.quantity; p.revenue += num(it.price) * it.quantity;
      products.set(it.title, p);
    }
  }
  return {
    credentialId, provider: 'shopify', label, currency,
    revenue: round2(revenue), orders, aov: orders ? round2(revenue / orders) : 0,
    topProducts: [...products.entries()].map(([name, v]) => ({ name, quantity: v.quantity, revenue: round2(v.revenue) })).sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    daily: [...daily.entries()].map(([date, v]) => ({ date, revenue: round2(v.revenue), orders: v.orders })).sort((a, b) => a.date.localeCompare(b.date)),
    truncated: rows.length >= 50,
  };
}

export interface Expense { id: number; title: string; category: string; amount: number; currency: string; spentAt: string }
export function listExpenses(db: Db, userId: number, sinceDate?: string): Expense[] {
  const rows = (sinceDate
    ? db.prepare('SELECT * FROM business_expenses WHERE user_id = ? AND spent_at >= ? ORDER BY spent_at DESC, id DESC').all(userId, sinceDate)
    : db.prepare('SELECT * FROM business_expenses WHERE user_id = ? ORDER BY spent_at DESC, id DESC LIMIT 100').all(userId)) as any[];
  return rows.map((r) => ({ id: r.id, title: r.title, category: r.category, amount: r.amount, currency: r.currency, spentAt: r.spent_at }));
}
export function addExpense(db: Db, userId: number, input: { title: string; category?: string; amount: number; currency?: string; spentAt?: string }): Expense {
  const r = db.prepare('INSERT INTO business_expenses (user_id, title, category, amount, currency, spent_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, input.title.slice(0, 120), (input.category || 'general').slice(0, 40), input.amount, (input.currency || 'BDT').toUpperCase().slice(0, 5), input.spentAt || new Date().toISOString().slice(0, 10));
  return listExpenses(db, userId).find((e) => e.id === Number(r.lastInsertRowid))!;
}
export function deleteExpense(db: Db, userId: number, id: number): boolean {
  return db.prepare('DELETE FROM business_expenses WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
}

export async function getBusinessAnalytics(db: Db, userId: number, days: number): Promise<{
  days: number; stores: StoreAnalytics[];
  totalsByCurrency: { currency: string; revenue: number; expenses: number; profit: number }[];
  expenses: Expense[];
}> {
  const cutoff = new Date(Date.now() - days * 24 * 3600 * 1000);
  const cutoffIso = cutoff.toISOString();
  const cutoffDate = cutoffIso.slice(0, 10);
  const creds = listCredentials(db, userId).filter((c) => c.provider === 'woocommerce' || c.provider === 'shopify');
  const stores: StoreAnalytics[] = [];
  for (const c of creds) {
    const label = c.label || c.providerName;
    try {
      const payload = getCredentialPayload(db, userId, c.id);
      if (!payload) { stores.push({ credentialId: c.id, provider: c.provider as 'woocommerce', label, currency: '', revenue: 0, orders: 0, aov: 0, topProducts: [], daily: [], truncated: false, error: 'Credentials could not be read.' }); continue; }
      if (c.provider === 'woocommerce') {
        stores.push(await aggregateWoo({ storeUrl: payload.storeUrl, consumerKey: payload.consumerKey, consumerSecret: payload.consumerSecret }, label, c.id, cutoffIso));
      } else {
        stores.push(await aggregateShopify({ shopDomain: payload.shopDomain, accessToken: payload.accessToken }, label, c.id, cutoffIso));
      }
    } catch (e) {
      stores.push({ credentialId: c.id, provider: c.provider as 'woocommerce', label, currency: '', revenue: 0, orders: 0, aov: 0, topProducts: [], daily: [], truncated: false, error: e instanceof Error ? e.message : 'Could not read this store.' });
    }
  }
  const expenses = listExpenses(db, userId, cutoffDate);
  const byCurrency = new Map<string, { revenue: number; expenses: number }>();
  for (const s of stores) {
    if (s.error || !s.currency) continue;
    const t = byCurrency.get(s.currency) ?? { revenue: 0, expenses: 0 };
    t.revenue += s.revenue;
    byCurrency.set(s.currency, t);
  }
  for (const e of expenses) {
    const t = byCurrency.get(e.currency) ?? { revenue: 0, expenses: 0 };
    t.expenses += e.amount;
    byCurrency.set(e.currency, t);
  }
  return {
    days, stores, expenses,
    totalsByCurrency: [...byCurrency.entries()].map(([currency, v]) => ({ currency, revenue: round2(v.revenue), expenses: round2(v.expenses), profit: round2(v.revenue - v.expenses) })),
  };
}
