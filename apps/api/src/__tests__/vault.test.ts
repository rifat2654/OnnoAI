/**
 * Secure Credential Vault — Agents Stage 2, step 1 (2026-12-03).
 * Security battery: envelope encryption round-trip, no plaintext at
 * rest or in any API response, tamper evidence (GCM), per-user
 * isolation (404-not-403), closed-when-unconfigured, strict field
 * validation, audit trail without secrets.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.ALLOW_DEV_AUTH = 'true';

const KEY1 = Buffer.alloc(32, 7).toString('base64');
const KEY2 = Buffer.alloc(32, 9).toString('base64');
const WOO = { storeUrl: 'https://shop.example.com', consumerKey: 'ck_test_123456', consumerSecret: 'cs_super_secret_value_9876' };

let app: Express;
let db: any;
let vault: typeof import('../vault.js');

let devSeq = 880000;
async function makeUser(email: string): Promise<{ token: string; id: number }> {
  const dev = { id: ++devSeq, username: 'u' + devSeq, first_name: 'U' + devSeq };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'test-pass-123' });
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'test-pass-123' });
  const row = db.prepare('SELECT user_id FROM accounts WHERE email = ?').get(email) as { user_id: number };
  return { token: login.body.token as string, id: row.user_id };
}

let userA: { token: string; id: number };
let userB: { token: string; id: number };
let credId: number;

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  const { createApp } = await import('../app.js');
  vault = await import('../vault.js');
  db = openDb(':memory:');
  app = createApp(db);
  // These tests exercise the vault itself; the Agents-plan stores
  // gate (Stage 2 step 5) is covered by woo.test.ts — lift the
  // trial stores quota here so vault behaviour is tested directly.
  const { getAgentPlan } = await import('../agentBilling.js');
  const trial = getAgentPlan(db, 'trial')!;
  db.prepare('UPDATE agent_plans SET quotas_json = ? WHERE id = ?')
    .run(JSON.stringify({ ...trial.quotas, stores: 99 }), 'trial');
  process.env.VAULT_MASTER_KEY = KEY1;
  userA = await makeUser('vault-a@example.com');
  userB = await makeUser('vault-b@example.com');
});
afterAll(() => { delete process.env.VAULT_MASTER_KEY; });

describe('vault: store + metadata-only API', () => {
  it('stores a WooCommerce credential and returns metadata only', async () => {
    const r = await request(app).post('/api/vault/credentials').set('Authorization', `Bearer ${userA.token}`)
      .send({ provider: 'woocommerce', label: 'My Shop', fields: WOO });
    expect(r.status).toBe(201);
    expect(r.body.credential.provider).toBe('woocommerce');
    expect(r.body.credential.label).toBe('My Shop');
    expect(r.body.credential.secretHint).toBe('…9876');
    credId = r.body.credential.id;
    const raw = JSON.stringify(r.body);
    expect(raw).not.toContain(WOO.consumerSecret);
    expect(raw).not.toContain(WOO.consumerKey);
  });

  it('no plaintext secret exists in ANY database column', () => {
    const row = db.prepare('SELECT * FROM vault_credentials WHERE id = ?').get(credId) as Record<string, unknown>;
    const all = Object.values(row).join('|');
    expect(all).not.toContain(WOO.consumerSecret);
    expect(all).not.toContain(WOO.consumerKey);
    expect(all).not.toContain(WOO.storeUrl);
  });

  it('list shows metadata for the owner and nothing for another user', async () => {
    const la = await request(app).get('/api/vault/credentials').set('Authorization', `Bearer ${userA.token}`);
    expect(la.status).toBe(200);
    expect(la.body.credentials).toHaveLength(1);
    expect(JSON.stringify(la.body)).not.toContain(WOO.consumerSecret);
    const lb = await request(app).get('/api/vault/credentials').set('Authorization', `Bearer ${userB.token}`);
    expect(lb.body.credentials).toHaveLength(0);
  });

  it('status endpoint reports configured + provider field schemas', async () => {
    const r = await request(app).get('/api/vault/status').set('Authorization', `Bearer ${userA.token}`);
    expect(r.body.configured).toBe(true);
    expect(r.body.providers.map((p: any) => p.id)).toEqual(['woocommerce', 'meta', 'shopify', 'tiktok', 'steadfast', 'whatsapp']);
  });

  it('unauthenticated requests are refused', async () => {
    expect((await request(app).get('/api/vault/credentials')).status).toBe(401);
    expect((await request(app).post('/api/vault/credentials').send({})).status).toBe(401);
  });
});

describe('vault: decryption is server-side only and tamper-evident', () => {
  it('getCredentialPayload round-trips the exact fields for the owner', () => {
    const payload = vault.getCredentialPayload(db, userA.id, credId);
    expect(payload).toEqual(WOO);
    const row = db.prepare('SELECT last_used_at FROM vault_credentials WHERE id = ?').get(credId) as { last_used_at: string | null };
    expect(row.last_used_at).toBeTruthy();
  });

  it('another user gets null (isolation), never the payload', () => {
    expect(vault.getCredentialPayload(db, userB.id, credId)).toBeNull();
    expect(vault.findCredential(db, userB.id, 'woocommerce')).toBeNull();
    expect(vault.findCredential(db, userA.id, 'woocommerce')?.id).toBe(credId);
  });

  it('tampering with the payload ciphertext fails closed', () => {
    const row = db.prepare('SELECT payload_ct FROM vault_credentials WHERE id = ?').get(credId) as { payload_ct: string };
    const flipped = (row.payload_ct[0] === 'A' ? 'B' : 'A') + row.payload_ct.slice(1);
    db.prepare('UPDATE vault_credentials SET payload_ct = ? WHERE id = ?').run(flipped, credId);
    expect(() => vault.getCredentialPayload(db, userA.id, credId)).toThrowError(/could not be decrypted/);
    db.prepare('UPDATE vault_credentials SET payload_ct = ? WHERE id = ?').run(row.payload_ct, credId);
    expect(vault.getCredentialPayload(db, userA.id, credId)).toEqual(WOO);
  });

  it('tampering with the wrapped DEK fails closed', () => {
    const row = db.prepare('SELECT dek_wrapped FROM vault_credentials WHERE id = ?').get(credId) as { dek_wrapped: string };
    const flipped = (row.dek_wrapped[0] === 'A' ? 'B' : 'A') + row.dek_wrapped.slice(1);
    db.prepare('UPDATE vault_credentials SET dek_wrapped = ? WHERE id = ?').run(flipped, credId);
    expect(() => vault.getCredentialPayload(db, userA.id, credId)).toThrowError(/could not be decrypted/);
    db.prepare('UPDATE vault_credentials SET dek_wrapped = ? WHERE id = ?').run(row.dek_wrapped, credId);
  });

  it('a different master key cannot decrypt (key separation)', () => {
    process.env.VAULT_MASTER_KEY = KEY2;
    try {
      expect(() => vault.getCredentialPayload(db, userA.id, credId)).toThrowError(/could not be decrypted/);
    } finally {
      process.env.VAULT_MASTER_KEY = KEY1;
    }
    expect(vault.getCredentialPayload(db, userA.id, credId)).toEqual(WOO);
  });

  it('audit rows exist for store + use and contain no secrets', () => {
    const rows = db.prepare("SELECT * FROM audit_log WHERE action LIKE 'vault.%'").all() as Array<Record<string, unknown>>;
    expect(rows.some((r) => r.action === 'vault.store')).toBe(true);
    expect(rows.some((r) => r.action === 'vault.use')).toBe(true);
    const all = JSON.stringify(rows);
    expect(all).not.toContain(WOO.consumerSecret);
    expect(all).not.toContain(WOO.consumerKey);
  });
});

describe('vault: validation + update + delete', () => {
  it('rejects unknown providers, missing/extra fields, non-https store URLs', async () => {
    const post = (body: unknown) => request(app).post('/api/vault/credentials').set('Authorization', `Bearer ${userA.token}`).send(body as object);
    expect((await post({ provider: 'stripe', label: '', fields: {} })).status).toBe(400);
    expect((await post({ provider: 'woocommerce', label: '', fields: { storeUrl: 'https://x.com', consumerKey: 'k' } })).status).toBe(400);
    expect((await post({ provider: 'woocommerce', label: '', fields: { ...WOO, password: 'x' } })).status).toBe(400);
    expect((await post({ provider: 'woocommerce', label: '', fields: { ...WOO, storeUrl: 'http://shop.example.com' } })).status).toBe(400);
    expect((await post({ provider: 'meta', label: '', fields: { accessToken: 'x'.repeat(3000) } })).status).toBe(400);
  });

  it('PUT replaces fields (old secret unrecoverable) and can rename only', async () => {
    const WOO2 = { ...WOO, consumerSecret: 'cs_rotated_secret_5555' };
    const r = await request(app).put(`/api/vault/credentials/${credId}`).set('Authorization', `Bearer ${userA.token}`)
      .send({ fields: WOO2 });
    expect(r.status).toBe(200);
    expect(r.body.credential.secretHint).toBe('…5555');
    expect(vault.getCredentialPayload(db, userA.id, credId)).toEqual(WOO2);
    const row = db.prepare('SELECT * FROM vault_credentials WHERE id = ?').get(credId) as Record<string, unknown>;
    expect(Object.values(row).join('|')).not.toContain('cs_super_secret_value_9876');

    const r2 = await request(app).put(`/api/vault/credentials/${credId}`).set('Authorization', `Bearer ${userA.token}`)
      .send({ label: 'Renamed Shop' });
    expect(r2.body.credential.label).toBe('Renamed Shop');
    expect(vault.getCredentialPayload(db, userA.id, credId)).toEqual(WOO2);
  });

  it("another user's PUT/DELETE hit 404, never the row", async () => {
    expect((await request(app).put(`/api/vault/credentials/${credId}`).set('Authorization', `Bearer ${userB.token}`).send({ label: 'hijack' })).status).toBe(404);
    expect((await request(app).delete(`/api/vault/credentials/${credId}`).set('Authorization', `Bearer ${userB.token}`)).status).toBe(404);
    expect(vault.getCredentialPayload(db, userA.id, credId)).not.toBeNull();
  });

  it('DELETE removes the credential for the owner', async () => {
    const r = await request(app).delete(`/api/vault/credentials/${credId}`).set('Authorization', `Bearer ${userA.token}`);
    expect(r.status).toBe(200);
    expect(vault.getCredentialPayload(db, userA.id, credId)).toBeNull();
    const la = await request(app).get('/api/vault/credentials').set('Authorization', `Bearer ${userA.token}`);
    expect(la.body.credentials).toHaveLength(0);
  });
});

describe('vault: closed when unconfigured', () => {
  it('writes are refused with 503 and nothing is stored', async () => {
    delete process.env.VAULT_MASTER_KEY;
    try {
      expect(vault.vaultConfigured()).toBe(false);
      const r = await request(app).post('/api/vault/credentials').set('Authorization', `Bearer ${userA.token}`)
        .send({ provider: 'shopify', label: 'S', fields: { shopDomain: 'x.myshopify.com', accessToken: 'shpat_test' } });
      expect(r.status).toBe(503);
      expect(r.body.code).toBe('VAULT_NOT_CONFIGURED');
      const count = db.prepare('SELECT COUNT(*) AS c FROM vault_credentials').get() as { c: number };
      expect(count.c).toBe(0);
      const st = await request(app).get('/api/vault/status').set('Authorization', `Bearer ${userA.token}`);
      expect(st.body.configured).toBe(false);
    } finally {
      process.env.VAULT_MASTER_KEY = KEY1;
    }
  });

  it('a malformed master key also closes the vault', () => {
    process.env.VAULT_MASTER_KEY = 'too-short';
    try { expect(vault.vaultConfigured()).toBe(false); }
    finally { process.env.VAULT_MASTER_KEY = KEY1; }
  });
});
