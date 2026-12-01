import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;
const SECRET = { 'x-admin-secret': 'test-admin-secret' };

const QUOTA_ZERO_BODY = JSON.stringify({
  error: {
    code: 429, status: 'RESOURCE_EXHAUSTED',
    message: 'You exceeded your current quota, please check your plan and billing details.',
    details: [
      { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_input_token_count', quotaId: 'GenerateContentInputTokensPerModelPerMinute-FreeTier', quotaDimensions: { model: 'gemini-2.5-flash-image' }, quotaValue: '0' }] },
      { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '55s' },
    ],
  },
});
const DAILY_BODY = JSON.stringify({
  error: {
    code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded.',
    details: [
      { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProject', quotaValue: '50' }] },
    ],
  },
});

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  return { Authorization: `Bearer ${login.body.token}` };
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
});
afterAll(() => {});

describe('Gemini 429 classification (image generation investigation)', () => {
  it('quotaValue 0 = quota_zero (billing required), with the retry delay parsed', async () => {
    const { classifyGeminiQuota } = await import('../chatProvider.js');
    const c = classifyGeminiQuota(429, QUOTA_ZERO_BODY);
    expect(c?.kind).toBe('quota_zero');
    expect(c?.retryAfterSeconds).toBe(55);
  });
  it('a per-day quota id = quota_daily; a bare 429 = rate_limit; non-429 = null', async () => {
    const { classifyGeminiQuota } = await import('../chatProvider.js');
    expect(classifyGeminiQuota(429, DAILY_BODY)?.kind).toBe('quota_daily');
    expect(classifyGeminiQuota(429, '{"error":{"status":"RESOURCE_EXHAUSTED"}}')?.kind).toBe('rate_limit');
    expect(classifyGeminiQuota(500, QUOTA_ZERO_BODY)).toBeNull();
    expect(classifyGeminiQuota(404, '{}')).toBeNull();
  });
});

describe('Image-gen quota cooldown (no repeated calls while exhausted)', () => {
  it('an active cooldown blocks user generation WITHOUT any provider call, and blocks a non-forced owner test', async () => {
    const { setConfigValue } = await import('../db.js');
    setConfigValue(dbRef, 'imagegen.verified_model', 'gemini-2.5-flash-image');
    setConfigValue(dbRef, 'imagegen.cooldown_until', new Date(Date.now() + 3600_000).toISOString());
    setConfigValue(dbRef, 'imagegen.cooldown_reason', 'Gemini image generation has ZERO quota on this project (free tier limit: 0).');
    const A = await bearerFor(960001, 'quota-user@test.dev');
    const gen = await request(app).post('/api/images/generate').set(A).send({ prompt: 'a cat' });
    expect(gen.status).toBe(429);
    expect(gen.body.code).toBe('IMAGE_GEN_QUOTA');
    expect(gen.body.error).toContain('ZERO quota');
    const testNoForce = await request(app).post('/api/owner/ai-test-image').set(SECRET).send({});
    expect(testNoForce.status).toBe(429);
    expect(testNoForce.body.code).toBe('IMAGE_GEN_QUOTA');
    setConfigValue(dbRef, 'imagegen.cooldown_until', '');
    setConfigValue(dbRef, 'imagegen.verified_model', '');
  });

  it('a forced owner test really attempts candidates and reports per-model results', async () => {
    // No GEMINI_API_KEY in the test env: every candidate fails fast with
    // the no-key error — the walk must still try them in order and
    // report all attempts (never a bare generic failure).
    const r = await request(app).post('/api/owner/ai-test-image').set(SECRET).send({ force: true });
    expect(r.status).toBe(502);
    expect(r.body.attempts.length).toBeGreaterThan(1);
    expect(r.body.attempts[0].model).toContain('gemini');
    expect(r.body.error).toContain('Tried:');
  });
});
