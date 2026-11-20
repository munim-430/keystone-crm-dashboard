import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLoginHandler } from './login.js';
import { LOGIN_RATE_LIMIT, resetRateLimits } from './_rateLimit.js';

const ENV_KEYS = ['DASHBOARD_PASSWORD', 'SESSION_SECRET'];
const saved = {};

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  process.env.DASHBOARD_PASSWORD = 'test-password';
  delete process.env.SESSION_SECRET;
  resetRateLimits();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  resetRateLimits();
});

function request(password, { ip = '198.51.100.20', method = 'POST' } = {}) {
  return {
    method,
    url: '/api/login',
    headers: { 'x-forwarded-for': ip },
    body: { password },
  };
}

function fakeRes() {
  return {
    statusCode: 0,
    body: '',
    headers: {},
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value;
    },
    end(chunk) {
      this.body = chunk ?? '';
    },
  };
}

async function call(handler, req) {
  const res = fakeRes();
  await handler(req, res);
  return { res, body: res.body ? JSON.parse(res.body) : null };
}

describe('POST /api/login', () => {
  it('rejects a wrong password without setting a cookie', async () => {
    const handler = createLoginHandler({ delayMs: 0 });
    const { res, body } = await call(handler, request('wrong'));

    expect(res.statusCode).toBe(401);
    expect(body).toEqual({ ok: false, error: 'Wrong password.' });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('signs in with the shared password and sets the session cookie', async () => {
    const handler = createLoginHandler({ delayMs: 0 });
    const { res, body } = await call(handler, request('test-password'));

    expect(res.statusCode).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(res.headers['set-cookie']).toMatch(/^ks_session=/);
    expect(res.headers['set-cookie']).toContain('HttpOnly');
  });

  it('rate limits a wrong-password loop and keeps a different address independent', async () => {
    const handler = createLoginHandler({ delayMs: 0 });
    const ip = '198.51.100.21';

    for (let attempt = 0; attempt < LOGIN_RATE_LIMIT.limit; attempt += 1) {
      const { res } = await call(handler, request('wrong', { ip }));
      expect(res.statusCode).toBe(401);
    }

    const blocked = await call(handler, request('test-password', { ip }));
    expect(blocked.res.statusCode).toBe(429);
    expect(blocked.res.headers['retry-after']).toBeDefined();
    expect(blocked.res.headers['set-cookie']).toBeUndefined();
    expect(blocked.body).toEqual({ ok: false, error: 'Too many attempts. Try again later.' });

    // The limiter is keyed by address, so a second office is not locked out by
    // the first office's typing mistakes.
    const other = await call(handler, request('test-password', { ip: '198.51.100.22' }));
    expect(other.res.statusCode).toBe(200);
  });

  it('refuses a non-POST request before spending the rate-limit budget', async () => {
    const handler = createLoginHandler({ delayMs: 0 });
    const { res } = await call(handler, request('test-password', { method: 'GET' }));

    expect(res.statusCode).toBe(405);
  });
});
