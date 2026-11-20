import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from '../api/_auth.js';
import {
  PAGE_COOKIE,
  PAGE_SESSION_TTL_SECONDS,
  clearedPageCookie,
  cookieValue,
  hasValidLegacySession,
  pageSessionCookie,
  pageSessionFromRequest,
  signPageSession,
  verifyPageCookie,
  verifyPageSession,
} from './page-session.js';

const ENV_KEYS = ['PAGE_SESSION_SECRET', 'PAGE_TENANT_ID', 'DASHBOARD_PASSWORD', 'SESSION_SECRET'];
const saved = {};

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  process.env.PAGE_SESSION_SECRET = 'page-secret-one';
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

async function mint(overrides = {}) {
  return signPageSession({
    sub: 'auth-user-1',
    tenantId: 'tenant-a',
    role: 'caller',
    ...overrides,
  });
}

describe('signPageSession / verifyPageSession', () => {
  it('round-trips sub, tenant and role', async () => {
    const value = await mint();
    const session = await verifyPageSession(value);

    expect(session).toMatchObject({ sub: 'auth-user-1', tenantId: 'tenant-a', role: 'caller' });
    expect(session.expiresAt - session.issuedAt).toBe(PAGE_SESSION_TTL_SECONDS * 1000);
    // Two parts only: payload.signature.
    expect(value.split('.')).toHaveLength(2);
  });

  it('rejects a tampered payload even with the original signature', async () => {
    const value = await mint();
    const [, signature] = value.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({ sub: 'auth-user-1', tenant_id: 'tenant-a', role: 'owner', iat: 1, exp: 9999999999 }),
    ).toString('base64url');

    expect(await verifyPageSession(`${forgedPayload}.${signature}`)).toBeNull();
  });

  it('rejects a tampered signature', async () => {
    const value = await mint();
    const [payload, signature] = value.split('.');
    // Flip the first character, not the last: the final base64url character
    // carries padding bits, so two different letters can decode to the same
    // 32-byte signature and make this assertion flaky.
    const flipped = `${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
    expect(await verifyPageSession(`${payload}.${flipped}`)).toBeNull();
  });

  it('rejects a cookie signed with another secret', async () => {
    const value = await mint();
    process.env.PAGE_SESSION_SECRET = 'page-secret-two';
    expect(await verifyPageSession(value)).toBeNull();
  });

  it('rejects an expired cookie, even with a valid signature', async () => {
    const value = await mint({ now: Date.now() - (PAGE_SESSION_TTL_SECONDS + 60) * 1000 });
    expect(await verifyPageSession(value)).toBeNull();

    const fresh = await mint({ now: Date.now() - 60 * 1000 });
    expect(await verifyPageSession(fresh)).not.toBeNull();
  });

  it('rejects malformed values and a missing secret', async () => {
    const value = await mint();
    expect(await verifyPageSession('')).toBeNull();
    expect(await verifyPageSession('only-one-part')).toBeNull();
    expect(await verifyPageSession('a.b.c')).toBeNull();
    expect(await verifyPageSession(`${value.split('.')[0]}.***`)).toBeNull();
    expect(await verifyPageSession(null)).toBeNull();

    delete process.env.PAGE_SESSION_SECRET;
    expect(await verifyPageSession(value)).toBeNull();
    await expect(mint()).rejects.toThrow('PAGE_SESSION_SECRET');
  });

  it('refuses to mint an incomplete or unknown session', async () => {
    await expect(mint({ sub: '' })).rejects.toThrow('subject');
    await expect(mint({ tenantId: '' })).rejects.toThrow('tenant');
    await expect(mint({ role: 'superuser' })).rejects.toThrow('role');
  });

  it('reads the value from a cookie header', async () => {
    const value = await mint();
    const header = `theme=dark; ${pageSessionCookie(value)}; other=1`;
    expect(await verifyPageCookie(header)).toMatchObject({ sub: 'auth-user-1', role: 'caller' });
    expect(cookieValue(header, PAGE_COOKIE)).toBe(value);
    expect(await verifyPageCookie('theme=dark')).toBeNull();
  });

  it('accepts a web Request-shaped header too', async () => {
    const value = await mint();
    const request = new Request('https://crm.example/pages/', { headers: { cookie: `ks_page=${value}` } });
    expect(await pageSessionFromRequest(request)).toMatchObject({ sub: 'auth-user-1' });
  });
});

describe('the cookie contract', () => {
  it('is HttpOnly, Secure, SameSite=Lax, path / and ten minutes long', () => {
    const header = pageSessionCookie('payload.signature');
    expect(header).toContain('ks_page=payload.signature');
    expect(header).toContain('Path=/');
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Secure');
    expect(header).toContain('SameSite=Lax');
    expect(header).toContain(`Max-Age=${PAGE_SESSION_TTL_SECONDS}`);
  });

  it('clears with Max-Age=0', () => {
    const header = clearedPageCookie();
    expect(header).toContain('ks_page=;');
    expect(header).toContain('Max-Age=0');
    expect(header).toContain('HttpOnly');
  });
});

describe('hasValidLegacySession (Edge-safe mirror of api/_auth.js)', () => {
  it('verifies the cookie api/_auth.js mints', async () => {
    const cookie = sessionCookie({ headers: {} });
    expect(await hasValidLegacySession(cookie)).toBe(true);
  });

  it('rejects an expired, tampered or foreign legacy cookie', async () => {
    expect(await hasValidLegacySession('ks_session=1.invalid')).toBe(false);

    const cookie = sessionCookie({ headers: {} });
    const value = cookie.slice('ks_session='.length).split(';')[0];
    const [expiry, mac] = value.split('.');
    expect(await hasValidLegacySession(`ks_session=${expiry}.${mac.slice(0, -2)}xx`)).toBe(false);

    process.env.SESSION_SECRET = 'another-secret';
    expect(await hasValidLegacySession(cookie)).toBe(false);
    delete process.env.SESSION_SECRET;

    process.env.DASHBOARD_PASSWORD = 'another-password';
    expect(await hasValidLegacySession(cookie)).toBe(false);
  });

  it('needs the password to be configured at all', async () => {
    const cookie = sessionCookie({ headers: {} });
    delete process.env.DASHBOARD_PASSWORD;
    expect(await hasValidLegacySession(cookie)).toBe(false);
  });
});
