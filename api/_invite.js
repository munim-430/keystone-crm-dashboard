export const ROLES = ['owner', 'admin', 'caller', 'viewer'];
export const HUBS = ['ALL', 'CALLER_1', 'CALLER_2', 'CALLER_3'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Pure validation, shared by the route and its tests.
export function validateInvite(body) {
  const errors = [];
  const email = String(body?.email ?? '').trim().toLowerCase();
  const name = String(body?.name ?? '').trim().replace(/\s+/g, ' ');
  const role = String(body?.role ?? '').trim().toLowerCase();
  const hub = String(body?.hub ?? 'ALL').trim().toUpperCase();
  const phone = String(body?.phone ?? '').trim();
  const profileId = String(body?.profileId ?? '').trim();
  const pin = String(body?.pin ?? '').trim();
  const linkTo = Boolean(profileId || pin);

  if (!EMAIL.test(email)) errors.push('A valid email address is required.');
  if (!linkTo && (name.length < 2 || name.length > 80)) errors.push('A name between 2 and 80 characters is required.');
  if (profileId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(profileId)) errors.push('profileId must be a UUID.');
  if (pin && !/^[0-9]{4}$/.test(pin)) errors.push('pin must be four digits.');
  if (profileId && pin) errors.push('Pass either profileId or pin, not both.');
  if (!ROLES.includes(role)) errors.push(`Role must be one of: ${ROLES.join(', ')}.`);
  if (!HUBS.includes(hub)) errors.push(`Hub must be one of: ${HUBS.join(', ')}.`);
  if (role === 'caller' && hub === 'ALL') errors.push('A caller needs a specific hub.');
  if (role !== 'caller' && hub !== 'ALL') errors.push('Only a caller can be assigned to a single hub.');
  if (phone && !/^\+?[0-9 ()-]{6,20}$/.test(phone)) errors.push('Phone number looks invalid.');

  return {
    ok: errors.length === 0,
    errors,
    value: { email, name, role, hub, phone: phone || null, profileId: profileId || null, pin: pin || null },
  };
}

// The dashboard's existing profile/role columns predate memberships.
export function legacyProfileRole(role) {
  if (role === 'owner' || role === 'admin') return 'admin';
  if (role === 'caller') return 'telecaller';
  return 'viewer';
}
