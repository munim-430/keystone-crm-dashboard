import { describe, expect, it } from 'vitest';
import {
  canManage,
  canOpenPage,
  canOwn,
  effectiveRole,
  isReadOnly,
  isRole,
  pageRequirement,
  pageStem,
  roleLabel,
  rolesForPage,
} from './roles.js';

describe('pageStem', () => {
  it('reads a production pathname, a filename and a bare stem', () => {
    expect(pageStem('/pages/production/user_management.html')).toBe('user_management');
    expect(pageStem('/pages/settings.html')).toBe('settings');
    expect(pageStem('tables_dynamic.html')).toBe('tables_dynamic');
    expect(pageStem('calendar')).toBe('calendar');
    expect(pageStem('/pages/production/map.html?q=1')).toBe('map');
  });

  it('treats the directory and an empty path as generic', () => {
    expect(pageStem('/pages/')).toBe('');
    expect(pageStem('/pages')).toBe('');
    expect(pageStem('')).toBe('');
    expect(pageStem(null)).toBe('');
  });

  it('does not let a trailing slash turn a restricted page generic', () => {
    expect(pageStem('/pages/production/settings.html/')).toBe('settings');
    expect(pageStem('/pages/production/settings.html//')).toBe('settings');
  });
});

describe('the shared route map', () => {
  it('keeps user management and settings owner-only', () => {
    for (const page of ['user_management', 'settings']) {
      expect(pageRequirement(page)).toBe('owner');
      expect(canOpenPage('owner', page)).toBe(true);
      expect(canOpenPage('admin', page)).toBe(false);
      expect(canOpenPage('caller', page)).toBe(false);
      expect(canOpenPage('viewer', page)).toBe(false);
    }
  });

  it('admits an owner and an admin to the manager surfaces', () => {
    const pages = ['tables', 'tables_dynamic', 'map', 'notifications', 'calendar', 'widgets', 'invoice', 'orders', 'pricing_tables'];
    for (const page of pages) {
      expect(pageRequirement(page)).toBe('admin');
      expect(canOpenPage('owner', page)).toBe(true);
      expect(canOpenPage('admin', page)).toBe(true);
      expect(canOpenPage('caller', page)).toBe(false);
      expect(canOpenPage('viewer', page)).toBe(false);
    }
  });

  it('leaves every other page open to every authenticated role', () => {
    for (const role of ['owner', 'admin', 'caller', 'viewer']) {
      expect(canOpenPage(role, '/pages/production/chat.html')).toBe(true);
      expect(canOpenPage(role, '/pages/')).toBe(true);
    }
    expect(rolesForPage('chat')).toEqual(['owner', 'admin', 'caller', 'viewer']);
  });

  it('denies everything to an unknown or missing role', () => {
    expect(canOpenPage(null, 'settings')).toBe(false);
    expect(canOpenPage('superuser', 'settings')).toBe(false);
    expect(isRole('owner')).toBe(true);
    expect(isRole('owner ')).toBe(false);
  });
});

describe('role helpers', () => {
  it('labels the four roles and nothing else', () => {
    expect(roleLabel('owner')).toBe('Owner');
    expect(roleLabel('caller')).toBe('Caller');
    expect(roleLabel('superuser')).toBeNull();
  });

  it('maps the legacy session to the deployment owner', () => {
    expect(effectiveRole(null, 'legacy')).toBe('owner');
    expect(effectiveRole('viewer', 'member')).toBe('viewer');
    expect(effectiveRole(null, 'public')).toBeNull();
    // The mode never overrides a real role.
    expect(effectiveRole('caller', 'legacy')).toBe('caller');
  });

  it('separates management, ownership and read-only', () => {
    expect(canManage('owner')).toBe(true);
    expect(canManage('admin')).toBe(true);
    expect(canManage('caller')).toBe(false);
    expect(canManage('viewer')).toBe(false);
    expect(canOwn('owner')).toBe(true);
    expect(canOwn('admin')).toBe(false);
    expect(isReadOnly('viewer')).toBe(true);
    expect(isReadOnly('caller')).toBe(false);
  });
});
