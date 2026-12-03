/**
 * CRM view (Product Delivery build #3) — the owner's customers,
 * unified from what Onno actually holds: store orders (via the
 * WooCommerce/Shopify connectors) and Unified Inbox contacts.
 *
 * Identity honesty: the connectors deliberately expose NO
 * customer email/phone/address (PII minimization), so store
 * customers are grouped by the name the store reports — two
 * different people sharing a name merge here, and the UI says
 * the list is name-based. Inbox contacts stay a separate
 * section (their identity is the social account, not a name
 * match). Owner-only surface: agents never see this data —
 * the agent PII boundary from Stage 2 is unchanged.
 */
import type { Db } from './db.js';
import { listCredentials, getCredentialPayload } from './vault.js';
import { wooListOrders, type WooCred } from './woocommerce.js';
import { shopifyListOrders, type ShopifyCred } from './shopify.js';
import { listConversationsWithPreview } from './social.js';

const num = (v: string | number | null | undefined): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const EXCLUDED = new Set(['cancelled', 'refunded', 'failed', 'trash', 'auto-draft', 'voided', 'partially_refunded']);

export interface CrmCustomer {
  name: string; orders: number;
  totals: { currency: string; amount: number }[];
  lastOrderAt: string; stores: string[];
}
export interface CrmStoreError { credentialId: number; label: string; error: string }
export interface CrmContact {
  conversationId: number; name: string; channel: string; mode: string;
  followUp: boolean; unreadCount: number; lastMessage: string;
  /** The channel identity: for WhatsApp this is the customer's
   *  real phone number (wa_id) from the webhook — never guessed. */
  peerId: string;
}

export async function getCrmView(db: Db, userId: number): Promise<{
  customers: CrmCustomer[]; contacts: CrmContact[]; storeErrors: CrmStoreError[];
}> {
  const byName = new Map<string, { orders: number; totals: Map<string, number>; lastOrderAt: string; stores: Set<string> }>();
  const storeErrors: CrmStoreError[] = [];
  const addOrder = (name: string, total: string, currency: string, date: string, storeLabel: string, status: string) => {
    const key = name.trim();
    if (!key || EXCLUDED.has(status)) return;
    const c = byName.get(key) ?? { orders: 0, totals: new Map<string, number>(), lastOrderAt: '', stores: new Set<string>() };
    c.orders++;
    if (currency) c.totals.set(currency, (c.totals.get(currency) ?? 0) + num(total));
    if (date > c.lastOrderAt) c.lastOrderAt = date;
    c.stores.add(storeLabel);
    byName.set(key, c);
  };
  const creds = listCredentials(db, userId).filter((c) => c.provider === 'woocommerce' || c.provider === 'shopify');
  for (const c of creds) {
    const label = c.label || c.providerName;
    try {
      const payload = getCredentialPayload(db, userId, c.id);
      if (!payload) { storeErrors.push({ credentialId: c.id, label, error: 'Credentials could not be read.' }); continue; }
      if (c.provider === 'woocommerce') {
        const cred: WooCred = { storeUrl: payload.storeUrl, consumerKey: payload.consumerKey, consumerSecret: payload.consumerSecret };
        for (let page = 1; page <= 2; page++) {
          const { orders } = await wooListOrders(cred, { page, perPage: 50 });
          for (const o of orders) addOrder(o.customerName, o.total, o.currency, o.dateCreated, label, o.status);
          if (orders.length < 50) break;
        }
      } else {
        const cred: ShopifyCred = { shopDomain: payload.shopDomain, accessToken: payload.accessToken };
        const { orders } = await shopifyListOrders(cred, { limit: 50 });
        for (const o of orders) addOrder(o.customerName, o.total, o.currency, o.createdAt, label, o.financialStatus);
      }
    } catch (e) {
      storeErrors.push({ credentialId: c.id, label, error: e instanceof Error ? e.message : 'Could not read this store.' });
    }
  }
  const customers: CrmCustomer[] = [...byName.entries()].map(([name, v]) => ({
    name, orders: v.orders,
    totals: [...v.totals.entries()].map(([currency, amount]) => ({ currency, amount: round2(amount) })),
    lastOrderAt: v.lastOrderAt, stores: [...v.stores],
  })).sort((a, b) => {
    const ta = a.totals.reduce((s, t) => s + t.amount, 0);
    const tb = b.totals.reduce((s, t) => s + t.amount, 0);
    return tb - ta || b.orders - a.orders;
  });
  const contacts: CrmContact[] = listConversationsWithPreview(db, userId, 100).map((c) => ({
    conversationId: c.id, name: c.peerName || c.peerId || '—', channel: c.channel, mode: c.mode, peerId: c.peerId,
    followUp: c.followUp, unreadCount: c.unreadCount, lastMessage: c.lastMessage,
  }));
  return { customers, contacts, storeErrors };
}
