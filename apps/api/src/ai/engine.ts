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
import { listAiModelConfig, getAiDefaultModel } from '../db.js';
import { MODELS, CODE_DEFAULT_MODEL, getModel } from './registry.js';
import { geminiAdapter } from './geminiAdapter.js';
import { AiError, type AiRequest, type AiResult, type ProviderAdapter } from './types.js';

const ADAPTERS: Record<string, ProviderAdapter> = {
  gemini: geminiAdapter,
  // B6+: openai / anthropic / deepseek / groq adapters register here,
  // one at a time, each only with its own Owner-provided credentials.
};

export function getAdapter(providerId: string): ProviderAdapter | null {
  return ADAPTERS[providerId] ?? null;
}

function disabledSet(db: Db): Set<string> {
  return new Set(listAiModelConfig(db).filter((r) => r.enabled === 0).map((r) => r.model_id));
}

function candidateUsable(db: Db, disabled: Set<string>, candidate: string): boolean {
  const info = getModel(candidate);
  if (!info) return true; // unknown id → legacy passthrough (transport protects)
  if (info.status !== 'active') return false;
  if (disabled.has(candidate)) return false;
  if (!ADAPTERS[info.provider]) return false; // provider not connected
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
    if (m.status === 'active' && !disabled.has(m.id) && ADAPTERS[m.provider]) return m.id;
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
  });
}

/** Streaming twin of engineComplete (Phase 1). Falls back to a single
 *  whole-text delta when the adapter has no streaming implementation. */
export async function engineStream(
  db: Db,
  req: EngineRequest & { onDelta: (text: string) => void; signal?: AbortSignal },
): Promise<AiResult> {
  const { adapter, model } = resolveAdapter(db, req.agentModel);
  const aiReq = { systemPrompt: req.systemPrompt, history: req.history, message: req.message, model };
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
      selectable: m.status === 'active' && enabled && !!ADAPTERS[m.provider],
      adapterRegistered: !!ADAPTERS[m.provider],
    };
  });
}
