import { describe, expect, it } from 'vitest';
import { legacyProfileRole, validateInvite } from './_invite.js';

describe('validateInvite', () => {
  it('accepts a caller with a hub', () => {
    const result = validateInvite({ email: ' Caller@Example.com ', name: '  Caller  One ', role: 'caller', hub: 'caller_1' });
    expect(result.ok).toBe(true);
    expect(result.value).toMatchObject({ email: 'caller@example.com', name: 'Caller One', role: 'caller', hub: 'CALLER_1' });
  });

  it('accepts an owner on ALL', () => {
    expect(validateInvite({ email: 'owner@example.com', name: 'Owner', role: 'owner', hub: 'ALL' }).ok).toBe(true);
  });

  it('rejects a missing or malformed email', () => {
    expect(validateInvite({ name: 'Owner', role: 'owner', hub: 'ALL' }).errors).toContain('A valid email address is required.');
    expect(validateInvite({ email: 'not-an-email', name: 'Owner', role: 'owner', hub: 'ALL' }).ok).toBe(false);
  });

  it('rejects an unknown role', () => {
    expect(validateInvite({ email: 'a@b.co', name: 'A', role: 'superuser', hub: 'ALL' }).ok).toBe(false);
  });

  it('rejects a caller without a hub and a non-caller with one', () => {
    expect(validateInvite({ email: 'a@b.co', name: 'A', role: 'caller', hub: 'ALL' }).ok).toBe(false);
    expect(validateInvite({ email: 'a@b.co', name: 'A', role: 'admin', hub: 'CALLER_1' }).ok).toBe(false);
  });

  it('rejects an invalid phone when one is supplied', () => {
    expect(validateInvite({ email: 'a@b.co', name: 'A', role: 'owner', hub: 'ALL', phone: 'abc' }).ok).toBe(false);
  });
});

describe('legacyProfileRole', () => {
  it('maps membership roles to the profile column', () => {
    expect(legacyProfileRole('owner')).toBe('admin');
    expect(legacyProfileRole('admin')).toBe('admin');
    expect(legacyProfileRole('caller')).toBe('telecaller');
    expect(legacyProfileRole('viewer')).toBe('viewer');
  });
});
