export const PAGE_COOKIE: 'ks_page';
export const LEGACY_COOKIE: 'ks_session';
export const PAGE_SESSION_TTL_SECONDS: number;

export interface PageSession {
  sub: string;
  tenantId: string;
  role: 'owner' | 'admin' | 'caller' | 'viewer';
  issuedAt: number | null;
  expiresAt: number;
}

export function pageSessionConfigured(): boolean;
export function pageTenantId(): string;
export function cookieValue(cookieHeader: string | null | undefined, name: string): string;
export function pageSessionCookie(value: string, options?: { maxAge?: number }): string;
export function clearedPageCookie(): string;
export function signPageSession(input: {
  sub: string;
  tenantId: string;
  role: 'owner' | 'admin' | 'caller' | 'viewer';
  ttlSeconds?: number;
  now?: number;
}): Promise<string>;
export function verifyPageSession(value: unknown, options?: { now?: number }): Promise<PageSession | null>;
export function verifyPageCookie(cookieHeader: string | null | undefined, options?: { now?: number }): Promise<PageSession | null>;
export function pageSessionFromRequest(
  req: { headers?: unknown } | null | undefined,
  options?: { now?: number },
): Promise<PageSession | null>;
export function hasValidLegacySession(cookieHeader: string | null | undefined): Promise<boolean>;
