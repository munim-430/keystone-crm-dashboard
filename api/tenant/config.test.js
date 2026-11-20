import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from '../_auth.js';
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

const savedEnv = {};
const ENV_KEYS = ['DASHBOARD_PASSWORD', 'SESSION_SECRET', 'TENANT_SLUG'];

beforeEach(() => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  process.env.DASHBOARD_PASSWORD = 'test-password';
  delete process.env.SESSION_SECRET;
  delete process.env.TENANT_SLUG;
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
