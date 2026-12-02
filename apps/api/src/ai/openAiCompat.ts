/**
 * Phase 2 — OpenAI-compatible provider adapters (OpenAI, DeepSeek, Groq,
 * xAI). All four expose the same /chat/completions contract, so one
 * factory builds each adapter; only the base URL, the env key name and
 * the provider id differ.
 *
 * Honesty rules:
 *  - The key is read from process.env AT CALL TIME and lives only in
 *    server env (Railway Variables) — never in code, DB, logs or output.
 *  - isConfigured() is purely "a key exists". A provider becomes ROUTABLE
 *    only after a real generation succeeds (engine + ai_provider_state);
 *    this adapter alone grants nothing.
 *  - Errors are normalized into the shared AiError vocabulary; attempts
 *    telemetry records model + HTTP status + latency (never content).
 */
import { AiError, type AiRequest, type AiResult, type ProviderAdapter } from './types.js';

export interface OpenAiCompatSpec {
  id: string;
  baseUrl: string;
  envKey: string;
  capabilities: ProviderAdapter['capabilities'];
}

function kindForStatus(status: number): AiError['kind'] {
  if (status === 401 || status === 403) return 'key_problem';
  if (status === 404) return 'model_unavailable';
  if (status === 429) return 'quota_or_rate_limit';
  if (status === 503) return 'temporary_capacity';
  if (status >= 500) return 'provider_error';
  return 'provider_error';
}

export function createOpenAiCompatAdapter(spec: OpenAiCompatSpec): ProviderAdapter {
  const key = () => (process.env[spec.envKey] ?? '').trim();
  const messages = (req: AiRequest) => {
    const images = (req.attachments ?? []).filter((a) => a.kind === 'image');
    const userContent: unknown = images.length
      ? [
          { type: 'text', text: req.message },
          ...images.map((a) => ({ type: 'image_url', image_url: { url: `data:${a.mime};base64,${a.dataBase64}` } })),
        ]
      : req.message;
    return [
      ...(req.systemPrompt ? [{ role: 'system', content: req.systemPrompt }] : []),
      ...req.history.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: userContent },
    ];
  };
  return {
    id: spec.id,
    capabilities: spec.capabilities,
    isConfigured: () => key().length > 0,
    async complete(req: AiRequest): Promise<AiResult> {
      const k = key();
      if (!k) throw new AiError('not_configured', spec.id, `Provider "${spec.id}" has no API key on the server.`);
      const model = req.model ?? '';
      const started = Date.now();
      let resp: Response;
      try {
        resp = await fetch(`${spec.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${k}` },
          body: JSON.stringify({ model, messages: messages(req), ...(typeof req.temperature === 'number' ? { temperature: req.temperature } : {}), ...(typeof req.maxOutputTokens === 'number' ? { max_tokens: req.maxOutputTokens } : {}) }),
        });
      } catch (e) {
        throw new AiError('network_or_unknown', spec.id, e instanceof Error ? e.message : String(e),
          { attempts: [{ model, status: 'network', latencyMs: Date.now() - started }] });
      }
      const latencyMs = Date.now() - started;
      const attempts = [{ model, status: resp.status, latencyMs }];
      if (!resp.ok) {
        const detail = (await resp.text().catch(() => '')).slice(0, 300);
        throw new AiError(kindForStatus(resp.status), spec.id, `${spec.id} error ${resp.status}: ${detail}`, { status: resp.status, attempts });
      }
      const data = (await resp.json()) as any;
      const text = String(data?.choices?.[0]?.message?.content ?? '');
      const usage = data?.usage
        ? { promptTokens: data.usage.prompt_tokens, completionTokens: data.usage.completion_tokens, totalTokens: data.usage.total_tokens }
        : undefined;
      return { text, provider: spec.id, model: data?.model ?? model, usage, latencyMs, attempts };
    },
    async streamComplete(req: AiRequest, cb: { onDelta: (text: string) => void; signal?: AbortSignal }): Promise<AiResult> {
      const k = key();
      if (!k) throw new AiError('not_configured', spec.id, `Provider "${spec.id}" has no API key on the server.`);
      const model = req.model ?? '';
      const started = Date.now();
      let resp: Response;
      try {
        resp = await fetch(`${spec.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${k}` },
          body: JSON.stringify({ model, messages: messages(req), stream: true, stream_options: { include_usage: true }, ...(typeof req.temperature === 'number' ? { temperature: req.temperature } : {}), ...(typeof req.maxOutputTokens === 'number' ? { max_tokens: req.maxOutputTokens } : {}) }),
          signal: cb.signal,
        });
      } catch (e) {
        if (cb.signal?.aborted) throw e;
        throw new AiError('network_or_unknown', spec.id, e instanceof Error ? e.message : String(e),
          { attempts: [{ model, status: 'network', latencyMs: Date.now() - started }] });
      }
      const attempts = [{ model, status: resp.status, latencyMs: Date.now() - started }];
      if (!resp.ok || !resp.body) {
        const detail = (await resp.text().catch(() => '')).slice(0, 300);
        throw new AiError(kindForStatus(resp.status), spec.id, `${spec.id} error ${resp.status}: ${detail}`, { status: resp.status, attempts });
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let full = '';
      let usage: AiResult['usage'];
      let modelUsed = model;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, idx).trim();
            buffer = buffer.slice(idx + 1);
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (payload === '[DONE]') continue;
            try {
              const json = JSON.parse(payload);
              const delta = json?.choices?.[0]?.delta?.content;
              if (typeof delta === 'string' && delta) { full += delta; cb.onDelta(delta); }
              if (json?.model) modelUsed = json.model;
              if (json?.usage) {
                usage = { promptTokens: json.usage.prompt_tokens, completionTokens: json.usage.completion_tokens, totalTokens: json.usage.total_tokens };
              }
            } catch { /* keep-alive / partial line — skip */ }
          }
        }
      } catch (e) {
        if (cb.signal?.aborted) throw e;
        throw new AiError('network_or_unknown', spec.id, e instanceof Error ? e.message : String(e), { attempts });
      }
      return { text: full, provider: spec.id, model: modelUsed, usage, latencyMs: Date.now() - started, attempts };
    },
  };
}

const FULL: ProviderAdapter['capabilities'] = { chat: true, streaming: true, vision: true, tools: true };
const TEXT: ProviderAdapter['capabilities'] = { chat: true, streaming: true, vision: false, tools: true };

export const openaiAdapter = createOpenAiCompatAdapter({ id: 'openai', baseUrl: 'https://api.openai.com/v1', envKey: 'OPENAI_API_KEY', capabilities: FULL });
export const deepseekAdapter = createOpenAiCompatAdapter({ id: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', envKey: 'DEEPSEEK_API_KEY', capabilities: TEXT });
export const groqAdapter = createOpenAiCompatAdapter({ id: 'groq', baseUrl: 'https://api.groq.com/openai/v1', envKey: 'GROQ_API_KEY', capabilities: TEXT });
export const xaiAdapter = createOpenAiCompatAdapter({ id: 'xai', baseUrl: 'https://api.x.ai/v1', envKey: 'XAI_API_KEY', capabilities: FULL });
