import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { SUPABASE_AUTH } from './authMode';
import { startPageSession } from './pageSession';
import { supabase } from './supabase';

export type TenantRole = 'owner' | 'admin' | 'caller' | 'viewer';

export interface TenantBranding {
  brandName: string;
  legalName: string;
  logo: string | null;
  mark: string | null;
  favicon: string | null;
  primaryColor: string | null;
}

export interface TenantFees {
  stage1: number | null;
  stage2: number | null;
  currency: string | null;
}

export interface TenantContact {
  phone?: string;
  email?: string;
  address?: string;
}

export interface TenantConfig {
  mode: 'member' | 'legacy' | 'public';
  id: string;
  slug: string;
  name: string;
  branding: TenantBranding;
  title: string;
  corridors: string[];
  fees: TenantFees;
  contact: TenantContact;
  role: TenantRole | null;
  hub: string | null;
  // A caller's districts from hub_districts. Null for every other role and
  // when the reference table is not available; the browser then shows no
  // centres rather than widening the caller to the whole tenant.
  hubDistricts: string[] | null;
}

// The neutral default. It must never be a customer's name or asset: a tenant
// without settings gets "CRM" and no logo, not the previous tenant's brand.
export const NEUTRAL_TENANT: TenantConfig = {
  mode: 'public',
  id: '',
  slug: '',
  name: '',
  branding: {
    brandName: 'CRM',
    legalName: '',
    logo: null,
    mark: null,
    favicon: null,
    primaryColor: null,
  },
  title: 'CRM',
  corridors: [],
  fees: { stage1: null, stage2: null, currency: null },
  contact: {},
  role: null,
  hub: null,
  hubDistricts: null,
};

const ROLES: TenantRole[] = ['owner', 'admin', 'caller', 'viewer'];
type UnknownRecord = Record<string, unknown>;

const record = (value: unknown): UnknownRecord =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as UnknownRecord) : {};

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const nullableText = (value: unknown): string | null => text(value) || null;

const numberOrNull = (value: unknown): number | null => {
  if (value == null || value === '') return null;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
};

function titleFor(brandName: string): string {
  if (brandName === 'CRM' || /(^|\s)CRM$/i.test(brandName)) return brandName;
  return `${brandName} CRM`;
}

// The endpoint is the source of truth, but the browser still validates the
// shape so a truncated or older response degrades to the neutral brand.
export function normalizeTenantConfig(raw: unknown): TenantConfig {
  const body = record(raw);
  const tenant = record(body.tenant);
  const branding = record(body.branding);
  const fees = record(body.fees);
  const contact = record(body.contact);

  const brandName =
    text(branding.brandName) || text(branding.legalName) || text(tenant.name) || NEUTRAL_TENANT.branding.brandName;
  const role = text(body.role) as TenantRole;

  return {
    mode: body.mode === 'member' || body.mode === 'legacy' ? body.mode : 'public',
    id: text(tenant.id),
    slug: text(tenant.slug),
    name: text(tenant.name),
    branding: {
      brandName,
      legalName: text(branding.legalName) || text(tenant.name),
      logo: nullableText(branding.logo),
      mark: nullableText(branding.mark),
      favicon: nullableText(branding.favicon),
      primaryColor: nullableText(branding.primaryColor),
    },
    title: text(body.title) || titleFor(brandName),
    corridors: Array.isArray(body.corridors) ? body.corridors.map(text).filter(Boolean) : [],
    fees: {
      stage1: numberOrNull(fees.stage1),
      stage2: numberOrNull(fees.stage2),
      currency: nullableText(fees.currency),
    },
    contact: {
      ...(text(contact.phone) ? { phone: text(contact.phone) } : {}),
      ...(text(contact.email) ? { email: text(contact.email) } : {}),
      ...(text(contact.address) ? { address: text(contact.address) } : {}),
    },
    role: ROLES.includes(role) ? role : null,
    hub: nullableText(body.hub),
    hubDistricts: Array.isArray(body.hubDistricts)
      ? body.hubDistricts.map(text).filter(Boolean)
      : null,
  };
}

export class TenantConfigError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'TenantConfigError';
    this.status = status;
  }
}

export interface TenantFetchOptions {
  token?: string | null;
  slug?: string;
}

// One contract for every surface. A token is the account mode; no token means
// the legacy cookie (same-origin) or, signed out, a public slug.
export async function fetchTenantConfig({ token, slug }: TenantFetchOptions = {}): Promise<TenantConfig> {
  const search = slug ? `?slug=${encodeURIComponent(slug)}` : '';
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`/api/tenant/config${search}`, {
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new TenantConfigError(res.status, `Tenant configuration returned ${res.status}.`);
  return normalizeTenantConfig(body);
}

// The deployment slug is an address, not branding. It can override which
// tenant the signed-out sign-in card asks about; when it is unset the card
// omits it and the endpoint resolves the deployment tenant itself.
export function publicTenantSlug(): string {
  return (import.meta.env.VITE_TENANT_SLUG ?? '').trim();
}

export function documentTitle(page: string, config: TenantConfig): string {
  const base = config.title || NEUTRAL_TENANT.title;
  return page ? `${page} | ${base}` : base;
}

// Favicon and colour follow the tenant. No tenant asset means no icon rather
// than the deploy's previous brand.
export function applyTenantChrome(config: TenantConfig): void {
  const root = document.documentElement;
  const primary = config.branding.primaryColor;
  if (primary) {
    root.style.setProperty('--primary', primary);
    root.style.setProperty('--primary-lt', `color-mix(in srgb, ${primary} 8%, transparent)`);
    root.style.setProperty('--primary-dk', `color-mix(in srgb, ${primary} 78%, #000)`);
  } else {
    root.style.removeProperty('--primary');
    root.style.removeProperty('--primary-lt');
    root.style.removeProperty('--primary-dk');
  }

  const icon = config.branding.favicon || config.branding.logo || config.branding.mark;
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.href = icon || 'data:,';
}

interface TenantContextValue {
  config: TenantConfig;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

const TenantContext = createContext<TenantContextValue | null>(null);

async function sessionToken(): Promise<string | null> {
  if (!SUPABASE_AUTH) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

interface TenantProviderProps {
  // The auth phase is known, so the provider does not fire a request while the
  // session is still being checked.
  ready: boolean;
  authenticated: boolean;
  children: ReactNode;
}

export function TenantProvider({ ready, authenticated, children }: TenantProviderProps) {
  const [config, setConfig] = useState<TenantConfig>(NEUTRAL_TENANT);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = authenticated && SUPABASE_AUTH ? await sessionToken() : null;
      const useCookie = authenticated && !SUPABASE_AUTH;
      const next = useCookie || token
        ? await fetchTenantConfig({ token })
        : await fetchTenantConfig({ slug: publicTenantSlug() || undefined });
      // Account mode: exchange the verified token for the short-lived page
      // cookie before the shell links to the 58 static pages. A failure here
      // (a deployment without PAGE_SESSION_SECRET) leaves the React dashboard
      // working and only the static pages guarded by the client check.
      if (token && next.mode === 'member') await startPageSession(token);
      setConfig(next);
      setError(null);
    } catch (cause) {
      setConfig(NEUTRAL_TENANT);
      setError(cause instanceof Error ? cause.message : 'Could not load tenant configuration.');
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  useEffect(() => {
    applyTenantChrome(config);
  }, [config]);

  const value = useMemo<TenantContextValue>(
    () => ({ config, loading, error, refresh: load }),
    [config, loading, error, load],
  );

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}

export function useTenant(): TenantContextValue {
  const value = useContext(TenantContext);
  if (!value) throw new Error('useTenant must be used inside TenantProvider');
  return value;
}
