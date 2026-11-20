import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageState } from '../components/PageState';
import { NavDocuments, Refresh } from '../components/icons';
import { effectiveRole } from '../../shared/roles.js';
import { useTenant } from '../lib/tenant';
import {
  canEditDocuments,
  documentKindLabel,
  downloadFileName,
  filterDocuments,
  formatDocumentDate,
  formatSize,
  sortDocuments,
  validateDocumentUpload,
  type Document,
  type DocumentTargetType,
  type DocumentTargets,
  type DocumentUploadDraft,
} from '../lib/documents';
import {
  deleteDocument,
  downloadDocument,
  fetchDocumentTargets,
  fetchDocuments,
  uploadDocument,
} from '../lib/documentsApi';
import { PLACEHOLDER_LABEL } from '../lib/outreach';

type DocumentView = 'files' | 'media';

interface UploadFormProps {
  tenantId: string;
  onUploaded: (message: string) => Promise<void>;
  onCancel: () => void;
}

function UploadForm({ tenantId, onUploaded, onCancel }: UploadFormProps) {
  const [targets, setTargets] = useState<DocumentTargets | null>(null);
  const [targetsError, setTargetsError] = useState<string | null>(null);
  const [targetType, setTargetType] = useState<DocumentTargetType>('candidate');
  const [targetId, setTargetId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const loadTargets = useCallback(async () => {
    setTargets(null);
    setTargetsError(null);
    try {
      setTargets(await fetchDocumentTargets());
    } catch (cause) {
      setTargetsError(cause instanceof Error ? cause.message : 'Could not load candidate files and centres.');
    }
  }, []);

  useEffect(() => {
    void loadTargets();
  }, [loadTargets]);

  const options = targets ? (targetType === 'candidate' ? targets.candidates : targets.centres) : [];
  const noTargets = targets !== null && targets.candidates.length === 0 && targets.centres.length === 0;

  const chooseTargetType = (next: DocumentTargetType) => {
    setTargetType(next);
    setTargetId('');
    setError(null);
  };

  const chooseFile = (next: File | null) => {
    setFile(next);
    setError(null);
    if (next) setName(next.name);
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!file) {
      setError('Choose a file to upload.');
      return;
    }
    if (!targetId) {
      setError(targetType === 'candidate' ? 'Choose the candidate file for this document.' : 'Choose the centre for this document.');
      return;
    }

    const draft: DocumentUploadDraft = {
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      name,
    };
    const checked = validateDocumentUpload(draft);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }

    setUploading(true);
    try {
      await uploadDocument({ file, draft, tenantId, target: { type: targetType, id: targetId } });
      await onUploaded(`${checked.value.name} uploaded.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not upload the document.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <form className="card card-form catalog-form doc-form" onSubmit={(event) => void onSubmit(event)}>
      <div className="card-header">
        <div>
          <div className="card-title">Upload a document</div>
          <div className="card-subtitle">
            The file is stored under this tenant's prefix in the private documents bucket.
          </div>
        </div>
      </div>
      <div className="card-body">
        {targetsError ? (
          <div className="alert-inline" role="alert">
            Could not load candidate files and centres: {targetsError}{' '}
            <button className="btn btn-outline btn-sm" type="button" onClick={() => void loadTargets()}>
              Try again
            </button>
          </div>
        ) : null}

        {noTargets ? (
          <div className="alert-inline">
            No candidate files or centres yet. Create one first, then attach its documents here.
          </div>
        ) : null}

        <div className="card-form-grid">
          <label className="composer-field">
            <span>Attach to</span>
            <select
              className="form-control"
              value={targetType}
              aria-label="Document target type"
              onChange={(event) => chooseTargetType(event.target.value === 'centre' ? 'centre' : 'candidate')}
            >
              <option value="candidate">Candidate file</option>
              <option value="centre">Centre</option>
            </select>
          </label>
          <label className="composer-field">
            <span>{targetType === 'candidate' ? 'Candidate file' : 'Centre'}</span>
            <select
              className="form-control"
              value={targetId}
              aria-label={targetType === 'candidate' ? 'Candidate file' : 'Centre'}
              disabled={!targets || options.length === 0}
              onChange={(event) => setTargetId(event.target.value)}
            >
              <option value="">
                {targets ? (options.length ? 'Choose one…' : targetType === 'candidate' ? 'No candidate files yet' : 'No centres yet') : 'Loading…'}
              </option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="composer-field doc-span">
            <span>Document name</span>
            <input
              className="form-control"
              value={name}
              placeholder="Passport, offer letter, employer contract…"
              aria-label="Document name"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="composer-field doc-span">
            <span>File</span>
            <input
              className="form-control"
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
              aria-label="Document file"
              onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
            />
          </label>
        </div>
        <p className="doc-file-note">
          PDF, PNG, JPEG or WebP, up to 10 MB. A file type or size the bucket refuses is reported here before the
          record is created.
          {file ? ` Selected: ${file.name} (${formatSize(file.size)}).` : ''}
        </p>
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        <div className="composer-actions">
          <span className="composer-note">
            Only this tenant can open the stored file. The record is created in your active tenant.
          </span>
          <div className="composer-buttons">
            <button className="btn btn-outline" type="button" onClick={onCancel} disabled={uploading}>Cancel</button>
            <button className="btn btn-primary" type="submit" disabled={uploading || !file || noTargets}>
              {uploading ? 'Uploading…' : 'Upload document'}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}

// A media card reads its own image through the authenticated storage client
// and shows a blob URL that lives only as long as the card. There is no public
// or signed address to copy out of the page.
function DocumentPreview({ item }: { item: Document }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    setUrl(null);
    setFailed(false);
    void downloadDocument(item)
      .then((blob) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item]);

  if (failed) return <span className="doc-media-empty">Preview unavailable</span>;
  if (!url) return <span className="doc-media-empty">Loading preview…</span>;
  return <img src={url} alt={item.name} loading="lazy" onError={() => setFailed(true)} />;
}

export function Documents() {
  const { config } = useTenant();
  const role = effectiveRole(config.role, config.mode);
  const canEdit = canEditDocuments(role);
  const [params, setParams] = useSearchParams();
  const view: DocumentView = params.get('view') === 'media' ? 'media' : 'files';

  const [documents, setDocuments] = useState<Document[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setDocuments(await fetchDocuments());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load documents.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const all = useMemo(() => sortDocuments(documents ?? []), [documents]);
  const files = useMemo(() => filterDocuments(all, search), [all, search]);
  const media = useMemo(() => all.filter((item) => item.kind === 'image'), [all]);
  const visibleMedia = useMemo(() => filterDocuments(media, search), [media, search]);

  const showView = (next: DocumentView) => setParams({ view: next }, { replace: true });

  const openForm = () => {
    setNotice(null);
    setActionError(null);
    setFormOpen(true);
  };

  const onUploaded = async (message: string) => {
    await load();
    setFormOpen(false);
    setActionError(null);
    setNotice(message);
  };

  const onDownload = async (item: Document) => {
    setBusy(`download:${item.id}`);
    setActionError(null);
    setNotice(null);
    try {
      const blob = await downloadDocument(item);
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = downloadFileName(item);
      window.document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNotice(`${item.name} downloaded.`);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Could not download the document.');
    } finally {
      setBusy(null);
    }
  };

  const onDelete = async (item: Document) => {
    if (
      !window.confirm(
        `Delete “${item.name}”? This removes the record and the stored file for everyone and cannot be undone.`,
      )
    ) {
      return;
    }
    setBusy(`delete:${item.id}`);
    setActionError(null);
    setNotice(null);
    try {
      await deleteDocument(item);
      await load();
      setNotice(`${item.name} deleted.`);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Could not delete the document.');
    } finally {
      setBusy(null);
    }
  };

  if (!documents) {
    return (
      <PageState
        pretitle="Documents"
        title="Files and media"
        loading={loading}
        error={error}
        onRetry={load}
        loadingText="Reading the tenant's documents from Supabase."
      />
    );
  }

  const roleNote =
    role === 'viewer'
      ? 'Viewer membership: you can open and download documents. An owner, admin or caller uploads and deletes.'
      : !role
        ? 'Read-only: this membership has no document role yet.'
        : null;

  const tabs = (
    <div className="chart-tabs doc-tabs" role="tablist" aria-label="Document views">
      <button
        className={`chart-tab${view === 'files' ? ' active' : ''}`}
        type="button"
        role="tab"
        aria-selected={view === 'files'}
        onClick={() => showView('files')}
      >
        Files ({all.length})
      </button>
      <button
        className={`chart-tab${view === 'media' ? ' active' : ''}`}
        type="button"
        role="tab"
        aria-selected={view === 'media'}
        onClick={() => showView('media')}
      >
        Media ({media.length})
      </button>
    </div>
  );

  const searchBox = all.length ? (
    <div className="dt-search">
      <input
        type="search"
        className="dt-input"
        autoComplete="off"
        placeholder={view === 'media' ? 'Search images…' : 'Search documents…'}
        aria-label="Search documents"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
    </div>
  ) : null;

  return (
    <div className="page-wrapper">
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div className="page-pretitle">Documents</div>
            <h1 className="page-title">Files and media</h1>
          </div>
          <div className="page-actions">
            <button className="btn btn-outline" type="button" onClick={() => void load()} disabled={loading}>
              <Refresh />
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            {canEdit ? (
              <button className="btn btn-primary" type="button" onClick={openForm}>
                <NavDocuments />
                Upload document
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {error ? <div className="alert-inline" role="alert">Could not refresh: {error}. Showing the last loaded documents.</div> : null}
      {actionError ? <div className="alert-inline" role="alert">{actionError}</div> : null}
      {notice ? <div className="alert-inline" role="status">{notice}</div> : null}
      {roleNote ? <div className="alert-inline">{roleNote}</div> : null}

      {formOpen ? (
        <UploadForm tenantId={config.id} onUploaded={onUploaded} onCancel={() => setFormOpen(false)} />
      ) : null}

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">{view === 'media' ? 'Media' : 'Files'}</div>
            <div className="card-subtitle">
              {view === 'media'
                ? media.length
                  ? `${media.length} image${media.length === 1 ? '' : 's'}. Previews load with your membership; only this tenant can open them.`
                  : 'Images attached to candidate files and centres.'
                : all.length
                  ? `${all.length} document${all.length === 1 ? '' : 's'}, newest first. Only this tenant can open these files.`
                  : 'Every document is attached to a candidate file or a centre.'}
            </div>
          </div>
          {searchBox}
          {tabs}
        </div>

        {view === 'files' ? (
          !all.length ? (
            <div className="empty-state">
              <div className="empty-state-icon"><NavDocuments /></div>
              <div className="empty-state-title">No documents yet</div>
              <div className="empty-state-text">
                Upload the first PDF or image and attach it to a candidate file or a centre. The record and the file
                stay inside this tenant.
              </div>
              {canEdit ? (
                <div className="empty-state-actions">
                  <button className="btn btn-primary" type="button" onClick={openForm}>Upload the first document</button>
                </div>
              ) : (
                <div className="empty-state-text">An owner, admin or caller uploads the first document.</div>
              )}
            </div>
          ) : !files.length ? (
            <div className="empty-inline">No document matches “{search.trim()}”.</div>
          ) : (
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Folder</th>
                    <th>Kind</th>
                    <th>Size</th>
                    <th>Added</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {files.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="cell-title-row">
                          <span className="cell-strong cell-clip" title={item.name}>{item.name}</span>
                          {item.isPlaceholder ? <span className="status status-blue">{PLACEHOLDER_LABEL}</span> : null}
                        </div>
                        {!item.path && !item.isPlaceholder ? (
                          <div className="cell-note">No stored file</div>
                        ) : null}
                      </td>
                      <td>{item.folder}</td>
                      <td>
                        <span
                          className={`status status-${
                            item.kind === 'pdf' ? 'blue' : item.kind === 'image' ? 'green' : 'yellow'
                          }`}
                        >
                          {documentKindLabel(item.kind)}
                        </span>
                      </td>
                      <td className="cell-mono">{formatSize(item.sizeBytes)}</td>
                      <td>{formatDocumentDate(item.createdAt)}</td>
                      <td>
                        <div className="table-actions">
                          {item.path && !item.isPlaceholder ? (
                            <button
                              className="btn btn-outline btn-sm"
                              type="button"
                              disabled={busy === `download:${item.id}`}
                              onClick={() => void onDownload(item)}
                            >
                              {busy === `download:${item.id}` ? 'Opening…' : 'Download'}
                            </button>
                          ) : null}
                          {canEdit && !item.isPlaceholder ? (
                            <button
                              className="btn btn-danger btn-sm"
                              type="button"
                              disabled={busy === `delete:${item.id}`}
                              onClick={() => void onDelete(item)}
                            >
                              {busy === `delete:${item.id}` ? 'Deleting…' : 'Delete'}
                            </button>
                          ) : null}
                          {item.isPlaceholder ? <span className="cell-note">Sample record</span> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : !media.length ? (
          <div className="empty-state">
            <div className="empty-state-icon"><NavDocuments /></div>
            <div className="empty-state-title">No images yet</div>
            <div className="empty-state-text">
              Upload a JPEG, PNG or WebP to see it here. PDFs and other documents stay in Files.
            </div>
            {canEdit ? (
              <div className="empty-state-actions">
                <button className="btn btn-primary" type="button" onClick={openForm}>Upload an image</button>
              </div>
            ) : (
              <div className="empty-state-text">An owner, admin or caller uploads the first image.</div>
            )}
          </div>
        ) : !visibleMedia.length ? (
          <div className="empty-inline">No image matches “{search.trim()}”.</div>
        ) : (
          <div className="doc-media-grid">
            {visibleMedia.map((item) => (
              <article key={item.id} className="doc-media-card">
                <div className="doc-media-preview">
                  {item.isPlaceholder ? (
                    <span className="doc-media-empty">{PLACEHOLDER_LABEL} image — no stored file</span>
                  ) : item.path ? (
                    <DocumentPreview item={item} />
                  ) : (
                    <span className="doc-media-empty">No stored file</span>
                  )}
                </div>
                <div className="doc-media-body">
                  <div className="cell-title-row">
                    <span className="cell-strong cell-clip" title={item.name}>{item.name}</span>
                    {item.isPlaceholder ? <span className="status status-blue">{PLACEHOLDER_LABEL}</span> : null}
                  </div>
                  <div className="cell-note">
                    {item.folder} · {formatSize(item.sizeBytes)} · {formatDocumentDate(item.createdAt)}
                  </div>
                  <div className="table-actions">
                    {item.path && !item.isPlaceholder ? (
                      <button
                        className="btn btn-outline btn-sm"
                        type="button"
                        disabled={busy === `download:${item.id}`}
                        onClick={() => void onDownload(item)}
                      >
                        {busy === `download:${item.id}` ? 'Opening…' : 'Download'}
                      </button>
                    ) : null}
                    {canEdit && !item.isPlaceholder ? (
                      <button
                        className="btn btn-danger btn-sm"
                        type="button"
                        disabled={busy === `delete:${item.id}`}
                        onClick={() => void onDelete(item)}
                      >
                        {busy === `delete:${item.id}` ? 'Deleting…' : 'Delete'}
                      </button>
                    ) : null}
                    {item.isPlaceholder ? <span className="cell-note">Sample record</span> : null}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
