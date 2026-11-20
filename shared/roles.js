// One description of who may open which admin page. Imported by the Vercel
// middleware, the React shell, the 58-page build and the tests, so a route
// cannot be owner-only in one place and open in another.
//
// The middleware is a fast denial, not the authority: the tenant-config
// endpoint re-reads the membership on every request, so a stale page cookie can
// open at most a generic shell whose first config call returns the current role.

export const ROLES = Object.freeze(['owner', 'admin', 'caller', 'viewer']);

// Owner-only surfaces.
export const OWNER_PAGES = Object.freeze(['user_management', 'settings']);

// Surfaces an owner and an admin share; a caller and a viewer are denied.
export const MANAGER_PAGES = Object.freeze([
  'tables',
  'tables_dynamic',
  'map',
  'notifications',
  'calendar',
  'widgets',
  'invoice',
  'orders',
  'pricing_tables',
]);

export const PAGE_REQUIREMENTS = Object.freeze({
  user_management: 'owner',
  settings: 'owner',
  tables: 'admin',
  tables_dynamic: 'admin',
  map: 'admin',
  notifications: 'admin',
  calendar: 'admin',
  widgets: 'admin',
  invoice: 'admin',
  orders: 'admin',
  pricing_tables: 'admin',
});

export const ROLE_LABELS = Object.freeze({
  owner: 'Owner',
  admin: 'Admin',
  caller: 'Caller',
  viewer: 'Viewer',
});

export function isRole(value) {
  return typeof value === 'string' && ROLES.includes(value);
}

// Accepts a pathname (/pages/production/settings.html), a filename
// (tables.html) or a bare stem. The directory path (/pages/) has no stem.
export function pageStem(page) {
  if (typeof page !== 'string') return '';
  let cleaned = page.trim().split(/[?#]/)[0];
  if (!cleaned) return '';
  // A trailing slash must not turn a restricted page into a generic one.
  cleaned = cleaned.replace(/\/+$/, '');
  if (!cleaned || cleaned === '/pages') return '';
  const tail = cleaned.split('/').filter(Boolean).pop() || '';
  return tail.replace(/\.html$/i, '');
}

export function pageRequirement(page) {
  return PAGE_REQUIREMENTS[pageStem(page)] ?? 'member';
}

export function rolesForPage(page) {
  const requirement = pageRequirement(page);
  if (requirement === 'owner') return Object.freeze(['owner']);
  if (requirement === 'admin') return Object.freeze(['owner', 'admin']);
  return ROLES;
}

export function canOpenPage(role, page) {
  return isRole(role) && rolesForPage(page).includes(role);
}

// A caller and a viewer never mutate through the shared surfaces; a caller's
// own write path (status and notes on an assigned centre) is checked against
// the assignment by the server policies.
export function canManage(role) {
  return role === 'owner' || role === 'admin';
}

export function canOwn(role) {
  return role === 'owner';
}

export function isReadOnly(role) {
  return role === 'viewer';
}

export function roleLabel(role) {
  return isRole(role) ? ROLE_LABELS[role] : null;
}

// The legacy shared-password session is the deployment owner during the
// transition; a public configuration has no role at all.
export function effectiveRole(role, mode) {
  if (isRole(role)) return role;
  return mode === 'legacy' ? 'owner' : null;
}
