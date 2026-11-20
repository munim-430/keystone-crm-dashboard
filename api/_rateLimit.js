// Fixed-window, in-memory rate limiting for the two unauthenticated routes:
// the shared-password sign-in and the page-session mint.
//
// This is per serverless instance. Vercel may run several instances and recycle
// them at will, so the counters are a speed bump, not a durable quota. A
// determined attacker spread over instances or IPs is not stopped here. Durable
// limiting needs Upstash Redis or the Vercel WAF; that is an operator follow-up
// recorded in docs/runbooks/staging.md.
//
// The clock and the bucket store are injectable so tests can advance time
// without sleeping.
import { send } from './_auth.js';

export const LOGIN_RATE_LIMIT = Object.freeze({ route: 'login', limit: 10, windowMs: 15 * 60_000 });
export const PAGE_SESSION_RATE_LIMIT = Object.freeze({ route: 'session/page', limit: 30, windowMs: 15 * 60_000 });

const MAX_KEYS = 10_000;

function header(req, name) {
  const value = req?.headers?.[name];
  return Array.isArray(value) ? value[0] : value;
}

// Vercel sets x-forwarded-for at the edge; the first entry is the client.
// x-real-ip and the socket are fallbacks for `vite dev` and tests. A request
// without any address shares one bucket rather than bypassing the limit.
export function clientIp(req) {
  const forwarded = header(req, 'x-forwarded-for');
  if (typeof forwarded === 'string') {
    const first = forwarded.split(',')[0].trim();
    if (first) return first;
  }
  const real = header(req, 'x-real-ip');
  if (typeof real === 'string' && real.trim()) return real.trim();
  const socket = req?.socket?.remoteAddress || req?.connection?.remoteAddress;
  return typeof socket === 'string' && socket.trim() ? socket.trim() : 'unknown';
}

// A fixed window starts at the first request for a key and does not slide:
// a caller receives at most `limit` requests until `resetAt`, then a new window
// opens. Expired buckets are swept lazily, so the map cannot grow forever.
export function createRateLimiter({ limit, windowMs, now = Date.now, maxKeys = MAX_KEYS } = {}) {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('limit must be a positive integer.');
  if (!Number.isFinite(windowMs) || windowMs < 1) throw new Error('windowMs must be a positive number.');

  const buckets = new Map();

  function dropExpired(nowMs) {
    for (const [key, bucket] of buckets) {
      if (nowMs >= bucket.resetAt) buckets.delete(key);
    }
  }

  function check(key) {
    const nowMs = now();
    let bucket = buckets.get(key);

    if (!bucket || nowMs >= bucket.resetAt) {
      if (buckets.size >= maxKeys) dropExpired(nowMs);
      // Still full after the sweep: evict the oldest window. The limiter stays
      // bounded, and a legitimate caller is more likely to be admitted than a
      // flood of unique keys is to be remembered.
      if (buckets.size >= maxKeys) {
        const oldest = buckets.keys().next().value;
        if (oldest !== undefined) buckets.delete(oldest);
      }
      bucket = { count: 0, resetAt: nowMs + windowMs };
      buckets.set(key, bucket);
    }

    if (bucket.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - nowMs) / 1000)),
        resetAt: bucket.resetAt,
      };
    }

    bucket.count += 1;
    return {
      allowed: true,
      remaining: limit - bucket.count,
      retryAfterSeconds: 0,
      resetAt: bucket.resetAt,
    };
  }

  return {
    check,
    reset: () => buckets.clear(),
    size: () => buckets.size,
  };
}

// One limiter per route, so the sign-in and the page-session mint never share a
// counter. The key is route + client IP; a caller cannot reset the login window
// by asking the session route.
const routeLimiters = new Map();

function limiterFor({ route, limit, windowMs }) {
  let limiter = routeLimiters.get(route);
  if (!limiter) {
    limiter = createRateLimiter({ limit, windowMs });
    routeLimiters.set(route, limiter);
  }
  return limiter;
}

export function checkRateLimit(req, { route, limit, windowMs, limiter } = {}) {
  const active = limiter ?? limiterFor({ route, limit, windowMs });
  const ip = clientIp(req);
  return { ...active.check(`${route}:${ip}`), route, ip };
}

// Returns true when the request may continue. A refused request is answered
// here with a 429, Retry-After and a stable JSON body, so every caller uses the
// same contract.
export function enforceRateLimit(req, res, options = {}) {
  const result = checkRateLimit(req, options);
  if (options.limit) res.setHeader('X-RateLimit-Limit', String(options.limit));
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));

  if (result.allowed) return true;

  res.setHeader('Retry-After', String(result.retryAfterSeconds));
  send(res, 429, { ok: false, error: 'Too many attempts. Try again later.' });
  return false;
}

// Test seam: the module-level limiters otherwise survive between test cases.
export function resetRateLimits() {
  routeLimiters.clear();
}
