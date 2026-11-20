import { beforeEach, describe, expect, it } from 'vitest';
import { PAGE_SESSION_RATE_LIMIT, resetRateLimits } from '../_rateLimit.js';
import { createPageSessionRoute } from './page.js';

const store = {
  async verifyToken() {
    return null;
  },
};

function request(method = 'POST') {
  return {
    method,
    url: '/api/session/page',
    headers: { 'x-forwarded-for': '203.0.113.50' },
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

beforeEach(() => resetRateLimits());

describe('POST /api/session/page', () => {
  it('applies the mint window, then still allows a sign-out DELETE', async () => {
    const route = createPageSessionRoute({ store });

    for (let attempt = 0; attempt < PAGE_SESSION_RATE_LIMIT.limit; attempt += 1) {
      const { res } = await call(route, request('POST'));
      expect(res.statusCode).toBe(401);
    }

    const blocked = await call(route, request('POST'));
    expect(blocked.res.statusCode).toBe(429);
    expect(blocked.res.headers['retry-after']).toBeDefined();

    const cleared = await call(route, request('DELETE'));
    expect(cleared.res.statusCode).toBe(200);
    expect(cleared.res.headers['set-cookie']).toContain('ks_page=');
  });
});
