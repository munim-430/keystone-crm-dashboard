import { supabase } from './supabase';
import {
  auditDateBounds,
  auditPageRange,
  describeAuditError,
  normalizeAuditEvent,
  type AuditActor,
  type AuditEvent,
  type AuditFilters,
} from './audit';

// The only module that talks to Supabase for the audit log.
//
// Reads use the browser client with the signed-in user's JWT. The select policy
// in 20261120_06_audit_log.sql is the authority: an owner or an admin sees the
// tenant's events, a caller or a viewer sees none. There is no service-role
// path here, and no write path at all — the triggers are the only writer.

export interface AuditEventPage {
  events: AuditEvent[];
  total: number;
}

// The tenant is sent explicitly as well as enforced by RLS. The extra predicate
// costs nothing and keeps a mis-scoped token from ever widening the read.
export async function fetchAuditEvents(
  tenantId: string,
  filters: AuditFilters,
): Promise<AuditEventPage> {
  const tenant = tenantId.trim();
  if (!tenant) throw new Error('This session has no active tenant. Sign in again.');

  const bounds = auditDateBounds(filters.from, filters.to);
  const range = auditPageRange(filters.page);

  let query = supabase
    .from('audit_events')
    .select('*', { count: 'exact' })
    .eq('tenant_id', tenant);

  if (filters.actor) query = query.eq('actor_user_id', filters.actor);
  if (bounds.from) query = query.gte('created_at', bounds.from);
  if (bounds.toExclusive) query = query.lt('created_at', bounds.toExclusive);
  if (filters.targetType) query = query.eq('target_type', filters.targetType);
  if (filters.targetId) query = query.eq('target_id', filters.targetId);

  // The stable order the brief requires: newest first, id as the tie-breaker so
  // two events in the same second cannot swap places between pages.
  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(range.from, range.to);

  if (error) throw new Error(describeAuditError(error));

  return {
    events: ((data ?? []) as unknown as Record<string, unknown>[]).map(normalizeAuditEvent),
    total: count ?? 0,
  };
}

// The actor filter needs a name for a profile id. An owner or an admin may read
// the tenant directory; a caller and a viewer never reach this page, and the
// server would deny the read anyway.
export async function fetchAuditActors(): Promise<AuditActor[]> {
  const { data, error } = await supabase
    .from('users')
    .select('id,name')
    .order('name', { ascending: true });

  if (error) {
    throw new Error(
      error.code === '42501'
        ? 'The server did not allow reading the tenant directory. Sign in as an owner or an admin.'
        : error.message || 'Could not load the tenant directory.',
    );
  }

  return ((data ?? []) as unknown as Record<string, unknown>[])
    .map((row) => ({
      id: row.id == null ? '' : String(row.id),
      name: row.name == null ? '' : String(row.name).trim(),
    }))
    .filter((actor) => actor.id);
}
