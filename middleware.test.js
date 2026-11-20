import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from './api/_auth.js';
import middleware, { config } from './middleware.js';
import { PAGE_SESSION_TTL_SECONDS, pageSessionCookie, signPageSession } from './shared/page-session.js';

const ENV_KEYS = ['PAGE_SESSION_SECRET', 'PAGE_TENANT_ID', 'DASHBOARD_PASSWORD', 'SESSION_SECRET'];
const saved = {};

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  process.env.PAGE_SESSION_SECRET = 'middleware-secret';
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

async function pageCookie(role, { tenantId = 'tenant-a', now } = {}) {
  const value = await signPageSession({ sub: `auth-${role}`, tenantId, role, now });
  return pageSessionCookie(value);
}

function request(path, { cookie } = {}) {
  return new Request(`https://crm.example${path}`, { headers: cookie ? { cookie } : {} });
}

function isAllowed(response) {
  return response.status === 200 && response.headers.get('x-middleware-next') === '1';
}

describe('middleware matcher', () => {
  it('guards every /pages path', () => {
    expect(config).toEqual({ matcher: ['/pages/:path*'] });
  });
});

describe('without a page session', () => {
  it('redirects to / before any HTML is served', async () => {
    const response = await middleware(request('/pages/production/chat.html'));
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://crm.example/');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('redirects an expired or forged cookie', async () => {
    const expired = await pageCookie('owner', { now: Date.now() - (PAGE_SESSION_TTL_SECONDS + 60) * 1000 });
    expect((await middleware(request('/pages/production/chat.html', { cookie: expired }))).status).toBe(307);

    const valid = await pageCookie('owner');
    const forged = valid.replace('ks_page=', 'ks_page=forged');
    expect((await middleware(request('/pages/production/chat.html', { cookie: forged }))).status).toBe(307);
  });

  it('lets static assets through, since they hold no tenant records', async () => {
    expect(isAllowed(await middleware(request('/pages/js/main.js')))).toBe(true);
    expect(isAllowed(await middleware(request('/pages/assets/main.css')))).toBe(true);
    expect(isAllowed(await middleware(request('/pages/fonts/inter.woff2')))).toBe(true);
  });
});

describe('with a page session', () => {
  it('denies a caller an owner-only page or an owner/admin page', async () => {
    const cookie = await pageCookie('caller');
    for (const page of ['settings', 'user_management', 'tables', 'map', 'invoice', 'pricing_tables']) {
      const response = await middleware(request(`/pages/production/${page}.html`, { cookie }));
      expect(response.status).toBe(403);
    }
    const generic = await middleware(request('/pages/production/chat.html', { cookie }));
    expect(isAllowed(generic)).toBe(true);
    expect(isAllowed(await middleware(request('/pages/', { cookie })))).toBe(true);
    // A trailing slash must not turn settings into a generic page.
    expect((await middleware(request('/pages/production/settings.html/', { cookie }))).status).toBe(403);
  });

  it('allows an owner everywhere and an admin everywhere except owner-only', async () => {
    const owner = await pageCookie('owner');
    for (const page of ['settings', 'user_management', 'tables', 'map']) {
      expect(isAllowed(await middleware(request(`/pages/production/${page}.html`, { cookie: owner })))).toBe(true);
    }

    const admin = await pageCookie('admin');
    expect(isAllowed(await middleware(request('/pages/production/tables.html', { cookie: admin })))).toBe(true);
    expect((await middleware(request('/pages/production/settings.html', { cookie: admin }))).status).toBe(403);
    expect((await middleware(request('/pages/production/user_management.html', { cookie: admin }))).status).toBe(403);
  });

  it('gives a viewer read pages but not manager pages', async () => {
    const cookie = await pageCookie('viewer');
    expect(isAllowed(await middleware(request('/pages/production/chat.html', { cookie })))).toBe(true);
    expect((await middleware(request('/pages/production/tables.html', { cookie }))).status).toBe(403);
  });

  it('denies a page cookie minted for another tenant when PAGE_TENANT_ID is set', async () => {
    process.env.PAGE_TENANT_ID = 'tenant-a';
    expect(isAllowed(await middleware(request('/pages/production/chat.html', { cookie: await pageCookie('owner', { tenantId: 'tenant-a' }) })))).toBe(true);
    expect((await middleware(request('/pages/production/chat.html', { cookie: await pageCookie('owner', { tenantId: 'tenant-b' }) }))).status).toBe(403);
  });

  it('ignores the role claim for routing when the cookie is malformed', async () => {
    const cookie = 'ks_page=eyJyb2xlIjoib3duZXIifQ.invalid';
    expect((await middleware(request('/pages/production/settings.html', { cookie }))).status).toBe(307);
  });
});

describe('percent-encoded page paths', () => {
  it('denies a caller an owner-only page behind an encoded stem', async () => {
    const cookie = await pageCookie('caller');
    for (const path of [
      '/pages/production/%73ettings.html',
      '/pages/production/settings%2Ehtml',
      '/pages/production/%74ables.html',
      '/pages/production/%2573ettings.html',
      '/pages/production/%2e%2e/%73ettings.html',
    ]) {
      const response = await middleware(request(path, { cookie }));
      expect(response.status).toBe(403);
    }
  });

  it('still admits an owner to the same encoded page', async () => {
    const cookie = await pageCookie('owner');
    expect(isAllowed(await middleware(request('/pages/production/%73ettings.html', { cookie })))).toBe(true);
  });

  it('still admits a caller to an encoded generic page', async () => {
    const cookie = await pageCookie('caller');
    expect(isAllowed(await middleware(request('/pages/production/%63hat.html', { cookie })))).toBe(true);
  });

  it('denies malformed encoding and a path that escapes /pages', async () => {
    const cookie = await pageCookie('owner');
    expect((await middleware(request('/pages/production/%zz.html', { cookie }))).status).toBe(403);
    expect((await middleware(request('/pages/production/%', { cookie }))).status).toBe(403);
    expect((await middleware(request('/pages/../%73ettings.html', { cookie }))).status).toBe(403);
  });
});

describe('the legacy transition', () => {
  it('admits the shared-password session as the deployment owner', async () => {
    const cookie = sessionCookie({ headers: {} });
    expect(isAllowed(await middleware(request('/pages/production/settings.html', { cookie })))).toBe(true);
    expect(isAllowed(await middleware(request('/pages/production/chat.html', { cookie })))).toBe(true);
  });

  it('rejects an expired or tampered legacy cookie', async () => {
    expect((await middleware(request('/pages/production/chat.html', { cookie: 'ks_session=1.invalid' }))).status).toBe(307);

    const cookie = sessionCookie({ headers: {} });
    process.env.DASHBOARD_PASSWORD = 'changed';
    expect((await middleware(request('/pages/production/chat.html', { cookie }))).status).toBe(307);
  });
});
