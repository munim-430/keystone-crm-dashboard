import { describe, expect, it } from 'vitest';
import {
  AUDIT_PAGE_SIZE,
  AUDIT_TARGET_LABELS,
  AUDIT_TARGET_TYPES,
  actionLabel,
  actionTone,
  auditActorLabel,
  auditDateBounds,
  auditDiff,
  auditFilterError,
  auditFilterParams,
  auditPageRange,
  auditPageSummary,
  auditRoleLabel,
  auditRoleTone,
  canReadAudit,
  describeAuditError,
  emptyAuditFilters,
  formatAuditTime,
  isCalendarDate,
  normalizeAuditEvent,
  parseAuditFilters,
  targetTypeLabel,
  type AuditEvent,
  type AuditFilters,
} from './audit';

const TENANT = '00000000-0000-0000-0000-000000000001';
const PROFILE = '11111111-1111-4111-8111-111111111111';

const filters = (overrides: Partial<AuditFilters> = {}): AuditFilters => ({
  ...emptyAuditFilters(),
  ...overrides,
});

const event = (overrides: Partial<AuditEvent> = {}): AuditEvent => ({
  id: 'e1',
  tenantId: TENANT,
  actorUserId: PROFILE,
  actorName: 'Owner Audit',
  actorRole: 'owner',
  action: 'candidate_file.updated',
  targetType: 'candidate_file',
  targetId: 'c1',
  before: { stage: 'lead' },
  after: { stage: 'visa' },
  createdAt: new Date('2026-11-20T14:05:00Z'),
  ...overrides,
});

const params = (entries: Record<string, string> = {}) => new URLSearchParams(entries);

describe('parseAuditFilters', () => {
  it('starts empty with page 1', () => {
    expect(parseAuditFilters(params())).toEqual(emptyAuditFilters());
  });

  it('reads every filter from the address bar', () => {
    const parsed = parseAuditFilters(
      params({
        actor: `  ${PROFILE.toUpperCase()}  `,
        from: '2026-11-01',
        to: '2026-11-20',
        target_type: 'Candidate_File',
        target_id: ' abc ',
        page: '3',
      }),
    );
    expect(parsed).toEqual({
      actor: PROFILE,
      from: '2026-11-01',
      to: '2026-11-20',
      targetType: 'candidate_file',
      targetId: 'abc',
      page: 3,
    });
  });

  it('keeps an unknown record type so validation can name it', () => {
    expect(parseAuditFilters(params({ target_type: 'invoice' })).targetType).toBe('invoice');
  });

  it('treats a missing, zero, negative or non-numeric page as page 1', () => {
    for (const page of [undefined, '0', '-2', 'abc', '']) {
      expect(parseAuditFilters(params(page === undefined ? {} : { page })).page).toBe(1);
    }
    expect(parseAuditFilters(params({ page: '2.9' })).page).toBe(2);
    expect(parseAuditFilters(params({ page: ' 4 ' })).page).toBe(4);
  });

  it('caps an absurd page instead of passing it to PostgREST', () => {
    expect(parseAuditFilters(params({ page: '999999999' })).page).toBe(100000);
  });
});

describe('auditFilterParams', () => {
  it('omits every default, so a clean log has a clean address', () => {
    expect(auditFilterParams(emptyAuditFilters())).toEqual({});
  });

  it('writes every active filter and the page', () => {
    expect(
      auditFilterParams(
        filters({
          actor: PROFILE.toUpperCase(),
          from: '2026-11-01',
          to: '2026-11-20',
          targetType: 'centre',
          targetId: 'centre-a',
          page: 2,
        }),
      ),
    ).toEqual({
      actor: PROFILE,
      from: '2026-11-01',
      to: '2026-11-20',
      target_type: 'centre',
      target_id: 'centre-a',
      page: '2',
    });
  });

  it('round-trips through the parser', () => {
    const original = filters({
      actor: PROFILE,
      from: '2026-11-01',
      to: '2026-11-20',
      targetType: 'document',
      targetId: 'd1',
      page: 4,
    });
    expect(parseAuditFilters(params(auditFilterParams(original)))).toEqual(original);
  });
});

describe('isCalendarDate', () => {
  it('accepts real calendar days, including leap day', () => {
    expect(isCalendarDate('2026-11-20')).toBe(true);
    expect(isCalendarDate('2024-02-29')).toBe(true);
    expect(isCalendarDate('2000-02-29')).toBe(true);
  });

  it('rejects a day that rolls over, a bad month and a wrong shape', () => {
    expect(isCalendarDate('2026-02-29')).toBe(false);
    expect(isCalendarDate('2026-02-30')).toBe(false);
    expect(isCalendarDate('2026-13-01')).toBe(false);
    expect(isCalendarDate('2026-00-10')).toBe(false);
    expect(isCalendarDate('2026-11-00')).toBe(false);
    expect(isCalendarDate('2026-1-1')).toBe(false);
    expect(isCalendarDate('20-11-2026')).toBe(false);
    expect(isCalendarDate('')).toBe(false);
  });
});

describe('auditFilterError', () => {
  it('accepts an empty filter', () => {
    expect(auditFilterError(emptyAuditFilters())).toBeNull();
  });

  it('rejects an actor that is not a profile uuid', () => {
    expect(auditFilterError(filters({ actor: 'hasib' }))).toMatch(/choose a person/i);
    expect(auditFilterError(filters({ actor: PROFILE.toUpperCase() }))).toBeNull();
  });

  it('rejects an impossible or inverted day range', () => {
    expect(auditFilterError(filters({ from: '2026-02-30' }))).toMatch(/start date/i);
    expect(auditFilterError(filters({ to: '2026-11-31' }))).toMatch(/end date/i);
    expect(auditFilterError(filters({ from: '2026-11-20', to: '2026-11-01' }))).toMatch(/after the end date/i);
    expect(auditFilterError(filters({ from: '2026-11-20', to: '2026-11-20' }))).toBeNull();
  });

  it('requires a known record type and a type before an id', () => {
    expect(auditFilterError(filters({ targetType: 'invoice' }))).toMatch(/record type/i);
    expect(auditFilterError(filters({ targetId: 'c1' }))).toMatch(/record type before/i);
    expect(auditFilterError(filters({ targetType: 'candidate_file' }))).toBeNull();
    expect(auditFilterError(filters({ targetType: 'candidate_file', targetId: 'c1' }))).toBeNull();
  });
});

describe('auditDateBounds', () => {
  it('has no bounds when the days are blank', () => {
    expect(auditDateBounds('', '')).toEqual({ from: null, toExclusive: null });
  });

  it('turns a single day into a UTC half-open range', () => {
    expect(auditDateBounds('2026-11-20', '2026-11-20')).toEqual({
      from: '2026-11-20T00:00:00.000Z',
      toExclusive: '2026-11-21T00:00:00.000Z',
    });
  });

  it('rolls the to-date over a month and a year', () => {
    expect(auditDateBounds('', '2026-12-31')).toEqual({
      from: null,
      toExclusive: '2027-01-01T00:00:00.000Z',
    });
    expect(auditDateBounds('', '2024-02-28').toExclusive).toBe('2024-02-29T00:00:00.000Z');
  });

  it('ignores an invalid day rather than guessing a bound', () => {
    expect(auditDateBounds('not-a-day', '2026-02-30')).toEqual({ from: null, toExclusive: null });
  });
});

describe('pagination', () => {
  it(`asks for ${AUDIT_PAGE_SIZE} rows at the right offset`, () => {
    expect(auditPageRange(1)).toEqual({ from: 0, to: AUDIT_PAGE_SIZE - 1 });
    expect(auditPageRange(2)).toEqual({ from: AUDIT_PAGE_SIZE, to: AUDIT_PAGE_SIZE * 2 - 1 });
    expect(auditPageRange(0)).toEqual({ from: 0, to: AUDIT_PAGE_SIZE - 1 });
    expect(auditPageRange(2.5)).toEqual({ from: 0, to: AUDIT_PAGE_SIZE - 1 });
  });

  it('describes the visible slice without inventing rows', () => {
    expect(auditPageSummary(1, 0)).toBe('No events');
    expect(auditPageSummary(1, 1)).toBe('1–1 of 1 event');
    expect(auditPageSummary(1, 60)).toBe('1–25 of 60 events');
    expect(auditPageSummary(3, 60)).toBe('51–60 of 60 events');
    expect(auditPageSummary(7, 60)).toBe('No events on this page');
    expect(auditPageSummary(0, 60)).toBe('1–25 of 60 events');
  });
});

describe('normalizeAuditEvent', () => {
  it('maps a complete row', () => {
    expect(
      normalizeAuditEvent({
        id: 'e1',
        tenant_id: TENANT,
        actor_user_id: PROFILE,
        actor_name: 'Owner Audit',
        actor_role: 'admin',
        action: 'document.uploaded',
        target_type: 'document',
        target_id: 'd1',
        before: null,
        after: { name: 'Passport.pdf' },
        created_at: '2026-11-20T14:05:00.000Z',
      }),
    ).toEqual({
      id: 'e1',
      tenantId: TENANT,
      actorUserId: PROFILE,
      actorName: 'Owner Audit',
      actorRole: 'admin',
      action: 'document.uploaded',
      targetType: 'document',
      targetId: 'd1',
      before: null,
      after: { name: 'Passport.pdf' },
      createdAt: new Date('2026-11-20T14:05:00.000Z'),
    });
  });

  it('degrades a sparse or hand-written row without throwing', () => {
    const normalized = normalizeAuditEvent({
      action: '',
      before: ['not', 'an', 'object'],
      after: 'also not an object',
      created_at: 'not a date',
    });
    expect(normalized.id).toBe('');
    expect(normalized.actorUserId).toBeNull();
    expect(normalized.actorName).toBeNull();
    expect(normalized.actorRole).toBeNull();
    expect(normalized.action).toBe('unknown');
    expect(normalized.before).toBeNull();
    expect(normalized.after).toBeNull();
    expect(normalized.createdAt).toBeNull();
  });

  it('treats a blank tenant or target as empty rather than failing', () => {
    const normalized = normalizeAuditEvent({ tenant_id: '  ', target_type: null, target_id: undefined });
    expect(normalized.tenantId).toBe('');
    expect(normalized.targetType).toBe('');
    expect(normalized.targetId).toBe('');
  });
});

describe('labels', () => {
  it('names every trigger action and keeps an unknown action readable', () => {
    expect(actionLabel('candidate_file.created')).toBe('Candidate file created');
    expect(actionLabel('membership.role_changed')).toBe('Membership role changed');
    expect(actionLabel('candidate_file.archived')).toBe('Candidate file archived');
    expect(actionLabel('')).toBe('Unknown event');
    expect(actionTone('candidate_file.deleted')).toBe('red');
    expect(actionTone('candidate_file.archived')).toBe('blue');
  });

  it('labels every target type the triggers write', () => {
    for (const type of AUDIT_TARGET_TYPES) {
      expect(AUDIT_TARGET_LABELS[type]).toBeTruthy();
      expect(targetTypeLabel(type)).toBe(AUDIT_TARGET_LABELS[type]);
    }
    expect(targetTypeLabel('invoice')).toBe('invoice');
    expect(targetTypeLabel('')).toBe('Record');
  });

  it('prefers the captured actor name, then the directory, then a short profile or System', () => {
    expect(auditActorLabel('Hasibul Munim (then)', 'Hasibul Munim', PROFILE)).toBe('Hasibul Munim (then)');
    expect(auditActorLabel('', 'Hasibul Munim', PROFILE)).toBe('Hasibul Munim');
    expect(auditActorLabel('  ', '  ', PROFILE)).toBe('Profile 11111111');
    expect(auditActorLabel(undefined, undefined, null)).toBe('System');
  });

  it('reads the membership role and its tone, with System for a direct write', () => {
    expect(auditRoleLabel('owner')).toBe('Owner');
    expect(auditRoleLabel('caller')).toBe('Caller');
    expect(auditRoleLabel(null)).toBe('System');
    expect(auditRoleLabel('auditor')).toBe('auditor');
    expect(auditRoleTone('owner')).toBe('green');
    expect(auditRoleTone('caller')).toBe('yellow');
    expect(auditRoleTone('admin')).toBe('blue');
    expect(auditRoleTone(null)).toBe('blue');
  });

  it('formats time in UTC without the host time zone', () => {
    expect(formatAuditTime(new Date('2026-11-20T14:05:00Z'))).toBe('2026-11-20 14:05 UTC');
    expect(formatAuditTime(null)).toBe('Unknown time');
    expect(formatAuditTime(new Date('not a date'))).toBe('Unknown time');
  });
});

describe('auditDiff', () => {
  it('shows only the fields an update changed, sorted', () => {
    expect(
      auditDiff(
        event({
          before: { stage: 'lead', stage1_fee: 20000, notes: 'same', payment_status: 'unpaid' },
          after: { stage: 'visa', stage1_fee: 25000, notes: 'same', payment_status: 'paid' },
        }),
      ),
    ).toEqual([
      { field: 'payment_status', before: 'unpaid', after: 'paid' },
      { field: 'stage', before: 'lead', after: 'visa' },
      { field: 'stage1_fee', before: '20000', after: '25000' },
    ]);
  });

  it('shows the whole row on an upload and on a delete', () => {
    expect(
      auditDiff(event({ before: null, after: { name: 'Passport.pdf', size_bytes: 482000 } })),
    ).toEqual([
      { field: 'name', before: '—', after: 'Passport.pdf' },
      { field: 'size_bytes', before: '—', after: '482000' },
    ]);
    expect(
      auditDiff(event({ before: { name: 'Passport.pdf', size_bytes: 482000 }, after: null })),
    ).toEqual([
      { field: 'name', before: 'Passport.pdf', after: '—' },
      { field: 'size_bytes', before: '482000', after: '—' },
    ]);
  });

  it('hides row bookkeeping and never surfaces a PIN or an auth id', () => {
    const diff = auditDiff(
      event({
        before: {
          id: 'c1',
          tenant_id: TENANT,
          created_at: '2026-11-01',
          updated_at: '2026-11-01',
          pin: '1001',
          auth_user_id: 'auth-1',
          assigned_caller_pin: '9999',
          stage: 'lead',
        },
        after: {
          id: 'c1',
          tenant_id: TENANT,
          created_at: '2026-11-01',
          updated_at: '2026-11-20',
          pin: '1002',
          auth_user_id: 'auth-2',
          assigned_caller_pin: '8888',
          stage: 'visa',
        },
      }),
    );
    expect(diff).toEqual([{ field: 'stage', before: 'lead', after: 'visa' }]);
    expect(diff.map((change) => change.field)).not.toContain('pin');
    expect(diff.map((change) => change.field)).not.toContain('auth_user_id');
    expect(diff.map((change) => change.field)).not.toContain('assigned_caller_pin');
  });

  it('formats empty, null, boolean, array and object values', () => {
    const diff = auditDiff(
      event({
        before: { a: null, b: '', c: true, d: [1, 2], e: { x: 1 }, f: false },
        after: { a: null, b: 'text', c: false, d: [], e: { x: 2 }, f: true },
      }),
    );
    expect(diff).toEqual([
      { field: 'b', before: '—', after: 'text' },
      { field: 'c', before: 'Yes', after: 'No' },
      { field: 'd', before: '[1,2]', after: '[]' },
      { field: 'e', before: '{"x":1}', after: '{"x":2}' },
      { field: 'f', before: 'No', after: 'Yes' },
    ]);
  });

  it('returns no diff when only hidden fields moved', () => {
    expect(
      auditDiff(event({ before: { id: 'c1', updated_at: '2026-11-01' }, after: { id: 'c1', updated_at: '2026-11-20' } })),
    ).toEqual([]);
    expect(auditDiff(event({ before: null, after: null }))).toEqual([]);
  });
});

describe('canReadAudit', () => {
  it('admits an owner and an admin', () => {
    expect(canReadAudit('owner')).toBe(true);
    expect(canReadAudit('admin')).toBe(true);
  });

  it('denies a caller, a viewer and a session with no role', () => {
    expect(canReadAudit('caller')).toBe(false);
    expect(canReadAudit('viewer')).toBe(false);
    expect(canReadAudit(null)).toBe(false);
  });
});

describe('describeAuditError', () => {
  it('names a missing table as a provisioning step, not a crash', () => {
    expect(describeAuditError({ code: '42P01' })).toMatch(/not provisioned/i);
    expect(describeAuditError({ code: 'PGRST205' })).toMatch(/20261120_06_audit_log\.sql/);
    expect(describeAuditError({ message: 'Could not find the table public.audit_events in the schema cache' })).toMatch(
      /not provisioned/i,
    );
  });

  it('reads a policy denial and an expired session as sentences', () => {
    expect(describeAuditError({ code: '42501', message: 'permission denied' })).toMatch(/owner or an admin/i);
    expect(describeAuditError({ code: 'PGRST301' })).toMatch(/sign in again/i);
    expect(describeAuditError({ code: '401' })).toMatch(/sign in again/i);
  });

  it('passes an unknown server message through and has a fallback', () => {
    expect(describeAuditError({ code: 'XX000', message: 'Something broke.' })).toBe('Something broke.');
    expect(describeAuditError(null)).toBe('Could not read the audit log.');
  });
});
