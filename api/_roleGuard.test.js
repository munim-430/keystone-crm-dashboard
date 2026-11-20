import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from './_auth.js';
import { isOwnerActor, resolveActor } from './_roleGuard.js';
import { pageSessionCookie, signPageSession } from '../shared/page-session.js';

const ENV_KEYS = ['PAGE_SESSION_SECRET', 'PAGE_TENANT_ID', 'DASHBOARD_PASSWORD', 'SESSION_SECRET'];
const saved = {};

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  process.env.PAGE_SESSION_SECRET = 'guard-secret';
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

const store = {
  async verifyToken(token) {
    return {
      'token-owner': { userId: 'auth-owner' },
      'token-caller': { userId: 'auth-caller' },
      'token-disabled': { userId: 'auth-disabled' },
    }[token] ?? null;
  },
  async membershipForUser(userId) {
    return {
      'auth-owner': { profileId: 'p-owner', name: 'Owner', hub: 'ALL', tenantId: 'tenant-a', role: 'owner', status: 'active' },
      'auth-caller': { profileId: 'p-caller', name: 'Caller', hub: 'CALLER_2', tenantId: 'tenant-a', role: 'caller', status: 'active' },
      'auth-disabled': { profileId: 'p-disabled', name: 'Disabled', hub: 'ALL', tenantId: 'tenant-a', role: 'caller', status: 'disabled' },
    }[userId] ?? null;
  },
};

function request(headers = {}) {
  return { method: 'POST', url: '/api/admin/invite', headers };
}

describe('resolveActor', () => {
  it('returns the fresh membership for a verified account', async () => {
    const actor = await resolveActor(request({ authorization: 'Bearer token-caller' }), { store });
    expect(actor).toMatchObject({ kind: 'member', role: 'caller', tenantId: 'tenant-a', hub: 'CALLER_2', profileId: 'p-caller' });
    expect(isOwnerActor(actor)).toBe(false);
  });

  it('admits an owner', async () => {
    const actor = await resolveActor(request({ authorization: 'Bearer token-owner' }), { store });
    expect(actor.kind).toBe('member');
    expect(isOwnerActor(actor)).toBe(true);
  });

  it('denies a disabled membership and an invalid token', async () => {
    expect((await resolveActor(request({ authorization: 'Bearer token-disabled' }), { store })).kind).toBe('memberless');
    expect((await resolveActor(request({ authorization: 'Bearer forged' }), { store })).kind).toBe('invalid');
  });

  it('reads the page session but takes the role from the database', async () => {
    // A cookie that claims owner for a caller: the membership wins.
    const value = await signPageSession({ sub: 'auth-caller', tenantId: 'tenant-a', role: 'owner' });
    const actor = await resolveActor(request({ cookie: pageSessionCookie(value) }), { store });
    expect(actor).toMatchObject({ kind: 'member', role: 'caller', tenantId: 'tenant-a' });
    expect(isOwnerActor(actor)).toBe(false);
  });

  it('denies a page session whose tenant no longer matches the membership', async () => {
    const value = await signPageSession({ sub: 'auth-caller', tenantId: 'tenant-b', role: 'caller' });
    expect((await resolveActor(request({ cookie: pageSessionCookie(value) }), { store })).kind).toBe('memberless');
  });

  it('denies an account outside PAGE_TENANT_ID', async () => {
    process.env.PAGE_TENANT_ID = 'tenant-b';
    expect((await resolveActor(request({ authorization: 'Bearer token-owner' }), { store })).kind).toBe('memberless');
    const value = await signPageSession({ sub: 'auth-owner', tenantId: 'tenant-a', role: 'owner' });
    expect((await resolveActor(request({ cookie: pageSessionCookie(value) }), { store })).kind).toBe('memberless');
  });

  it('treats a valid shared-password session as the deployment owner', async () => {
    const actor = await resolveActor(request({ cookie: sessionCookie({ headers: {} }) }), { store });
    expect(actor).toEqual({ kind: 'legacy', role: 'owner', tenantId: null, hub: null, profileId: null });
    expect(isOwnerActor(actor)).toBe(true);
  });

  it('is anonymous without any credential', async () => {
    const actor = await resolveActor(request(), { store });
    expect(actor.kind).toBe('anonymous');
    expect(isOwnerActor(actor)).toBe(false);
  });
});
