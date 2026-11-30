/**
 * B1 — Central Model Registry.
 *
 * The catalog of record for providers and models: provider, model ID,
 * capabilities, context limits, pricing metadata (only where verified —
 * otherwise null, never invented), lifecycle status and measured
 * availability. Owner overrides (enable/disable + default) live in the
 * `ai_model_config` DB table and are merged by the engine — the catalog
 * itself is code, versioned and testable.
 *
 * Selection rules enforced with the engine:
 *  - A model is SELECTABLE as a primary only when its catalog status is
 *    'active' AND the Owner has not disabled it AND its provider has a
 *    registered adapter that is configured.
 *  - 'restricted' models (e.g. the Gemini 2.5 series, which Google blocks
 *    for new projects) and 'legacy' models can never be selected as a
 *    primary. They remain reachable only inside the Gemini transport's
 *    own fallback walk, which is unchanged.
 *  - Future providers (OpenAI, Anthropic, DeepSeek, Groq) are listed as
 *    'not_connected' with NO models and NO adapter: they cannot be
 *    selected or routed to until a real adapter + credentials exist
 *    (roadmap B6, one provider at a time, Owner-provided key required).
 */
import type { ProviderCapabilities } from './types.js';

export interface ProviderInfo {
  id: string;
  displayName: string;
  /** 'connected' = adapter registered in the engine; otherwise unusable. */
  status: 'connected' | 'not_connected';
}

export const PROVIDERS: ProviderInfo[] = [
  { id: 'gemini', displayName: 'Google Gemini', status: 'connected' },
  { id: 'openai', displayName: 'OpenAI', status: 'not_connected' },
  { id: 'anthropic', displayName: 'Anthropic Claude', status: 'not_connected' },
  { id: 'deepseek', displayName: 'DeepSeek', status: 'not_connected' },
  { id: 'groq', displayName: 'Groq', status: 'not_connected' },
];

export interface ModelInfo {
  id: string;
  provider: string;
  displayName: string;
  capabilities: ProviderCapabilities;
  contextWindow: number | null;
  maxOutputTokens: number | null;
  /** USD per 1M tokens; null when not verified — never guessed. */
  pricing: { inputPer1M: number; outputPer1M: number; note?: string } | null;
  /** active = current supported model; restricted = provider blocks it
   *  for this class of project; legacy = superseded, fallback-only. */
  status: 'active' | 'restricted' | 'legacy';
  /** Measured operational availability (informational; engine selection
   *  is governed by status + Owner overrides, not by this field). */
  availability: 'available' | 'degraded';
}

const FLASH_CAPS: ProviderCapabilities = { chat: true, streaming: true, vision: true, tools: true };

export const MODELS: ModelInfo[] = [
  {
    id: 'gemini-3.5-flash-lite', provider: 'gemini', displayName: 'Gemini 3.5 Flash-Lite',
    capabilities: FLASH_CAPS, contextWindow: 1048576, maxOutputTokens: 65536,
    pricing: { inputPer1M: 0.30, outputPer1M: 2.50 },
    status: 'active', availability: 'available',
  },
  {
    id: 'gemini-3.8-flash', provider: 'gemini', displayName: 'Gemini 3.8 Flash',
    capabilities: FLASH_CAPS, contextWindow: 1048576, maxOutputTokens: 65536,
    pricing: { inputPer1M: 0.75, outputPer1M: 3.75, note: 'Introductory pricing through 2026-12-31; then $1.50 / $7.50.' },
    status: 'active', availability: 'degraded', // prolonged Google-side capacity outage measured 2026-11-30
  },
  {
    id: 'gemini-3.6-flash', provider: 'gemini', displayName: 'Gemini 3.6 Flash',
    capabilities: FLASH_CAPS, contextWindow: null, maxOutputTokens: null,
    pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'gemini-3.5-flash', provider: 'gemini', displayName: 'Gemini 3.5 Flash',
    capabilities: FLASH_CAPS, contextWindow: null, maxOutputTokens: null,
    pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'gemini-3.1-flash-lite', provider: 'gemini', displayName: 'Gemini 3.1 Flash-Lite',
    capabilities: FLASH_CAPS, contextWindow: null, maxOutputTokens: null,
    pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'gemini-2.5-flash', provider: 'gemini', displayName: 'Gemini 2.5 Flash',
    capabilities: FLASH_CAPS, contextWindow: 1048576, maxOutputTokens: 65536,
    pricing: null, status: 'restricted', availability: 'available', // 404 for new projects (Google policy, 2026-09-18)
  },
  {
    id: 'gemini-2.5-flash-lite', provider: 'gemini', displayName: 'Gemini 2.5 Flash-Lite',
    capabilities: FLASH_CAPS, contextWindow: 1048576, maxOutputTokens: 65536,
    pricing: null, status: 'restricted', availability: 'available',
  },
  {
    id: 'gemini-2.0-flash', provider: 'gemini', displayName: 'Gemini 2.0 Flash',
    capabilities: FLASH_CAPS, contextWindow: 1048576, maxOutputTokens: 8192,
    pricing: null, status: 'legacy', availability: 'available',
  },
  {
    id: 'gemini-1.5-flash', provider: 'gemini', displayName: 'Gemini 1.5 Flash',
    capabilities: FLASH_CAPS, contextWindow: 1048576, maxOutputTokens: 8192,
    pricing: null, status: 'legacy', availability: 'available',
  },
];

/** Code default primary. GEMINI_MODEL env and the Owner's DB default both
 *  outrank it (engine resolution order). */
export const CODE_DEFAULT_MODEL = 'gemini-3.5-flash-lite';

export function getModel(id: string | null | undefined): ModelInfo | null {
  if (!id) return null;
  return MODELS.find((m) => m.id === id) ?? null;
}
export function getProvider(id: string): ProviderInfo | null {
  return PROVIDERS.find((p) => p.id === id) ?? null;
}
export function listModels(): ModelInfo[] { return [...MODELS]; }
export function listProviders(): ProviderInfo[] { return [...PROVIDERS]; }
