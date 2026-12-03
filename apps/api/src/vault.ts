/* Secure Credential Vault — Agents Stage 2, step 1 (2026-12-03).
 *
 * Stores per-user connector credentials (WooCommerce keys, Meta /
 * Shopify / TikTok tokens) encrypted at rest with ENVELOPE
 * encryption:
 *   - a fresh random 256-bit DEK per record encrypts the JSON payload
 *     with AES-256-GCM (random 96-bit nonce, auth tag verified on
 *     decrypt — any tampering fails closed);
 *   - the DEK is itself wrapped with AES-256-GCM under the master
 *     key, which lives ONLY in the VAULT_MASTER_KEY environment
 *     variable (base64 or hex, 32 bytes) — never in the database,
 *     code, logs or any API response;
 *   - both layers bind AAD to `${userId}:${provider}` so a ciphertext
 *     cannot be transplanted to another user or provider.
 *
 * Hard rules (Stage 1 audit §6):
 *   - No API ever returns a stored secret after save. Outward-facing
 *     functions return metadata only (provider, label, last-4 hint).
 *   - Decrypted payloads are available ONLY to server-side connector
 *     code via getCredentialPayload() — there is no HTTP route for it.
 *   - Without a valid master key the vault is CLOSED: writes are
 *     refused (VAULT_NOT_CONFIGURED) and nothing is ever stored in
 *     plaintext as a fallback.
 *   - Every store / update / delete / use writes an audit_log row
 *     whose detail contains provider + label only — never secrets.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { Db } from './db.js';
import { writeAudit } from './db.js';

export class VaultNotConfiguredError extends Error {
  code = 'VAULT_NOT_CONFIGURED';
  constructor() { super('The credential vault is not configured on this server yet.'); }
}
export class VaultValidationError extends Error {
  code = 'VAULT_VALIDATION';
  constructor(message: string) { super(message); }
}
export class VaultDecryptError extends Error {
  code = 'VAULT_DECRYPT_FAILED';
  constructor() { super('Stored credential could not be decrypted (data may be corrupted or tampered with).'); }
}

/* ---------------- provider registry ---------------- */

export interface VaultFieldDef {
  key: string;
  required: boolean;
  /** The provider's primary secret — its last 4 chars become the hint. */
  primary?: boolean;
  /** Must be an https:// URL (WooCommerce store address). */
  url?: boolean;
}
export interface VaultProviderDef {
  id: string;
  name: string;
  fields: VaultFieldDef[];
}

export const VAULT_PROVIDERS: VaultProviderDef[] = [
  {
    id: 'woocommerce', name: 'WooCommerce',
    fields: [
      { key: 'storeUrl', required: true, url: true },
      { key: 'consumerKey', required: true },
      { key: 'consumerSecret', required: true, primary: true },
    ],
  },
  {
    id: 'meta', name: 'Meta (Facebook / Instagram)',
    fields: [
      { key: 'accessToken', required: true, primary: true },
      { key: 'pageId', required: false },
      { key: 'igUserId', required: false },
    ],
  },
  {
    id: 'shopify', name: 'Shopify',
    fields: [
      { key: 'shopDomain', required: true },
      { key: 'accessToken', required: true, primary: true },
    ],
  },
  {
    id: 'tiktok', name: 'TikTok',
    fields: [
      { key: 'accessToken', required: true, primary: true },
      { key: 'refreshToken', required: false },
      { key: 'openId', required: false },
    ],
  },
  {
    id: 'steadfast', name: 'Steadfast Courier',
    fields: [
      { key: 'apiKey', required: true },
      { key: 'secretKey', required: true, primary: true },
    ],
  },
  {
    id: 'whatsapp', name: 'WhatsApp Business',
    fields: [
      { key: 'accessToken', required: true, primary: true },
      { key: 'phoneNumberId', required: true },
      { key: 'wabaId', required: false },
      { key: 'displayPhone', required: false },
    ],
  },
];
export const vaultProvider = (id: string): VaultProviderDef | undefined =>
  VAULT_PROVIDERS.find((p) => p.id === id);

/* ---------------- master key ---------------- */

/** Parse VAULT_MASTER_KEY (base64 or hex, exactly 32 bytes). */
export function masterKey(): Buffer | null {
  const raw = (process.env.VAULT_MASTER_KEY || '').trim();
  if (!raw) return null;
  try {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
    const b = Buffer.from(raw, 'base64');
    if (b.length === 32) return b;
  } catch { /* fall through */ }
  return null;
}
export const vaultConfigured = (): boolean => masterKey() !== null;

/* ---------------- crypto core ---------------- */

const b64 = (b: Buffer) => b.toString('base64');
const unb64 = (s: string) => Buffer.from(s, 'base64');

function gcmEncrypt(key: Buffer, plaintext: Buffer, aad: string): { ct: string; nonce: string; tag: string } {
  const nonce = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, nonce);
  c.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([c.update(plaintext), c.final()]);
  return { ct: b64(ct), nonce: b64(nonce), tag: b64(c.getAuthTag()) };
}
function gcmDecrypt(key: Buffer, parts: { ct: string; nonce: string; tag: string }, aad: string): Buffer {
  try {
    const d = createDecipheriv('aes-256-gcm', key, unb64(parts.nonce));
    d.setAAD(Buffer.from(aad, 'utf8'));
    d.setAuthTag(unb64(parts.tag));
    return Buffer.concat([d.update(unb64(parts.ct)), d.final()]);
  } catch {
    throw new VaultDecryptError();
  }
}

interface SealedPayload {
  payload_ct: string; payload_nonce: string; payload_tag: string;
  dek_wrapped: string; dek_nonce: string; dek_tag: string;
}
function seal(master: Buffer, userId: number, provider: string, payload: Record<string, string>): SealedPayload {
  const aad = `${userId}:${provider}`;
  const dek = randomBytes(32);
  const data = gcmEncrypt(dek, Buffer.from(JSON.stringify(payload), 'utf8'), aad);
  const wrapped = gcmEncrypt(master, dek, aad);
  return {
    payload_ct: data.ct, payload_nonce: data.nonce, payload_tag: data.tag,
    dek_wrapped: wrapped.ct, dek_nonce: wrapped.nonce, dek_tag: wrapped.tag,
  };
}
function unseal(master: Buffer, userId: number, provider: string, row: SealedPayload): Record<string, string> {
  const aad = `${userId}:${provider}`;
  const dek = gcmDecrypt(master, { ct: row.dek_wrapped, nonce: row.dek_nonce, tag: row.dek_tag }, aad);
  const plain = gcmDecrypt(dek, { ct: row.payload_ct, nonce: row.payload_nonce, tag: row.payload_tag }, aad);
  return JSON.parse(plain.toString('utf8')) as Record<string, string>;
}

/* ---------------- validation ---------------- */

const MAX_FIELD_LEN = 2048;
export function validateFields(providerId: string, fields: unknown): Record<string, string> {
  const def = vaultProvider(providerId);
  if (!def) throw new VaultValidationError('Unknown provider.');
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
    throw new VaultValidationError('Credential fields are required.');
  }
  const input = fields as Record<string, unknown>;
  const allowed = new Set(def.fields.map((f) => f.key));
  for (const k of Object.keys(input)) {
    if (!allowed.has(k)) throw new VaultValidationError(`Field not allowed for ${def.name}: ${k}`);
  }
  const out: Record<string, string> = {};
  for (const f of def.fields) {
    const v = input[f.key];
    if (v === undefined || v === null || v === '') {
      if (f.required) throw new VaultValidationError(`Missing required field: ${f.key}`);
      continue;
    }
    if (typeof v !== 'string') throw new VaultValidationError(`Field must be text: ${f.key}`);
    const value = v.trim();
    if (value.length > MAX_FIELD_LEN) throw new VaultValidationError(`Field too long: ${f.key}`);
    if (f.url) {
      let u: URL;
      try { u = new URL(value); } catch { throw new VaultValidationError('storeUrl must be a valid https:// address.'); }
      if (u.protocol !== 'https:') throw new VaultValidationError('storeUrl must start with https://');
    }
    out[f.key] = value;
  }
  return out;
}
const hintFor = (def: VaultProviderDef, fields: Record<string, string>): string => {
  const primary = def.fields.find((f) => f.primary);
  const v = primary ? fields[primary.key] || '' : '';
  return v ? `…${v.slice(-4)}` : '';
};

/* ---------------- CRUD (metadata outward, payload internal) ---------------- */

export interface VaultCredentialMeta {
  id: number; provider: string; providerName: string; label: string;
  secretHint: string; createdAt: string; updatedAt: string; lastUsedAt: string | null;
}
interface VaultRow extends SealedPayload {
  id: number; user_id: number; provider: string; label: string; secret_hint: string;
  created_at: string; updated_at: string; last_used_at: string | null;
}
const toMeta = (r: VaultRow): VaultCredentialMeta => ({
  id: r.id, provider: r.provider, providerName: vaultProvider(r.provider)?.name ?? r.provider,
  label: r.label, secretHint: r.secret_hint,
  createdAt: r.created_at, updatedAt: r.updated_at, lastUsedAt: r.last_used_at,
});
const getRow = (db: Db, userId: number, id: number): VaultRow | undefined =>
  db.prepare('SELECT * FROM vault_credentials WHERE id = ? AND user_id = ?').get(id, userId) as unknown as VaultRow | undefined;

export function storeCredential(db: Db, userId: number, providerId: string, label: string, fields: unknown): VaultCredentialMeta {
  const master = masterKey();
  if (!master) throw new VaultNotConfiguredError();
  const def = vaultProvider(providerId);
  if (!def) throw new VaultValidationError('Unknown provider.');
  const cleanLabel = typeof label === 'string' ? label.trim().slice(0, 80) : '';
  const clean = validateFields(providerId, fields);
  const sealed = seal(master, userId, providerId, clean);
  const info = db.prepare(`INSERT INTO vault_credentials
    (user_id, provider, label, secret_hint, payload_ct, payload_nonce, payload_tag, dek_wrapped, dek_nonce, dek_tag)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(userId, providerId, cleanLabel, hintFor(def, clean),
      sealed.payload_ct, sealed.payload_nonce, sealed.payload_tag,
      sealed.dek_wrapped, sealed.dek_nonce, sealed.dek_tag);
  const id = Number(info.lastInsertRowid);
  writeAudit(db, 'user', 'vault.store', { actorUserId: userId, target: `vault:${id}`, detail: { provider: providerId, label: cleanLabel } });
  return toMeta(getRow(db, userId, id)!);
}

export function listCredentials(db: Db, userId: number): VaultCredentialMeta[] {
  const rows = db.prepare('SELECT * FROM vault_credentials WHERE user_id = ? ORDER BY id').all(userId) as unknown as VaultRow[];
  return rows.map(toMeta);
}

export function updateCredential(db: Db, userId: number, id: number, patch: { label?: string; fields?: unknown }): VaultCredentialMeta | null {
  const row = getRow(db, userId, id);
  if (!row) return null;
  const master = masterKey();
  if (!master) throw new VaultNotConfiguredError();
  const def = vaultProvider(row.provider)!;
  const label = typeof patch.label === 'string' ? patch.label.trim().slice(0, 80) : row.label;
  if (patch.fields === undefined) {
    db.prepare("UPDATE vault_credentials SET label = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(label, id, userId);
  } else {
    const clean = validateFields(row.provider, patch.fields);
    const sealed = seal(master, userId, row.provider, clean);
    db.prepare(`UPDATE vault_credentials SET label = ?, secret_hint = ?,
      payload_ct = ?, payload_nonce = ?, payload_tag = ?, dek_wrapped = ?, dek_nonce = ?, dek_tag = ?,
      updated_at = datetime('now') WHERE id = ? AND user_id = ?`)
      .run(label, hintFor(def, clean), sealed.payload_ct, sealed.payload_nonce, sealed.payload_tag,
        sealed.dek_wrapped, sealed.dek_nonce, sealed.dek_tag, id, userId);
  }
  writeAudit(db, 'user', 'vault.update', { actorUserId: userId, target: `vault:${id}`, detail: { provider: row.provider, fieldsReplaced: patch.fields !== undefined } });
  return toMeta(getRow(db, userId, id)!);
}

export function deleteCredential(db: Db, userId: number, id: number): boolean {
  const row = getRow(db, userId, id);
  if (!row) return false;
  db.prepare('DELETE FROM vault_credentials WHERE id = ? AND user_id = ?').run(id, userId);
  writeAudit(db, 'user', 'vault.delete', { actorUserId: userId, target: `vault:${id}`, detail: { provider: row.provider, label: row.label } });
  return true;
}

/** SERVER-SIDE ONLY — decrypted fields for connector code. Never wire
 *  this to an HTTP response. Marks the credential used + audits. */
export function getCredentialPayload(db: Db, userId: number, id: number): Record<string, string> | null {
  const row = getRow(db, userId, id);
  if (!row) return null;
  const master = masterKey();
  if (!master) throw new VaultNotConfiguredError();
  const payload = unseal(master, userId, row.provider, row);
  db.prepare("UPDATE vault_credentials SET last_used_at = datetime('now') WHERE id = ?").run(id);
  writeAudit(db, 'system', 'vault.use', { actorUserId: userId, target: `vault:${id}`, detail: { provider: row.provider } });
  return payload;
}

/** Find one credential of a provider for a user (connectors use the
 *  most recently stored one when several exist). Metadata only. */
export function findCredential(db: Db, userId: number, providerId: string): VaultCredentialMeta | null {
  const row = db.prepare('SELECT * FROM vault_credentials WHERE user_id = ? AND provider = ? ORDER BY id DESC LIMIT 1')
    .get(userId, providerId) as unknown as VaultRow | undefined;
  return row ? toMeta(row) : null;
}
