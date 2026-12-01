/**
 * Phase 2 — Task/capability-aware Router with Auto mode.
 *
 * Decides WHICH model serves a request and records WHY (the reason is
 * persisted on the ai_usage row as routing_reason + route_mode):
 *  - manual: the user (conversation choice) or the agent (its configured
 *    model) picked the model. The router passes it through untouched.
 *  - auto: no explicit choice (or the choice is no longer usable — e.g.
 *    its provider lost verification). The router picks:
 *      · summarization → the cheapest model with VERIFIED pricing and a
 *        verified chat capability among routable providers (an internal
 *        task should never burn a premium model);
 *      · chat → the engine's standard resolution (Owner default → env →
 *        code default), i.e. today's proven default chain.
 * Routing NEVER invents a model: every candidate passes the same
 * registry + Owner-disable + provider-readiness gate as manual picks.
 */
import type { Db } from '../db.js';
import { MODELS } from './registry.js';
import { describeModels, resolveModel } from './engine.js';

export interface RouteDecision {
  model: string;
  mode: 'manual' | 'auto';
  reason: string;
}

export function isModelUsable(db: Db, modelId: string): boolean {
  const described = describeModels(db).find((m) => m.id === modelId);
  if (!described) return true; // unknown legacy id → transport passthrough (engine parity)
  return described.selectable;
}

export function routeRequest(db: Db, input: {
  requestedModel?: string | null;
  taskType: 'chat' | 'summarization' | 'owner_test';
}): RouteDecision {
  const requested = input.requestedModel && input.requestedModel !== 'auto' ? input.requestedModel : null;
  if (requested) {
    if (isModelUsable(db, requested)) {
      return { model: requested, mode: 'manual', reason: 'user_selected' };
    }
    const fallback = routeRequest(db, { taskType: input.taskType });
    return { ...fallback, reason: `auto:requested_unavailable:${requested}` };
  }
  if (input.taskType === 'summarization') {
    const described = describeModels(db).filter(
      (m) => m.selectable && m.verifiedCapabilities.chat && m.pricing,
    );
    if (described.length) {
      const cheapest = [...described].sort(
        (a, b) => (a.pricing!.inputPer1M + a.pricing!.outputPer1M) - (b.pricing!.inputPer1M + b.pricing!.outputPer1M),
      )[0];
      return { model: cheapest.id, mode: 'auto', reason: 'auto:cheapest_verified_for_summarization' };
    }
  }
  return { model: resolveModel(db, null), mode: 'auto', reason: 'auto:default_model' };
}

/** Models the router may pick in Auto mode (for tests/diagnostics). */
export function autoCandidates(db: Db): string[] {
  return describeModels(db).filter((m) => m.selectable).map((m) => m.id);
}
export { MODELS as _MODELS_FOR_TESTS };
