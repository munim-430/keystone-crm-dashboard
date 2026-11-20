import { canOpenPage, isRole, roleLabel, type Role } from '../../shared/roles.js';

// The React shell's navigation, described once. An item that names a page
// delegates to the shared role map, so adding a surface to the map is enough to
// hide or show it here; a caller and a viewer never see an owner-only link. An
// app route that is not one of the 58 pages names its roles directly.
export type NavGroup = 'general' | 'administration';

export interface NavItem {
  id: string;
  label: string;
  href: string;
  group: NavGroup;
  page?: string;
  roles?: readonly Role[];
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', href: '/', group: 'general' },
  { id: 'centers', label: 'Centers', href: '/centers', group: 'general' },
  { id: 'messages', label: 'Messages', href: '/messages', group: 'general' },
  { id: 'pipelines', label: 'Pipelines', href: '/pipelines', group: 'general' },
  { id: 'services', label: 'Services', href: '/services', group: 'general' },
  { id: 'candidates', label: 'Candidates', href: '/candidates', group: 'general' },
  { id: 'documents', label: 'Documents', href: '/documents', group: 'general' },
  { id: 'pages', label: 'All admin pages', href: '/pages/', group: 'general' },
  {
    id: 'audit',
    label: 'Audit log',
    href: '/audit',
    group: 'administration',
    roles: ['owner', 'admin'],
  },
  {
    id: 'user_management',
    label: 'User management',
    href: '/pages/production/user_management.html',
    group: 'administration',
    page: 'user_management',
  },
  {
    id: 'settings',
    label: 'Settings',
    href: '/pages/production/settings.html',
    group: 'administration',
    page: 'settings',
  },
];

export function navigationForRole(role: Role | null): NavItem[] {
  return NAV_ITEMS.filter((item) => {
    if (item.roles) return isRole(role) && item.roles.includes(role);
    return item.page ? canOpenPage(role, item.page) : true;
  });
}

// The role line under the user's name. The hub is only meaningful to a caller;
// the legacy session is labelled as the deployment owner it is.
export function roleSummary(role: Role | null, hub: string | null, mode: string): string {
  if (!role) return mode === 'legacy' ? 'Deployment owner' : 'Member';
  const label = roleLabel(role) ?? 'Member';
  if (role === 'caller' && hub && hub !== 'ALL') return `${label} · ${hub}`;
  return label;
}

export function displayName(name: string | null | undefined, role: Role | null): string {
  return name?.trim() || roleLabel(role) || 'Signed in';
}

export function initialOf(name: string, fallback: string): string {
  return name.trim().charAt(0).toUpperCase() || fallback;
}
