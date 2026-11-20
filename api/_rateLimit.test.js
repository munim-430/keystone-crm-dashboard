import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LOGIN_RATE_LIMIT,
  PAGE_SESSION_RATE_LIMIT,
  checkRateLimit,
  clientIp,
  createRateLimiter,
  enforceRateLimit,
  resetRateLimits,
} from './_rateLimit.js';

const IP = { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' };

function fakeRes() {
  return {
    statusCode: 0,
    body: '',
    headers: {},
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = String(value);
    },
    end(chunk) {
      this.body = chunk ?? '';
    },
  };
}

function req(headers = IP) {
  return { method: 'POST', headers };
}

beforeEach(() => resetRateLimits());
afterEach(() => resetRateLimits());

describe('clientIp', () => {
  it('takes the first forwarded address', () => {
    expect(clientIp(req())).toBe('203.0.113.7');
  });

  it('falls back to x-real-ip, then the socket, then a shared unknown bucket', () => {
    expect(clientIp(req({ 'x-real-ip': '198.51.100.4' }))).toBe('198.51.100.4');
    expect(clientIp({ headers: {}, socket: { remoteAddress: '::1' } })).toBe('::1');
    expect(clientIp({ headers: {} })).toBe('unknown');
  });
});

describe('createRateLimiter', () => {
  it('admits exactly the limit inside one fixed window', () => {
    let now = 1_000;
    const limiter = createRateLimiter({ limit: 3, windowMs: 1_000, now: () => now });

    expect(limiter.check('login:1.1.1.1')).toMatchObject({ allowed: true, remaining: 2 });
    expect(limiter.check('login:1.1.1.1')).toMatchObject({ allowed: true, remaining: 1 });
    expect(limiter.check('login:1.1.1.1')).toMatchObject({ allowed: true, remaining: 0 });
    expect(limiter.check('login:1.1.1.1')).toMatchObject({ allowed: false, remaining: 0 });
  });

  it('opens a fresh window when the old one expires, without sleeping', () => {
    let now = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, now: () => now });

    expect(limiter.check('k').allowed).toBe(true);
    expect(limiter.check('k').allowed).toBe(false);

    now = 59_999;
    expect(limiter.check('k').allowed).toBe(false);
    expect(limiter.check('k').retryAfterSeconds).toBe(1);

    now = 60_000;
    expect(limiter.check('k').allowed).toBe(true);
  });

  it('keys each address separately', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, now: () => 0 });

    expect(limiter.check('login:a').allowed).toBe(true);
    expect(limiter.check('login:a').allowed).toBe(false);
    expect(limiter.check('login:b').allowed).toBe(true);
  });

  it('rejects an invalid configuration', () => {
    expect(() => createRateLimiter({ limit: 0, windowMs: 1 })).toThrow(/limit/);
    expect(() => createRateLimiter({ limit: 1, windowMs: 0 })).toThrow(/windowMs/);
  });

  it('stays bounded when many unique keys arrive', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, now: () => 0, maxKeys: 2 });

    limiter.check('login:a');
    limiter.check('login:b');
    limiter.check('login:c');

    expect(limiter.size()).toBe(2);
    // The newest key is admitted; the oldest bucket was evicted.
    expect(limiter.check('login:c').allowed).toBe(false);
  });
});

describe('checkRateLimit', () => {
  it('scopes one client address by route', () => {
    const options = { limit: 1, windowMs: 60_000 };
    const now = () => 0;

    const login = createRateLimiter({ ...options, now });
    const mint = createRateLimiter({ ...options, now });

    expect(checkRateLimit(req(), { ...options, route: 'login', limiter: login }).allowed).toBe(true);
    expect(checkRateLimit(req(), { ...options, route: 'login', limiter: login }).allowed).toBe(false);
    expect(checkRateLimit(req(), { ...options, route: 'session/page', limiter: mint }).allowed).toBe(true);
  });
});

describe('enforceRateLimit', () => {
  it('passes an admitted request through with the remaining count', () => {
    const res = fakeRes();
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000, now: () => 0 });

    expect(enforceRateLimit(req(), res, { ...LOGIN_RATE_LIMIT, limit: 2, limiter })).toBe(true);
    expect(res.statusCode).toBe(0);
    expect(res.headers['x-ratelimit-limit']).toBe('2');
    expect(res.headers['x-ratelimit-remaining']).toBe('1');
  });

  it('answers a refused request with 429, Retry-After and a JSON body', () => {
    const res = fakeRes();
    let now = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 90_000, now: () => now });

    enforceRateLimit(req(), res, { ...LOGIN_RATE_LIMIT, limit: 1, limiter });
    now = 1_000;

    expect(enforceRateLimit(req(), res, { ...LOGIN_RATE_LIMIT, limit: 1, limiter })).toBe(false);
    expect(res.statusCode).toBe(429);
    expect(res.headers['retry-after']).toBe('89');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(res.body)).toEqual({ ok: false, error: 'Too many attempts. Try again later.' });
  });

  it('keeps the two production windows conservative and distinct', () => {
    expect(LOGIN_RATE_LIMIT.route).not.toBe(PAGE_SESSION_RATE_LIMIT.route);
    expect(LOGIN_RATE_LIMIT.limit).toBeLessThanOrEqual(PAGE_SESSION_RATE_LIMIT.limit);
    expect(LOGIN_RATE_LIMIT.windowMs).toBeGreaterThanOrEqual(5 * 60_000);
    expect(PAGE_SESSION_RATE_LIMIT.windowMs).toBeGreaterThanOrEqual(5 * 60_000);
  });
});
