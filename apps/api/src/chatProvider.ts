/**
 * Pluggable AI chat provider layer.
 *
 * The platform never talks to a vendor SDK directly from routes — everything
 * goes through this interface, so the provider can be swapped (Gemini today;
 * OpenAI/Claude/local later) without touching the API or the Mini App.
 *
 * Default: Google Gemini over plain HTTPS (no SDK), key from the
 * GEMINI_API_KEY environment variable ONLY — never in code, DB or frontend.
 * When no key is configured the provider reports isConfigured() = false and
 * the API answers honestly (503 AI_NOT_CONNECTED) instead of faking replies.
 *
 * Model selection: the requested model is tried first; if Gemini answers
 * 404 (model not available on this API key — Google retires/rotates free-tier
 * models), the known fallback list is tried in order and the first model
 * that answers is remembered for the process lifetime.
 *
 * MULTIPLE KEYS (rotation): keys are read from GEMINI_API_KEYS (comma
 * separated) and/or GEMINI_API_KEY, GEMINI_API_KEY_2 … _5 — values only ever
 * live in environment variables. Calls start from the last known-good key;
 * when a key fails with a key-scoped error (400 invalid, 403 denied,
 * 404 no model, 429 quota exhausted) the next key is tried, so one dead or
 * exhausted key never takes chat down while another key still works. If
 * every key fails, the LAST error surfaces unchanged (diagnosable, never
 * masked). Key values are never logged — only their index ("key #2 of 3").
 */
export interface ChatMessage { role: 'user' | 'assistant'; content: string }
export interface ChatRequest {
  systemPrompt: string;
  history: ChatMessage[];
  message: string;
  model?: string | null;
}
export interface ChatProvider {
  name: string;
  isConfigured(): boolean;
  complete(req: ChatRequest): Promise<string>;
}

const DEFAULT_MODEL = 'gemini-3.8-flash';
const FALLBACK_MODELS = ['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-1.5-flash'];
let workingModel: string | null = null;

/**
 * Model discovery: Google retires models for new accounts (observed live
 * 2026-11-30: a fresh key 404s every static model and is told to use
 * gemini-3.8-flash). Instead of guessing forever, ask the API which models
 * THIS key can actually use and pick the best chat model. Cached per key
 * index for the process lifetime.
 */
const discoveredByKey = new Map<string, string[]>();
/**
 * Returns the key's usable chat models, best first. NOTE (verified against
 * Google's docs, 2026-11-30): the models list does NOT check per-project
 * eligibility — a deprecated model can be LISTED yet still 404 on
 * generateContent for new users. So this returns a ranked LIST and the
 * caller walks it, skipping models that 404, instead of trusting one pick.
 */
export async function discoverModel(apiKey: string): Promise<string | null> {
  const list = await discoverModels(apiKey);
  return list[0] ?? null;
}
export async function discoverModels(apiKey: string): Promise<string[]> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`,
      { signal: AbortSignal.timeout(15000) },
    );
    if (!res.ok) return [];
    const j: any = await res.json();
    const usable = (j?.models || [])
      .filter((m: any) => (m?.supportedGenerationMethods || []).includes('generateContent'))
      .map((m: any) => String(m?.name || '').replace(/^models\//, ''))
      .filter((n: string) => n.startsWith('gemini-') && !/(image|tts|audio|embedding|robotics|computer-use|vision)/i.test(n));
    if (!usable.length) return [];
    const score = (n: string) => {
      const v = n.match(/gemini-(\d+)\.(\d+)/);
      let sc = v ? Number(v[1]) * 100 + Number(v[2]) : 0;
      if (n.includes('flash')) sc += 50;
      if (n.includes('lite')) sc -= 20;
      if (n.includes('pro')) sc -= 30;
      if (n.includes('latest')) sc += 10;
      return sc;
    };
    usable.sort((a: string, b: string) => score(b) - score(a));
    return usable;
  } catch {
    return [];
  }
}

export class GeminiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(`Gemini error ${status}: ${detail}`);
    this.status = status;
    this.detail = detail;
  }
}

async function geminiOnce(apiKey: string, model: string, req: ChatRequest): Promise<string> {
  const contents = [
    ...req.history.slice(-20).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: req.message }] },
  ];
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(req.systemPrompt ? { systemInstruction: { parts: [{ text: req.systemPrompt }] } } : {}),
        contents,
      }),
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!res.ok) {
    let detail = '';
    try {
      const j: any = await res.json();
      detail = String(j?.error?.message || '').slice(0, 300);
    } catch { /* non-JSON error body */ }
    throw new GeminiError(res.status, detail || res.statusText);
  }
  const data: any = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || '').join('').trim();
  if (!text) throw new GeminiError(502, 'Gemini returned an empty reply (the message may have been blocked by safety filters).');
  return text;
}

/** All configured Gemini keys, in priority order, de-duplicated. */
export function getGeminiKeys(): string[] {
  const out: string[] = [];
  const push = (v?: string) => {
    for (const part of String(v || '').split(',')) {
      const k = part.trim();
      if (k && !out.includes(k)) out.push(k);
    }
  };
  push(process.env.GEMINI_API_KEYS);
  push(process.env.GEMINI_API_KEY);
  for (let i = 2; i <= 5; i++) push(process.env[`GEMINI_API_KEY_${i}`]);
  return out;
}

const KEY_SCOPED = new Set([400, 403, 404, 429]); // invalid / denied / no model / quota → try next key
let workingKeyIndex = 0;

async function completeWithModelFallback(apiKey: string, req: ChatRequest): Promise<string> {
  // Default model is configurable via GEMINI_MODEL (Railway Variables).
  const requested = req.model || process.env.GEMINI_MODEL || workingModel || DEFAULT_MODEL;
  try {
    const out = await geminiOnce(apiKey, requested, req);
    workingModel = requested;
    return out;
  } catch (e) {
    if (e instanceof GeminiError && e.status === 404) {
      // First: ask the API which models this key may use (self-healing when
      // Google rotates models), then the static list as a last resort. The
      // discovered list is walked fully: a listed model can still be
      // ineligible for this project and 404 — the next candidate is tried.
      let discovered = discoveredByKey.get(apiKey);
      if (discovered === undefined) {
        discovered = await discoverModels(apiKey);
        discoveredByKey.set(apiKey, discovered);
        if (discovered.length) console.log(`[chat] discovered models for this key: ${discovered.slice(0, 3).join(', ')}`);
      }
      const candidates = [...new Set([...discovered, ...FALLBACK_MODELS])];
      for (const model of candidates) {
        if (model === requested) continue;
        try {
          const out = await geminiOnce(apiKey, model, req);
          workingModel = model;
          console.log(`[chat] model ${requested} unavailable; using ${model}`);
          return out;
        } catch (e2) {
          if (e2 instanceof GeminiError && e2.status === 404) continue;
          throw e2;
        }
      }
    }
    throw e;
  }
}

export const geminiProvider: ChatProvider = {
  name: 'gemini',
  isConfigured: () => getGeminiKeys().length > 0,
  async complete(req: ChatRequest): Promise<string> {
    const keys = getGeminiKeys();
    if (!keys.length) throw new Error('GEMINI_API_KEY is not configured');
    let lastError: unknown = null;
    for (let n = 0; n < keys.length; n++) {
      const idx = (workingKeyIndex + n) % keys.length;
      try {
        const out = await completeWithModelFallback(keys[idx], req);
        if (idx !== workingKeyIndex) {
          console.log(`[chat] switched to key #${idx + 1} of ${keys.length}`);
          workingKeyIndex = idx;
        }
        return out;
      } catch (e) {
        lastError = e;
        if (e instanceof GeminiError && KEY_SCOPED.has(e.status) && keys.length > 1) {
          console.log(`[chat] key #${idx + 1} of ${keys.length} failed (${e.status}); trying next key`);
          continue;
        }
        throw e;
      }
    }
    throw lastError;
  },
};

/** Number of configured keys (count only — values never leave the env). */
export function geminiKeyCount(): number { return getGeminiKeys().length; }

let current: ChatProvider = geminiProvider;
export function getChatProvider(): ChatProvider { return current; }
/** Tests (or a future provider swap) can replace the active provider. */
export function setChatProvider(p: ChatProvider): void { current = p; }
export function aiConfigured(): boolean { return current.isConfigured(); }
