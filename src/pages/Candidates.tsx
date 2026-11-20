import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { PageState } from '../components/PageState';
import { NavCandidates, Refresh } from '../components/icons';
import { effectiveRole } from '../../shared/roles.js';
import { useTenant } from '../lib/tenant';
import {
  canManageCatalog,
  currencyOptions,
  FILE_STAGES,
  FILE_STAGE_META,
  fileStageLabel,
  filterCandidateFiles,
  formatFee,
  normalizeCurrency,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_META,
  paymentStatusLabel,
  sortCandidateFiles,
  validateCandidateFile,
  type CandidateFile,
  type Service,
  type ValidCandidateFile,
} from '../lib/catalog';
import {
  createCandidateFile,
  deleteCandidateFile,
  fetchCatalog,
  updateCandidateFile,
  type CatalogData,
} from '../lib/catalogApi';
import { PLACEHOLDER_LABEL } from '../lib/outreach';

interface CandidateFormProps {
  file: CandidateFile | null;
  services: Service[];
  corridors: string[];
  defaultCurrency: string;
  defaultStage1: number | null;
  defaultStage2: number | null;
  tenantId: string;
  onSaved: (message: string) => Promise<void>;
  onCancel: () => void;
}

function CandidateForm({
  file,
  services,
  corridors,
  defaultCurrency,
  defaultStage1,
  defaultStage2,
  tenantId,
  onSaved,
  onCancel,
}: CandidateFormProps) {
  const [fileNo, setFileNo] = useState(file?.fileNo ?? '');
  const [candidateName, setCandidateName] = useState(file?.candidateName ?? '');
  const [phone, setPhone] = useState(file?.phone ?? '');
  const [serviceId, setServiceId] = useState(file?.serviceId ?? '');
  const [corridor, setCorridor] = useState(file?.corridor ?? '');
  // An unknown stage or payment status is not silently repaired to the first
  // option: the form opens on the placeholder and validation asks for a value.
  const [stage, setStage] = useState<string>(file ? file.stage ?? '' : FILE_STAGES[0]);
  const [stage1, setStage1] = useState(
    file ? String(file.stage1Fee) : defaultStage1 == null ? '' : String(defaultStage1),
  );
  const [stage2, setStage2] = useState(
    file ? String(file.stage2Fee) : defaultStage2 == null ? '' : String(defaultStage2),
  );
  const [currency, setCurrency] = useState(file?.currency || defaultCurrency);
  const [paymentStatus, setPaymentStatus] = useState<string>(
    file ? file.paymentStatus ?? '' : PAYMENT_STATUSES[0],
  );
  const [owner, setOwner] = useState(file?.owner ?? '');
  const [notes, setNotes] = useState(file?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // An inactive service stays selectable on the file that already points at
  // it; a new file only sees services that are still offered.
  const choices = services.filter((service) => service.active || service.id === file?.serviceId);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const checked = validateCandidateFile({
      fileNo,
      candidateName,
      phone,
      serviceId,
      corridor,
      stage,
      stage1Fee: stage1,
      stage2Fee: stage2,
      currency,
      paymentStatus,
      owner,
      notes,
    });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const value: ValidCandidateFile = checked.value;
      if (file) await updateCandidateFile(file.id, value);
      else await createCandidateFile(value, tenantId);
      await onSaved(file ? `${value.fileNo} updated.` : `${value.fileNo} created.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the candidate file.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="card card-form catalog-form" onSubmit={(event) => void onSubmit(event)}>
      <div className="card-header">
        <div>
          <div className="card-title">{file ? `Edit ${file.fileNo}` : 'New candidate file'}</div>
          <div className="card-subtitle">
            The file number is unique. Stages, payment status and currency come from the database lists.
          </div>
        </div>
      </div>
      <div className="card-body">
        <div className="card-form-grid">
          <label className="composer-field">
            <span>File number</span>
            <input
              className="form-control"
              value={fileNo}
              autoFocus
              placeholder="File number"
              aria-label="File number"
              onChange={(event) => setFileNo(event.target.value)}
            />
          </label>
          <label className="composer-field">
            <span>Candidate name</span>
            <input
              className="form-control"
              value={candidateName}
              placeholder="Full name"
              aria-label="Candidate name"
              onChange={(event) => setCandidateName(event.target.value)}
            />
          </label>
          <label className="composer-field">
            <span>Phone</span>
            <input
              className="form-control"
              type="tel"
              value={phone}
              placeholder="Phone number"
              aria-label="Candidate phone"
              onChange={(event) => setPhone(event.target.value)}
            />
          </label>
          <label className="composer-field">
            <span>Service</span>
            <select
              className="form-control"
              value={serviceId}
              aria-label="Candidate service"
              onChange={(event) => setServiceId(event.target.value)}
            >
              <option value="">No service linked</option>
              {choices.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.name}{service.active ? '' : ' (inactive)'}
                </option>
              ))}
            </select>
          </label>
          <label className="composer-field">
            <span>Corridor</span>
            <input
              className="form-control"
              value={corridor}
              list="candidate-corridors"
              placeholder="Corridor"
              aria-label="Candidate corridor"
              onChange={(event) => setCorridor(event.target.value)}
            />
          </label>
          <label className="composer-field">
            <span>Owner</span>
            <input
              className="form-control"
              value={owner}
              placeholder="Who owns this file"
              aria-label="File owner"
              onChange={(event) => setOwner(event.target.value)}
            />
          </label>
          <label className="composer-field">
            <span>Stage</span>
            <select
              className="form-control"
              value={stage}
              aria-label="Candidate stage"
              onChange={(event) => setStage(event.target.value)}
            >
              {stage ? null : <option value="">Choose a stage…</option>}
              {FILE_STAGES.map((value) => (
                <option key={value} value={value}>{FILE_STAGE_META[value].label}</option>
              ))}
            </select>
          </label>
          <label className="composer-field">
            <span>Payment status</span>
            <select
              className="form-control"
              value={paymentStatus}
              aria-label="Payment status"
              onChange={(event) => setPaymentStatus(event.target.value)}
            >
              {paymentStatus ? null : <option value="">Choose a status…</option>}
              {PAYMENT_STATUSES.map((value) => (
                <option key={value} value={value}>{PAYMENT_STATUS_META[value].label}</option>
              ))}
            </select>
          </label>
          <label className="composer-field">
            <span>Currency</span>
            <select
              className="form-control"
              value={currency}
              aria-label="Candidate currency"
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
              aria-label="Candidate Stage 1 fee"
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
              aria-label="Candidate Stage 2 fee"
              onChange={(event) => setStage2(event.target.value)}
            />
          </label>
        </div>
        <label className="composer-field">
          <span>Notes</span>
          <textarea
            className="form-control"
            rows={2}
            value={notes}
            placeholder="Documents received, interview date, next step…"
            aria-label="Candidate notes"
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>
        <datalist id="candidate-corridors">
          {corridors.map((value) => <option key={value} value={value} />)}
        </datalist>
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        <div className="composer-actions">
          <span className="composer-note">
            {file
              ? 'Fees are checked against the server policy: only an owner or admin can change them.'
              : 'The file is created in your active tenant with the fees on this form.'}
          </span>
          <div className="composer-buttons">
            <button className="btn btn-outline" type="button" onClick={onCancel} disabled={saving}>Cancel</button>
            <button className="btn btn-primary" type="submit" disabled={saving}>
              {saving ? 'Saving…' : file ? 'Save file' : 'Create file'}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}

export function Candidates() {
  const { config } = useTenant();
  const role = effectiveRole(config.role, config.mode);
  const canManage = canManageCatalog(role);
  const [data, setData] = useState<CatalogData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<'create' | CandidateFile | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchCatalog());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load candidate files.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const services = data?.services ?? [];
  const serviceById = useMemo(() => new Map(services.map((service) => [service.id, service])), [services]);
  const files = useMemo(() => sortCandidateFiles(data?.candidates ?? []), [data]);
  const visible = useMemo(() => filterCandidateFiles(files, search), [files, search]);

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

  const onDelete = async (file: CandidateFile) => {
    if (!window.confirm(`Delete ${file.fileNo} (${file.candidateName})? This removes the row for everyone and cannot be undone.`)) {
      return;
    }
    setBusyId(file.id);
    setActionError(null);
    setNotice(null);
    try {
      await deleteCandidateFile(file.id);
      await load();
      setNotice(`${file.fileNo} deleted.`);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Could not delete the candidate file.');
    } finally {
      setBusyId(null);
    }
  };

  if (!data) {
    return <PageState pretitle="Candidates" title="Candidate files" loading={loading} error={error} onRetry={load} />;
  }

  const roleNote =
    role === 'caller'
      ? 'Caller membership: fees are visible, but only an owner or admin can create, edit or delete a candidate file.'
      : role === 'viewer'
        ? 'Viewer membership: read-only. An owner or admin manages candidate files.'
        : !canManage
          ? 'Read-only: this membership has no write role.'
          : null;

  return (
    <div className="page-wrapper">
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div className="page-pretitle">Candidates</div>
            <h1 className="page-title">Candidate files</h1>
          </div>
          <div className="page-actions">
            <button className="btn btn-outline" type="button" onClick={() => void load()} disabled={loading}>
              <Refresh />
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            {canManage ? (
              <button className="btn btn-primary" type="button" onClick={openCreate}>
                <NavCandidates />
                New file
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {error ? <div className="alert-inline" role="alert">Could not refresh: {error}. Showing the last loaded files.</div> : null}
      {actionError ? <div className="alert-inline" role="alert">{actionError}</div> : null}
      {notice ? <div className="alert-inline" role="status">{notice}</div> : null}
      {roleNote ? <div className="alert-inline">{roleNote}</div> : null}

      {form ? (
        <CandidateForm
          key={form === 'create' ? 'create' : form.id}
          file={form === 'create' ? null : form}
          services={services}
          corridors={config.corridors}
          defaultCurrency={normalizeCurrency(config.fees.currency) ?? ''}
          defaultStage1={config.fees.stage1}
          defaultStage2={config.fees.stage2}
          tenantId={config.id}
          onSaved={onSaved}
          onCancel={() => setForm(null)}
        />
      ) : null}

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">Candidate files</div>
            <div className="card-subtitle">
              {files.length
                ? `${files.length} file${files.length === 1 ? '' : 's'}, newest first. Each row records the fees it was quoted.`
                : 'One row per candidate, from the first call to enrolment.'}
            </div>
          </div>
          {files.length ? (
            <div className="dt-search">
              <input
                type="search"
                className="dt-input"
                autoComplete="off"
                placeholder="Search files…"
                aria-label="Search candidate files"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          ) : null}
        </div>

        {!files.length ? (
          <div className="empty-state">
            <div className="empty-state-icon"><NavCandidates /></div>
            <div className="empty-state-title">No candidate files yet</div>
            <div className="empty-state-text">
              Create the first file to track a candidate through lead, application, offer, visa and enrolment, with
              the Stage 1 and Stage 2 fees quoted to them.
            </div>
            {canManage ? (
              <div className="empty-state-actions">
                <button className="btn btn-primary" type="button" onClick={openCreate}>Create the first file</button>
              </div>
            ) : (
              <div className="empty-state-text">An owner or admin creates the first file.</div>
            )}
          </div>
        ) : !visible.length ? (
          <div className="empty-inline">No candidate file matches “{search.trim()}”.</div>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Candidate</th>
                  <th>Corridor</th>
                  <th>Stage</th>
                  <th>Stage 1</th>
                  <th>Stage 2</th>
                  <th>Payment</th>
                  <th>Owner</th>
                  {canManage ? <th aria-label="Actions" /> : null}
                </tr>
              </thead>
              <tbody>
                {visible.map((file) => {
                  const service = file.serviceId ? serviceById.get(file.serviceId) : null;
                  const stageMeta = file.stage ? FILE_STAGE_META[file.stage] : null;
                  const paymentMeta = file.paymentStatus ? PAYMENT_STATUS_META[file.paymentStatus] : null;
                  return (
                    <tr key={file.id}>
                      <td>
                        <div className="cell-title-row">
                          <span className="cell-mono">{file.fileNo}</span>
                          {file.isPlaceholder ? <span className="status status-blue">{PLACEHOLDER_LABEL}</span> : null}
                        </div>
                      </td>
                      <td>
                        <div className="cell-strong cell-clip" title={file.candidateName}>{file.candidateName}</div>
                        {file.phone ? <div className="cell-note cell-mono">{file.phone}</div> : null}
                      </td>
                      <td>
                        <div>{file.corridor || '—'}</div>
                        {service ? <div className="cell-note cell-clip" title={service.name}>{service.name}</div> : null}
                      </td>
                      <td>
                        <span className={`status status-${stageMeta?.tone ?? 'blue'}`}>{fileStageLabel(file.stage)}</span>
                      </td>
                      <td className="cell-mono">{formatFee(file.stage1Fee, file.currency)}</td>
                      <td className="cell-mono">{formatFee(file.stage2Fee, file.currency)}</td>
                      <td>
                        <span className={`status status-${paymentMeta?.tone ?? 'blue'}`}>
                          {paymentStatusLabel(file.paymentStatus)}
                        </span>
                      </td>
                      <td>{file.owner || '—'}</td>
                      {canManage ? (
                        <td>
                          <div className="table-actions">
                            <button
                              className="btn btn-outline btn-sm"
                              type="button"
                              onClick={() => { setNotice(null); setActionError(null); setForm(file); }}
                            >
                              Edit
                            </button>
                            <button
                              className="btn btn-danger btn-sm"
                              type="button"
                              disabled={busyId === file.id}
                              onClick={() => void onDelete(file)}
                            >
                              {busyId === file.id ? 'Deleting…' : 'Delete'}
                            </button>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
