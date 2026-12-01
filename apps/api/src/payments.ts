import { randomBytes } from 'node:crypto';
import type { Db } from './db.js';
import { walletApply } from './billing.js';

/**
 * SSLCOMMERZ integration (ShurjoPay: reserved as a future second
 * gateway behind the same transaction table).
 *
 * SAFETY: live payments are OFF. Initialization is only possible when
 * the owner has supplied SANDBOX credentials in env AND explicitly
 * enabled sandbox mode; live mode additionally requires
 * PAYMENTS_ENABLED=true. Secrets live only in env, never in code,
 * frontend, or logs.
 *
 * Verification model (SSLCOMMERZ's documented approach): an IPN is
 * never trusted on its own — the server calls the Validation API
 * with the val_id and only credits the wallet when the gateway
 * confirms VALID/VALIDATED and the amount + currency + tran_id match
 * OUR stored transaction exactly. Crediting is idempotent per tran_id.
 */
export interface GatewayStatus {
  paymentsEnabled: boolean; gateway: string; mode: 'off' | 'sandbox' | 'live';
  configured: boolean; note: string;
}
export function paymentsStatus(): GatewayStatus {
  const storeId = process.env.SSLCOMMERZ_STORE_ID ?? '';
  const storePass = process.env.SSLCOMMERZ_STORE_PASSWORD ?? '';
  const sandbox = process.env.SSLCOMMERZ_SANDBOX === 'true';
  const liveEnabled = process.env.PAYMENTS_ENABLED === 'true';
  const configured = !!storeId && !!storePass;
  const mode = !configured ? 'off' : sandbox ? 'sandbox' : liveEnabled ? 'live' : 'off';
  return {
    paymentsEnabled: mode === 'live',
    gateway: 'sslcommerz',
    mode,
    configured,
    note: mode === 'live' ? 'Live payments enabled by owner configuration.'
      : mode === 'sandbox' ? 'Sandbox mode: test transactions only, no real money.'
      : 'Payments are OFF. Add sandbox credentials (SSLCOMMERZ_STORE_ID / SSLCOMMERZ_STORE_PASSWORD, SSLCOMMERZ_SANDBOX=true) to test; live mode also needs PAYMENTS_ENABLED=true and owner approval.',
  };
}
const host = (sandbox: boolean) => sandbox ? 'https://sandbox.sslcommerz.com' : 'https://securepay.sslcommerz.com';

export function newTranId(): string { return 'ONNO-' + Date.now().toString(36) + '-' + randomBytes(4).toString('hex'); }

export function buildInitParams(input: { tranId: string; amountPaisa: number; userId: number; baseUrl: string; productName: string }): Record<string, string> {
  const st = paymentsStatus();
  return {
    store_id: process.env.SSLCOMMERZ_STORE_ID ?? '',
    store_passwd: process.env.SSLCOMMERZ_STORE_PASSWORD ?? '',
    total_amount: (input.amountPaisa / 100).toFixed(2),
    currency: 'BDT',
    tran_id: input.tranId,
    success_url: `${input.baseUrl}/api/payments/callback?result=success`,
    fail_url: `${input.baseUrl}/api/payments/callback?result=fail`,
    cancel_url: `${input.baseUrl}/api/payments/callback?result=cancel`,
    ipn_url: `${input.baseUrl}/api/payments/ipn/sslcommerz`,
    product_name: input.productName,
    product_category: 'digital',
    product_profile: 'general',
    cus_name: `Onno AI user ${input.userId}`,
    cus_email: 'noreply@onnoai.app',
    cus_add1: 'Bangladesh',
    cus_phone: '01000000000',
    shipping_method: 'NO',
    emi_option: '0',
    ...(st.mode === 'sandbox' ? {} : {}),
  };
}

export function createTransaction(db: Db, userId: number, amountPaisa: number, purpose = 'topup'): any {
  const tranId = newTranId();
  db.prepare(`INSERT INTO payment_transactions (user_id, gateway, tran_id, amount_paisa, purpose) VALUES (?, 'sslcommerz', ?, ?, ?)`)
    .run(userId, tranId, amountPaisa, purpose);
  return db.prepare('SELECT * FROM payment_transactions WHERE tran_id = ?').get(tranId);
}
export function getTransaction(db: Db, tranId: string): any {
  return db.prepare('SELECT * FROM payment_transactions WHERE tran_id = ?').get(tranId);
}
function setTxStatus(db: Db, tranId: string, status: string, valId?: string, raw?: unknown): void {
  db.prepare(`UPDATE payment_transactions SET status = ?, val_id = COALESCE(?, val_id), raw_json = COALESCE(?, raw_json), updated_at = datetime('now') WHERE tran_id = ?`)
    .run(status, valId ?? null, raw ? JSON.stringify(raw).slice(0, 4000) : null, tranId);
}

export interface ValidationResult { valid: boolean; status?: string; amount?: string; currency?: string; tranId?: string }
export type ValidatorFn = (valId: string) => Promise<ValidationResult>;
export const defaultValidator: ValidatorFn = async (valId: string) => {
  const st = paymentsStatus();
  const url = `${host(st.mode === 'sandbox')}/validator/api/validationserverAPI.php?val_id=${encodeURIComponent(valId)}&store_id=${encodeURIComponent(process.env.SSLCOMMERZ_STORE_ID ?? '')}&store_passwd=${encodeURIComponent(process.env.SSLCOMMERZ_STORE_PASSWORD ?? '')}&format=json`;
  const res = await fetch(url);
  const j: any = await res.json().catch(() => null);
  if (!j) return { valid: false };
  return { valid: j.status === 'VALID' || j.status === 'VALIDATED', status: j.status, amount: j.amount, currency: j.currency_type ?? j.currency, tranId: j.tran_id };
};

/**
 * Handle an IPN/postback body. Returns the outcome; credits the wallet
 * exactly once per transaction (ledger idempotency key = tran_id).
 */
export async function handleIpn(db: Db, body: Record<string, string>, validate: ValidatorFn = defaultValidator): Promise<{ ok: boolean; outcome: string }> {
  const tranId = String(body.tran_id ?? '');
  const valId = String(body.val_id ?? '');
  const tx = getTransaction(db, tranId);
  if (!tx) return { ok: false, outcome: 'unknown_transaction' };
  if (tx.status === 'success') return { ok: true, outcome: 'already_processed' };
  if (!valId) { setTxStatus(db, tranId, 'failed'); return { ok: false, outcome: 'missing_val_id' }; }
  const v = await validate(valId);
  if (!v.valid) { setTxStatus(db, tranId, 'failed', valId, v); return { ok: false, outcome: 'gateway_not_valid' }; }
  const amountOk = v.amount != null && Math.abs(Number(v.amount) * 100 - tx.amount_paisa) < 1;
  const currencyOk = !v.currency || v.currency === 'BDT';
  const tranOk = !v.tranId || v.tranId === tranId;
  if (!amountOk || !currencyOk || !tranOk) { setTxStatus(db, tranId, 'failed', valId, v); return { ok: false, outcome: 'amount_mismatch' }; }
  setTxStatus(db, tranId, 'success', valId, v);
  if (tx.purpose === 'topup') {
    walletApply(db, tx.user_id, 'topup', tx.amount_paisa, { reference: tranId, note: 'SSLCOMMERZ top-up', idempotencyKey: `sslcz:${tranId}` });
  }
  return { ok: true, outcome: 'credited' };
}
export function markCallback(db: Db, tranId: string, result: string): void {
  const tx = getTransaction(db, tranId);
  if (!tx || tx.status === 'success') return;
  if (result === 'fail') setTxStatus(db, tranId, 'failed');
  else if (result === 'cancel') setTxStatus(db, tranId, 'cancelled');
  // 'success' browser callback alone NEVER marks success — only IPN+validation does.
}
export function listTransactions(db: Db, userId: number): any[] {
  return db.prepare('SELECT * FROM payment_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(userId) as any[];
}
