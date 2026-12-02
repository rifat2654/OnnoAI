/**
 * B1 — Unified AI engine: the single entry point the API uses for AI.
 *
 * Responsibilities (and ONLY these — usage persistence is B2, credits
 * are B3, the Owner Control Center UI is B4):
 *  1. Model resolution. Primary model = first usable candidate of:
 *       agent's own model → Owner's DB default → GEMINI_MODEL env →
 *       code default (registry CODE_DEFAULT_MODEL).
 *     A candidate that the registry knows to be unavailable (status not
 *     'active', Owner-disabled, or provider without an adapter) is
 *     SKIPPED — unavailable/incompatible models can never be selected.
 *     An unknown id (legacy agent string) passes through to the Gemini
 *     transport, whose discovery/fallback walk protects the call —
 *     exactly the pre-B1 behavior.
 *  2. Adapter routing. Only providers with a registered adapter exist
 *     in ADAPTERS. A provider without credentials has no adapter and
 *     can never be routed to.
 *  3. Normalization. Results and errors cross this boundary only in the
 *     unified AiResult / AiError shapes.
 */
import type { Db } from '../db.js';
import { listAiModelConfig, getAiDefaultModel, getProviderState } from '../db.js';
import { MODELS, PROVIDERS, CODE_DEFAULT_MODEL, getModel } from './registry.js';
import { geminiAdapter } from './geminiAdapter.js';
import { openaiAdapter, deepseekAdapter, groqAdapter, xaiAdapter } from './openAiCompat.js';
import { anthropicAdapter } from './anthropicAdapter.js';
import { AiError, type AiRequest, type AiResult, type ProviderAdapter } from './types.js';

const ADAPTERS: Record<string, ProviderAdapter> = {
  gemini: geminiAdapter,
  openai: openaiAdapter,
  anthropic: anthropicAdapter,
  deepseek: deepseekAdapter,
  groq: groqAdapter,
  xai: xaiAdapter,
};

export function getAdapter(providerId: string): ProviderAdapter | null {
  return ADAPTERS[providerId] ?? null;
}

export type ProviderRuntimeState = 'verified' | 'key_present_unverified' | 'not_configured' | 'no_adapter';

/** Phase 2 routability gate. A provider is routable only when an adapter
 *  is registered, its server-side key exists, AND it has passed a REAL
 *  generation verification. Gemini is the standing exception: its key +
 *  generation path were verified in production on 2026-11-30 (Dashboard
 *  test + live agent chats), so configured ⇒ verified for gemini. */
export function providerRuntimeState(db: Db, providerId: string): ProviderRuntimeState {
  const adapter = ADAPTERS[providerId];
  if (!adapter) return 'no_adapter';
  if (!adapter.isConfigured()) return 'not_configured';
  if (providerId === 'gemini') return 'verified';
  const st = getProviderState(db, providerId);
  return st?.verified_at ? 'verified' : 'key_present_unverified';
}

export function providerReady(db: Db, providerId: string): boolean {
  return providerRuntimeState(db, providerId) === 'verified';
}

/** Owner-facing per-provider status for the Control Center. */
export function describeProviders(db: Db) {
  return PROVIDERS.map((p) => {
    const state = providerRuntimeState(db, p.id);
    const st = getProviderState(db, p.id);
    return {
      id: p.id,
      displayName: p.displayName,
      /** Static catalog status (B1 field, kept for compatibility). */
      status: p.status,
      adapterRegistered: !!ADAPTERS[p.id],
      configured: !!ADAPTERS[p.id]?.isConfigured(),
      state,
      verifiedAt: p.id === 'gemini' ? null : (st?.verified_at ?? null),
      verifiedModel: p.id === 'gemini' ? null : (st?.verified_model ?? null),
      lastError: st?.last_error ?? null,
      models: MODELS.filter((m) => m.provider === p.id).map((m) => m.id),
    };
  });
}

function disabledSet(db: Db): Set<string> {
  return new Set(listAiModelConfig(db).filter((r) => r.enabled === 0).map((r) => r.model_id));
}

function candidateUsable(db: Db, disabled: Set<string>, candidate: string): boolean {
  const info = getModel(candidate);
  if (!info) return true; // unknown id → legacy passthrough (transport protects)
  if (info.status !== 'active') return false;
  if (disabled.has(candidate)) return false;
  if (!providerReady(db, info.provider)) return false; // adapter + key + verified
  return true;
}

/** Resolve the effective primary model for a call. */
export function resolveModel(db: Db, agentModel?: string | null): string {
  const disabled = disabledSet(db);
  const chain: (string | null | undefined)[] = [
    agentModel,
    getAiDefaultModel(db),
    process.env.GEMINI_MODEL,
    CODE_DEFAULT_MODEL,
  ];
  for (const c of chain) {
    if (c && candidateUsable(db, disabled, c)) return c;
  }
  for (const m of MODELS) {
    if (m.status === 'active' && !disabled.has(m.id) && providerReady(db, m.provider)) return m.id;
  }
  return CODE_DEFAULT_MODEL;
}

/** True when at least one registered adapter is configured. */
export function engineConfigured(): boolean {
  return Object.values(ADAPTERS).some((a) => a.isConfigured());
}

export interface EngineRequest extends Omit<AiRequest, 'model'> {
  /** The agent's own model preference, if any (resolution input). */
  agentModel?: string | null;
}

function resolveAdapter(db: Db, agentModel?: string | null): { adapter: ProviderAdapter; model: string } {
  const model = resolveModel(db, agentModel);
  const info = getModel(model);
  const adapter = ADAPTERS[info?.provider ?? 'gemini'];
  if (!adapter) {
    throw new AiError('not_configured', info?.provider ?? 'unknown',
      `No adapter is registered for provider "${info?.provider ?? 'unknown'}".`);
  }
  if (!adapter.isConfigured()) {
    throw new AiError('not_configured', adapter.id,
      `Provider "${adapter.id}" is not configured (no credentials on the server).`);
  }
  return { adapter, model };
}

export async function engineComplete(db: Db, req: EngineRequest): Promise<AiResult> {
  const { adapter, model } = resolveAdapter(db, req.agentModel);
  return adapter.complete({
    systemPrompt: req.systemPrompt,
    history: req.history,
    message: req.message,
    model,
    attachments: req.attachments,
    temperature: req.temperature,
    maxOutputTokens: req.maxOutputTokens,
  });
}

/** Streaming twin of engineComplete (Phase 1). Falls back to a single
 *  whole-text delta when the adapter has no streaming implementation. */
export async function engineStream(
  db: Db,
  req: EngineRequest & { onDelta: (text: string) => void; signal?: AbortSignal },
): Promise<AiResult> {
  const { adapter, model } = resolveAdapter(db, req.agentModel);
  const aiReq = { systemPrompt: req.systemPrompt, history: req.history, message: req.message, model, attachments: req.attachments, temperature: req.temperature, maxOutputTokens: req.maxOutputTokens };
  if (adapter.streamComplete) {
    return adapter.streamComplete(aiReq, { onDelta: req.onDelta, signal: req.signal });
  }
  const result = await adapter.complete(aiReq);
  if (result.text) req.onDelta(result.text);
  return result;
}

/** Owner-facing merged view: catalog + Owner overrides + effective flags. */
export function describeModels(db: Db) {
  const cfg = new Map(listAiModelConfig(db).map((r) => [r.model_id, r]));
  return MODELS.map((m) => {
    const row = cfg.get(m.id);
    const enabled = (row?.enabled ?? 1) === 1;
    return {
      ...m,
      enabled,
      isDefault: (row?.is_default ?? 0) === 1,
      selectable: m.status === 'active' && enabled && providerReady(db, m.provider),
      adapterRegistered: !!ADAPTERS[m.provider],
      providerState: providerRuntimeState(db, m.provider),
    };
  });
}
