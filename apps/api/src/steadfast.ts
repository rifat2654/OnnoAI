/**
 * Steadfast Courier connector (Product Delivery build #4) —
 * Bangladesh courier/delivery for the owner's business, via
 * Steadfast's official merchant API (portal.packzy.com/api/v1,
 * Api-Key + Secret-Key headers; keys live ONLY in the Vault).
 *
 * Reads: account balance, consignment status (by consignment
 * id / invoice / tracking code). ONE write: create a
 * consignment (books a real parcel pickup + COD) — invoked
 * exclusively from the owner's confirmed UI action and
 * audit-logged by the route. Live verification needs the
 * owner's real merchant account; until then this connector is
 * stub-tested like every other connector and never claimed
 * live.
 */
export interface SteadfastCred { apiKey: string; secretKey: string }

export class SteadfastError extends Error {
  code: 'AUTH_FAILED' | 'UNREACHABLE' | 'BAD_RESPONSE' | 'NOT_FOUND';
  constructor(code: SteadfastError['code'], message: string) { super(message); this.code = code; }
}

type FetchFn = (url: string, init?: any) => Promise<any>;
let fetchImpl: FetchFn = (url, init) => fetch(url, init);
export function setSteadfastFetch(fn: FetchFn): void { fetchImpl = fn; }

const BASE = 'https://portal.packzy.com/api/v1';

async function sfFetch(cred: SteadfastCred, path: string, init: any = {}): Promise<any> {
  let res: any;
  try {
    res = await fetchImpl(`${BASE}${path}`, {
      ...init,
      headers: { 'Api-Key': cred.apiKey, 'Secret-Key': cred.secretKey, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new SteadfastError('UNREACHABLE', 'Could not reach Steadfast. Check your connection and try again.');
  }
  let data: any = null;
  try { data = await res.json(); } catch { /* handled below */ }
  if (res.status === 401 || res.status === 403) throw new SteadfastError('AUTH_FAILED', 'Steadfast rejected the API keys. Check the Api-Key and Secret-Key from your Steadfast merchant panel.');
  if (res.status === 404) throw new SteadfastError('NOT_FOUND', 'Steadfast did not find that consignment.');
  if (!res.ok) throw new SteadfastError('BAD_RESPONSE', `Steadfast answered with an error (HTTP ${res.status})${data?.message ? ': ' + String(data.message).slice(0, 120) : ''}.`);
  if (data && typeof data === 'object' && 'status' in data && Number(data.status) >= 400) {
    throw new SteadfastError('BAD_RESPONSE', `Steadfast error: ${String(data.message ?? 'unknown error').slice(0, 160)}`);
  }
  return data;
}

export async function steadfastGetBalance(cred: SteadfastCred): Promise<{ balance: number; currency: string }> {
  const data = await sfFetch(cred, '/get_balance');
  const balance = Number(data?.current_balance ?? data?.balance ?? NaN);
  if (!Number.isFinite(balance)) throw new SteadfastError('BAD_RESPONSE', 'Steadfast returned an unexpected balance response.');
  return { balance, currency: 'BDT' };
}
/** Connection test = a real balance read. */
export const steadfastTestConnection = steadfastGetBalance;

export interface SteadfastConsignment {
  consignmentId: number | null; invoice: string; trackingCode: string;
  recipientName: string; recipientPhone: string; recipientAddress: string;
  codAmount: number; status: string; createdAt: string;
}
function shapeConsignment(c: any): SteadfastConsignment {
  return {
    consignmentId: c?.consignment_id === null || c?.consignment_id === undefined ? null : Number(c.consignment_id),
    invoice: String(c?.invoice ?? ''), trackingCode: String(c?.tracking_code ?? ''),
    recipientName: String(c?.recipient_name ?? ''), recipientPhone: String(c?.recipient_phone ?? ''),
    recipientAddress: String(c?.recipient_address ?? ''),
    codAmount: Number(c?.cod_amount ?? 0), status: String(c?.status ?? ''),
    createdAt: String(c?.created_at ?? ''),
  };
}

export interface SteadfastOrderInput {
  invoice: string; recipientName: string; recipientPhone: string; recipientAddress: string;
  codAmount: number; note?: string; itemDescription?: string;
}
export function validateSteadfastOrder(input: SteadfastOrderInput): Record<string, unknown> {
  const invoice = String(input.invoice ?? '').trim();
  if (!invoice || invoice.length > 50) throw new SteadfastError('BAD_RESPONSE', 'An invoice number (up to 50 characters) is required.');
  const name = String(input.recipientName ?? '').trim();
  if (!name) throw new SteadfastError('BAD_RESPONSE', 'The recipient name is required.');
  const phone = String(input.recipientPhone ?? '').trim();
  if (!/^\+?[0-9][0-9\s-]{9,14}$/.test(phone)) throw new SteadfastError('BAD_RESPONSE', 'A valid recipient phone number is required.');
  const address = String(input.recipientAddress ?? '').trim();
  if (address.length < 8) throw new SteadfastError('BAD_RESPONSE', 'A full recipient address is required.');
  const cod = Number(input.codAmount);
  if (!Number.isFinite(cod) || cod < 0) throw new SteadfastError('BAD_RESPONSE', 'COD amount must be zero or more.');
  const body: Record<string, unknown> = {
    invoice, recipient_name: name, recipient_phone: phone, recipient_address: address, cod_amount: cod,
  };
  if (input.note) body.note = String(input.note).slice(0, 200);
  if (input.itemDescription) body.item_description = String(input.itemDescription).slice(0, 200);
  return body;
}
/** Owner-confirmed write: book a real parcel consignment. */
export async function steadfastCreateOrder(cred: SteadfastCred, input: SteadfastOrderInput): Promise<SteadfastConsignment> {
  const body = validateSteadfastOrder(input);
  const data = await sfFetch(cred, '/create_order', { method: 'POST', body: JSON.stringify(body) });
  const c = data?.consignment;
  if (!c) throw new SteadfastError('BAD_RESPONSE', 'Steadfast did not return a consignment for the created order.');
  return shapeConsignment(c);
}

export async function steadfastStatusByInvoice(cred: SteadfastCred, invoice: string): Promise<SteadfastConsignment> {
  const data = await sfFetch(cred, `/status_by_invoice/${encodeURIComponent(invoice)}`);
  return shapeConsignment(data?.delivery_status ?? data);
}
export async function steadfastStatusByCid(cred: SteadfastCred, cid: number): Promise<SteadfastConsignment> {
  const data = await sfFetch(cred, `/status_by_cid/${cid}`);
  return shapeConsignment(data?.delivery_status ?? data);
}
export async function steadfastStatusByTracking(cred: SteadfastCred, trackingCode: string): Promise<SteadfastConsignment> {
  const data = await sfFetch(cred, `/status_by_trackingcode/${encodeURIComponent(trackingCode)}`);
  return shapeConsignment(data?.delivery_status ?? data);
}
