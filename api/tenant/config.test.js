import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from '../_auth.js';
import { pageSessionCookie, signPageSession } from '../../shared/page-session.js';
import { createTenantConfigHandler, publicTenantConfig } from './_config.js';

// Two tenants with different names, logos and fees prove that nothing Keystone
// specific (or tenant A specific) reaches tenant B or a signed-out visitor.
const NORTH = {
  id: '11111111-1111-1111-1111-111111111111',
  slug: 'northwind',
  name: 'Northwind Group',
  status: 'active',
  settings: {
    brandName: 'Northwind Academy',
    legalName: 'Northwind Group Ltd',
    logo: '/brand/northwind.png',
    mark: '/brand/northwind-mark.png',
    favicon: '/brand/northwind.ico',
    primaryColor: '#123456',
    corridors: ['Germany', 'Poland'],
    stage1Fee: 25000,
    stage2Fee: 150000,
    currency: 'EUR',
    contact: { phone: '+490000000', email: 'hello@northwind.example', address: '1 Harbour Road' },
  },
};

const SOUTH = {
  id: '22222222-2222-2222-2222-222222222222',
  slug: 'southwind',
  name: 'Southwind Services',
  status: 'active',
  settings: {
    brandName: 'Southwind',
    legalName: 'Southwind Services',
    logo: '/brand/southwind.png',
    mark: null,
    corridors: ['Romania'],
    stage1Fee: 20000,
    currency: 'BDT',
    contact: { phone: '+880000000', email: 'office@southwind.example' },
  },
};

const BARE = {
  id: '33333333-3333-3333-3333-333333333333',
  slug: 'bare',
  name: 'Bare Co',
  status: 'active',
  settings: {},
};

const SUSPENDED = {
  id: '44444444-4444-4444-4444-444444444444',
  slug: 'dormant',
  name: 'Dormant Co',
  status: 'suspended',
  settings: { brandName: 'Dormant' },
};

function fakeStore({ tenants = [NORTH, SOUTH], tokens = {}, members = {} } = {}) {
  return {
    async verifyToken(token) {
      return tokens[token] ?? null;
    },
    async membershipForUser(userId) {
      return members[userId] ?? null;
    },
    async tenantById(id) {
      return tenants.find((tenant) => tenant.id === id) ?? null;
    },
    async tenantBySlug(slug, { activeOnly = true } = {}) {
      return tenants.find((tenant) => tenant.slug === slug && (!activeOnly || tenant.status === 'active')) ?? null;
    },
    async activeTenants() {
      return tenants.filter((tenant) => tenant.status === 'active');
    },
  };
}

function request({ method = 'GET', url = '/api/tenant/config', headers = {} } = {}) {
  return { method, url, headers };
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

function signedCookieRequest(url = '/api/tenant/config') {
  const req = request({ url });
  req.headers.cookie = sessionCookie(req);
  return req;
}

async function pageCookieRequest({ url = '/api/tenant/config', sub, tenantId, role, now } = {}) {
  const value = await signPageSession({ sub, tenantId, role, now });
  const req = request({ url });
  req.headers.cookie = pageSessionCookie(value);
  return req;
}

const savedEnv = {};
const ENV_KEYS = ['DASHBOARD_PASSWORD', 'SESSION_SECRET', 'TENANT_SLUG', 'PAGE_SESSION_SECRET', 'PAGE_TENANT_ID'];

beforeEach(() => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  process.env.DASHBOARD_PASSWORD = 'test-password';
  process.env.PAGE_SESSION_SECRET = 'config-test-secret';
  delete process.env.SESSION_SECRET;
  delete process.env.TENANT_SLUG;
  delete process.env.PAGE_TENANT_ID;
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

describe('GET /api/tenant/config without an identity', () => {
  it('returns deployment branding when exactly one tenant is active', async () => {
    const handler = createTenantConfigHandler({ store: fakeStore({ tenants: [NORTH] }) });
    const { res, body } = await call(handler, request());

    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(body.mode).toBe('public');
    expect(body.tenant).toEqual({ slug: 'northwind', name: 'Northwind Group' });
    expect(body.branding).toMatchObject({ brandName: 'Northwind Academy', logo: '/brand/northwind.png' });
    // Branding only: no corridors, fees or contact details.
    expect(body).not.toHaveProperty('corridors');
    expect(body).not.toHaveProperty('fees');
    expect(body).not.toHaveProperty('contact');
    expect(JSON.stringify(body)).not.toContain('Germany');
    expect(JSON.stringify(body)).not.toContain('hello@northwind.example');
  });

  it('answers 404 when several tenants are active and no slug is given', async () => {
    const handler = createTenantConfigHandler({ store: fakeStore() });
    const { res, body } = await call(handler, request());

    expect(res.statusCode).toBe(404);
    expect(body).toMatchObject({ ok: false });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('lets TENANT_SLUG pick the public tenant when several are active', async () => {
    process.env.TENANT_SLUG = 'southwind';
    const handler = createTenantConfigHandler({ store: fakeStore() });
    const { res, body } = await call(handler, request());

    expect(res.statusCode).toBe(200);
    expect(body.mode).toBe('public');
    expect(body.tenant.slug).toBe('southwind');
    expect(body.branding.brandName).toBe('Southwind');
    expect(body).not.toHaveProperty('corridors');
    expect(body).not.toHaveProperty('fees');
    expect(body).not.toHaveProperty('contact');
    expect(JSON.stringify(body)).not.toContain('Northwind');
  });

  it('does not advertise a suspended tenant pinned by TENANT_SLUG', async () => {
    process.env.TENANT_SLUG = 'dormant';
    const handler = createTenantConfigHandler({ store: fakeStore({ tenants: [NORTH, SUSPENDED] }) });
    const { res } = await call(handler, request());
    expect(res.statusCode).toBe(404);
  });

  it('returns branding only for a named active tenant', async () => {
    const handler = createTenantConfigHandler({ store: fakeStore() });
    const { res, body } = await call(handler, request({ url: '/api/tenant/config?slug=northwind' }));

    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(body.mode).toBe('public');
    expect(body.tenant).toEqual({ slug: 'northwind', name: 'Northwind Group' });
    expect(body.branding).toMatchObject({ brandName: 'Northwind Academy', logo: '/brand/northwind.png' });
    expect(body.title).toBe('Northwind Academy CRM');
    // Nothing about money, corridors or people leaves the server.
    expect(body).not.toHaveProperty('corridors');
    expect(body).not.toHaveProperty('fees');
    expect(body).not.toHaveProperty('contact');
    expect(body).not.toHaveProperty('role');
    expect(body).not.toHaveProperty('hub');
    expect(JSON.stringify(body)).not.toContain('Germany');
    expect(JSON.stringify(body)).not.toContain('hello@northwind.example');
  });

  it('answers 404 for an unknown or suspended slug', async () => {
    const handler = createTenantConfigHandler({ store: fakeStore({ tenants: [NORTH, SUSPENDED] }) });

    const unknown = await call(handler, request({ url: '/api/tenant/config?slug=missing' }));
    expect(unknown.res.statusCode).toBe(404);
    expect(unknown.body).toMatchObject({ ok: false });

    const suspended = await call(handler, request({ url: '/api/tenant/config?slug=dormant' }));
    expect(suspended.res.statusCode).toBe(404);
  });

  it('falls back to a neutral brand when a tenant has no settings', async () => {
    const handler = createTenantConfigHandler({ store: fakeStore({ tenants: [BARE] }) });
    const { res, body } = await call(handler, request({ url: '/api/tenant/config?slug=bare' }));

    expect(res.statusCode).toBe(200);
    expect(body.branding).toMatchObject({ brandName: 'Bare Co', logo: null, mark: null, favicon: null });
    expect(body.title).toBe('Bare Co CRM');
    expect(JSON.stringify(body)).not.toContain('Keystone');
  });

  it('rejects a method other than GET', async () => {
    const handler = createTenantConfigHandler({ store: fakeStore() });
    const { res } = await call(handler, request({ method: 'POST' }));
    expect(res.statusCode).toBe(405);
  });
});

describe('GET /api/tenant/config with an account token', () => {
  const store = fakeStore({
    tokens: {
      'token-north': { userId: 'user-north' },
      'token-south': { userId: 'user-south' },
      'token-no-membership': { userId: 'user-nobody' },
      'token-disabled': { userId: 'user-disabled' },
    },
    members: {
      'user-north': { profileId: 'profile-north', name: 'North Owner', hub: 'ALL', tenantId: NORTH.id, role: 'owner', status: 'active' },
      'user-south': { profileId: 'profile-south', name: 'South Admin', hub: 'CALLER_2', tenantId: SOUTH.id, role: 'admin', status: 'active' },
      'user-disabled': { profileId: 'profile-disabled', name: 'Disabled', hub: 'ALL', tenantId: NORTH.id, role: 'caller', status: 'disabled' },
    },
  });
  const handler = createTenantConfigHandler({ store });

  it("returns the caller's own tenant even when another slug is requested", async () => {
    const { res, body } = await call(handler, request({
      url: '/api/tenant/config?slug=northwind',
      headers: { authorization: 'Bearer token-south' },
    }));

    expect(res.statusCode).toBe(200);
    expect(body.mode).toBe('member');
    expect(body.tenant.slug).toBe('southwind');
    expect(body.branding.brandName).toBe('Southwind');
    expect(body.role).toBe('admin');
    expect(body.hub).toBe('CALLER_2');
    expect(body.corridors).toEqual(['Romania']);
    expect(body.fees).toEqual({ stage1: 20000, stage2: null, currency: 'BDT' });
    expect(body.contact).toEqual({ phone: '+880000000', email: 'office@southwind.example' });
    expect(JSON.stringify(body)).not.toContain('Northwind');
  });

  it('returns the full configuration for the caller', async () => {
    const { body } = await call(handler, request({ headers: { authorization: 'Bearer token-north' } }));
    expect(body.tenant.id).toBe(NORTH.id);
    expect(body.corridors).toEqual(['Germany', 'Poland']);
    expect(body.fees).toEqual({ stage1: 25000, stage2: 150000, currency: 'EUR' });
    expect(body.role).toBe('owner');
    expect(body.hub).toBe('ALL');
  });

  it('denies a valid account with no membership or a disabled one', async () => {
    const none = await call(handler, request({ headers: { authorization: 'Bearer token-no-membership' } }));
    expect(none.res.statusCode).toBe(403);

    const disabled = await call(handler, request({ headers: { authorization: 'Bearer token-disabled' } }));
    expect(disabled.res.statusCode).toBe(403);
  });

  it('does not fall back to the legacy cookie when the bearer token is invalid', async () => {
    const req = signedCookieRequest();
    req.headers.authorization = 'Bearer forged-token';
    const { res } = await call(handler, req);
    expect(res.statusCode).toBe(401);
  });
});

describe('GET /api/tenant/config with the legacy session', () => {
  it('resolves the tenant pinned by TENANT_SLUG', async () => {
    process.env.TENANT_SLUG = 'northwind';
    const handler = createTenantConfigHandler({ store: fakeStore() });
    const { res, body } = await call(handler, signedCookieRequest());

    expect(res.statusCode).toBe(200);
    expect(body.mode).toBe('legacy');
    expect(body.tenant.slug).toBe('northwind');
    expect(body.tenant.id).toBe(NORTH.id);
    expect(body.branding.brandName).toBe('Northwind Academy');
    expect(body.corridors).toEqual(['Germany', 'Poland']);
    expect(body.fees).toEqual({ stage1: 25000, stage2: 150000, currency: 'EUR' });
    expect(body.contact).toEqual({ phone: '+490000000', email: 'hello@northwind.example', address: '1 Harbour Road' });
    expect(body.role).toBeNull();
    expect(body.hub).toBeNull();
  });

  it('ignores a slug supplied by a signed-in legacy session', async () => {
    process.env.TENANT_SLUG = 'northwind';
    const handler = createTenantConfigHandler({ store: fakeStore() });
    const { body } = await call(handler, signedCookieRequest('/api/tenant/config?slug=southwind'));
    expect(body.tenant.slug).toBe('northwind');
  });

  it('resolves the single active tenant when TENANT_SLUG is unset', async () => {
    const handler = createTenantConfigHandler({ store: fakeStore({ tenants: [NORTH] }) });
    const { res, body } = await call(handler, signedCookieRequest());
    expect(res.statusCode).toBe(200);
    expect(body.tenant.slug).toBe('northwind');
  });

  it('answers 503 rather than guessing when several tenants are active', async () => {
    const handler = createTenantConfigHandler({ store: fakeStore() });
    const { res, body } = await call(handler, signedCookieRequest());
    expect(res.statusCode).toBe(503);
    expect(body).toMatchObject({ ok: false });
  });

  it('ignores an expired or tampered legacy cookie', async () => {
    const handler = createTenantConfigHandler({ store: fakeStore({ tenants: [NORTH] }) });
    const req = request();
    req.headers.cookie = 'ks_session=1.invalid';
    const tampered = await call(handler, req);

    // The bad cookie buys nothing: the response is the public branding shape,
    // not the signed-in legacy configuration.
    expect(tampered.res.statusCode).toBe(200);
    expect(tampered.body.mode).toBe('public');
    expect(tampered.body).not.toHaveProperty('corridors');
    expect(tampered.body).not.toHaveProperty('contact');
  });
});

describe('publicTenantConfig', () => {
  it('never includes the full configuration keys', () => {
    const body = publicTenantConfig(NORTH);
    expect(Object.keys(body).sort()).toEqual(['branding', 'mode', 'ok', 'tenant', 'title']);
    expect(body.branding).not.toHaveProperty('corridors');
    expect(body.branding).not.toHaveProperty('contact');
  });
});

describe('fresh role seam', () => {
  const members = {
    'auth-owner': { profileId: 'p-owner', name: 'North Owner', hub: 'ALL', tenantId: NORTH.id, role: 'owner', status: 'active' },
    'auth-admin': { profileId: 'p-admin', name: 'North Admin', hub: 'ALL', tenantId: NORTH.id, role: 'admin', status: 'active' },
    'auth-caller': { profileId: 'p-caller', name: 'North Caller', hub: 'CALLER_2', tenantId: NORTH.id, role: 'caller', status: 'active' },
    'auth-viewer': { profileId: 'p-viewer', name: 'North Viewer', hub: 'ALL', tenantId: NORTH.id, role: 'viewer', status: 'active' },
    'auth-south': { profileId: 'p-south', name: 'South Caller', hub: 'CALLER_1', tenantId: SOUTH.id, role: 'caller', status: 'active' },
    'auth-disabled': { profileId: 'p-disabled', name: 'Disabled', hub: 'ALL', tenantId: NORTH.id, role: 'caller', status: 'disabled' },
  };
  const tokens = Object.fromEntries(Object.keys(members).map((userId) => [`token-${userId}`, { userId }]));
  const roleStore = fakeStore({ tokens, members });

  it('gives each role its own role and hub', async () => {
    const handler = createTenantConfigHandler({ store: roleStore });
    const expectations = [
      ['auth-owner', 'owner', 'ALL'],
      ['auth-admin', 'admin', 'ALL'],
      ['auth-caller', 'caller', 'CALLER_2'],
      ['auth-viewer', 'viewer', 'ALL'],
    ];

    for (const [userId, role, hub] of expectations) {
      const { res, body } = await call(handler, request({ headers: { authorization: `Bearer token-${userId}` } }));
      expect(res.statusCode).toBe(200);
      expect(body.mode).toBe('member');
      expect(body.role).toBe(role);
      expect(body.hub).toBe(hub);
    }
  });

  it('applies a role changed in the database on the next response', async () => {
    const handler = createTenantConfigHandler({ store: roleStore });
    const headers = { authorization: 'Bearer token-auth-admin' };

    expect((await call(handler, request({ headers }))).body.role).toBe('admin');
    members['auth-admin'].role = 'viewer';
    expect((await call(handler, request({ headers }))).body.role).toBe('viewer');
    members['auth-admin'].role = 'admin';
  });

  it('takes the role from the membership, not from the page cookie', async () => {
    const handler = createTenantConfigHandler({ store: roleStore });
    // A forged-but-signed cookie claiming owner for a caller.
    const req = await pageCookieRequest({ sub: 'auth-caller', tenantId: NORTH.id, role: 'owner' });
    const { res, body } = await call(handler, req);

    expect(res.statusCode).toBe(200);
    expect(body.mode).toBe('member');
    expect(body.role).toBe('caller');
    expect(body.hub).toBe('CALLER_2');
  });

  it('applies a role change to an existing page session on the next request', async () => {
    const handler = createTenantConfigHandler({ store: roleStore });
    const req = await pageCookieRequest({ sub: 'auth-viewer', tenantId: NORTH.id, role: 'viewer' });

    expect((await call(handler, req)).body.role).toBe('viewer');
    members['auth-viewer'].role = 'admin';
    expect((await call(handler, req)).body.role).toBe('admin');
    members['auth-viewer'].role = 'viewer';
  });

  it('returns a caller its hub districts and withholds them from other roles', async () => {
    const calls = [];
    const store = fakeStore({ tokens, members });
    store.hubDistricts = async (tenantId, hub) => {
      calls.push([tenantId, hub]);
      return ['Rajshahi', 'Bogura'];
    };
    const handler = createTenantConfigHandler({ store });

    const caller = await call(handler, request({ headers: { authorization: 'Bearer token-auth-caller' } }));
    expect(caller.body.hubDistricts).toEqual(['Rajshahi', 'Bogura']);
    expect(calls).toEqual([[NORTH.id, 'CALLER_2']]);

    const owner = await call(handler, request({ headers: { authorization: 'Bearer token-auth-owner' } }));
    expect(owner.body.hubDistricts).toBeNull();
    expect(calls).toHaveLength(1);

    members['auth-caller'].hub = 'ALL';
    const all = await call(handler, request({ headers: { authorization: 'Bearer token-auth-caller' } }));
    expect(all.body.hubDistricts).toBeNull();
    expect(calls).toHaveLength(1);
    members['auth-caller'].hub = 'CALLER_2';
  });

  it('gives the page-session caller the same hub districts', async () => {
    const store = fakeStore({ tokens, members });
    store.hubDistricts = async () => ['Rajshahi', 'Bogura'];
    const handler = createTenantConfigHandler({ store });
    const { body } = await call(handler, await pageCookieRequest({ sub: 'auth-caller', tenantId: NORTH.id, role: 'caller' }));
    expect(body.role).toBe('caller');
    expect(body.hubDistricts).toEqual(['Rajshahi', 'Bogura']);
  });

  it('returns null hub districts, so the client fails closed, when the mapping is unavailable', async () => {
    const throwing = fakeStore({ tokens, members });
    throwing.hubDistricts = async () => { throw new Error('relation hub_districts does not exist'); };
    const handler = createTenantConfigHandler({ store: throwing });
    const { res, body } = await call(handler, request({ headers: { authorization: 'Bearer token-auth-caller' } }));
    expect(res.statusCode).toBe(200);
    expect(body.hubDistricts).toBeNull();

    // A store without the optional reader behaves the same.
    const plain = createTenantConfigHandler({ store: fakeStore({ tokens, members }) });
    expect((await call(plain, request({ headers: { authorization: 'Bearer token-auth-caller' } }))).body.hubDistricts).toBeNull();
  });

  it('serves the full configuration to a page session after a fresh membership read', async () => {
    const handler = createTenantConfigHandler({ store: roleStore });
    const { body } = await call(handler, await pageCookieRequest({ sub: 'auth-owner', tenantId: NORTH.id, role: 'owner' }));

    expect(body.tenant.id).toBe(NORTH.id);
    expect(body.tenant.slug).toBe('northwind');
    expect(body.corridors).toEqual(['Germany', 'Poland']);
    expect(body.fees).toEqual({ stage1: 25000, stage2: 150000, currency: 'EUR' });
    expect(body.role).toBe('owner');
  });

  it('denies a page session for a missing or disabled membership', async () => {
    const handler = createTenantConfigHandler({ store: roleStore });

    const missing = await call(handler, await pageCookieRequest({ sub: 'auth-missing', tenantId: NORTH.id, role: 'caller' }));
    expect(missing.res.statusCode).toBe(403);

    const disabled = await call(handler, await pageCookieRequest({ sub: 'auth-disabled', tenantId: NORTH.id, role: 'caller' }));
    expect(disabled.res.statusCode).toBe(403);
  });

  it('denies a page session whose tenant does not match the membership', async () => {
    const handler = createTenantConfigHandler({ store: roleStore });
    const stale = await call(handler, await pageCookieRequest({ sub: 'auth-caller', tenantId: SOUTH.id, role: 'caller' }));
    expect(stale.res.statusCode).toBe(403);
  });

  it('keeps a member of tenant B out of tenant A configuration', async () => {
    const handler = createTenantConfigHandler({ store: roleStore });
    const { res, body } = await call(handler, await pageCookieRequest({
      url: '/api/tenant/config?slug=northwind',
      sub: 'auth-south',
      tenantId: SOUTH.id,
      role: 'caller',
    }));

    expect(res.statusCode).toBe(200);
    expect(body.tenant.slug).toBe('southwind');
    expect(JSON.stringify(body)).not.toContain('Northwind');
  });

  it('denies a page session outside PAGE_TENANT_ID', async () => {
    process.env.PAGE_TENANT_ID = SOUTH.id;
    const handler = createTenantConfigHandler({ store: roleStore });
    const { res } = await call(handler, await pageCookieRequest({ sub: 'auth-owner', tenantId: NORTH.id, role: 'owner' }));
    expect(res.statusCode).toBe(403);
  });

  it('does not trust an expired page cookie with any tenant data', async () => {
    process.env.TENANT_SLUG = 'northwind';
    const handler = createTenantConfigHandler({ store: roleStore });
    const expired = await pageCookieRequest({
      sub: 'auth-owner',
      tenantId: NORTH.id,
      role: 'owner',
      now: Date.now() - 11 * 60 * 1000,
    });
    const { res, body } = await call(handler, expired);

    expect(res.statusCode).toBe(200);
    expect(body.mode).toBe('public');
    expect(body).not.toHaveProperty('role');
    expect(body).not.toHaveProperty('corridors');
    expect(body).not.toHaveProperty('fees');
  });
});
