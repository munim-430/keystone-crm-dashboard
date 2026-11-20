import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { PageState } from '../components/PageState';
import { NavServices, Refresh } from '../components/icons';
import { effectiveRole } from '../../shared/roles.js';
import { useTenant } from '../lib/tenant';
import {
  canManageCatalog,
  currencyOptions,
  filterServices,
  formatFee,
  normalizeCurrency,
  sortServices,
  validateService,
  type Service,
  type ValidService,
} from '../lib/catalog';
import { createService, fetchServices, setServiceActive, updateService } from '../lib/catalogApi';
import { PLACEHOLDER_LABEL } from '../lib/outreach';

interface ServiceFormProps {
  service: Service | null;
  corridors: string[];
  defaultCurrency: string;
  tenantId: string;
  onSaved: (message: string) => Promise<void>;
  onCancel: () => void;
}

function ServiceForm({ service, corridors, defaultCurrency, tenantId, onSaved, onCancel }: ServiceFormProps) {
  const [name, setName] = useState(service?.name ?? '');
  const [corridor, setCorridor] = useState(service?.corridor ?? '');
  const [description, setDescription] = useState(service?.description ?? '');
  const [stage1, setStage1] = useState(service ? String(service.stage1Fee) : '');
  const [stage2, setStage2] = useState(service ? String(service.stage2Fee) : '');
  const [currency, setCurrency] = useState(service?.currency || defaultCurrency);
  const [active, setActive] = useState(service ? service.active : true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const checked = validateService({ name, corridor, description, stage1Fee: stage1, stage2Fee: stage2, currency, active });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const value: ValidService = checked.value;
      if (service) await updateService(service.id, value);
      else await createService(value, tenantId);
      await onSaved(service ? `${value.name} updated.` : `${value.name} created.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the service.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="card card-form catalog-form" onSubmit={(event) => void onSubmit(event)}>
      <div className="card-header">
        <div>
          <div className="card-title">{service ? `Edit ${service.name}` : 'New service'}</div>
          <div className="card-subtitle">
            One corridor product and its two fees. Both fees accept a comma, for example 20,000.
          </div>
        </div>
      </div>
      <div className="card-body">
        <div className="card-form-grid">
          <label className="composer-field">
            <span>Name</span>
            <input
              className="form-control"
              value={name}
              autoFocus
              placeholder="Name of the service"
              aria-label="Service name"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="composer-field">
            <span>Corridor</span>
            <input
              className="form-control"
              value={corridor}
              list="service-corridors"
              placeholder="Corridor"
              aria-label="Service corridor"
              onChange={(event) => setCorridor(event.target.value)}
            />
          </label>
          <label className="composer-field">
            <span>Currency</span>
            <select
              className="form-control"
              value={currency}
              aria-label="Service currency"
              onChange={(event) => setCurrency(event.target.value)}
            >
              {currency ? null : <option value="">Choose a currency…</option>}
              {currencyOptions(currency).map((code) => (
                <option key={code} value={code}>{code}</option>
              ))}
            </select>
          </label>
          <label className="composer-field">
            <span>Stage 1 fee</span>
            <input
              className="form-control"
              type="text"
              inputMode="decimal"
              value={stage1}
              placeholder="0.00"
              aria-label="Stage 1 fee"
              onChange={(event) => setStage1(event.target.value)}
            />
          </label>
          <label className="composer-field">
            <span>Stage 2 fee</span>
            <input
              className="form-control"
              type="text"
              inputMode="decimal"
              value={stage2}
              placeholder="0.00"
              aria-label="Stage 2 fee"
              onChange={(event) => setStage2(event.target.value)}
            />
          </label>
          <div className="composer-field">
            <span>Status</span>
            <label className="form-check">
              <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
              <span>Active and offered for new files</span>
            </label>
          </div>
        </div>
        <label className="composer-field">
          <span>Description</span>
          <textarea
            className="form-control"
            rows={2}
            value={description}
            placeholder="What the route includes, and what the fee covers…"
            aria-label="Service description"
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <datalist id="service-corridors">
          {corridors.map((value) => <option key={value} value={value} />)}
        </datalist>
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        <div className="composer-actions">
          <span className="composer-note">
            {service ? 'The change applies to this service for every candidate file that points at it.' : 'The service is created in your active tenant and can be picked on a candidate file.'}
          </span>
          <div className="composer-buttons">
            <button className="btn btn-outline" type="button" onClick={onCancel} disabled={saving}>Cancel</button>
            <button className="btn btn-primary" type="submit" disabled={saving}>
              {saving ? 'Saving…' : service ? 'Save service' : 'Create service'}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}

export function Services() {
  const { config } = useTenant();
  const role = effectiveRole(config.role, config.mode);
  const canManage = canManageCatalog(role);
  const [services, setServices] = useState<Service[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<'create' | Service | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setServices(await fetchServices());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load services.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const sorted = useMemo(() => sortServices(services ?? []), [services]);
  const visible = useMemo(() => filterServices(sorted, search), [sorted, search]);

  const openCreate = () => {
    setNotice(null);
    setActionError(null);
    setForm('create');
  };

  const onSaved = async (message: string) => {
    await load();
    setForm(null);
    setActionError(null);
    setNotice(message);
  };

  const onToggleActive = async (service: Service) => {
    const deactivating = service.active;
    if (deactivating && !window.confirm(`Deactivate ${service.name}? Existing candidate files keep it, but it can no longer be picked for a new one.`)) {
      return;
    }
    setBusyId(service.id);
    setActionError(null);
    setNotice(null);
    try {
      await setServiceActive(service.id, !service.active);
      await load();
      setNotice(deactivating ? `${service.name} deactivated.` : `${service.name} reactivated.`);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Could not change the service.');
    } finally {
      setBusyId(null);
    }
  };

  if (!services) {
    return <PageState pretitle="Catalogue" title="Services" loading={loading} error={error} onRetry={load} />;
  }

  const roleNote =
    role === 'caller'
      ? 'Caller membership: fees are visible, but only an owner or admin can create, edit or deactivate a service.'
      : role === 'viewer'
        ? 'Viewer membership: read-only. An owner or admin manages the service catalogue.'
        : !canManage
          ? 'Read-only: this membership has no write role.'
          : null;

  return (
    <div className="page-wrapper">
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div className="page-pretitle">Catalogue</div>
            <h1 className="page-title">Services</h1>
          </div>
          <div className="page-actions">
            <button className="btn btn-outline" type="button" onClick={() => void load()} disabled={loading}>
              <Refresh />
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            {canManage ? (
              <button className="btn btn-primary" type="button" onClick={openCreate}>
                <NavServices />
                New service
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {error ? <div className="alert-inline" role="alert">Could not refresh: {error}. Showing the last loaded services.</div> : null}
      {actionError ? <div className="alert-inline" role="alert">{actionError}</div> : null}
      {notice ? <div className="alert-inline" role="status">{notice}</div> : null}
      {roleNote ? <div className="alert-inline">{roleNote}</div> : null}

      {form ? (
        <ServiceForm
          key={form === 'create' ? 'create' : form.id}
          service={form === 'create' ? null : form}
          corridors={config.corridors}
          defaultCurrency={normalizeCurrency(config.fees.currency) ?? ''}
          tenantId={config.id}
          onSaved={onSaved}
          onCancel={() => setForm(null)}
        />
      ) : null}

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">Service catalogue</div>
            <div className="card-subtitle">
              {sorted.length
                ? `${sorted.length} service${sorted.length === 1 ? '' : 's'}, active first. A candidate file records the fees it was quoted.`
                : 'A service is one corridor product with its Stage 1 and Stage 2 fee.'}
            </div>
          </div>
          {sorted.length ? (
            <div className="dt-search">
              <input
                type="search"
                className="dt-input"
                autoComplete="off"
                placeholder="Search services…"
                aria-label="Search services"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          ) : null}
        </div>

        {!sorted.length ? (
          <div className="empty-state">
            <div className="empty-state-icon"><NavServices /></div>
            <div className="empty-state-title">No services yet</div>
            <div className="empty-state-text">
              Create the first service to describe one corridor product and its Stage 1 and Stage 2 fee. A candidate
              file then records the service it was quoted against.
            </div>
            {canManage ? (
              <div className="empty-state-actions">
                <button className="btn btn-primary" type="button" onClick={openCreate}>Create the first service</button>
              </div>
            ) : (
              <div className="empty-state-text">An owner or admin creates the first service.</div>
            )}
          </div>
        ) : !visible.length ? (
          <div className="empty-inline">No service matches “{search.trim()}”.</div>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Corridor</th>
                  <th>Stage 1</th>
                  <th>Stage 2</th>
                  <th>Status</th>
                  {canManage ? <th aria-label="Actions" /> : null}
                </tr>
              </thead>
              <tbody>
                {visible.map((service) => (
                  <tr key={service.id}>
                    <td>
                      <div className="cell-title-row">
                        <span className="cell-strong cell-clip" title={service.name}>{service.name}</span>
                        {service.isPlaceholder ? <span className="status status-blue">{PLACEHOLDER_LABEL}</span> : null}
                      </div>
                      {service.description ? (
                        <div className="cell-note cell-clip" title={service.description}>{service.description}</div>
                      ) : null}
                    </td>
                    <td>{service.corridor || '—'}</td>
                    <td className="cell-mono">{formatFee(service.stage1Fee, service.currency)}</td>
                    <td className="cell-mono">{formatFee(service.stage2Fee, service.currency)}</td>
                    <td>
                      <span className={`status status-${service.active ? 'green' : 'red'}`}>
                        {service.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    {canManage ? (
                      <td>
                        <div className="table-actions">
                          <button
                            className="btn btn-outline btn-sm"
                            type="button"
                            onClick={() => { setNotice(null); setActionError(null); setForm(service); }}
                          >
                            Edit
                          </button>
                          <button
                            className="btn btn-outline btn-sm"
                            type="button"
                            disabled={busyId === service.id}
                            onClick={() => void onToggleActive(service)}
                          >
                            {busyId === service.id ? 'Saving…' : service.active ? 'Deactivate' : 'Reactivate'}
                          </button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
