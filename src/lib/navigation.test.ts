import { describe, expect, it } from 'vitest';
import { displayName, initialOf, navigationForRole, roleSummary } from './navigation';

describe('navigationForRole', () => {
  it('keeps the general links for every role', () => {
    for (const role of ['owner', 'admin', 'caller', 'viewer'] as const) {
      const items = navigationForRole(role);
      expect(items.filter((item) => item.group === 'general').map((item) => item.id)).toEqual([
        'dashboard',
        'centers',
        'messages',
        'pipelines',
        'services',
        'candidates',
        'documents',
        'pages',
      ]);
    }
  });

  it('shows the owner-only administration links to an owner only', () => {
    expect(navigationForRole('owner').filter((item) => item.group === 'administration').map((item) => item.id)).toEqual([
      'audit',
      'user_management',
      'settings',
    ]);
    expect(navigationForRole('admin').filter((item) => item.group === 'administration').map((item) => item.id)).toEqual([
      'audit',
    ]);
    for (const role of ['caller', 'viewer'] as const) {
      expect(navigationForRole(role).filter((item) => item.group === 'administration')).toEqual([]);
    }
  });

  it('keeps the audit log away from a caller and a viewer', () => {
    for (const role of ['caller', 'viewer'] as const) {
      expect(navigationForRole(role).some((item) => item.href === '/audit')).toBe(false);
    }
    expect(navigationForRole('owner').some((item) => item.href === '/audit')).toBe(true);
    expect(navigationForRole('admin').some((item) => item.href === '/audit')).toBe(true);
  });

  it('shows nothing role-gated without a role', () => {
    expect(navigationForRole(null)).toHaveLength(8);
  });
});

describe('roleSummary', () => {
  it('shows the hub only for a caller with a real hub', () => {
    expect(roleSummary('caller', 'CALLER_2', 'member')).toBe('Caller · CALLER_2');
    expect(roleSummary('caller', 'ALL', 'member')).toBe('Caller');
    expect(roleSummary('admin', 'CALLER_2', 'member')).toBe('Admin');
    expect(roleSummary('viewer', null, 'member')).toBe('Viewer');
  });

  it('names the legacy session for what it is', () => {
    expect(roleSummary(null, null, 'legacy')).toBe('Deployment owner');
    expect(roleSummary(null, null, 'public')).toBe('Member');
  });
});

describe('display helpers', () => {
  it('prefers the signed-in name and falls back to the role', () => {
    expect(displayName('  QA Owner  ', 'owner')).toBe('QA Owner');
    expect(displayName('', 'caller')).toBe('Caller');
    expect(displayName(undefined, null)).toBe('Signed in');
  });

  it('takes an initial without inventing one', () => {
    expect(initialOf('QA Owner', '')).toBe('Q');
    expect(initialOf('owner', 'C')).toBe('O');
    expect(initialOf('', 'C')).toBe('C');
  });
});
