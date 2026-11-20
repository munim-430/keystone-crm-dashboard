import { canManage, roleLabel, type Role } from '../../shared/roles.js';

// The audit log: the pure half of ticket 14.
//
// One description of an audit event, the filter in the address bar, the UTC
// day bounds, the before/after diff and the owner/admin gate. Everything here
// is dependency-free so the page, the API wrapper and the unit tests agree.
// The server policy in 20261120_06_audit_log.sql is the authority; this module
// only mirrors it so a caller is never offered a read the server would deny.

export const AUDIT_PAGE_SIZE = 25;

// The target types the triggers write. A filter offers exactly these.
export const AUDIT_TARGET_TYPES = [
  'candidate_file',
  'service',
  'membership',
  'document',
  'centre',
  'pipeline',
] as const;
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

export const AUDIT_TARGET_LABELS: Record<AuditTargetType, string> = {
  candidate_file: 'Candidate file',
  service: 'Service',
  membership: 'Membership',
  document: 'Document',
  centre: 'Centre',
  pipeline: 'Pipeline',
};

export type AuditTone = 'green' | 'yellow' | 'blue' | 'red';

export const AUDIT_ACTION_META: Record<string, { label: string; tone: AuditTone }> = {
  'candidate_file.created': { label: 'Candidate file created', tone: 'green' },
  'candidate_file.updated': { label: 'Candidate file updated', tone: 'blue' },
  'candidate_file.deleted': { label: 'Candidate file deleted', tone: 'red' },
  'service.created': { label: 'Service created', tone: 'green' },
  'service.updated': { label: 'Service updated', tone: 'blue' },
  'service.deleted': { label: 'Service deleted', tone: 'red' },
  'membership.role_changed': { label: 'Membership role changed', tone: 'yellow' },
  'document.uploaded': { label: 'Document uploaded', tone: 'green' },
  'document.deleted': { label: 'Document deleted', tone: 'red' },
  'centre.status_changed': { label: 'Centre status changed', tone: 'yellow' },
  'centre.assignment_changed': { label: 'Centre assignment changed', tone: 'blue' },
  'pipeline.status_changed': { label: 'Pipeline status changed', tone: 'yellow' },
};

// The fields a diff never shows. The row id and tenant are already in the
// event; the timestamps are row bookkeeping, not a business change. The secret
// fields are redacted at write time and hidden again here so a legacy row or a
// hand-written row cannot surface a PIN.
export const AUDIT_HIDDEN_FIELDS = ['id', 'tenant_id', 'created_at', 'updated_at'] as const;
export const AUDIT_SECRET_FIELDS = ['pin', 'auth_user_id', 'assigned_caller_pin'] as const;

export interface AuditEvent {
  id: string;
  tenantId: string;
  // The profile id and name are a snapshot taken at write time. The id has no
  // foreign key and the name is not re-read, so an event survives a deleted or
  // renamed profile.
  actorUserId: string | null;
  actorName: string | null;
  actorRole: string | null;
  action: string;
  targetType: string;
  targetId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: Date | null;
}

export interface AuditFilters {
  // Profile id. Empty means every actor.
  actor: string;
  // UTC calendar day, YYYY-MM-DD. Empty means no bound.
  from: string;
  to: string;
  // One of AUDIT_TARGET_TYPES, or empty for every record type.
  targetType: string;
  targetId: string;
  // 1-based. The URL omits page 1.
  page: number;
}

export interface AuditDateBounds {
  from: string | null;
  toExclusive: string | null;
}

export interface AuditDiffField {
  field: string;
  before: string;
  after: string;
}

export interface AuditError {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}

export interface AuditActor {
  id: string;
  name: string;
}

const text = (value: unknown): string => (value == null ? '' : String(value).trim());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAuditUuid(value: unknown): boolean {
  return UUID.test(text(value));
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// A calendar day, not a timestamp. `new Date('2026-02-30')` silently rolls
// over, so the round trip decides: a value that is not the same UTC day is not
// a real date.
export function isCalendarDate(value: unknown): boolean {
  const raw = text(value);
  const match = DATE.exec(raw);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isAuditTargetType(value: unknown): value is AuditTargetType {
  return (AUDIT_TARGET_TYPES as readonly string[]).includes(text(value));
}

export function emptyAuditFilters(): AuditFilters {
  return { actor: '', from: '', to: '', targetType: '', targetId: '', page: 1 };
}

// The address bar is the filter state: a shared or bookmarked link reproduces
// the same view. An unknown target type is kept so the page can name it as
// invalid instead of silently widening the query.
export function parseAuditFilters(input: { get(name: string): string | null }): AuditFilters {
  const page = Number.parseInt(text(input.get('page')), 10);
  return {
    actor: text(input.get('actor')).toLowerCase(),
    from: text(input.get('from')),
    to: text(input.get('to')),
    targetType: text(input.get('target_type')).toLowerCase(),
    targetId: text(input.get('target_id')),
    page: Number.isFinite(page) && page > 0 ? Math.min(page, 100000) : 1,
  };
}

// The same filter as URL parameters. Defaults are omitted so a clean log has a
// clean address.
export function auditFilterParams(filters: AuditFilters): Record<string, string> {
  const params: Record<string, string> = {};
  if (filters.actor) params.actor = filters.actor.toLowerCase();
  if (filters.from) params.from = filters.from;
  if (filters.to) params.to = filters.to;
  if (filters.targetType) params.target_type = filters.targetType;
  if (filters.targetId) params.target_id = filters.targetId;
  if (filters.page > 1) params.page = String(filters.page);
  return params;
}

// A malformed filter is named before a request is made. A request with an
// invalid uuid would otherwise be a PostgREST 22P02 instead of a sentence.
export function auditFilterError(filters: AuditFilters): string | null {
  if (filters.actor && !isAuditUuid(filters.actor)) {
    return 'Choose a person from the list, or clear the actor filter.';
  }
  if (filters.from && !isCalendarDate(filters.from)) {
    return 'The start date is not a real date.';
  }
  if (filters.to && !isCalendarDate(filters.to)) {
    return 'The end date is not a real date.';
  }
  if (filters.from && filters.to && filters.from > filters.to) {
    return 'The start date is after the end date.';
  }
  if (filters.targetType && !isAuditTargetType(filters.targetType)) {
    return 'Choose a record type from the list.';
  }
  if (filters.targetId && !filters.targetType) {
    return 'Choose a record type before filtering by record id.';
  }
  return null;
}

// The database stores timestamptz. A day filter is a UTC day: from 00:00:00
// inclusive to the next 00:00:00 exclusive, so a to-date includes the whole
// day and a month or year boundary rolls over correctly.
export function auditDateBounds(from: string, to: string): AuditDateBounds {
  const start = isCalendarDate(from) ? `${from}T00:00:00.000Z` : null;
  let end: string | null = null;
  if (isCalendarDate(to)) {
    const [year, month, day] = to.split('-').map(Number);
    end = new Date(Date.UTC(year, month - 1, day + 1)).toISOString();
  }
  return { from: start, toExclusive: end };
}

export function auditPageRange(page: number): { from: number; to: number } {
  const safe = Number.isInteger(page) && page > 0 ? page : 1;
  const from = (safe - 1) * AUDIT_PAGE_SIZE;
  return { from, to: from + AUDIT_PAGE_SIZE - 1 };
}

export function auditPageSummary(page: number, total: number): string {
  if (!Number.isFinite(total) || total <= 0) return 'No events';
  const safe = Number.isInteger(page) && page > 0 ? page : 1;
  const start = (safe - 1) * AUDIT_PAGE_SIZE + 1;
  if (start > total) return 'No events on this page';
  const end = Math.min(safe * AUDIT_PAGE_SIZE, total);
  return `${start}–${end} of ${total} event${total === 1 ? '' : 's'}`;
}

const objectOrNull = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const dateOrNull = (value: unknown): Date | null => {
  const raw = text(value);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

// A row read before the trigger exists, or a row written by hand, still maps to
// a usable event. An unknown action keeps its raw name; nothing throws.
export function normalizeAuditEvent(row: Record<string, unknown>): AuditEvent {
  return {
    id: text(row.id),
    tenantId: text(row.tenant_id),
    actorUserId: text(row.actor_user_id) || null,
    actorName: text(row.actor_name) || null,
    actorRole: text(row.actor_role) || null,
    action: text(row.action) || 'unknown',
    targetType: text(row.target_type),
    targetId: text(row.target_id),
    before: objectOrNull(row.before),
    after: objectOrNull(row.after),
    createdAt: dateOrNull(row.created_at),
  };
}

export function actionLabel(action: string): string {
  const known = AUDIT_ACTION_META[action];
  if (known) return known.label;
  const words = action.replace(/[._]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Unknown event';
}

export function actionTone(action: string): AuditTone {
  return AUDIT_ACTION_META[action]?.tone ?? 'blue';
}

export function targetTypeLabel(type: string): string {
  return isAuditTargetType(type) ? AUDIT_TARGET_LABELS[type] : type || 'Record';
}

// The event's captured name wins: it is what the person was called when the
// change happened. A live directory name is the fallback for an old row written
// before the name existed; the short profile id is the neutral last resort.
export function auditActorLabel(
  snapshotName: string | null | undefined,
  directoryName: string | null | undefined,
  profileId: string | null,
): string {
  const snapshot = text(snapshotName);
  if (snapshot) return snapshot;
  const current = text(directoryName);
  if (current) return current;
  return profileId ? `Profile ${profileId.slice(0, 8)}` : 'System';
}

export function auditRoleLabel(role: string | null | undefined): string {
  const label = roleLabel(role);
  if (label) return label;
  return text(role) || 'System';
}

export function auditRoleTone(role: string | null | undefined): AuditTone {
  if (role === 'owner') return 'green';
  if (role === 'caller') return 'yellow';
  if (role === 'admin' || role === 'viewer') return 'blue';
  return 'blue';
}

export function formatAuditTime(date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return 'Unknown time';
  const iso = date.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

function formatAuditValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value.trim() === '' ? '—' : value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.length ? JSON.stringify(value) : '[]';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

const hidden = new Set<string>([...AUDIT_HIDDEN_FIELDS, ...AUDIT_SECRET_FIELDS]);

// Only the fields that changed, sorted, formatted for a person. An insert has
// no before; a delete has no after; an update that only touched hidden fields
// yields an empty diff rather than a wall of noise.
export function auditDiff(event: Pick<AuditEvent, 'before' | 'after'>): AuditDiffField[] {
  const before = event.before ?? {};
  const after = event.after ?? {};
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((field) => !hidden.has(field))
    .sort();

  const diff: AuditDiffField[] = [];
  for (const field of fields) {
    const from = before[field];
    const to = after[field];
    if (JSON.stringify(from ?? null) === JSON.stringify(to ?? null)) continue;
    diff.push({ field, before: formatAuditValue(from), after: formatAuditValue(to) });
  }
  return diff;
}

export function canReadAudit(role: Role | null): boolean {
  return canManage(role);
}

export function describeAuditError(error: AuditError | null | undefined): string {
  const code = text(error?.code);
  const message = text(error?.message);

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    /does not exist|schema cache|relation .* not found|could not find the table/i.test(message)
  ) {
    return 'The audit log is not provisioned in this database yet. Apply migration 20261120_06_audit_log.sql, then reload this page.';
  }
  if (code === '42501') {
    return 'The server denied this read. Only an owner or an admin can open the audit log.';
  }
  if (code === 'PGRST301' || code === '401') {
    return 'Your session expired. Sign in again to read the audit log.';
  }
  return message || 'Could not read the audit log.';
}
