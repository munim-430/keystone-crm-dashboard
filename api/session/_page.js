// POST /api/session/page exchanges a Supabase access token for the short-lived
// signed page cookie the 58 static pages are guarded by. DELETE clears it.
//
// The cookie is minted from the membership read in the database, never from a
// claim in the request. Every later config or data call re-reads the membership
// again, so a role change applies on the next request even if the cookie is
// still within its 10-minute lifetime.
import { readJson, send } from '../_auth.js';
import { bearerToken } from '../tenant/_config.js';
import { isRole } from '../../shared/roles.js';
import {
  PAGE_SESSION_TTL_SECONDS,
  clearedPageCookie,
  pageSessionCookie,
  pageTenantId,
  signPageSession,
} from '../../shared/page-session.js';

export function createPageSessionHandler({ store } = {}) {
  if (!store) throw new Error('A tenant store is required.');

  return async function pageSession(req, res) {
    if (req.method === 'DELETE') {
      res.setHeader('Set-Cookie', clearedPageCookie());
      return send(res, 200, { ok: true });
    }
    if (req.method !== 'POST') {
      return send(res, 405, { ok: false, error: 'Method not allowed' });
    }

    const token = bearerToken(req);
    if (!token) return send(res, 401, { ok: false, error: 'Sign in with a valid account.' });

    try {
      const auth = await store.verifyToken(token);
      if (!auth?.userId) {
        return send(res, 401, { ok: false, error: 'Sign in with a valid account.' });
      }

      const member = await store.membershipForUser(auth.userId);
      if (!member || member.status === 'disabled' || !isRole(member.role)) {
        return send(res, 403, { ok: false, error: 'This account has no active membership in a tenant.' });
      }

      // A caller may name the tenant it believes it is in; a mismatch is denied
      // rather than silently ignored, so a page session cannot cross tenants.
      const body = await readJson(req);
      const requestedTenant = typeof body.tenant_id === 'string' ? body.tenant_id.trim() : '';
      if (requestedTenant && requestedTenant !== member.tenantId) {
        return send(res, 403, { ok: false, error: 'That account does not belong to this tenant.' });
      }
      const pinnedTenant = pageTenantId();
      if (pinnedTenant && member.tenantId !== pinnedTenant) {
        return send(res, 403, { ok: false, error: 'That account does not belong to this tenant.' });
      }

      let value;
      try {
        value = await signPageSession({
          sub: auth.userId,
          tenantId: member.tenantId,
          role: member.role,
        });
      } catch {
        return send(res, 503, { ok: false, error: 'The page session is not configured on this deployment.' });
      }

      res.setHeader('Set-Cookie', pageSessionCookie(value));
      return send(res, 200, {
        ok: true,
        tenantId: member.tenantId,
        role: member.role,
        expiresIn: PAGE_SESSION_TTL_SECONDS,
      });
    } catch (error) {
      console.error('[session/page]', error instanceof Error ? error.message : error);
      return send(res, 500, { ok: false, error: 'The page session is unavailable.' });
    }
  };
}
