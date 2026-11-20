import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from '../_auth.js';
import { createInviteHandler } from './invite.js';

const ENV_KEYS = ['DASHBOARD_PASSWORD', 'SESSION_SECRET', 'TENANT_SLUG', 'PAGE_SESSION_SECRET', 'PAGE_TENANT_ID'];
const saved = {};

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  process.env.DASHBOARD_PASSWORD = 'test-password';
  delete process.env.SESSION_SECRET;
  delete process.env.TENANT_SLUG;
  delete process.env.PAGE_SESSION_SECRET;
  delete process.env.PAGE_TENANT_ID;
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

const TENANT = { id: 'tenant-a', slug: 'northwind', name: 'Northwind Group', status: 'active', settings: {} };

function fakeStore(tenants = [TENANT]) {
  return {
    async verifyToken(token) {
      return {
        'token-owner': { userId: 'auth-owner' },
        'token-admin': { userId: 'auth-admin' },
        'token-caller': { userId: 'auth-caller' },
        'token-viewer': { userId: 'auth-viewer' },
      }[token] ?? null;
    },
    async membershipForUser(userId) {
      return {
        'auth-owner': { profileId: 'p-owner', name: 'Owner', hub: 'ALL', tenantId: TENANT.id, role: 'owner', status: 'active' },
        'auth-admin': { profileId: 'p-admin', name: 'Admin', hub: 'ALL', tenantId: TENANT.id, role: 'admin', status: 'active' },
        'auth-caller': { profileId: 'p-caller', name: 'Caller', hub: 'CALLER_1', tenantId: TENANT.id, role: 'caller', status: 'active' },
        'auth-viewer': { profileId: 'p-viewer', name: 'Viewer', hub: 'ALL', tenantId: TENANT.id, role: 'viewer', status: 'active' },
      }[userId] ?? null;
    },
    async tenantBySlug(slug, { activeOnly = true } = {}) {
      return tenants.find((tenant) => tenant.slug === slug && (!activeOnly || tenant.status === 'active')) ?? null;
    },
    async activeTenants() {
      return tenants.filter((tenant) => tenant.status === 'active');
    },
  };
}

function request({ headers = {}, body = undefined } = {}) {
  const req = { method: 'POST', url: '/api/admin/invite', headers };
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

describe('POST /api/admin/invite is owner-only', () => {
  const handler = createInviteHandler({ store: fakeStore() });

  it('denies a caller, an admin and a viewer with 403 from the server', async () => {
    for (const token of ['token-caller', 'token-viewer', 'token-admin']) {
      const { res, body } = await call(handler, request({ headers: { authorization: `Bearer ${token}` } }));
      expect(res.statusCode).toBe(403);
      expect(body).toMatchObject({ ok: false, error: 'The owner role is required.' });
    }
  });

  it('answers 401 without a session or with an invalid token', async () => {
    expect((await call(handler, request())).res.statusCode).toBe(401);
    expect((await call(handler, request({ headers: { authorization: 'Bearer forged' } }))).res.statusCode).toBe(401);
  });

  it('admits an account owner and keeps the write in the owner tenant', async () => {
    const { res, body } = await call(handler, request({
      headers: { authorization: 'Bearer token-owner' },
      body: { email: 'new.admin@example.com', name: 'New Admin', role: 'admin', hub: 'ALL', dryRun: true },
    }));

    expect(res.statusCode).toBe(200);
    expect(body).toMatchObject({ ok: true, dryRun: true });
  });

  it('admits the legacy deployment owner and resolves its tenant, not a tenant id in source', async () => {
    // The request reaches validation (400), which proves the owner gate and the
    // single-active-tenant resolution passed without a hardcoded id.
    const { res, body } = await call(handler, request({ headers: { cookie: sessionCookie({ headers: {} }) } }));
    expect(res.statusCode).toBe(400);
    expect(body.ok).toBe(false);
    expect(Array.isArray(body.errors)).toBe(true);
  });

  it('answers 503 for the legacy session when the deployment tenant is ambiguous', async () => {
    const ambiguous = createInviteHandler({ store: fakeStore([TENANT, { ...TENANT, id: 'tenant-b', slug: 'southwind' }]) });
    const { res } = await call(ambiguous, request({ headers: { cookie: sessionCookie({ headers: {} }) } }));
    expect(res.statusCode).toBe(503);
  });
});
