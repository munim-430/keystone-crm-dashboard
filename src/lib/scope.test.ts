import { describe, expect, it } from 'vitest';
import { normalizeCenter } from './data';
import { scopeSnapshot, visibleSnapshot } from './scope';
import { NEUTRAL_TENANT, type TenantConfig } from './tenant';
import type { Snapshot } from './types';

const centers = [
  normalizeCenter({ id: 'a', name: 'Alpha', district: 'Rajshahi', status: 'eager' }),
  normalizeCenter({ id: 'b', name: 'Beta', district: 'Bogura', status: 'new' }),
  normalizeCenter({ id: 'c', name: 'Gamma', district: 'Cumilla', status: 'cold' }),
];

const snapshot: Snapshot = {
  centers,
  counts: { callLogs: 12, reviewQueue: 3, students: 7 },
  fetchedAt: new Date('2026-11-20T00:00:00Z'),
};

function config(overrides: Partial<TenantConfig>): TenantConfig {
  return { ...NEUTRAL_TENANT, ...overrides };
}

const caller = (overrides: Partial<TenantConfig> = {}) => config({
  mode: 'member',
  role: 'caller',
  hub: 'CALLER_2',
  hubDistricts: ['Rajshahi', 'Bogura'],
  ...overrides,
});

describe('scopeSnapshot for a caller', () => {
  it('keeps only the districts of the fresh hub', () => {
    const scoped = scopeSnapshot(snapshot, caller());
    expect(scoped.centers.map((center) => center.id)).toEqual(['a', 'b']);
    expect(scoped.centers.some((center) => center.district === 'Cumilla')).toBe(false);
    expect(scoped.fetchedAt).toBe(snapshot.fetchedAt);
  });

  it('matches districts case-insensitively and trims the mapping', () => {
    const scoped = scopeSnapshot(snapshot, caller({ hubDistricts: [' rajshahi ', 'BOGURA'] }));
    expect(scoped.centers.map((center) => center.id)).toEqual(['a', 'b']);
  });

  it('withholds tenant-wide totals from a hub-scoped caller', () => {
    const scoped = scopeSnapshot(snapshot, caller());
    expect(scoped.counts).toEqual({ callLogs: null, reviewQueue: null, students: null });
  });

  it('fails closed when the hub mapping is missing or empty', () => {
    for (const hubDistricts of [null, []]) {
      const scoped = scopeSnapshot(snapshot, caller({ hubDistricts }));
      expect(scoped.centers).toEqual([]);
      expect(scoped.counts).toEqual({ callLogs: null, reviewQueue: null, students: null });
    }
  });

  it('gives a caller on the ALL hub the tenant snapshot', () => {
    expect(scopeSnapshot(snapshot, caller({ hub: 'ALL' }))).toBe(snapshot);
  });
});

describe('scopeSnapshot for the other roles', () => {
  it('does not narrow an owner, an admin or a viewer', () => {
    for (const role of ['owner', 'admin', 'viewer'] as const) {
      expect(scopeSnapshot(snapshot, config({ mode: 'member', role }))).toBe(snapshot);
    }
  });

  it('does not narrow the legacy deployment owner', () => {
    expect(scopeSnapshot(snapshot, config({ mode: 'legacy', role: null }))).toBe(snapshot);
  });

  it('exposes no tenant rows for the public or unresolved shape', () => {
    const scoped = scopeSnapshot(snapshot, { ...NEUTRAL_TENANT });
    expect(scoped.centers).toEqual([]);
    expect(scoped.counts).toEqual({ callLogs: null, reviewQueue: null, students: null });
    expect(scoped.fetchedAt).toBe(snapshot.fetchedAt);
  });
});

describe('visibleSnapshot (what the data provider exposes)', () => {
  it('shows nothing until the fresh configuration has answered', () => {
    expect(visibleSnapshot(snapshot, caller(), true)).toBeNull();
    expect(visibleSnapshot(null, caller(), false)).toBeNull();
  });

  it("returns the caller's hub-limited centres after the configuration answers", () => {
    const visible = visibleSnapshot(snapshot, caller(), false);
    expect(visible?.centers.map((center) => center.id)).toEqual(['a', 'b']);
    expect(visible?.centers.map((center) => center.district)).toEqual(['Rajshahi', 'Bogura']);
    expect(visible?.counts).toEqual({ callLogs: null, reviewQueue: null, students: null });
  });

  it('returns the tenant snapshot to an owner and to the legacy session', () => {
    expect(visibleSnapshot(snapshot, config({ mode: 'member', role: 'owner' }), false)).toBe(snapshot);
    expect(visibleSnapshot(snapshot, config({ mode: 'legacy', role: null }), false)).toBe(snapshot);
  });
});
