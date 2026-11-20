import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from '../_auth.js';
import sessionHandler from '../session.js';
import { clearedPageCookie, signPageSession, verifyPageSession } from '../../shared/page-session.js';
import { createPageSessionHandler } from './_page.js';

const ENV_KEYS = ['PAGE_SESSION_SECRET', 'PAGE_TENANT_ID', 'DASHBOARD_PASSWORD', 'SESSION_SECRET'];
const saved = {};

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  process.env.PAGE_SESSION_SECRET = 'page-secret-test';
  delete process.env.PAGE_TENANT_ID;
  process.env.DASHBOARD_PASSWORD = 'test-password';
  delete process.env.SESSION_SECRET;
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

function fakeStore({ tokens = {}, members = {} } = {}) {
  return {
    async verifyToken(token) {
      return tokens[token] ?? null;
    },
    async membershipForUser(userId) {
      return members[userId] ?? null;
    },
  };
}

function request({ method = 'POST', headers = {}, body = undefined } = {}) {
  const req = { method, url: '/api/session/page', headers };
  if (body !== undefined) req.body = body;
  return req;
}

function response() {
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
  const res = response();
  await handler(req, res);
  return { res, body: res.body ? JSON.parse(res.body) : null };
}

const store = fakeStore({
  tokens: {
    'token-owner': { userId: 'auth-owner' },
    'token-caller': { userId: 'auth-caller' },
    'token-none': { userId: 'auth-none' },
    'token-disabled': { userId: 'auth-disabled' },
    'token-unknown-role': { userId: 'auth-unknown' },
    'forged-token': null,
  },
  members: {
    'auth-owner': { profileId: 'p-owner', name: 'Owner', hub: 'ALL', tenantId: 'tenant-a', role: 'owner', status: 'active' },
    'auth-caller': { profileId: 'p-caller', name: 'Caller', hub: 'CALLER_1', tenantId: 'tenant-a', role: 'caller', status: 'active' },
    'auth-disabled': { profileId: 'p-disabled', name: 'Disabled', hub: 'ALL', tenantId: 'tenant-a', role: 'caller', status: 'disabled' },
    'auth-unknown': { profileId: 'p-unknown', name: 'Unknown', hub: 'ALL', tenantId: 'tenant-a', role: 'superuser', status: 'active' },
  },
});

const handler = createPageSessionHandler({ store });

describe('POST /api/session/page', () => {
  it('mints a signed cookie from the membership, not from the request', async () => {
    const { res, body } = await call(handler, request({
      headers: { authorization: 'Bearer token-caller' },
      body: { tenant_id: 'tenant-a' },
    }));

    expect(res.statusCode).toBe(200);
    expect(body).toMatchObject({ ok: true, tenantId: 'tenant-a', role: 'caller', expiresIn: 600 });
    expect(res.headers['cache-control']).toBe('no-store');

    const setCookie = res.headers['set-cookie'];
    expect(setCookie).toContain('ks_page=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).toContain('Max-Age=600');

    const value = setCookie.slice('ks_page='.length).split(';')[0];
    expect(await verifyPageSession(value)).toMatchObject({
      sub: 'auth-caller',
      tenantId: 'tenant-a',
      role: 'caller',
    });
  });

  it('answers 401 without a token or with one that does not verify', async () => {
    expect((await call(handler, request())).res.statusCode).toBe(401);
    expect((await call(handler, request({ headers: { authorization: 'Bearer forged-token' } }))).res.statusCode).toBe(401);
    expect((await call(handler, request({ headers: { authorization: 'Basic abc' } }))).res.statusCode).toBe(401);
  });

  it('denies a missing, disabled or unknown membership', async () => {
    expect((await call(handler, request({ headers: { authorization: 'Bearer token-none' } }))).res.statusCode).toBe(403);
    expect((await call(handler, request({ headers: { authorization: 'Bearer token-disabled' } }))).res.statusCode).toBe(403);
    expect((await call(handler, request({ headers: { authorization: 'Bearer token-unknown-role' } }))).res.statusCode).toBe(403);
  });

  it('denies a tenant named by the caller that is not its membership tenant', async () => {
    const { res, body } = await call(handler, request({
      headers: { authorization: 'Bearer token-owner' },
      body: { tenant_id: 'tenant-b' },
    }));
    expect(res.statusCode).toBe(403);
    expect(body.ok).toBe(false);
  });

  it('denies a membership outside the deployment tenant when PAGE_TENANT_ID is set', async () => {
    process.env.PAGE_TENANT_ID = 'tenant-b';
    const { res } = await call(handler, request({ headers: { authorization: 'Bearer token-owner' } }));
    expect(res.statusCode).toBe(403);

    process.env.PAGE_TENANT_ID = 'tenant-a';
    expect((await call(handler, request({ headers: { authorization: 'Bearer token-owner' } }))).res.statusCode).toBe(200);
  });

  it('answers 503 when the deployment has no page secret', async () => {
    delete process.env.PAGE_SESSION_SECRET;
    const { res, body } = await call(handler, request({ headers: { authorization: 'Bearer token-owner' } }));
    expect(res.statusCode).toBe(503);
    expect(body.ok).toBe(false);
  });

  it('rejects a method other than POST or DELETE', async () => {
    expect((await call(handler, request({ method: 'GET' }))).res.statusCode).toBe(405);
  });
});

describe('DELETE /api/session/page', () => {
  it('clears the page cookie', async () => {
    const { res, body } = await call(handler, request({ method: 'DELETE' }));
    expect(res.statusCode).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(res.headers['set-cookie']).toBe(clearedPageCookie());
    expect(res.headers['set-cookie']).toContain('ks_page=;');
    expect(res.headers['set-cookie']).toContain('Max-Age=0');
  });
});

describe('GET /api/session (the client guard on the 58 pages)', () => {
  it('accepts a valid page cookie', async () => {
    const value = await signPageSession({ sub: 'auth-caller', tenantId: 'tenant-a', role: 'caller' });
    const { res, body } = await call(sessionHandler, request({ method: 'GET', headers: { cookie: `ks_page=${value}` } }));
    expect(res.statusCode).toBe(200);
    expect(body).toMatchObject({ ok: true, mode: 'member', role: 'caller' });
  });

  it('accepts the legacy cookie during the transition', async () => {
    const { res, body } = await call(sessionHandler, request({ method: 'GET', headers: { cookie: sessionCookie({ headers: {} }) } }));
    expect(res.statusCode).toBe(200);
    expect(body).toMatchObject({ ok: true, mode: 'legacy' });
  });

  it('rejects no cookie, an expired page cookie and a tampered one', async () => {
    expect((await call(sessionHandler, request({ method: 'GET' }))).res.statusCode).toBe(401);

    const expired = await signPageSession({
      sub: 'auth-caller',
      tenantId: 'tenant-a',
      role: 'caller',
      now: Date.now() - 11 * 60 * 1000,
    });
    expect((await call(sessionHandler, request({ method: 'GET', headers: { cookie: `ks_page=${expired}` } }))).res.statusCode).toBe(401);

    const valid = await signPageSession({ sub: 'auth-caller', tenantId: 'tenant-a', role: 'caller' });
    const tampered = `${valid.split('.')[0]}.AAAA`;
    expect((await call(sessionHandler, request({ method: 'GET', headers: { cookie: `ks_page=${tampered}` } }))).res.statusCode).toBe(401);
  });
});
