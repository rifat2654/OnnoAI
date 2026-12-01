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
 *  - Phase 2: OpenAI, Anthropic, DeepSeek, Groq and xAI have real
 *    adapters registered and DECLARED model catalogs, but a provider is
 *    routable only when its server-side key exists AND it has passed a
 *    real generation verification (ai_provider_state). Until then it
 *    reports "Not Configured" / "Not Verified" and its models can never
 *    be selected — the catalog alone grants nothing.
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
  { id: 'xai', displayName: 'xAI Grok', status: 'not_connected' },
];

export interface ModelInfo {
  id: string;
  provider: string;
  displayName: string;
  /** DECLARED capabilities: what the provider's model supports in
   *  principle. Never used for routing decisions on its own. */
  capabilities: ProviderCapabilities;
  /** VERIFIED capabilities (Phase 2 split, Phase 0 audit finding): what
   *  Onno has actually proven through its own stack — a real call via
   *  our adapter. Routing and user-facing claims use ONLY this set. */
  verifiedCapabilities: ProviderCapabilities;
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
/** Gemini through Onno's stack: chat is production-proven (2026-11-30)
 *  and streaming is implemented + integration-tested (Phase 1). Vision
 *  and tools are declared by the models but NOT yet verified through
 *  Onno — Phase 3 verifies vision; tools arrive with the tool runtime. */
const GEMINI_VERIFIED: ProviderCapabilities = { chat: true, streaming: true, vision: false, tools: false };
const UNVERIFIED: ProviderCapabilities = { chat: false, streaming: false, vision: false, tools: false };

export const MODELS: ModelInfo[] = [
  {
    id: 'gemini-3.5-flash-lite', provider: 'gemini', displayName: 'Gemini 3.5 Flash-Lite',
    capabilities: FLASH_CAPS, verifiedCapabilities: GEMINI_VERIFIED, contextWindow: 1048576, maxOutputTokens: 65536,
    pricing: { inputPer1M: 0.30, outputPer1M: 2.50 },
    status: 'active', availability: 'available',
  },
  {
    id: 'gemini-3.8-flash', provider: 'gemini', displayName: 'Gemini 3.8 Flash',
    capabilities: FLASH_CAPS, verifiedCapabilities: GEMINI_VERIFIED, contextWindow: 1048576, maxOutputTokens: 65536,
    pricing: { inputPer1M: 0.75, outputPer1M: 3.75, note: 'Introductory pricing through 2026-12-31; then $1.50 / $7.50.' },
    status: 'active', availability: 'degraded', // prolonged Google-side capacity outage measured 2026-11-30
  },
  {
    id: 'gemini-3.6-flash', provider: 'gemini', displayName: 'Gemini 3.6 Flash',
    capabilities: FLASH_CAPS, verifiedCapabilities: GEMINI_VERIFIED, contextWindow: null, maxOutputTokens: null,
    pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'gemini-3.5-flash', provider: 'gemini', displayName: 'Gemini 3.5 Flash',
    capabilities: FLASH_CAPS, verifiedCapabilities: GEMINI_VERIFIED, contextWindow: null, maxOutputTokens: null,
    pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'gemini-3.1-flash-lite', provider: 'gemini', displayName: 'Gemini 3.1 Flash-Lite',
    capabilities: FLASH_CAPS, verifiedCapabilities: GEMINI_VERIFIED, contextWindow: null, maxOutputTokens: null,
    pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'gemini-2.5-flash', provider: 'gemini', displayName: 'Gemini 2.5 Flash',
    capabilities: FLASH_CAPS, verifiedCapabilities: GEMINI_VERIFIED, contextWindow: 1048576, maxOutputTokens: 65536,
    pricing: null, status: 'restricted', availability: 'available', // 404 for new projects (Google policy, 2026-09-18)
  },
  {
    id: 'gemini-2.5-flash-lite', provider: 'gemini', displayName: 'Gemini 2.5 Flash-Lite',
    capabilities: FLASH_CAPS, verifiedCapabilities: GEMINI_VERIFIED, contextWindow: 1048576, maxOutputTokens: 65536,
    pricing: null, status: 'restricted', availability: 'available',
  },
  {
    id: 'gemini-2.0-flash', provider: 'gemini', displayName: 'Gemini 2.0 Flash',
    capabilities: FLASH_CAPS, verifiedCapabilities: GEMINI_VERIFIED, contextWindow: 1048576, maxOutputTokens: 8192,
    pricing: null, status: 'legacy', availability: 'available',
  },
  {
    id: 'gemini-1.5-flash', provider: 'gemini', displayName: 'Gemini 1.5 Flash',
    capabilities: FLASH_CAPS, verifiedCapabilities: GEMINI_VERIFIED, contextWindow: 1048576, maxOutputTokens: 8192,
    pricing: null, status: 'legacy', availability: 'available',
  },
];

/* ---- Phase 2 provider catalogs ---------------------------------------
 * Adapters for these providers are registered in the engine, but a model
 * here is DECLARED only: pricing is null (never invented), context
 * windows are null (recorded only when verified), and every capability
 * is unverified until the provider passes a REAL generation test with
 * the Owner's key (ai_provider_state). Until then the provider reports
 * "Not Configured" / "Not Verified" and none of these models can be
 * selected or routed to. Model IDs are the providers' documented public
 * IDs at catalog time; the verification call proves or refutes them. */
const TEXT_CAPS: ProviderCapabilities = { chat: true, streaming: true, vision: false, tools: true };
const VISION_CAPS: ProviderCapabilities = { chat: true, streaming: true, vision: true, tools: true };

MODELS.push(
  {
    id: 'gpt-4o-mini', provider: 'openai', displayName: 'GPT-4o mini',
    capabilities: VISION_CAPS, verifiedCapabilities: UNVERIFIED,
    contextWindow: null, maxOutputTokens: null, pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'gpt-4o', provider: 'openai', displayName: 'GPT-4o',
    capabilities: VISION_CAPS, verifiedCapabilities: UNVERIFIED,
    contextWindow: null, maxOutputTokens: null, pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'claude-sonnet-4-5', provider: 'anthropic', displayName: 'Claude Sonnet 4.5',
    capabilities: VISION_CAPS, verifiedCapabilities: UNVERIFIED,
    contextWindow: null, maxOutputTokens: null, pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'claude-haiku-4-5', provider: 'anthropic', displayName: 'Claude Haiku 4.5',
    capabilities: VISION_CAPS, verifiedCapabilities: UNVERIFIED,
    contextWindow: null, maxOutputTokens: null, pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'deepseek-chat', provider: 'deepseek', displayName: 'DeepSeek Chat',
    capabilities: TEXT_CAPS, verifiedCapabilities: UNVERIFIED,
    contextWindow: null, maxOutputTokens: null, pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'deepseek-reasoner', provider: 'deepseek', displayName: 'DeepSeek Reasoner',
    capabilities: { chat: true, streaming: true, vision: false, tools: false }, verifiedCapabilities: UNVERIFIED,
    contextWindow: null, maxOutputTokens: null, pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'llama-3.3-70b-versatile', provider: 'groq', displayName: 'Llama 3.3 70B (Groq)',
    capabilities: TEXT_CAPS, verifiedCapabilities: UNVERIFIED,
    contextWindow: null, maxOutputTokens: null, pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'llama-3.1-8b-instant', provider: 'groq', displayName: 'Llama 3.1 8B Instant (Groq)',
    capabilities: TEXT_CAPS, verifiedCapabilities: UNVERIFIED,
    contextWindow: null, maxOutputTokens: null, pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'grok-4', provider: 'xai', displayName: 'Grok 4',
    capabilities: VISION_CAPS, verifiedCapabilities: UNVERIFIED,
    contextWindow: null, maxOutputTokens: null, pricing: null, status: 'active', availability: 'available',
  },
  {
    id: 'grok-3-mini', provider: 'xai', displayName: 'Grok 3 Mini',
    capabilities: TEXT_CAPS, verifiedCapabilities: UNVERIFIED,
    contextWindow: null, maxOutputTokens: null, pricing: null, status: 'active', availability: 'available',
  },
);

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
