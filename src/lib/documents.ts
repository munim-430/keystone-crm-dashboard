import type { Role } from '../../shared/roles.js';

// Documents and per-tenant storage: the pure half of ticket 13.
//
// One private bucket holds every tenant's objects under
// tenant/<tenant_id>/<uuid>-<safe-name>. Everything here is dependency-free so
// the page, the API wrapper and the tests share one description of a document,
// an upload and the object path. The storage policies are the authority; this
// module mirrors their rules so a member is never offered a write the server
// would deny.

export const DOCUMENTS_BUCKET = 'documents';

// The bucket's own limits, from 20261120_05_documents_storage.sql. The client
// checks both before uploading so a rejected file costs no request; the bucket
// still enforces them on the server.
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

export const DOCUMENT_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'] as const;
export type DocumentMime = (typeof DOCUMENT_MIME_TYPES)[number];

export const DOCUMENT_KINDS = ['pdf', 'image'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

// A browser that reports no content type still gives a usable extension for
// the four accepted formats. A reported type outside the list is rejected
// rather than second-guessed from the name.
const MIME_BY_EXTENSION: Readonly<Record<string, DocumentMime>> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

// A document belongs to a candidate file or to a centre.
export type DocumentTargetType = 'candidate' | 'centre';

// The folder recorded on a document row. The target itself is carried by
// candidate_id or center_id; the folder is the category the list groups by.
export const DOCUMENT_FOLDERS: Readonly<Record<DocumentTargetType, string>> = {
  candidate: 'Candidates',
  centre: 'Centres',
};

export interface DocumentTarget {
  type: DocumentTargetType;
  id: string;
}

export interface DocumentTargetOption {
  id: string;
  label: string;
}

export interface DocumentTargets {
  candidates: DocumentTargetOption[];
  centres: DocumentTargetOption[];
}

// A ks_documents row mapped to the page's shape. `path` is the storage object
// path and is empty for a placeholder or a row whose url is not a stored path;
// the page never turns it into a public or signed URL.
export interface Document {
  id: string;
  name: string;
  folder: string;
  kind: DocumentKind | null;
  sizeBytes: number;
  candidateId: string | null;
  centerId: string | null;
  path: string;
  isPlaceholder: boolean;
  createdAt: Date | null;
}

export interface DocumentUploadDraft {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  name: string;
}

export interface ValidDocumentUpload {
  fileName: string;
  name: string;
  mimeType: DocumentMime;
  kind: DocumentKind;
  sizeBytes: number;
}

export interface DocumentInsertPayload {
  tenant_id: string;
  name: string;
  folder: string;
  kind: DocumentKind;
  size_bytes: number;
  candidate_id: string | null;
  center_id: string | null;
  url: string;
  is_placeholder: false;
}

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

const text = (value: unknown): string => (value == null ? '' : String(value).trim());

const dateOrNull = (value: unknown): Date | null => {
  const raw = text(value);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

const bool = (value: unknown): boolean => value === true;

const round1 = (value: number): string => String(Number(value.toFixed(1)));

// Storage object names are deliberately ASCII and predictable: a person can
// read them in the bucket, and no name can escape its tenant prefix.
export function safeFileName(fileName: string): string {
  const base = text(fileName).split(/[\\/]/).pop() ?? '';
  const normalised = base.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const dot = normalised.lastIndexOf('.');
  const rawStem = dot > 0 ? normalised.slice(0, dot) : normalised;
  const rawExtension = dot > 0 ? normalised.slice(dot + 1) : '';

  const slug = (value: string): string =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

  const extension = slug(rawExtension).slice(0, 12);
  const stem = slug(rawStem).slice(0, Math.max(1, 80 - (extension ? extension.length + 1 : 0))) || 'document';
  return extension ? `${stem}.${extension}` : stem;
}

// The tenant id is a uuid, never a slug or a display name. Lower-case matches
// the text form Postgres uses for the claim, so the prefix a policy compares is
// the prefix this function writes.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function buildObjectPath(tenantId: string, fileName: string, objectId: string): string {
  const tenant = text(tenantId).toLowerCase();
  if (!UUID.test(tenant)) {
    throw new Error('Your session has no valid tenant. Refresh and try again.');
  }
  const id = text(objectId).toLowerCase();
  if (!UUID.test(id)) {
    throw new Error('Could not allocate a storage name for this file. Try again.');
  }
  return `tenant/${tenant}/${id}-${safeFileName(fileName)}`;
}

// A stored path belongs to the private bucket: tenant/<uuid>/<safe name>.
// A public or signed URL never matches, so a row carrying one is treated as
// having no file rather than being fetched from wherever the string points.
const STORED_PATH = /^tenant\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-z0-9][a-z0-9._-]*$/i;

export function isStoredPath(value: unknown): boolean {
  return STORED_PATH.test(text(value));
}

export function resolveMimeType(fileName: string, reportedType: string): DocumentMime | null {
  const reported = text(reportedType).toLowerCase();
  if (reported) {
    return (DOCUMENT_MIME_TYPES as readonly string[]).includes(reported) ? (reported as DocumentMime) : null;
  }
  const extension = text(fileName).toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  return MIME_BY_EXTENSION[extension] ?? null;
}

export function kindForMime(mime: DocumentMime): DocumentKind {
  return mime === 'application/pdf' ? 'pdf' : 'image';
}

export function normalizeDocumentKind(value: unknown): DocumentKind | null {
  const raw = text(value).toLowerCase();
  return (DOCUMENT_KINDS as readonly string[]).includes(raw) ? (raw as DocumentKind) : null;
}

export function documentKindLabel(kind: DocumentKind | null): string {
  return kind === 'pdf' ? 'PDF' : kind === 'image' ? 'Image' : 'File';
}

export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${round1(bytes / 1024)} KB`;
  return `${round1(bytes / (1024 * 1024))} MB`;
}

export function formatDocumentDate(date: Date | null): string {
  return date
    ? date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    : 'Not recorded';
}

// The name the browser saves the blob under. A display name without an
// extension borrows the stored extension, so a downloaded PDF still opens as a
// PDF.
export function downloadFileName(document: Document): string {
  const name = text(document.name) || 'document';
  if (/\.[a-z0-9]{2,5}$/i.test(name)) return name;
  const extension = text(document.path).match(/\.([a-z0-9]{1,5})$/i)?.[1];
  return extension ? `${name}.${extension.toLowerCase()}` : name;
}

export function validateDocumentUpload(draft: DocumentUploadDraft): Validated<ValidDocumentUpload> {
  const fileName = text(draft.fileName);
  if (!fileName) return { ok: false, error: 'Choose a file to upload.' };

  const sizeBytes = Number(draft.sizeBytes);
  if (!Number.isFinite(sizeBytes) || sizeBytes < 0) {
    return { ok: false, error: 'That file has no readable size. Choose it again.' };
  }
  if (sizeBytes === 0) {
    return { ok: false, error: 'That file is empty. Choose a document with content.' };
  }
  if (sizeBytes > DOCUMENT_MAX_BYTES) {
    return {
      ok: false,
      error: `That file is ${formatSize(sizeBytes)}. The upload limit is ${formatSize(DOCUMENT_MAX_BYTES)}.`,
    };
  }

  const mimeType = resolveMimeType(fileName, draft.mimeType);
  if (!mimeType) {
    return { ok: false, error: 'That file type is not accepted. Upload a PDF, PNG, JPEG or WebP.' };
  }

  return {
    ok: true,
    value: {
      fileName,
      name: text(draft.name) || fileName,
      mimeType,
      kind: kindForMime(mimeType),
      sizeBytes,
    },
  };
}

// Every insert names the active tenant explicitly, stores the object path and
// marks the row real. The uploader column is trigger-owned, so this payload
// never includes it; is_placeholder belongs to the seeded samples and is never
// set from a form.
export function documentInsertPayload(
  value: ValidDocumentUpload,
  tenantId: string,
  objectPath: string,
  target: DocumentTarget,
): DocumentInsertPayload {
  const tenant = text(tenantId);
  if (!tenant) throw new Error('Your session has no active tenant. Refresh and try again.');

  const path = text(objectPath);
  if (!isStoredPath(path) || !path.startsWith(`tenant/${tenant.toLowerCase()}/`)) {
    throw new Error('A document must be stored under its tenant prefix.');
  }

  const targetId = text(target.id);
  if (!targetId) throw new Error('Choose a candidate file or a centre for this document.');

  return {
    tenant_id: tenant,
    name: value.name,
    folder: DOCUMENT_FOLDERS[target.type],
    kind: value.kind,
    size_bytes: value.sizeBytes,
    candidate_id: target.type === 'candidate' ? targetId : null,
    center_id: target.type === 'centre' ? targetId : null,
    url: path,
    is_placeholder: false,
  };
}

export function normalizeDocument(row: Record<string, unknown>): Document {
  const url = text(row.url);
  return {
    id: text(row.id),
    name: text(row.name) || 'Untitled document',
    folder: text(row.folder) || 'General',
    kind: normalizeDocumentKind(row.kind),
    sizeBytes: Number.isFinite(Number(row.size_bytes)) ? Math.max(0, Number(row.size_bytes)) : 0,
    candidateId: text(row.candidate_id) || null,
    centerId: text(row.center_id) || null,
    path: isStoredPath(url) ? url : '',
    isPlaceholder: bool(row.is_placeholder),
    createdAt: dateOrNull(row.created_at),
  };
}

// Newest first, so a document uploaded from the form appears at the top of the
// list on the next read.
export function sortDocuments(documents: Document[]): Document[] {
  return [...documents].sort(
    (a, b) =>
      (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
}

export function filterDocuments(documents: Document[], query: string): Document[] {
  const term = query.trim().toLowerCase();
  if (!term) return documents;
  const parts = term.split(/\s+/).filter(Boolean);
  return documents.filter((document) => {
    const haystack = [document.name, document.folder, documentKindLabel(document.kind)].join(' ').toLowerCase();
    return parts.every((part) => haystack.includes(part));
  });
}

// Ticket 13 makes a caller an uploader and deleter for documents, unlike the
// ticket 05 tables where a caller is read-only. A viewer lists and downloads
// only; a signed-out member has no member role at all.
export function canEditDocuments(role: Role | null): boolean {
  return role === 'owner' || role === 'admin' || role === 'caller';
}

export interface DocumentWriteError {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}

// PostgREST denial and constraint codes, read as a sentence. A zero-row UPDATE
// or DELETE is the other denial shape and is handled in the API module, which
// can see the row count.
export function describeDocumentError(error: DocumentWriteError | null | undefined, fallback: string): string {
  const code = text(error?.code);
  const message = text(error?.message);

  if (code === '42501') {
    return 'The server denied this change. Ask an owner or admin.';
  }
  if (code === '23503') {
    return 'The candidate file or centre no longer exists. Reload and choose another.';
  }
  if (code === '23514') {
    return message || 'The server rejected this document record.';
  }
  return message || fallback;
}

export interface StorageError {
  message?: string | null;
  error?: string | null;
  statusCode?: string | number | null;
}

// The storage API's own rejections. The bucket limit and the content-type list
// are server settings, so the sentence points at the limit rather than
// repeating a client-side rule the server might have tightened.
export function describeStorageError(error: StorageError | null | undefined): string {
  const message = text(error?.message) || text(error?.error);
  const status = text(error?.statusCode);

  if (status === '413' || /maximum allowed size|payload too large|too large|exceed/i.test(message)) {
    return `That file is larger than the ${formatSize(DOCUMENT_MAX_BYTES)} storage limit.`;
  }
  if (/mime|content.?type|not supported|invalid file type/i.test(message)) {
    return 'The storage server does not accept that file type. Upload a PDF, PNG, JPEG or WebP.';
  }
  if (status === '403' || /row-level security|policy|not allowed|permission|unauthori[sz]ed/i.test(message)) {
    return 'The server denied this file. Your membership may not open or change documents in this tenant.';
  }
  if (status === '404') {
    return 'The stored file is no longer in the bucket. Ask an owner or admin to check the record.';
  }
  return message || 'The storage server did not answer. Try again.';
}
