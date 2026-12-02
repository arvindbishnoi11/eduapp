/**
 * Best-effort in-memory rate limiting.
 *
 * Cloudflare Pages Functions may run in many isolates, so this is a per-isolate
 * limiter: it stops abusive loops and replay storms from a single client, and it
 * is the first line of defence — it is not a global quota. Real abuse protection
 * should also use Cloudflare rate-limiting rules on the `/api/*` path.
 */
const buckets = new Map();
const MAX_TRACKED = 5000;

/**
 * @param {string} key    usually `${route}:${uid|ip}`
 * @param {number} limit  requests allowed
 * @param {number} windowMs
 * @returns {{ok:boolean, remaining:number, retryAfterSec:number}}
 */
export function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  if (buckets.size > MAX_TRACKED) {
    for (const [k, v] of buckets) if (now - v.reset > windowMs) buckets.delete(k);
  }
  const bucket = buckets.get(key);
  if (!bucket || now >= bucket.reset) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return { ok: true, remaining: limit - 1, retryAfterSec: Math.ceil(windowMs / 1000) };
  }
  bucket.count++;
  const retryAfterSec = Math.max(1, Math.ceil((bucket.reset - now) / 1000));
  if (bucket.count > limit) return { ok: false, remaining: 0, retryAfterSec };
  return { ok: true, remaining: limit - bucket.count, retryAfterSec };
}

export function consume(key, limit, windowMs, fail) {
  const result = rateLimit(key, limit, windowMs);
  if (!result.ok) {
    const err = fail(`Too many requests. Try again in ${result.retryAfterSec}s.`);
    err.extra = { retryAfterSec: result.retryAfterSec };
    throw err;
  }
  return result;
}

/** Preset budgets. */
export const LIMITS = {
  auth: { limit: 30, window: 60_000 },
  read: { limit: 180, window: 60_000 },
  write: { limit: 40, window: 60_000 },
  heartbeat: { limit: 240, window: 60_000 },
  import: { limit: 12, window: 60_000 },
  redeem: { limit: 10, window: 60_000 },
  test: { limit: 60, window: 60_000 }
};
