/**
 * Pluggable AI chat provider layer — production reliability build.
 *
 * Everything goes through the ChatProvider interface so vendors can be
 * swapped/added (Gemini today; OpenAI/Claude/DeepSeek/Groq adapters later —
 * an adapter is only ever used when its own credentials are configured).
 *
 * Gemini implementation, plain HTTPS (no SDK), keys from environment ONLY:
 *   GEMINI_API_KEYS (comma list) and/or GEMINI_API_KEY, GEMINI_API_KEY_2.._5
 * Key values never appear in logs, responses or errors — only key indexes.
 *
 * RELIABILITY (2026-11-30, after a live 503 "model experiencing high demand"):
 *  - Failure classification: model_unavailable (404) / retryable (429, 5xx,
 *    network, timeout) / key (400, 403) / fatal.
 *  - Bounded exponential backoff with jitter per model: max 3 attempts,
 *    base delay GEMINI_RETRY_BASE_MS (default 600ms) ×2^n + 0–300ms jitter,
 *    Retry-After honored (capped 20s), global ~60s deadline. Never storms.
 *  - After a model exhausts retries (or 404s), a compatible alternative
 *    model is attempted: live-discovered models for this key first, then the
 *    static list. At most 3 models per request.
 *  - After models on a key fail with key-scoped errors (400/403/404/429),
 *    the next configured key is tried (rotation). 503 is capacity, NOT a
 *    key problem, so it never triggers key rotation.
 *  - If everything fails, the last error surfaces with an `attempts` record;
 *    the API maps exhausted 429/503 to a clear temporary-unavailability
 *    response. Failed requests store nothing and charge nothing (the chat
 *    route persists only successful pairs; there is no billing at all —
 *    payments are OFF).
 *  - Telemetry: one structured log line per attempt + one summary line per
 *    request (provider, model, status, retries, latency) — never message
 *    content, never secrets. (DB-persisted usage analytics = roadmap B2.)
 *
 * MODEL AVAILABILITY (docs-verified 2026-11-30): Google restricts older
 * models per project (2.5 series 404s for new users; listed ≠ eligible), so
 * discovery returns a ranked LIST and the caller walks it.
 */
export interface ChatMessage { role: 'user' | 'assistant'; content: string }
/** Phase 3 multimodal attachment (image for vision, audio for
 *  transcription). Carried as base64; sent to Gemini as inline_data. */
export interface ChatAttachment { kind: 'image' | 'audio'; mime: string; dataBase64: string }
export interface ChatRequest {
  systemPrompt: string;
  history: ChatMessage[];
  message: string;
  model?: string | null;
  attachments?: ChatAttachment[];
  /** Advanced Workspace §8 generation controls (optional). */
  temperature?: number;
  maxOutputTokens?: number;
}

function generationConfigFor(req: ChatRequest): Record<string, number> | undefined {
  const cfg: Record<string, number> = {};
  if (typeof req.temperature === 'number') cfg.temperature = req.temperature;
  if (typeof req.maxOutputTokens === 'number') cfg.maxOutputTokens = req.maxOutputTokens;
  return Object.keys(cfg).length ? cfg : undefined;
}
/** Gemini v1beta user-turn parts: the text plus any inline attachments. */
export function userParts(req: ChatRequest): Array<Record<string, unknown>> {
  const parts: Array<Record<string, unknown>> = [{ text: req.message }];
  for (const a of req.attachments ?? []) {
    parts.push({ inline_data: { mime_type: a.mime, data: a.dataBase64 } });
  }
  return parts;
}
export interface StreamCallbacks {
  onDelta: (text: string) => void;
  /** Client disconnect / Stop button: aborts the upstream call. */
  signal?: AbortSignal;
}
export interface ChatProvider {
  name: string;
  isConfigured(): boolean;
  complete(req: ChatRequest): Promise<string>;
  /** Optional token streaming. Resolves with the FULL accumulated text.
   *  Retries/fallback happen only BEFORE the first delta — once tokens
   *  are flowing, an error aborts the stream (the caller discards the
   *  partial output; nothing partial is ever persisted). */
  streamComplete?(req: ChatRequest, cb: StreamCallbacks): Promise<string>;
}

// Primary model (2026-11-30): gemini-3.5-flash-lite — a Stable model in
// Google's official Gemini API model list, chosen on measured reliability:
// gemini-3.8-flash was in a prolonged Google-side capacity outage (~46%
// uptime/24h in independent production-traffic measurement, repeated 503
// 'high demand'), while the Flash-Lite line answered ~99% of real requests
// and had the most successful free-tier production calls of any Gemini
// model. The fallback walk below still escalates to 3.8-flash and others
// when the primary is exhausted. GEMINI_MODEL env overrides this default.
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-1.5-flash'];
let workingModel: string | null = null;

export interface Attempt { model: string; status: number | 'network'; latencyMs: number }
export class GeminiError extends Error {
  status: number;
  detail: string;
  retryAfterMs?: number;
  attempts?: Attempt[];
  /** 429 classification (image generation + general): 'quota_zero' =
   *  the project has NO allocation for this model (limit 0 — billing
   *  required, retrying is pointless); 'quota_daily' = the daily cap is
   *  spent; 'rate_limit' = per-minute throttling (short wait). */
  quotaKind?: 'quota_zero' | 'quota_daily' | 'rate_limit';
  retryAfterSeconds?: number;
  constructor(status: number, detail: string, retryAfterMs?: number) {
    super(`Gemini error ${status}: ${detail}`);
    this.status = status;
    this.detail = detail;
    this.retryAfterMs = retryAfterMs;
  }
}
/** True when the failure is a temporary capacity/quota exhaustion. */
export function isTemporaryAiError(e: unknown): boolean {
  return e instanceof GeminiError && (e.status === 503 || e.status === 429);
}

/** Human-meaningful classification of a provider failure (diagnostics UI). */
export function classifyAiError(e: unknown): string {
  if (e instanceof GeminiError) {
    if (e.status === 503) return 'temporary_capacity';
    if (e.status === 429) return 'quota_or_rate_limit';
    if (e.status === 404) return 'model_unavailable';
    if (e.status === 400 || e.status === 403) return 'key_problem';
    if (e.status >= 500) return 'provider_error';
    return 'provider_error';
  }
  return 'network_or_unknown';
}

/** Phase 3 — Image generation via Gemini generateContent with IMAGE
 *  response modality. Returns the first image part, or throws a
 *  GeminiError with the provider's real status (e.g. 404 when the image
 *  model is restricted for this project — the caller reports that
 *  honestly; nothing here simulates an image). */
/** Classify a Gemini 429 body. Google returns QuotaFailure violations
 *  (quotaValue '0' means the model has NO free-tier allocation at all)
 *  and a RetryInfo delay. Exported for tests + owner diagnostics. */
export function classifyGeminiQuota(status: number, bodyText: string): { kind: 'quota_zero' | 'quota_daily' | 'rate_limit'; retryAfterSeconds?: number } | null {
  if (status !== 429) return null;
  let retryAfterSeconds: number | undefined;
  let zero = false;
  let daily = false;
  try {
    const parsed = JSON.parse(bodyText) as any;
    const details: any[] = parsed?.error?.details ?? [];
    for (const d of details) {
      const type = String(d?.['@type'] ?? '');
      if (type.includes('RetryInfo') && typeof d.retryDelay === 'string') {
        const secs = parseFloat(d.retryDelay.replace('s', ''));
        if (Number.isFinite(secs)) retryAfterSeconds = Math.ceil(secs);
      }
      if (type.includes('QuotaFailure')) {
        for (const v of d.violations ?? []) {
          if (String(v?.quotaValue ?? '') === '0') zero = true;
          if (String(v?.quotaId ?? '').toLowerCase().includes('perday')) daily = true;
        }
      }
    }
  } catch { /* non-JSON body — fall through to the generic kinds */ }
  if (zero) return { kind: 'quota_zero', retryAfterSeconds };
  if (daily) return { kind: 'quota_daily', retryAfterSeconds };
  return { kind: 'rate_limit', retryAfterSeconds };
}

export async function generateImage(model: string, prompt: string): Promise<{ mime: string; dataBase64: string; model: string }> {
  const keys = getGeminiKeys();
  if (!keys.length) throw new GeminiError(401, 'No Gemini API key is configured on the server.');
  let lastErr: unknown;
  for (const apiKey of keys) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
          }),
          signal: AbortSignal.timeout(90_000),
        },
      );
      if (!res.ok) {
        const raw = await res.text().catch(() => '');
        const quota = classifyGeminiQuota(res.status, raw);
        const err = new GeminiError(res.status, raw.slice(0, 300));
        if (quota) {
          // Quota is per-PROJECT: rotating to another key of the same
          // project cannot help, and callers must not retry in a loop.
          err.quotaKind = quota.kind;
          err.retryAfterSeconds = quota.retryAfterSeconds;
          throw err;
        }
        throw err;
      }
      const data = (await res.json()) as any;
      const parts = data?.candidates?.[0]?.content?.parts ?? [];
      const img = parts.find((p: any) => p?.inline_data?.data ?? p?.inlineData?.data);
      const raw = img?.inline_data ?? img?.inlineData;
      if (!raw?.data) throw new GeminiError(502, 'The model returned no image.');
      return { mime: raw.mime_type ?? raw.mimeType ?? 'image/png', dataBase64: raw.data, model };
    } catch (e) {
      lastErr = e;
      if (e instanceof GeminiError && (e.status === 400 || e.status === 403)) continue; // try next key
      throw e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new GeminiError(502, 'Image generation failed.');
}

/** Attempt record of the most recent provider call (either outcome).
 *  Contains ONLY model ids, statuses and latencies — never keys or content.
 *  Used by the Owner diagnostics endpoint; does not affect call logic. */
let lastAttempts: Attempt[] = [];
export function getLastAttempts(): Attempt[] { return lastAttempts; }

/** Token usage + the model that actually served the most recent successful
 *  call (B1 unified-engine normalization). Set only on success; contains no
 *  content and no secrets. */
export interface AiUsage { promptTokens?: number; completionTokens?: number; totalTokens?: number }
let lastUsage: AiUsage | undefined;
let lastModelUsed: string | null = null;
export function getLastUsage(): AiUsage | undefined { return lastUsage; }
export function getLastModelUsed(): string | null { return lastModelUsed; }

type FailKind = 'retryable' | 'model_unavailable' | 'key' | 'fatal';
function classify(e: unknown): FailKind {
  if (e instanceof GeminiError) {
    if (e.status === 404) return 'model_unavailable';
    if (e.status === 429 || e.status >= 500) return 'retryable';
    if (e.status === 400 || e.status === 403) return 'key';
    return 'fatal';
  }
  return 'retryable'; // fetch threw: network error / timeout / abort
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function retryBaseMs(): number { return Number(process.env.GEMINI_RETRY_BASE_MS || 600); }
function timeoutMs(): number { return Number(process.env.GEMINI_TIMEOUT_MS || 30000); }
const MAX_ATTEMPTS_PER_MODEL = 3;
const MAX_MODELS_PER_REQUEST = 3;
const REQUEST_DEADLINE_MS = 60000;

function parseRetryAfter(res: Response): number | undefined {
  try {
    const v = res.headers?.get?.('retry-after');
    if (!v) return undefined;
    const secs = Number(v);
    if (Number.isFinite(secs)) return Math.min(Math.max(secs, 0) * 1000, 20000);
    const when = Date.parse(v);
    if (Number.isFinite(when)) return Math.min(Math.max(when - Date.now(), 0), 20000);
  } catch { /* headers unavailable in some environments */ }
  return undefined;
}

async function geminiOnce(apiKey: string, model: string, req: ChatRequest): Promise<string> {
  const contents = [
    ...req.history.slice(-20).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: userParts(req) },
  ];
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(req.systemPrompt ? { systemInstruction: { parts: [{ text: req.systemPrompt }] } } : {}),
        ...(generationConfigFor(req) ? { generationConfig: generationConfigFor(req) } : {}),
        contents,
      }),
      signal: AbortSignal.timeout(timeoutMs()),
    },
  );
  if (!res.ok) {
    let detail = '';
    try {
      const j: any = await res.json();
      detail = String(j?.error?.message || '').slice(0, 300);
    } catch { /* non-JSON error body */ }
    throw new GeminiError(res.status, detail || res.statusText, parseRetryAfter(res));
  }
  const data: any = await res.json();
  const um = data?.usageMetadata;
  if (um) {
    lastUsage = {
      promptTokens: typeof um.promptTokenCount === 'number' ? um.promptTokenCount : undefined,
      completionTokens: typeof um.candidatesTokenCount === 'number' ? um.candidatesTokenCount : undefined,
      totalTokens: typeof um.totalTokenCount === 'number' ? um.totalTokenCount : undefined,
    };
  }
  lastModelUsed = model;
  const text = data?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || '').join('').trim();
  if (!text) throw new GeminiError(502, 'Gemini returned an empty reply (the message may have been blocked by safety filters).');
  return text;
}

/** One model, bounded retries with backoff + jitter + Retry-After. */
async function callModelWithRetries(
  apiKey: string, model: string, req: ChatRequest,
  attempts: Attempt[], startedAt: number,
): Promise<string> {
  let lastError: unknown = null;
  for (let n = 1; n <= MAX_ATTEMPTS_PER_MODEL; n++) {
    const t0 = Date.now();
    try {
      const out = await geminiOnce(apiKey, model, req);
      attempts.push({ model, status: 200, latencyMs: Date.now() - t0 });
      return out;
    } catch (e) {
      lastError = e;
      const status = e instanceof GeminiError ? e.status : 'network';
      attempts.push({ model, status, latencyMs: Date.now() - t0 });
      const kind = classify(e);
      const mayRetry = kind === 'retryable' && n < MAX_ATTEMPTS_PER_MODEL && Date.now() - startedAt < REQUEST_DEADLINE_MS;
      console.log(`[chat] gemini model=${model} attempt=${n} status=${status} latency=${Date.now() - t0}ms${mayRetry ? ' (will retry)' : ''}`);
      if (!mayRetry) throw e;
      const backoff = Math.min(retryBaseMs() * 2 ** (n - 1) + Math.random() * 300, 8000);
      const delay = e instanceof GeminiError && e.retryAfterMs != null ? e.retryAfterMs : backoff;
      if (delay > 0) await sleep(delay);
    }
  }
  throw lastError;
}

/* ---------------- model discovery (ranked list; listed ≠ eligible) ------- */
const discoveredByKey = new Map<string, string[]>();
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

/* ---------------- key handling + rotation --------------------------------- */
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
export function geminiKeyCount(): number { return getGeminiKeys().length; }

const KEY_SCOPED = new Set([400, 403, 404, 429]); // rotate keys on these (NOT 503: capacity ≠ key)
let workingKeyIndex = 0;

async function completeOnKey(apiKey: string, req: ChatRequest, attempts: Attempt[], startedAt: number): Promise<string> {
  const requested = req.model || process.env.GEMINI_MODEL || workingModel || DEFAULT_MODEL;
  const tried: string[] = [requested];
  let expanded = false;
  let lastError: unknown = null;
  for (let i = 0; i < tried.length && i < MAX_MODELS_PER_REQUEST; i++) {
    const model = tried[i];
    try {
      const out = await callModelWithRetries(apiKey, model, req, attempts, startedAt);
      if (model !== requested) console.log(`[chat] served by alternative model=${model}`);
      workingModel = model;
      return out;
    } catch (e) {
      lastError = e;
      const kind = classify(e);
      if (kind === 'key' || kind === 'fatal') throw e;
      // model_unavailable or retryable-exhausted → line up alternatives once.
      if (!expanded) {
        expanded = true;
        let discovered = discoveredByKey.get(apiKey);
        if (discovered === undefined) {
          discovered = await discoverModels(apiKey);
          discoveredByKey.set(apiKey, discovered);
          if (discovered.length) console.log(`[chat] discovered models for this key: ${discovered.slice(0, 3).join(', ')}`);
        }
        for (const c of [...discovered, ...FALLBACK_MODELS]) {
          if (!tried.includes(c)) tried.push(c);
        }
      }
    }
  }
  throw lastError;
}

/* ---------------- streaming (Phase 1: Gemini SSE) ------------------------
 * streamGenerateContent?alt=sse. Same key handling, discovery and model
 * walk as the non-streaming path, with one hard rule: retries and model
 * fallback are only allowed BEFORE the first token reaches the client.
 * After the first delta, any failure aborts the stream — the route layer
 * discards partial output and persists nothing (§B4/§B11). The caller's
 * AbortSignal (client disconnect / Stop) propagates to the fetch, which
 * cancels the upstream generation. */
async function geminiStreamOnce(
  apiKey: string, model: string, req: ChatRequest, cb: StreamCallbacks,
): Promise<{ text: string; gotDelta: boolean }> {
  const contents = [
    ...req.history.slice(-20).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: userParts(req) },
  ];
  const signals: AbortSignal[] = [AbortSignal.timeout(timeoutMs() * 2)];
  if (cb.signal) signals.push(cb.signal);
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(req.systemPrompt ? { systemInstruction: { parts: [{ text: req.systemPrompt }] } } : {}),
        ...(generationConfigFor(req) ? { generationConfig: generationConfigFor(req) } : {}),
        contents,
      }),
      signal: AbortSignal.any(signals),
    },
  );
  if (!res.ok || !res.body) {
    let detail = '';
    try {
      const j: any = await res.json();
      detail = String(j?.error?.message || '').slice(0, 300);
    } catch { /* non-JSON error body */ }
    throw new GeminiError(res.status, detail || res.statusText, parseRetryAfter(res));
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let gotDelta = false;
  const handleData = (payload: string) => {
    if (!payload || payload === '[DONE]') return;
    let j: any;
    try { j = JSON.parse(payload); } catch { return; }
    const um = j?.usageMetadata;
    if (um) {
      lastUsage = {
        promptTokens: typeof um.promptTokenCount === 'number' ? um.promptTokenCount : undefined,
        completionTokens: typeof um.candidatesTokenCount === 'number' ? um.candidatesTokenCount : undefined,
        totalTokens: typeof um.totalTokenCount === 'number' ? um.totalTokenCount : undefined,
      };
    }
    const delta = (j?.candidates?.[0]?.content?.parts || []).map((p: any) => p?.text || '').join('');
    if (delta) {
      gotDelta = true;
      text += delta;
      cb.onDelta(delta);
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (line.startsWith('data:')) handleData(line.slice(5).trim());
    }
  }
  const tail = buffer.trim();
  if (tail.startsWith('data:')) handleData(tail.slice(5).trim());
  if (!text.trim()) throw new GeminiError(502, 'Gemini returned an empty reply (the message may have been blocked by safety filters).');
  lastModelUsed = model;
  return { text: text.trim(), gotDelta };
}

async function streamOnKey(
  apiKey: string, req: ChatRequest, cb: StreamCallbacks, attempts: Attempt[], startedAt: number,
): Promise<string> {
  const requested = req.model || process.env.GEMINI_MODEL || workingModel || DEFAULT_MODEL;
  const tried: string[] = [requested];
  let expanded = false;
  let lastError: unknown = null;
  for (let i = 0; i < tried.length && i < MAX_MODELS_PER_REQUEST; i++) {
    const model = tried[i];
    const t0 = Date.now();
    let streamed = false;
    try {
      const out = await geminiStreamOnce(apiKey, model, req, {
        signal: cb.signal,
        onDelta: (d) => { streamed = true; cb.onDelta(d); },
      });
      attempts.push({ model, status: 200, latencyMs: Date.now() - t0 });
      if (model !== requested) console.log(`[chat] stream served by alternative model=${model}`);
      workingModel = model;
      return out.text;
    } catch (e) {
      lastError = e;
      const status = e instanceof GeminiError ? e.status : 'network';
      attempts.push({ model, status, latencyMs: Date.now() - t0 });
      console.log(`[chat] gemini stream model=${model} status=${status} latency=${Date.now() - t0}ms`);
      // Cancellation and post-first-token failures NEVER retry or fall back.
      if (cb.signal?.aborted || streamed) throw e;
      const kind = classify(e);
      if (kind === 'key' || kind === 'fatal') throw e;
      if (Date.now() - startedAt >= REQUEST_DEADLINE_MS) throw e;
      if (!expanded) {
        expanded = true;
        let discovered = discoveredByKey.get(apiKey);
        if (discovered === undefined) {
          discovered = await discoverModels(apiKey);
          discoveredByKey.set(apiKey, discovered);
        }
        for (const c of [...discovered, ...FALLBACK_MODELS]) {
          if (!tried.includes(c)) tried.push(c);
        }
      }
    }
  }
  throw lastError;
}

export const geminiProvider: ChatProvider = {
  name: 'gemini',
  isConfigured: () => getGeminiKeys().length > 0,
  async streamComplete(req: ChatRequest, cb: StreamCallbacks): Promise<string> {
    const keys = getGeminiKeys();
    if (!keys.length) throw new Error('GEMINI_API_KEY is not configured');
    lastUsage = undefined;
    lastModelUsed = null;
    const startedAt = Date.now();
    const attempts: Attempt[] = [];
    let lastError: unknown = null;
    try {
      for (let n = 0; n < keys.length; n++) {
        const idx = (workingKeyIndex + n) % keys.length;
        try {
          const out = await streamOnKey(keys[idx], req, cb, attempts, startedAt);
          if (idx !== workingKeyIndex) workingKeyIndex = idx;
          lastAttempts = attempts;
          console.log(`[chat] gemini stream ok attempts=${attempts.length} latency=${Date.now() - startedAt}ms`);
          return out;
        } catch (e) {
          lastError = e;
          if (cb.signal?.aborted) throw e;
          if (e instanceof GeminiError && KEY_SCOPED.has(e.status) && keys.length > 1) continue;
          throw e;
        }
      }
      throw lastError;
    } catch (e) {
      lastAttempts = attempts;
      if (e instanceof GeminiError) e.attempts = attempts;
      console.log(`[chat] gemini stream FAILED attempts=${attempts.length} latency=${Date.now() - startedAt}ms`);
      throw e;
    }
  },
  async complete(req: ChatRequest): Promise<string> {
    const keys = getGeminiKeys();
    if (!keys.length) throw new Error('GEMINI_API_KEY is not configured');
    lastUsage = undefined;
    lastModelUsed = null;
    const startedAt = Date.now();
    const attempts: Attempt[] = [];
    let lastError: unknown = null;
    try {
      for (let n = 0; n < keys.length; n++) {
        const idx = (workingKeyIndex + n) % keys.length;
        try {
          const out = await completeOnKey(keys[idx], req, attempts, startedAt);
          if (idx !== workingKeyIndex) {
            console.log(`[chat] switched to key #${idx + 1} of ${keys.length}`);
            workingKeyIndex = idx;
          }
          lastAttempts = attempts;
          console.log(`[chat] gemini request ok attempts=${attempts.length} latency=${Date.now() - startedAt}ms`);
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
    } catch (e) {
      lastAttempts = attempts;
      if (e instanceof GeminiError) e.attempts = attempts;
      console.log(`[chat] gemini request FAILED attempts=${attempts.length} latency=${Date.now() - startedAt}ms error=${e instanceof Error ? e.message.slice(0, 160) : String(e)}`);
      throw e;
    }
  },
};

let current: ChatProvider = geminiProvider;
export function getChatProvider(): ChatProvider { return current; }
/** Tests (or a future provider swap) can replace the active provider. */
export function setChatProvider(p: ChatProvider): void { current = p; }
export function aiConfigured(): boolean { return current.isConfigured(); }
