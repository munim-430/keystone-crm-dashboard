import type { Snapshot, TableCounts } from './types';
import type { TenantConfig } from './tenant';

const NO_TENANT_COUNTS: TableCounts = { callLogs: null, reviewQueue: null, students: null };

function districtKey(value: string): string {
  return value.trim().toLowerCase();
}

function emptySnapshot(snapshot: Snapshot): Snapshot {
  return { centers: [], counts: NO_TENANT_COUNTS, fetchedAt: snapshot.fetchedAt };
}

// The client half of ticket 07's row scope. The server policies are the
// authority; this keeps a caller from seeing the tenant-wide snapshot in the
// React shell before RLS is applied. A caller is limited to the districts of
// their fresh hub. If the mapping is unavailable, the caller sees nothing:
// failing closed is the only safe default when the row authority is still open.
//
// Owners, admins and viewers see the tenant; the legacy session is the
// deployment owner; the public shape (or a config that has not answered) gets
// no tenant rows at all.
export function scopeSnapshot(snapshot: Snapshot, config: TenantConfig): Snapshot {
  if (config.mode === 'legacy') return snapshot;
  if (config.role === 'owner' || config.role === 'admin' || config.role === 'viewer') return snapshot;
  if (config.role !== 'caller') return emptySnapshot(snapshot);
  if (config.hub === 'ALL') return snapshot;

  const districts = new Set((config.hubDistricts ?? []).map(districtKey).filter(Boolean));
  if (!districts.size) return emptySnapshot(snapshot);

  return {
    centers: snapshot.centers.filter((center) => districts.has(districtKey(center.district))),
    // Tenant-wide totals are not hub-scoped; a caller does not receive them.
    counts: NO_TENANT_COUNTS,
    fetchedAt: snapshot.fetchedAt,
  };
}

// What the provider exposes. The raw snapshot is fetched once, but no row is
// visible until the tenant configuration has answered; the caller scope is
// applied at that point.
export function visibleSnapshot(
  snapshot: Snapshot | null,
  config: TenantConfig,
  configLoading: boolean,
): Snapshot | null {
  if (!snapshot || configLoading) return null;
  return scopeSnapshot(snapshot, config);
}
