/**
 * Phase 1 — Rate limiting (Phase 0 §B2).
 *
 * Fixed-window, per-minute, IN-MEMORY buckets. Two scopes must BOTH pass:
 * per-user and per-IP (auth endpoints are per-IP only). Bucket loss on
 * restart is explicitly accepted — this is abuse protection, not billing
 * (the daily quota in usage.ts is DB-backed and restart-safe).
 *
 * The single checkLimit(scope, key) interface is the seam: when the
 * deployment ever runs multiple instances, only this module's store
 * changes (DB/Redis), never the call sites. Limit VALUES come from
 * app_config via usage.ts getAiLimits() — read on every check, never
 * cached (§B10), so a Dashboard change applies to the next request.
 */
const buckets = new Map<string, { count: number; resetAt: number }>();

/** Returns true when the request is ALLOWED. limit <= 0 disables the scope. */
export function checkLimit(scope: string, key: string, limitPerMinute: number, now: number = Date.now()): boolean {
  if (!Number.isFinite(limitPerMinute) || limitPerMinute <= 0) return true;
  const bucketKey = `${scope}:${key}`;
  const b = buckets.get(bucketKey);
  if (!b || now >= b.resetAt) {
    buckets.set(bucketKey, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (b.count >= limitPerMinute) return false;
  b.count += 1;
  return true;
}

/** Test hook: forget all buckets. */
export function resetRateLimits(): void {
  buckets.clear();
}
