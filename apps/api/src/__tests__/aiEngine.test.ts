import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import request from 'supertest';

process.env.ADMIN_SECRET = 'test-admin-secret';
process.env.GEMINI_API_KEY = 'super-secret-test-key-123';
process.env.GEMINI_RETRY_BASE_MS = '1';

let app: any;
let db: any;
const SECRET = { 'x-admin-secret': 'test-admin-secret' };

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
});
afterEach(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
  delete process.env.GEMINI_MODEL;
});

function captureProvider(text = 'engine reply') {
  const seen: any = { models: [] as (string | null | undefined)[] };
  return {
    seen,
    provider: {
      name: 'gemini',
      isConfigured: () => true,
      complete: async (req: any) => { seen.models.push(req.model); return text; },
    },
  };
}

describe('B1 model registry', () => {
  it('catalogs the verified Gemini models with honest metadata', async () => {
    const { getModel, CODE_DEFAULT_MODEL } = await import('../ai/registry.js');
    const lite = getModel('gemini-3.5-flash-lite');
    expect(lite?.status).toBe('active');
    expect(lite?.pricing).toEqual({ inputPer1M: 0.30, outputPer1M: 2.50 });
    expect(getModel(CODE_DEFAULT_MODEL)?.status).toBe('active');
    expect(getModel('gemini-3.8-flash')?.availability).toBe('degraded');
    expect(getModel('gemini-2.5-flash')?.status).toBe('restricted');
    expect(getModel('gemini-1.5-flash')?.status).toBe('legacy');
    expect(getModel('gemini-9.9-ultra')).toBeNull();
  });

  it('future providers: adapters registered (Phase 2) but NOT routable without key + verification', async () => {
    // Phase 2 supersedes the B1 "no adapter" contract: adapters now exist,
    // but the routability gate moved to key presence + a real generation
    // verification (ai_provider_state). Without both, a provider can never
    // be selected or routed to — the protection is equivalent, the
    // mechanism is the Phase 2 one.
    const { listProviders } = await import('../ai/registry.js');
    const { getAdapter, providerReady, describeModels } = await import('../ai/engine.js');
    const byId = Object.fromEntries(listProviders().map((p) => [p.id, p.status]));
    expect(byId.gemini).toBe('connected');
    for (const id of ['openai', 'anthropic', 'deepseek', 'groq', 'xai']) {
      expect(byId[id]).toBe('not_connected'); // static catalog status
      expect(getAdapter(id)).not.toBeNull(); // Phase 2: adapter registered
      expect(providerReady(db, id)).toBe(false); // but NOT routable
    }
    expect(getAdapter('gemini')).not.toBeNull();
    for (const m of describeModels(db).filter((m: any) => m.provider !== 'gemini')) {
      expect(m.selectable).toBe(false);
    }
  });
});

describe('B1 engine: model resolution + normalization', () => {
  it('defaults to gemini-3.5-flash-lite and returns a normalized AiResult', async () => {
    const { setChatProvider } = await import('../chatProvider.js');
    const { engineComplete } = await import('../ai/engine.js');
    const cap = captureProvider();
    setChatProvider(cap.provider as any);
    const r = await engineComplete(db, { systemPrompt: 's', history: [], message: 'hi' });
    expect(cap.seen.models).toEqual(['gemini-3.5-flash-lite']);
    expect(r.text).toBe('engine reply');
    expect(r.provider).toBe('gemini');
    expect(r.model).toBe('gemini-3.5-flash-lite');
    expect(typeof r.latencyMs).toBe('number');
    expect(Array.isArray(r.attempts)).toBe(true);
  });

  it('agent model wins when eligible; restricted agent model is skipped', async () => {
    const { setChatProvider } = await import('../chatProvider.js');
    const { engineComplete, resolveModel } = await import('../ai/engine.js');
    const cap = captureProvider();
    setChatProvider(cap.provider as any);
    await engineComplete(db, { systemPrompt: 's', history: [], message: 'hi', agentModel: 'gemini-3.8-flash' });
    expect(cap.seen.models).toEqual(['gemini-3.8-flash']);
    expect(resolveModel(db, 'gemini-2.5-flash')).toBe('gemini-3.5-flash-lite'); // restricted → never selected
    expect(resolveModel(db, 'gemini-2.0-flash')).toBe('gemini-3.5-flash-lite'); // legacy → never selected
  });

  it('GEMINI_MODEL env is still honored (backward compatibility)', async () => {
    const { resolveModel } = await import('../ai/engine.js');
    process.env.GEMINI_MODEL = 'gemini-3.6-flash';
    expect(resolveModel(db)).toBe('gemini-3.6-flash');
    delete process.env.GEMINI_MODEL;
    expect(resolveModel(db)).toBe('gemini-3.5-flash-lite');
  });

  it('normalizes provider failures into AiError kinds', async () => {
    const { setChatProvider, GeminiError } = await import('../chatProvider.js');
    const { engineComplete } = await import('../ai/engine.js');
    const { AiError } = await import('../ai/types.js');
    setChatProvider({ name: 'gemini', isConfigured: () => true, complete: async () => { throw new GeminiError(503, 'high demand'); } } as any);
    await expect(engineComplete(db, { systemPrompt: '', history: [], message: 'x' }))
      .rejects.toMatchObject({ kind: 'temporary_capacity' });
    setChatProvider({ name: 'gemini', isConfigured: () => true, complete: async () => { throw new GeminiError(400, 'API key not valid'); } } as any);
    const err: any = await engineComplete(db, { systemPrompt: '', history: [], message: 'x' }).catch((e) => e);
    expect(err).toBeInstanceOf(AiError);
    expect(err.kind).toBe('key_problem');
    expect(err.temporary).toBe(false);
  });

  it('unconfigured provider → not_configured, never a fake reply', async () => {
    const { setChatProvider } = await import('../chatProvider.js');
    const { engineComplete, engineConfigured } = await import('../ai/engine.js');
    setChatProvider({ name: 'none', isConfigured: () => false, complete: async () => { throw new Error('must not be called'); } } as any);
    expect(engineConfigured()).toBe(false);
    await expect(engineComplete(db, { systemPrompt: '', history: [], message: 'x' }))
      .rejects.toMatchObject({ kind: 'not_configured' });
  });
});

describe('B1 owner model control (endpoints)', () => {
  it('is owner-only', async () => {
    expect((await request(app).get('/api/owner/ai-models')).status).toBe(403);
    expect((await request(app).put('/api/owner/ai-models/gemini-3.5-flash-lite').send({ enabled: false })).status).toBe(403);
    expect((await request(app).post('/api/owner/ai-models/default').send({ modelId: null })).status).toBe(403);
  });

  it('GET returns the registry merged with config — and never the API key', async () => {
    const r = await request(app).get('/api/owner/ai-models').set(SECRET);
    expect(r.status).toBe(200);
    expect(r.body.effectiveDefault).toBe('gemini-3.5-flash-lite');
    const lite = r.body.models.find((m: any) => m.id === 'gemini-3.5-flash-lite');
    expect(lite.selectable).toBe(true);
    expect(lite.enabled).toBe(true);
    const restricted = r.body.models.find((m: any) => m.id === 'gemini-2.5-flash');
    expect(restricted.selectable).toBe(false);
    expect(r.body.providers.find((p: any) => p.id === 'openai').status).toBe('not_connected');
    expect(JSON.stringify(r.body)).not.toContain('super-secret-test-key-123');
  });

  it('owner can disable a model, set a valid default, and cannot default to a restricted/disabled model', async () => {
    // restricted model cannot become default
    expect((await request(app).post('/api/owner/ai-models/default').set(SECRET).send({ modelId: 'gemini-2.5-flash' })).status).toBe(400);
    expect((await request(app).post('/api/owner/ai-models/default').set(SECRET).send({ modelId: 'nope' })).status).toBe(400);
    // valid default
    let r = await request(app).post('/api/owner/ai-models/default').set(SECRET).send({ modelId: 'gemini-3.6-flash' });
    expect(r.status).toBe(200);
    expect(r.body.effectiveDefault).toBe('gemini-3.6-flash');
    // disable the code default: resolution must move on, owner default still wins
    r = await request(app).put('/api/owner/ai-models/gemini-3.5-flash-lite').set(SECRET).send({ enabled: false });
    expect(r.status).toBe(200);
    expect(r.body.models.find((m: any) => m.id === 'gemini-3.5-flash-lite').selectable).toBe(false);
    expect(r.body.effectiveDefault).toBe('gemini-3.6-flash');
    // disabled model cannot become default
    expect((await request(app).post('/api/owner/ai-models/default').set(SECRET).send({ modelId: 'gemini-3.5-flash-lite' })).status).toBe(400);
    // clear the owner default → falls to the next selectable model (lite disabled → 3.8-flash)
    r = await request(app).post('/api/owner/ai-models/default').set(SECRET).send({ modelId: null });
    expect(r.body.effectiveDefault).toBe('gemini-3.8-flash');
    // re-enable lite → code default is effective again
    r = await request(app).put('/api/owner/ai-models/gemini-3.5-flash-lite').set(SECRET).send({ enabled: true });
    expect(r.body.effectiveDefault).toBe('gemini-3.5-flash-lite');
    // validation
    expect((await request(app).put('/api/owner/ai-models/unknown-model').set(SECRET).send({ enabled: true })).status).toBe(404);
    expect((await request(app).put('/api/owner/ai-models/gemini-3.5-flash-lite').set(SECRET).send({})).status).toBe(400);
  });
});
