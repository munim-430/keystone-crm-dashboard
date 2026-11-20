import { hasValidSession } from './_auth.js';
import { bearerToken } from './tenant/_config.js';
import { isRole } from '../shared/roles.js';
import { pageSessionFromRequest, pageTenantId } from '../shared/page-session.js';

// One resolution of "who is calling" for a server route that needs more than a
// session check. The role always comes from a fresh membership read; the JWT
// and the page cookie contribute an identity, never a privilege.
//
// kind:
//   member     — a verified account with an active membership (role, tenantId, hub)
//   legacy     — the shared-password session, the deployment owner (transition)
//   anonymous  — no credential
//   invalid    — a bearer token that did not verify
//   memberless — a verified identity without a usable membership
export async function resolveActor(req, { store } = {}) {
  if (!store) throw new Error('A tenant store is required.');

  const token = bearerToken(req);
  if (token) {
    const auth = await store.verifyToken(token);
    if (!auth?.userId) return { kind: 'invalid' };
    const member = await store.membershipForUser(auth.userId);
    if (!member || member.status === 'disabled' || !isRole(member.role)) return { kind: 'memberless' };
    const pinned = pageTenantId();
    if (pinned && member.tenantId !== pinned) return { kind: 'memberless' };
    return {
      kind: 'member',
      role: member.role,
      tenantId: member.tenantId,
      hub: member.hub ?? null,
      profileId: member.profileId ?? null,
    };
  }

  const page = await pageSessionFromRequest(req);
  if (page) {
    const member = await store.membershipForUser(page.sub);
    if (!member || member.status === 'disabled' || !isRole(member.role)) return { kind: 'memberless' };
    if (member.tenantId !== page.tenantId) return { kind: 'memberless' };
    const pinned = pageTenantId();
    if (pinned && member.tenantId !== pinned) return { kind: 'memberless' };
    return {
      kind: 'member',
      role: member.role,
      tenantId: member.tenantId,
      hub: member.hub ?? null,
      profileId: member.profileId ?? null,
    };
  }

  if (hasValidSession(req)) return { kind: 'legacy', role: 'owner', tenantId: null, hub: null, profileId: null };
  return { kind: 'anonymous' };
}

// The common gate: a route that owns a tenant surface admits an owner only.
export function isOwnerActor(actor) {
  return Boolean(actor) && (actor.kind === 'legacy' || (actor.kind === 'member' && actor.role === 'owner'));
}
