import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageState } from '../components/PageState';
import { NavAudit, Refresh } from '../components/icons';
import { effectiveRole, roleLabel } from '../../shared/roles.js';
import { useTenant } from '../lib/tenant';
import {
  AUDIT_PAGE_SIZE,
  AUDIT_TARGET_LABELS,
  AUDIT_TARGET_TYPES,
  actionLabel,
  actionTone,
  auditActorLabel,
  auditDiff,
  auditFilterError,
  auditFilterParams,
  auditPageSummary,
  auditRoleLabel,
  auditRoleTone,
  canReadAudit,
  emptyAuditFilters,
  formatAuditTime,
  parseAuditFilters,
  targetTypeLabel,
  type AuditActor,
  type AuditEvent,
  type AuditFilters,
} from '../lib/audit';
import { fetchAuditActors, fetchAuditEvents } from '../lib/auditApi';

interface FilterDraft {
  actor: string;
  from: string;
  to: string;
  targetType: string;
  targetId: string;
}

const draftFrom = (filters: AuditFilters): FilterDraft => ({
  actor: filters.actor,
  from: filters.from,
  to: filters.to,
  targetType: filters.targetType,
  targetId: filters.targetId,
});

const actorOptionLabel = (actor: AuditActor): string =>
  actor.name || `Profile ${actor.id.slice(0, 8)}`;

export function Audit() {
  const { config, loading: configLoading, error: configError, refresh } = useTenant();
  const role = effectiveRole(config.role, config.mode);
  const allowed = canReadAudit(role);

  const [params, setParams] = useSearchParams();
  const query = params.toString();
  const filters = useMemo(() => parseAuditFilters(new URLSearchParams(query)), [query]);
  const filterError = auditFilterError(filters);
  const hasFilters = Boolean(
    filters.actor || filters.from || filters.to || filters.targetType || filters.targetId,
  );

  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actors, setActors] = useState<AuditActor[] | null>(null);
  const [actorError, setActorError] = useState<string | null>(null);
  const [draft, setDraft] = useState<FilterDraft>(() => draftFrom(filters));
  const [formError, setFormError] = useState<string | null>(null);

  // The address bar is the state. Back and forward re-seed the form.
  useEffect(() => {
    setDraft(draftFrom(filters));
    setFormError(null);
  }, [filters]);

  const load = useCallback(async () => {
    if (!allowed || filterError) {
      setEvents([]);
      setTotal(0);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const page = await fetchAuditEvents(config.id, filters);
      setEvents(page.events);
      setTotal(page.total);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read the audit log.');
    } finally {
      setLoading(false);
    }
  }, [allowed, config.id, filterError, filters]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!allowed) return;
    let alive = true;
    setActorError(null);
    void fetchAuditActors()
      .then((people) => {
        if (alive) setActors(people);
      })
      .catch((cause) => {
        if (alive) {
          setActorError(cause instanceof Error ? cause.message : 'Could not load the tenant directory.');
        }
      });
    return () => {
      alive = false;
    };
  }, [allowed]);

  const actorNames = useMemo(
    () => new Map((actors ?? []).map((actor) => [actor.id, actor.name])),
    [actors],
  );

  // The filter offers the live directory plus every actor captured in the
  // loaded events. A deleted profile therefore stays filterable by the name it
  // had when it made the change, while the value sent to the API is still the
  // historical profile id.
  const actorOptions = useMemo(() => {
    const people = new Map<string, AuditActor>();
    for (const actor of actors ?? []) people.set(actor.id, actor);
    for (const event of events ?? []) {
      if (!event.actorUserId) continue;
      const known = people.get(event.actorUserId);
      if (!known || !known.name) {
        people.set(event.actorUserId, { id: event.actorUserId, name: event.actorName ?? known?.name ?? '' });
      }
    }
    return [...people.values()].sort(
      (a, b) => (a.name || a.id).localeCompare(b.name || b.id) || a.id.localeCompare(b.id),
    );
  }, [actors, events]);

  const onApply = (event: FormEvent) => {
    event.preventDefault();
    const next: AuditFilters = { ...filters, ...draft, page: 1 };
    const problem = auditFilterError(next);
    if (problem) {
      setFormError(problem);
      return;
    }
    setFormError(null);
    setParams(auditFilterParams(next));
  };

  const onClear = () => {
    setDraft(draftFrom(emptyAuditFilters()));
    setFormError(null);
    setParams({});
  };

  const goToPage = (next: number) => {
    if (next < 1) return;
    setParams(auditFilterParams({ ...filters, page: next }));
  };

  if (configLoading) {
    return (
      <PageState
        pretitle="Administration"
        title="Audit log"
        loading
        error={null}
        onRetry={refresh}
        loadingText="Resolving your tenant and membership role."
      />
    );
  }

  if (configError && !config.id) {
    return (
      <PageState
        pretitle="Administration"
        title="Audit log"
        loading={false}
        error={configError}
        onRetry={refresh}
      />
    );
  }

  if (!allowed) {
    return (
      <div className="page-wrapper">
        <div className="page-header">
          <div className="page-header-row">
            <div>
              <div className="page-pretitle">Administration</div>
              <h1 className="page-title">Audit log</h1>
            </div>
          </div>
        </div>
        <div className="card">
          <div className="empty-state">
            <div className="empty-state-icon"><NavAudit /></div>
            <div className="empty-state-title">Owners and admins only</div>
            <div className="empty-state-text">
              The audit log records every privileged change in this tenant. Your role is{' '}
              {roleLabel(role) ?? 'not a member role'}, so the server returns no events and the
              navigation does not offer this page.
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (events === null) {
    return (
      <PageState
        pretitle="Administration"
        title="Audit log"
        loading={loading}
        error={error}
        onRetry={load}
        loadingText="Reading the tenant's audit events from Supabase."
      />
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  const orphanActor = draft.actor && !actorOptions.some((actor) => actor.id === draft.actor)
    ? draft.actor
    : '';
  const useActorInput = Boolean(actorError) && actorOptions.length === 0;
  const filterMessage = formError ?? filterError;

  return (
    <div className="page-wrapper">
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div className="page-pretitle">Administration</div>
            <h1 className="page-title">Audit log</h1>
          </div>
          <div className="page-actions">
            <button className="btn btn-outline" type="button" onClick={() => void load()} disabled={loading}>
              <Refresh />
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>
      </div>

      <div className="alert-inline">
        Every privileged change in this tenant, newest first. The database writes each event inside
        the change's transaction; nobody can edit or delete one.
      </div>

      {error ? (
        <div className="alert-inline" role="alert">
          Could not refresh the log: {error}{' '}
          <button className="btn btn-outline btn-sm" type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : null}

      <form className="card card-form audit-filter-form" onSubmit={onApply}>
        <div className="card-header">
          <div>
            <div className="card-title">Filters</div>
            <div className="card-subtitle">Filter by person, a UTC day range or one record.</div>
          </div>
        </div>
        <div className="card-body">
          {filterMessage ? <div className="alert-inline" role="alert">{filterMessage}</div> : null}
          {actorError ? (
            <div className="alert-inline">
              Could not load the tenant directory: {actorError} The actor filter accepts a profile id.
            </div>
          ) : null}

          <div className="audit-filter-grid">
            <label className="composer-field">
              <span>Actor</span>
              {useActorInput ? (
                <input
                  className="form-control"
                  value={draft.actor}
                  placeholder="Profile id"
                  aria-label="Actor profile id"
                  onChange={(event) => setDraft({ ...draft, actor: event.target.value.trim() })}
                />
              ) : (
                <select
                  className="form-control"
                  value={draft.actor}
                  aria-label="Actor"
                  onChange={(event) => setDraft({ ...draft, actor: event.target.value })}
                >
                  <option value="">Everyone</option>
                  {orphanActor ? (
                    <option value={orphanActor}>{`Profile ${orphanActor.slice(0, 8)}`}</option>
                  ) : null}
                  {actorOptions.map((actor) => (
                    <option key={actor.id} value={actor.id}>{actorOptionLabel(actor)}</option>
                  ))}
                </select>
              )}
            </label>

            <label className="composer-field">
              <span>From (UTC)</span>
              <input
                className="form-control"
                type="date"
                value={draft.from}
                aria-label="From date"
                onChange={(event) => setDraft({ ...draft, from: event.target.value })}
              />
            </label>

            <label className="composer-field">
              <span>To (UTC)</span>
              <input
                className="form-control"
                type="date"
                value={draft.to}
                aria-label="To date"
                onChange={(event) => setDraft({ ...draft, to: event.target.value })}
              />
            </label>

            <label className="composer-field">
              <span>Record type</span>
              <select
                className="form-control"
                value={draft.targetType}
                aria-label="Record type"
                onChange={(event) => setDraft({ ...draft, targetType: event.target.value })}
              >
                <option value="">All record types</option>
                {AUDIT_TARGET_TYPES.map((type) => (
                  <option key={type} value={type}>{AUDIT_TARGET_LABELS[type]}</option>
                ))}
              </select>
            </label>

            <label className="composer-field">
              <span>Record id</span>
              <input
                className="form-control"
                value={draft.targetId}
                placeholder="Paste the record id"
                aria-label="Record id"
                onChange={(event) => setDraft({ ...draft, targetId: event.target.value.trim() })}
              />
            </label>

            <div className="audit-filter-actions">
              <button className="btn btn-primary" type="submit">Apply filters</button>
              <button className="btn btn-outline" type="button" onClick={onClear}>Clear</button>
            </div>
          </div>
        </div>
      </form>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">Events</div>
            <div className="card-subtitle">
              {auditPageSummary(filters.page, total)} · ordered by time, newest first
            </div>
          </div>
        </div>

        {!events.length ? (
          <div className="empty-state">
            <div className="empty-state-icon"><NavAudit /></div>
            <div className="empty-state-title">
              {total > 0
                ? 'No events on this page'
                : filterError
                  ? 'Check the filters'
                  : hasFilters
                    ? 'No events match these filters'
                    : 'No audit events yet'}
            </div>
            <div className="empty-state-text">
              {total > 0
                ? 'This page is past the end of the log. Go back to the last page.'
                : hasFilters
                  ? 'Widen the date range, choose another person, or clear the record filter.'
                  : 'Every candidate file change, service edit, role change, document upload, centre status change and pipeline status change appears here with who made it and what changed.'}
            </div>
            {total > 0 ? (
              <div className="empty-state-actions">
                <button className="btn btn-outline" type="button" onClick={() => goToPage(totalPages)}>
                  Go to the last page
                </button>
              </div>
            ) : hasFilters ? (
              <div className="empty-state-actions">
                <button className="btn btn-outline" type="button" onClick={onClear}>Clear filters</button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table audit-table">
              <thead>
                <tr>
                  <th>Time (UTC)</th>
                  <th>Actor</th>
                  <th>Role</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Changes</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => {
                  const diff = auditDiff(event);
                  const actor = event.actorUserId;
                  return (
                    <tr key={event.id}>
                      <td className="cell-mono">{formatAuditTime(event.createdAt)}</td>
                      <td>
                        <span className="cell-strong">
                          {auditActorLabel(event.actorName, actor ? actorNames.get(actor) : undefined, actor)}
                        </span>
                      </td>
                      <td>
                        <span className={`status status-${auditRoleTone(event.actorRole)}`}>
                          {auditRoleLabel(event.actorRole)}
                        </span>
                      </td>
                      <td>
                        <span className={`status status-${actionTone(event.action)}`}>
                          {actionLabel(event.action)}
                        </span>
                      </td>
                      <td>
                        <div className="cell-strong">{targetTypeLabel(event.targetType)}</div>
                        <div className="cell-note cell-mono audit-target-id" title={event.targetId}>
                          {event.targetId || 'No record id'}
                        </div>
                      </td>
                      <td>
                        {diff.length ? (
                          <details className="audit-diff">
                            <summary>
                              {diff.length} field{diff.length === 1 ? '' : 's'} changed
                            </summary>
                            <table className="audit-diff-table">
                              <thead>
                                <tr>
                                  <th>Field</th>
                                  <th>Before</th>
                                  <th>After</th>
                                </tr>
                              </thead>
                              <tbody>
                                {diff.map((change) => (
                                  <tr key={change.field}>
                                    <td className="cell-mono">{change.field}</td>
                                    <td className="audit-diff-value">{change.before}</td>
                                    <td className="audit-diff-value">{change.after}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </details>
                        ) : (
                          <span className="cell-note">No field changes</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {events.length ? (
        <div className="audit-pagination">
          <div className="audit-pagination-note">{auditPageSummary(filters.page, total)}</div>
          <div className="table-actions">
            <button
              className="btn btn-outline btn-sm"
              type="button"
              disabled={filters.page <= 1 || loading}
              onClick={() => goToPage(filters.page - 1)}
            >
              Previous
            </button>
            <span className="audit-pagination-note">
              Page {filters.page} of {totalPages}
            </span>
            <button
              className="btn btn-outline btn-sm"
              type="button"
              disabled={filters.page >= totalPages || loading}
              onClick={() => goToPage(filters.page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
