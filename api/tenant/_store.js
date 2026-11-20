// Server-side tenant reads. Every query runs with the service-role client
// because ticket 05's RLS matrix is authored but not applied; it is also the
// only way a shared-password session and a signed-out sign-in card can read a
// tenant before the account flip.
//
// The endpoint decides *which* tenant first (verified token + membership, the
// deployment slug, or an explicitly named active tenant) and only then reads it.
import { adminClient } from '../_supabaseAdmin.js';

const TENANT_COLUMNS = 'id,slug,name,status,settings';

function failure(error, fallback) {
  throw new Error(error?.message || fallback);
}

export const supabaseTenantStore = {
  // Verification is a Supabase Auth call, not a local decode: an expired,
  // forged or revoked token must not resolve a tenant.
  async verifyToken(accessToken) {
    const { data, error } = await adminClient().auth.getUser(accessToken);
    if (error || !data?.user) return null;
    return { userId: data.user.id, email: data.user.email ?? '' };
  },

  async membershipForUser(authUserId) {
    const admin = adminClient();
    const { data: profile, error } = await admin
      .from('users')
      .select('id,name,hub,tenant_id')
      .eq('auth_user_id', authUserId)
      .maybeSingle();
    if (error) failure(error, 'Could not read the profile.');
    if (!profile) return null;

    const { data: membership, error: membershipError } = await admin
      .from('memberships')
      .select('role,status')
      .eq('user_id', profile.id)
      .eq('tenant_id', profile.tenant_id)
      .maybeSingle();
    if (membershipError) failure(membershipError, 'Could not read the membership.');
    if (!membership) return null;

    return {
      profileId: profile.id,
      name: profile.name,
      hub: profile.hub,
      tenantId: profile.tenant_id,
      role: membership.role,
      status: membership.status,
    };
  },

  async tenantById(id) {
    const { data, error } = await adminClient()
      .from('tenants')
      .select(TENANT_COLUMNS)
      .eq('id', id)
      .maybeSingle();
    if (error) failure(error, 'Could not read the tenant.');
    return data ?? null;
  },

  async tenantBySlug(slug, { activeOnly = true } = {}) {
    let query = adminClient()
      .from('tenants')
      .select(TENANT_COLUMNS)
      .eq('slug', slug);
    if (activeOnly) query = query.eq('status', 'active');
    const { data, error } = await query.maybeSingle();
    if (error) failure(error, 'Could not read the tenant.');
    return data ?? null;
  },

  // The hub-to-district reference data. The table arrives with the RLS
  // migration (ticket 05); until it exists, the caller UI fails closed (no
  // centres) rather than widening a caller to the whole tenant. This is a
  // convenience scope; the row authority remains the policy matrix.
  async hubDistricts(tenantId, hub) {
    if (!tenantId || !hub) return null;
    const { data, error } = await adminClient()
      .from('hub_districts')
      .select('district')
      .eq('tenant_id', tenantId)
      .eq('hub', hub)
      .order('district', { ascending: true });
    if (error) return null;
    return (data ?? []).map((row) => row.district).filter(Boolean);
  },

  // Two rows are enough to tell one from several; the caller only needs to
  // know whether the deployment is unambiguous.
  async activeTenants() {
    const { data, error } = await adminClient()
      .from('tenants')
      .select(TENANT_COLUMNS)
      .eq('status', 'active')
      .order('slug', { ascending: true })
      .limit(2);
    if (error) failure(error, 'Could not read the active tenants.');
    return data ?? [];
  },
};
