import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';

process.env.ADMIN_SECRET = 'test-admin-secret';
process.env.GEMINI_API_KEY = 'super-secret-test-key-123';
process.env.GEMINI_RETRY_BASE_MS = '1';

let app: any;
const SECRET = { 'x-admin-secret': 'test-admin-secret' };
const realFetch = globalThis.fetch;

function stub(handler: (url: string, n: number) => { status: number; body: any }) {
  let gen = 0;
  globalThis.fetch = (async (url: any) => {
    const u = String(url);
    if (!u.includes('/v1beta/models?')) gen++;
    const { status, body } = handler(u, gen);
    return {
      ok: status >= 200 && status < 300, status, statusText: 'stub',
      headers: { get: () => null }, json: async () => body,
    } as any;
  }) as any;
}
afterEach(() => { globalThis.fetch = realFetch; });

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  const db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
});

describe('Owner AI diagnostics (ai-test)', () => {
  it('is owner-only', async () => {
    expect((await request(app).get('/api/owner/ai-test')).status).toBe(403);
  });

  it('failure: returns every attempt, the classification, and NEVER the API key', async () => {
    stub((u) => (u.includes('/v1beta/models?')
      ? { status: 404, body: {} }
      : { status: 503, body: { error: { message: 'This model is currently experiencing high demand.' } } }));
    const r = await request(app).get('/api/owner/ai-test').set(SECRET);
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(false);
    expect(r.body.classification).toBe('temporary_capacity');
    expect(r.body.attempts).toHaveLength(9); // 3 models × 3 attempts
    expect(r.body.attempts[0].model).toBe('gemini-3.5-flash-lite'); // verified primary (2026-11-30 reliability switch)
    expect(r.body.attempts.every((a: any) => a.status === 503)).toBe(true);
    expect(r.body.attempts.every((a: any) => typeof a.latencyMs === 'number')).toBe(true);
    expect(JSON.stringify(r.body)).not.toContain('super-secret-test-key-123');
  });

  it('success after a retry: attempts show the 503 then the 200, key never leaks', async () => {
    stub((u, n) => {
      if (u.includes('/v1beta/models?')) return { status: 404, body: {} };
      if (n === 1) return { status: 503, body: { error: { message: 'high demand' } } };
      return { status: 200, body: { candidates: [{ content: { parts: [{ text: 'OK' }] } }] } };
    });
    const r = await request(app).get('/api/owner/ai-test').set(SECRET);
    expect(r.body.ok).toBe(true);
    expect(r.body.reply).toBe('OK');
    expect(r.body.attempts.map((a: any) => a.status)).toEqual([503, 200]);
    expect(JSON.stringify(r.body)).not.toContain('super-secret-test-key-123');
  });

  it('key problem: classified as key_problem with a single attempt (no pointless retries)', async () => {
    stub(() => ({ status: 400, body: { error: { message: 'API key not valid' } } }));
    const r = await request(app).get('/api/owner/ai-test').set(SECRET);
    expect(r.body.ok).toBe(false);
    expect(r.body.classification).toBe('key_problem');
    expect(r.body.attempts).toHaveLength(1);
  });
});

describe('Admin Dashboard diagnostic display (static guards)', () => {
  const html = readFileSync(new URL('../../public/admin/index.html', import.meta.url), 'utf8');
  it('renders the attempts, decisions, classification and totals — with escaping', () => {
    expect(html).toContain('id="aiDiag"');
    expect(html).toContain('renderAiDiag');
    expect(html).toContain('AI_CLASS_LABELS');
    expect(html).toContain('esc(a.model)');
    expect(html).toContain('esc(a.status)');
    expect(html).toContain('Fallback → alternative model');
    expect(html).toContain('Retry (same model)');
    expect(html).toContain('total attempts');
    expect(html).toContain('Final classification');
  });
  it('never renders credential values (no key-shaped output in the diagnostics renderer)', () => {
    const renderer = html.slice(html.indexOf('function renderAiDiag'), html.indexOf("$('aiTestBtn')"));
    expect(renderer).not.toContain('GEMINI_API_KEY');
    expect(renderer).not.toContain('x-admin-secret');
    expect(renderer.toLowerCase()).not.toContain('apikey');
  });
});
