import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const realFetch = globalThis.fetch;
beforeEach(() => { process.env.GEMINI_API_KEY = 'test-key-not-real'; process.env.GEMINI_RETRY_BASE_MS = '1'; });
afterEach(() => { globalThis.fetch = realFetch; delete process.env.GEMINI_API_KEY; delete process.env.GEMINI_RETRY_BASE_MS; vi.restoreAllMocks(); });

function stubFetch(handler: (url: string) => { status: number; body: any }) {
  globalThis.fetch = (async (url: any) => {
    const { status, body } = handler(String(url));
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: 'stub',
      json: async () => body,
    } as any;
  }) as any;
}

describe('Gemini provider model fallback', () => {
  it('falls back to the next model on 404 and returns the reply', async () => {
    const { geminiProvider } = await import('../chatProvider.js');
    stubFetch((url) => {
      if (url.includes('/v1beta/models?')) {
        return { status: 200, body: { models: [
          { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
        ] } };
      }
      if (url.includes('gemini-2.5-flash-lite')) {
        return { status: 200, body: { candidates: [{ content: { parts: [{ text: 'Hello from fallback' }] } }] } };
      }
      return { status: 404, body: { error: { message: 'model not found' } } };
    });
    const out = await geminiProvider.complete({ systemPrompt: 'sys', history: [], message: 'hi', model: 'gemini-2.5-flash' });
    expect(out).toBe('Hello from fallback');
  });

  it('does NOT mask an invalid-key error (400 surfaces immediately)', async () => {
    const { geminiProvider, GeminiError } = await import('../chatProvider.js');
    let calls = 0;
    stubFetch(() => { calls++; return { status: 400, body: { error: { message: 'API key not valid' } } }; });
    await expect(geminiProvider.complete({ systemPrompt: '', history: [], message: 'hi' }))
      .rejects.toMatchObject({ status: 400 });
    expect(calls).toBe(1); // no pointless retries on a key problem
    expect(GeminiError).toBeTruthy();
  });

  it('reports unconfigured when no key is set', async () => {
    const { geminiProvider } = await import('../chatProvider.js');
    delete process.env.GEMINI_API_KEY;
    expect(geminiProvider.isConfigured()).toBe(false);
  });
});

describe('Gemini multi-key rotation', () => {
  it('collects keys from GEMINI_API_KEYS + numbered vars, de-duplicated, in order', async () => {
    const { getGeminiKeys } = await import('../chatProvider.js');
    process.env.GEMINI_API_KEYS = 'k1, k2';
    process.env.GEMINI_API_KEY = 'k2'; // duplicate of k2 — must appear once
    process.env.GEMINI_API_KEY_2 = 'k3';
    try {
      expect(getGeminiKeys()).toEqual(['k1', 'k2', 'k3']);
    } finally {
      delete process.env.GEMINI_API_KEYS; delete process.env.GEMINI_API_KEY_2;
    }
  });

  it('rotates to the next key on 429 and sticks to the working key', async () => {
    const { geminiProvider } = await import('../chatProvider.js');
    process.env.GEMINI_API_KEY = 'quotaKey';
    process.env.GEMINI_API_KEY_2 = 'goodKey';
    let quotaCalls = 0;
    stubFetch((url) => {
      if (url.includes('key=quotaKey')) { quotaCalls++; return { status: 429, body: { error: { message: 'quota exceeded' } } }; }
      if (url.includes('key=goodKey')) return { status: 200, body: { candidates: [{ content: { parts: [{ text: 'reply via second key' }] } }] } };
      return { status: 400, body: { error: { message: 'unexpected key' } } };
    });
    try {
      const out = await geminiProvider.complete({ systemPrompt: '', history: [], message: 'hi', model: 'gemini-3.8-flash' });
      expect(out).toBe('reply via second key');
      // The exhausted key was retried (bounded) and walked before rotation.
      expect(quotaCalls).toBeGreaterThanOrEqual(3);
      const afterFirst = quotaCalls;
      // Next call starts at the working key — the exhausted key is not retried first.
      const out2 = await geminiProvider.complete({ systemPrompt: '', history: [], message: 'again', model: 'gemini-3.8-flash' });
      expect(out2).toBe('reply via second key');
      expect(quotaCalls).toBe(afterFirst);
    } finally { delete process.env.GEMINI_API_KEY_2; }
  });

  it('surfaces the last error when every key fails', async () => {
    const { geminiProvider } = await import('../chatProvider.js');
    process.env.GEMINI_API_KEY = 'badOne';
    process.env.GEMINI_API_KEY_2 = 'badTwo';
    stubFetch((url) => url.includes('key=badOne')
      ? { status: 429, body: { error: { message: 'quota A' } } }
      : { status: 403, body: { error: { message: 'denied B' } } });
    try {
      // Start index is sticky from earlier tests, so either key may be tried
      // last — what matters: BOTH are tried and a real key error surfaces.
      let err: any = null;
      try { await geminiProvider.complete({ systemPrompt: '', history: [], message: 'hi' }); } catch (e) { err = e; }
      expect(err).toBeTruthy();
      expect([403, 429]).toContain(err.status);
    } finally { delete process.env.GEMINI_API_KEY_2; }
  });
});

describe('Gemini model discovery (new-user model rotation)', () => {
  it('discovers the model the key may use when the requested one 404s', async () => {
    const { geminiProvider } = await import('../chatProvider.js');
    process.env.GEMINI_API_KEY = 'freshKey';
    stubFetch((url) => {
      if (url.includes('/v1beta/models?')) {
        return { status: 200, body: { models: [
          { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
        ] } };
      }
      if (url.includes('gemini-3.8-flash')) {
        return { status: 200, body: { candidates: [{ content: { parts: [{ text: 'reply from discovered model' }] } }] } };
      }
      return { status: 404, body: { error: { message: 'This model is no longer available to new users.' } } };
    });
    const out = await geminiProvider.complete({ systemPrompt: '', history: [], message: 'hi', model: 'gemini-2.5-flash' });
    expect(out).toBe('reply from discovered model');
  });
});

describe('Discovery list walking (listed model can still be ineligible)', () => {
  it('skips a listed-but-404 model and succeeds on the next discovered candidate', async () => {
    const { geminiProvider } = await import('../chatProvider.js');
    process.env.GEMINI_API_KEY = 'listKey';
    stubFetch((url) => {
      if (url.includes('/v1beta/models?')) {
        return { status: 200, body: { models: [
          { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
        ] } };
      }
      if (url.includes('gemini-3.5-flash-lite')) {
        return { status: 200, body: { candidates: [{ content: { parts: [{ text: 'lite answered' }] } }] } };
      }
      return { status: 404, body: { error: { message: 'no longer available to new users' } } };
    });
    const out = await geminiProvider.complete({ systemPrompt: '', history: [], message: 'hi', model: 'gemini-2.5-flash' });
    expect(out).toBe('lite answered');
  });
});

describe('Gemini reliability: backoff, Retry-After, exhaustion (503 fix)', () => {
  beforeEach(() => { process.env.GEMINI_RETRY_BASE_MS = '1'; });
  afterEach(() => { delete process.env.GEMINI_RETRY_BASE_MS; });

  function stubTracked(handler: (url: string, n: number) => { status: number; body: any; retryAfter?: string }) {
    const counts = new Map<string, number>();
    globalThis.fetch = (async (url: any) => {
      const u = String(url);
      const key = u.includes('/v1beta/models?') ? 'LIST' : (u.match(/models\/([^:]+):/)?.[1] || 'OTHER');
      const n = (counts.get(key) || 0) + 1;
      counts.set(key, n);
      const { status, body, retryAfter } = handler(u, n);
      return {
        ok: status >= 200 && status < 300, status, statusText: 'stub',
        headers: { get: (h: string) => (h.toLowerCase() === 'retry-after' ? (retryAfter ?? null) : null) },
        json: async () => body,
      } as any;
    }) as any;
    return counts;
  }
  const OK = { status: 200, body: { candidates: [{ content: { parts: [{ text: 'recovered reply' }] } }] } };

  it('503 twice then success: bounded retries recover on the same model', async () => {
    const { geminiProvider } = await import('../chatProvider.js');
    process.env.GEMINI_API_KEY = 'busyKey';
    const counts = stubTracked((_u, n) => (n < 3 ? { status: 503, body: { error: { message: 'high demand' } } } : OK));
    const out = await geminiProvider.complete({ systemPrompt: '', history: [], message: 'hi', model: 'gemini-3.8-flash' });
    expect(out).toBe('recovered reply');
    expect(counts.get('gemini-3.8-flash')).toBe(3);
  });

  it('429 with Retry-After: 0 is honored and the retry succeeds', async () => {
    const { geminiProvider } = await import('../chatProvider.js');
    process.env.GEMINI_API_KEY = 'raKey';
    const counts = stubTracked((_u, n) => (n === 1 ? { status: 429, body: { error: { message: 'rate limited' } }, retryAfter: '0' } : OK));
    const out = await geminiProvider.complete({ systemPrompt: '', history: [], message: 'hi', model: 'gemini-3.8-flash' });
    expect(out).toBe('recovered reply');
    expect(counts.get('gemini-3.8-flash')).toBe(2);
  });

  it('404 is NOT retried on the same model (moves to alternatives immediately)', async () => {
    const { geminiProvider } = await import('../chatProvider.js');
    process.env.GEMINI_API_KEY = 'nfKey';
    const counts = stubTracked((u) => {
      if (u.includes('/v1beta/models?')) return { status: 200, body: { models: [{ name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }] } };
      if (u.includes('gemini-3.5-flash-lite')) return OK;
      return { status: 404, body: { error: { message: 'not found' } } };
    });
    const out = await geminiProvider.complete({ systemPrompt: '', history: [], message: 'hi', model: 'gemini-2.5-flash' });
    expect(out).toBe('recovered reply');
    expect(counts.get('gemini-2.5-flash')).toBe(1);
  });

  it('503 exhaustion on the requested model falls back to an alternative model', async () => {
    const { geminiProvider } = await import('../chatProvider.js');
    process.env.GEMINI_API_KEY = 'exKey';
    const counts = stubTracked((u) => {
      if (u.includes('/v1beta/models?')) return { status: 404, body: {} };
      if (u.includes('gemini-3.8-flash')) return OK;
      return { status: 503, body: { error: { message: 'high demand' } } };
    });
    const out = await geminiProvider.complete({ systemPrompt: '', history: [], message: 'hi', model: 'gemini-2.5-flash' });
    expect(out).toBe('recovered reply');
    expect(counts.get('gemini-2.5-flash')).toBe(3); // retried to the bound, then moved on
    expect(counts.get('gemini-3.8-flash')).toBe(1);
  });

  it('total exhaustion: throws a temporary error carrying the full attempts record', async () => {
    const { geminiProvider, GeminiError, isTemporaryAiError } = await import('../chatProvider.js');
    process.env.GEMINI_API_KEY = 'allBusyKey';
    stubTracked((u) => (u.includes('/v1beta/models?') ? { status: 404, body: {} } : { status: 503, body: { error: { message: 'high demand' } } }));
    let err: any = null;
    try { await geminiProvider.complete({ systemPrompt: '', history: [], message: 'hi', model: 'gemini-2.5-flash' }); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(GeminiError);
    expect(err.status).toBe(503);
    expect(isTemporaryAiError(err)).toBe(true);
    expect(err.attempts.length).toBe(9); // 3 models × 3 attempts — bounded, no storm
    expect(err.attempts.every((a: any) => a.status === 503)).toBe(true);
  });

  it('network/timeout failures are retried within bounds, then surface', async () => {
    const { geminiProvider } = await import('../chatProvider.js');
    process.env.GEMINI_API_KEY = 'netKey';
    let calls = 0;
    globalThis.fetch = (async () => { calls++; throw new TypeError('fetch failed'); }) as any;
    let err: any = null;
    try { await geminiProvider.complete({ systemPrompt: '', history: [], message: 'hi', model: 'gemini-2.5-flash' }); } catch (e) { err = e; }
    expect(err).toBeTruthy();
    expect(calls).toBe(10); // 3 models × 3 attempts + 1 discovery call
  });
});
