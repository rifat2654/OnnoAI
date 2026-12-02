/**
 * Phase 2 — Anthropic (Claude) adapter for the unified engine.
 *
 * Uses the Messages API (POST /v1/messages, x-api-key + anthropic-version
 * headers). The key is read from ANTHROPIC_API_KEY in server env at call
 * time only. Streaming is not implemented in this adapter yet — the
 * engine's stream path falls back to one whole-text delta, which is the
 * honest behavior (no fake token streaming). Routability still requires
 * the provider-level real-generation verification (ai_provider_state).
 */
import { AiError, type AiRequest, type AiResult, type ProviderAdapter } from './types.js';

const BASE = 'https://api.anthropic.com/v1';
const VERSION = '2023-06-01';

function kindForStatus(status: number): AiError['kind'] {
  if (status === 401 || status === 403) return 'key_problem';
  if (status === 404) return 'model_unavailable';
  if (status === 429) return 'quota_or_rate_limit';
  if (status === 503 || status === 529) return 'temporary_capacity';
  if (status >= 500) return 'provider_error';
  return 'provider_error';
}

export const anthropicAdapter: ProviderAdapter = {
  id: 'anthropic',
  capabilities: { chat: true, streaming: false, vision: true, tools: true },
  isConfigured: () => (process.env.ANTHROPIC_API_KEY ?? '').trim().length > 0,
  async complete(req: AiRequest): Promise<AiResult> {
    const k = (process.env.ANTHROPIC_API_KEY ?? '').trim();
    if (!k) throw new AiError('not_configured', 'anthropic', 'Provider "anthropic" has no API key on the server.');
    const model = req.model ?? '';
    const started = Date.now();
    let resp: Response;
    try {
      resp = await fetch(`${BASE}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': k,
          'anthropic-version': VERSION,
        },
        body: JSON.stringify({
          model,
          max_tokens: typeof req.maxOutputTokens === 'number' ? req.maxOutputTokens : 4096,
          ...(typeof req.temperature === 'number' ? { temperature: req.temperature } : {}),
          ...(req.systemPrompt ? { system: req.systemPrompt } : {}),
          messages: [
            ...req.history.map((m) => ({ role: m.role, content: m.content })),
            {
              role: 'user',
              content: (req.attachments ?? []).some((a) => a.kind === 'image')
                ? [
                    { type: 'text', text: req.message },
                    ...(req.attachments ?? []).filter((a) => a.kind === 'image')
                      .map((a) => ({ type: 'image', source: { type: 'base64', media_type: a.mime, data: a.dataBase64 } })),
                  ]
                : req.message,
            },
          ],
        }),
      });
    } catch (e) {
      throw new AiError('network_or_unknown', 'anthropic', e instanceof Error ? e.message : String(e),
        { attempts: [{ model, status: 'network', latencyMs: Date.now() - started }] });
    }
    const latencyMs = Date.now() - started;
    const attempts = [{ model, status: resp.status, latencyMs }];
    if (!resp.ok) {
      const detail = (await resp.text().catch(() => '')).slice(0, 300);
      throw new AiError(kindForStatus(resp.status), 'anthropic', `anthropic error ${resp.status}: ${detail}`, { status: resp.status, attempts });
    }
    const data = (await resp.json()) as any;
    const text = Array.isArray(data?.content)
      ? data.content.filter((b: any) => b?.type === 'text').map((b: any) => String(b.text ?? '')).join('')
      : '';
    const usage = data?.usage
      ? {
          promptTokens: data.usage.input_tokens,
          completionTokens: data.usage.output_tokens,
          totalTokens: (data.usage.input_tokens ?? 0) + (data.usage.output_tokens ?? 0),
        }
      : undefined;
    return { text, provider: 'anthropic', model: data?.model ?? model, usage, latencyMs, attempts };
  },
};
