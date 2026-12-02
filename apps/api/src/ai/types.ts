/**
 * B1 — Unified AI engine types (provider-independent).
 *
 * Every provider adapter speaks THIS language: a normalized request in,
 * a normalized result (text + provider + model actually used + token
 * usage + latency + attempt telemetry) out, and a normalized AiError
 * whose `kind` uses one stable vocabulary across all providers:
 *
 *   temporary_capacity   provider overloaded (e.g. Gemini 503)
 *   quota_or_rate_limit  quota / rate limit exhausted (e.g. 429)
 *   model_unavailable    model retired, restricted or unknown (404)
 *   key_problem          credential invalid/disabled/restricted (400/403)
 *   provider_error       other provider-side 5xx
 *   network_or_unknown   network failure, timeout, or anything else
 *   not_configured       no adapter/credential for the requested provider
 *
 * No type here carries secrets or message content beyond the request
 * itself (which the caller already owns).
 */
import type { AiUsage, Attempt, ChatAttachment } from '../chatProvider.js';

export type { AiUsage, Attempt, ChatAttachment };

export interface AiMessage { role: 'user' | 'assistant'; content: string }

export interface AiRequest {
  systemPrompt: string;
  history: AiMessage[];
  message: string;
  /** Explicit model id (already resolved by the engine for adapters). */
  model?: string | null;
  /** Phase 3: image (vision) / audio (transcription) attachments. */
  attachments?: ChatAttachment[];
  /** Advanced Workspace §8: optional generation controls. Adapters
   *  pass them through only when set (undefined = provider default).
   *  A control is never shown in the UI as working unless the whole
   *  chain (settings -> engine -> adapter) carries it, as here. */
  temperature?: number;
  maxOutputTokens?: number;
}

export interface AiResult {
  text: string;
  provider: string;
  /** The model that actually produced the answer (after any fallback). */
  model: string;
  usage?: AiUsage;
  latencyMs: number;
  attempts: Attempt[];
}

export type AiErrorKind =
  | 'temporary_capacity'
  | 'quota_or_rate_limit'
  | 'model_unavailable'
  | 'key_problem'
  | 'provider_error'
  | 'network_or_unknown'
  | 'not_configured';

export class AiError extends Error {
  kind: AiErrorKind;
  provider: string;
  status?: number;
  attempts: Attempt[];
  constructor(kind: AiErrorKind, provider: string, message: string, opts?: { status?: number; attempts?: Attempt[] }) {
    super(message);
    this.kind = kind;
    this.provider = provider;
    this.status = opts?.status;
    this.attempts = opts?.attempts ?? [];
  }
  /** Temporary failures the caller may honestly ask the user to retry. */
  get temporary(): boolean {
    return this.kind === 'temporary_capacity' || this.kind === 'quota_or_rate_limit';
  }
}

export interface ProviderCapabilities {
  chat: boolean;
  /** Adapter can stream tokens (contract-level; streaming ships later). */
  streaming: boolean;
  vision: boolean;
  tools: boolean;
}

/** The adapter contract every future provider must implement.
 *  An adapter is only registered (and therefore only selectable) when it
 *  exists here — a provider without credentials has NO adapter instance
 *  in the engine's map and can never be routed to. */
export interface ProviderAdapter {
  id: string;
  capabilities: ProviderCapabilities;
  isConfigured(): boolean;
  complete(req: AiRequest): Promise<AiResult>;
  /** Optional streaming (Phase 1). Same normalization contract as
   *  complete(); onDelta receives raw text deltas as they arrive and the
   *  signal aborts the upstream call (client disconnect / Stop). */
  streamComplete?(req: AiRequest, cb: { onDelta: (text: string) => void; signal?: AbortSignal }): Promise<AiResult>;
}
