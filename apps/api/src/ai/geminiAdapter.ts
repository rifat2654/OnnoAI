/**
 * B1 — Gemini adapter for the unified engine.
 *
 * This is a thin normalization shell over the EXISTING Gemini transport
 * (src/chatProvider.ts): discovery, key rotation, bounded retries,
 * backoff, fallback walk and telemetry all remain exactly as built and
 * production-verified. The adapter only translates:
 *   AiRequest  → ChatRequest (transport)
 *   text + transport telemetry → AiResult (model used, usage, attempts)
 *   transport errors → AiError with the normalized kind vocabulary
 *
 * It delegates through getChatProvider(), so the existing test hook
 * (setChatProvider) keeps working unchanged.
 */
import {
  getChatProvider, getLastAttempts, getLastUsage, getLastModelUsed,
  classifyAiError, GeminiError,
} from '../chatProvider.js';
import { AiError, type AiRequest, type AiResult, type ProviderAdapter } from './types.js';

function toAiError(e: unknown): AiError {
  const kind = classifyAiError(e) as AiError['kind'];
  const attempts = (Array.isArray((e as any)?.attempts) ? (e as any).attempts : getLastAttempts()) as AiResult['attempts'];
  return new AiError(kind, 'gemini', e instanceof Error ? e.message : String(e), {
    status: e instanceof GeminiError ? e.status : undefined,
    attempts,
  });
}

export const geminiAdapter: ProviderAdapter = {
  id: 'gemini',
  capabilities: { chat: true, streaming: true, vision: true, tools: true },
  isConfigured: () => getChatProvider().isConfigured(),
  async streamComplete(req: AiRequest, cb: { onDelta: (text: string) => void; signal?: AbortSignal }): Promise<AiResult> {
    const provider = getChatProvider();
    const started = Date.now();
    try {
      let text: string;
      if (provider.streamComplete) {
        text = await provider.streamComplete(
          { systemPrompt: req.systemPrompt, history: req.history, message: req.message, model: req.model ?? null, attachments: req.attachments, temperature: req.temperature, maxOutputTokens: req.maxOutputTokens },
          cb,
        );
      } else {
        // Provider without streaming: one whole-text delta (the route's
        // non-stream fallback shape) — behavior stays honest either way.
        text = await provider.complete({
          systemPrompt: req.systemPrompt, history: req.history, message: req.message, model: req.model ?? null, attachments: req.attachments, temperature: req.temperature, maxOutputTokens: req.maxOutputTokens,
        });
        if (text) cb.onDelta(text);
      }
      const attempts = getLastAttempts();
      const modelUsed = getLastModelUsed()
        ?? [...attempts].reverse().find((a) => a.status === 200)?.model
        ?? req.model
        ?? 'unknown';
      return { text, provider: 'gemini', model: modelUsed, usage: getLastUsage(), latencyMs: Date.now() - started, attempts };
    } catch (e) {
      throw toAiError(e);
    }
  },
  async complete(req: AiRequest): Promise<AiResult> {
    const provider = getChatProvider();
    const started = Date.now();
    try {
      const text = await provider.complete({
        systemPrompt: req.systemPrompt,
        history: req.history,
        message: req.message,
        model: req.model ?? null,
        attachments: req.attachments,
        temperature: req.temperature,
        maxOutputTokens: req.maxOutputTokens,
      });
      const attempts = getLastAttempts();
      const modelUsed = getLastModelUsed()
        ?? [...attempts].reverse().find((a) => a.status === 200)?.model
        ?? req.model
        ?? 'unknown';
      return {
        text,
        provider: 'gemini',
        model: modelUsed,
        usage: getLastUsage(),
        latencyMs: Date.now() - started,
        attempts,
      };
    } catch (e) {
      throw toAiError(e);
    }
  },
};
