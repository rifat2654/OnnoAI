import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const realFetch = globalThis.fetch;
beforeEach(() => { process.env.GEMINI_API_KEY = 'test-key-not-real'; });
afterEach(() => { globalThis.fetch = realFetch; delete process.env.GEMINI_API_KEY; vi.restoreAllMocks(); });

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
      if (url.includes('gemini-2.5-flash-lite') || url.includes('gemini-2.0-flash')) {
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
