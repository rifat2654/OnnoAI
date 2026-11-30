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
 * that answers is remembered for the process lifetime. Non-404 errors
 * (invalid key 400, permission 403, quota 429) are NOT masked by retries —
 * they surface immediately so the real problem stays diagnosable.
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

const DEFAULT_MODEL = 'gemini-2.5-flash';
const FALLBACK_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-1.5-flash'];
let workingModel: string | null = null;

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

export const geminiProvider: ChatProvider = {
  name: 'gemini',
  isConfigured: () => !!process.env.GEMINI_API_KEY,
  async complete(req: ChatRequest): Promise<string> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY is not configured');
    const requested = req.model || workingModel || DEFAULT_MODEL;
    try {
      const out = await geminiOnce(apiKey, requested, req);
      workingModel = requested;
      return out;
    } catch (e) {
      if (e instanceof GeminiError && e.status === 404) {
        // Model unavailable on this key — walk the fallback list once.
        for (const model of FALLBACK_MODELS) {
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
  },
};

let current: ChatProvider = geminiProvider;
export function getChatProvider(): ChatProvider { return current; }
/** Tests (or a future provider swap) can replace the active provider. */
export function setChatProvider(p: ChatProvider): void { current = p; }
export function aiConfigured(): boolean { return current.isConfigured(); }
