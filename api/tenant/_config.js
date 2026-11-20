// Tenant configuration: the one contract the React shell, the sign-in card and
// the 58-page overlay read branding, corridors and fees from.
//
// Kept free of database and framework imports so the resolution rules can be
// exercised without a Supabase project. api/tenant/config.js supplies the store.
import { hasValidSession, send } from '../_auth.js';
import { isRole } from '../../shared/roles.js';
import { pageSessionFromRequest, pageTenantId } from '../../shared/page-session.js';

// The neutral brand used when a tenant has no settings. It is deliberately not
// the name of any customer.
export const BRANDING_FALLBACK = 'CRM';

const MEMBER_ROLES = ['owner', 'admin', 'caller', 'viewer'];

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function nullableText(value) {
  const cleaned = text(value);
  return cleaned || null;
}

function settingsOf(tenant) {
  const settings = tenant?.settings;
  return settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
}

function bodyBrandName(tenant) {
  const settings = settingsOf(tenant);
  return text(settings.brandName) || text(settings.legalName) || text(tenant?.name) || BRANDING_FALLBACK;
}

function numberOrNull(value) {
  if (value == null || value === '') return null;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

// Branding is the only part of a tenant that an unauthenticated visitor may
// see. Everything that could identify a customer, a price or a person travels
// in the full response only.
export function brandingOf(tenant) {
  const settings = settingsOf(tenant);
  return {
    brandName: bodyBrandName(tenant),
    legalName: text(settings.legalName) || text(tenant?.name),
    logo: nullableText(settings.logo),
    mark: nullableText(settings.mark),
    favicon: nullableText(settings.favicon),
    primaryColor: nullableText(settings.primaryColor),
  };
}

export function titleOf(tenant) {
  const brandName = bodyBrandName(tenant);
  if (brandName === BRANDING_FALLBACK || /(^|\s)CRM$/i.test(brandName)) return brandName;
  return `${brandName} CRM`;
}

function corridorsOf(tenant) {
  const corridors = settingsOf(tenant).corridors;
  if (!Array.isArray(corridors)) return [];
  return corridors.map(text).filter(Boolean);
}

function feesOf(tenant) {
  const settings = settingsOf(tenant);
  return {
    stage1: numberOrNull(settings.stage1Fee),
    stage2: numberOrNull(settings.stage2Fee),
    currency: nullableText(settings.currency),
  };
}

function contactOf(tenant) {
  const source = settingsOf(tenant).contact;
  const contact = source && typeof source === 'object' && !Array.isArray(source) ? source : {};
  const out = {};
  for (const key of ['phone', 'email', 'address']) {
    const value = text(contact[key]);
    if (value) out[key] = value;
  }
  return out;
}

function identityOf(tenant) {
  return { id: text(tenant.id), slug: text(tenant.slug), name: text(tenant.name) };
}

// The signed-out sign-in card gets the requested tenant's name and logo only;
// no corridors, fees or contact details.
export function publicTenantConfig(tenant) {
  return {
    ok: true,
    mode: 'public',
    tenant: { slug: text(tenant.slug), name: text(tenant.name) },
    branding: brandingOf(tenant),
    title: titleOf(tenant),
  };
}

export function memberTenantConfig(tenant, member, mode, hubDistricts = null) {
  return {
    ok: true,
    mode,
    tenant: identityOf(tenant),
    branding: brandingOf(tenant),
    title: titleOf(tenant),
    corridors: corridorsOf(tenant),
    fees: feesOf(tenant),
    contact: contactOf(tenant),
    role: MEMBER_ROLES.includes(member?.role) ? member.role : null,
    hub: nullableText(member?.hub),
    // A caller's territory, from the hub_districts reference data. Null for
    // every other role (they see the tenant) and while the table does not
    // exist; the browser then fails closed rather than showing every centre.
    hubDistricts: Array.isArray(hubDistricts) ? hubDistricts.map(text).filter(Boolean) : null,
  };
}

// Only a caller with a real hub needs the territory. The store lookup is
// optional so the handler still works with a store that does not expose it
// (the public read and the legacy session never reach here).
async function callerHubDistricts(store, member) {
  if (!member || member.role !== 'caller' || !member.hub || member.hub === 'ALL') return null;
  if (typeof store.hubDistricts !== 'function') return null;
  try {
    return await store.hubDistricts(member.tenantId, member.hub);
  } catch {
    return null;
  }
}

export function bearerToken(req) {
  const header = req?.headers?.authorization ?? req?.headers?.Authorization;
  if (typeof header !== 'string') return '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : '';
}

export function slugFromRequest(req) {
  if (typeof req?.url !== 'string' || !req.url.includes('?')) return '';
  try {
    return text(new URL(req.url, 'http://localhost').searchParams.get('slug'));
  } catch {
    return '';
  }
}

// The deployment serves one tenant. TENANT_SLUG pins it; otherwise a single
// active tenant is unambiguous and several are an error rather than a guess.
// `activeOnly` is false for the legacy session (the operator pinned that tenant)
// and true for public branding (a suspended tenant must not advertise itself).
export async function deploymentTenant(store, { activeOnly = false } = {}) {
  const configured = text(process.env.TENANT_SLUG);
  if (configured) return store.tenantBySlug(configured, { activeOnly });
  const active = await store.activeTenants();
  return active.length === 1 ? active[0] : null;
}

// The store is injected so the rules can be tested without Supabase:
//   verifyToken(token) -> { userId } | null
//   membershipForUser(userId) -> { tenantId, role, hub, status } | null
//   tenantById(id) / tenantBySlug(slug, { activeOnly }) / activeTenants()
export function createTenantConfigHandler({ store, session = hasValidSession, pageSession = pageSessionFromRequest } = {}) {
  if (!store) throw new Error('A tenant store is required.');

  return async function tenantConfig(req, res) {
    if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Method not allowed' });

    try {
      // 1. A verified account always wins, and its tenant is the one on its
      // membership. ?slug is ignored so a member of tenant B cannot ask for A.
      const token = bearerToken(req);
      if (token) {
        const auth = await store.verifyToken(token);
        if (!auth?.userId) return send(res, 401, { ok: false, error: 'Sign in with a valid account.' });

        const member = await store.membershipForUser(auth.userId);
        // An invite that has not been accepted is still a membership the
        // account layer admits (src/lib/auth.ts); only a disabled or missing
        // membership denies the caller.
        if (!member || member.status === 'disabled' || !isRole(member.role)) {
          return send(res, 403, { ok: false, error: 'This account has no active membership in a tenant.' });
        }

        const tenant = await store.tenantById(member.tenantId);
        if (!tenant) return send(res, 403, { ok: false, error: 'The membership points at a tenant that does not exist.' });
        return send(res, 200, memberTenantConfig(tenant, member, 'member', await callerHubDistricts(store, member)));
      }

      // 2. The signed page session (ticket 08). It carries the subject and the
      // tenant it was minted for, but the role and hub below come from a fresh
      // membership read: the cookie is an identity, not an authority.
      const page = await pageSession(req);
      if (page) {
        const pinnedTenant = pageTenantId();
        if (pinnedTenant && page.tenantId !== pinnedTenant) {
          return send(res, 403, { ok: false, error: 'This page session belongs to another tenant.' });
        }
        const member = await store.membershipForUser(page.sub);
        if (!member || member.status === 'disabled' || !isRole(member.role)) {
          return send(res, 403, { ok: false, error: 'This account has no active membership in a tenant.' });
        }
        // A stale cookie for a previous tenant cannot read the new tenant's
        // configuration: the fresh membership decides, and the mismatch denies.
        if (member.tenantId !== page.tenantId) {
          return send(res, 403, { ok: false, error: 'This page session no longer matches the membership.' });
        }
        const tenant = await store.tenantById(member.tenantId);
        if (!tenant) return send(res, 403, { ok: false, error: 'The membership points at a tenant that does not exist.' });
        return send(res, 200, memberTenantConfig(tenant, member, 'member', await callerHubDistricts(store, member)));
      }

      // 3. Transitional shared-password session: the deployment's tenant.
      if (session(req)) {
        const tenant = await deploymentTenant(store);
        if (!tenant) {
          return send(res, 503, {
            ok: false,
            error: 'The deployment tenant is not configured. Set TENANT_SLUG or keep exactly one active tenant.',
          });
        }
        return send(res, 200, memberTenantConfig(tenant, null, 'legacy'));
      }

      // 4. Signed out: branding only, for the tenant the request names or the
      // deployment's public tenant. The store reads with the service-role client
      // because RLS is not applied yet; this is the only anonymous branch, and
      // publicTenantConfig whitelists what leaves the server.
      const slug = slugFromRequest(req);
      const tenant = slug
        ? await store.tenantBySlug(slug, { activeOnly: true })
        : await deploymentTenant(store, { activeOnly: true });
      if (!tenant) {
        return send(res, 404, {
          ok: false,
          error: slug
            ? 'No such tenant.'
            : 'No public tenant is configured. Set TENANT_SLUG, keep exactly one active tenant, or pass ?slug=.',
        });
      }
      return send(res, 200, publicTenantConfig(tenant));
    } catch (error) {
      console.error('[tenant/config]', error instanceof Error ? error.message : error);
      return send(res, 500, { ok: false, error: 'Tenant configuration is unavailable.' });
    }
  };
}
