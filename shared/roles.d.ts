export type Role = 'owner' | 'admin' | 'caller' | 'viewer';

export const ROLES: readonly Role[];
export const OWNER_PAGES: readonly string[];
export const MANAGER_PAGES: readonly string[];
export const PAGE_REQUIREMENTS: Readonly<Record<string, 'owner' | 'admin'>>;
export const ROLE_LABELS: Readonly<Record<Role, string>>;

export function isRole(value: unknown): value is Role;
export function pageStem(page: unknown): string;
export function pageRequirement(page: unknown): 'owner' | 'admin' | 'member';
export function rolesForPage(page: unknown): readonly Role[];
export function canOpenPage(role: string | null | undefined, page: unknown): boolean;
export function canManage(role: string | null | undefined): boolean;
export function canOwn(role: string | null | undefined): boolean;
export function isReadOnly(role: string | null | undefined): boolean;
export function roleLabel(role: string | null | undefined): string | null;
export function effectiveRole(role: string | null | undefined, mode: string | null | undefined): Role | null;
