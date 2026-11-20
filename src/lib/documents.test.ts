import { describe, expect, it } from 'vitest';
import {
  buildObjectPath,
  canEditDocuments,
  describeDocumentError,
  describeStorageError,
  DOCUMENT_FOLDERS,
  DOCUMENT_MAX_BYTES,
  documentInsertPayload,
  documentKindLabel,
  downloadFileName,
  filterDocuments,
  formatDocumentDate,
  formatSize,
  isStoredPath,
  kindForMime,
  normalizeDocument,
  normalizeDocumentKind,
  resolveMimeType,
  safeFileName,
  sortDocuments,
  validateDocumentUpload,
  type Document,
  type DocumentUploadDraft,
  type ValidDocumentUpload,
} from './documents';

const TENANT = '00000000-0000-0000-0000-000000000001';
const OTHER_TENANT = '22222222-2222-2222-2222-222222222222';
const OBJECT = '11111111-1111-4111-8111-111111111111';

const uploadDraft = (overrides: Partial<DocumentUploadDraft> = {}): DocumentUploadDraft => ({
  fileName: 'Rafiul Islam — Passport.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 482000,
  name: 'Rafiul Islam — Passport',
  ...overrides,
});

const validUpload = (): ValidDocumentUpload => {
  const checked = validateDocumentUpload(uploadDraft());
  if (!checked.ok) throw new Error('fixture must be valid');
  return checked.value;
};

const document = (id: string, overrides: Partial<Document> = {}): Document => ({
  id,
  name: 'Passport.pdf',
  folder: 'Candidates',
  kind: 'pdf',
  sizeBytes: 482000,
  candidateId: null,
  centerId: null,
  path: `tenant/${TENANT}/${OBJECT}-passport.pdf`,
  isPlaceholder: false,
  createdAt: new Date('2026-11-20T10:00:00Z'),
  ...overrides,
});

describe('safeFileName', () => {
  it('keeps a readable ASCII name and its extension', () => {
    expect(safeFileName('Rafiul Islam — Passport.pdf')).toBe('rafiul-islam-passport.pdf');
    expect(safeFileName('résumé final.PNG')).toBe('resume-final.png');
  });

  it('drops every path component, so no name can traverse', () => {
    expect(safeFileName('../../etc/passwd.pdf')).toBe('passwd.pdf');
    expect(safeFileName('..\\..\\Windows\\System32\\evil.PNG')).toBe('evil.png');
    expect(safeFileName('../')).toBe('document');
    expect(safeFileName('....')).toBe('document');
  });

  it('falls back to a neutral name and bounds the length', () => {
    expect(safeFileName('   ')).toBe('document');
    expect(safeFileName('.hidden')).toBe('hidden');
    const long = `${'a'.repeat(300)}.pdf`;
    const safe = safeFileName(long);
    expect(safe.length).toBeLessThanOrEqual(80);
    expect(safe.endsWith('.pdf')).toBe(true);
  });
});

describe('buildObjectPath', () => {
  it('writes the tenant prefix, a uuid and the safe name', () => {
    expect(buildObjectPath(TENANT, 'Rafiul Islam — Passport.pdf', OBJECT)).toBe(
      `tenant/${TENANT}/${OBJECT}-rafiul-islam-passport.pdf`,
    );
  });

  it('is deterministic for the same tenant, name and object id', () => {
    const first = buildObjectPath(TENANT, 'Offer letter.pdf', OBJECT);
    const second = buildObjectPath(TENANT, 'Offer letter.pdf', OBJECT);
    expect(first).toBe(second);
  });

  it('never contains a traversal segment', () => {
    const path = buildObjectPath(TENANT, '../../etc/passwd.pdf', OBJECT);
    expect(path.split('/')).toEqual(['tenant', TENANT, `${OBJECT}-passwd.pdf`]);
    expect(path).not.toContain('..');
  });

  it('refuses a tenant that is not a uuid and an unallocated object id', () => {
    expect(() => buildObjectPath('', 'passport.pdf', OBJECT)).toThrow(/no valid tenant/i);
    expect(() => buildObjectPath('keystone', 'passport.pdf', OBJECT)).toThrow(/no valid tenant/i);
    expect(() => buildObjectPath(TENANT, 'passport.pdf', 'not-a-uuid')).toThrow(/storage name/i);
  });

  it('lower-cases the tenant so it matches the uuid text in the JWT claim', () => {
    expect(buildObjectPath(TENANT.toUpperCase(), 'passport.pdf', OBJECT)).toBe(
      `tenant/${TENANT}/${OBJECT}-passport.pdf`,
    );
  });
});

describe('resolveMimeType', () => {
  it('accepts the four bucket types', () => {
    expect(resolveMimeType('a.pdf', 'application/pdf')).toBe('application/pdf');
    expect(resolveMimeType('a.png', 'image/png')).toBe('image/png');
    expect(resolveMimeType('a.jpg', 'image/jpeg')).toBe('image/jpeg');
    expect(resolveMimeType('a.webp', 'image/webp')).toBe('image/webp');
  });

  it('falls back to the extension only when the browser reports no type', () => {
    expect(resolveMimeType('passport.PDF', '')).toBe('application/pdf');
    expect(resolveMimeType('photo.jpeg', '  ')).toBe('image/jpeg');
    expect(resolveMimeType('report.docx', '')).toBeNull();
  });

  it('rejects a reported type outside the list rather than guessing from the name', () => {
    expect(resolveMimeType('passport.pdf', 'text/plain')).toBeNull();
    expect(resolveMimeType('page.svg', 'image/svg+xml')).toBeNull();
  });
});

describe('validateDocumentUpload', () => {
  it('accepts a PDF and derives its kind', () => {
    const result = validateDocumentUpload(uploadDraft());
    expect(result).toEqual({
      ok: true,
      value: {
        fileName: 'Rafiul Islam — Passport.pdf',
        name: 'Rafiul Islam — Passport',
        mimeType: 'application/pdf',
        kind: 'pdf',
        sizeBytes: 482000,
      },
    });
  });

  it('accepts each image type', () => {
    for (const mimeType of ['image/png', 'image/jpeg', 'image/webp']) {
      const result = validateDocumentUpload(uploadDraft({ fileName: 'photo.img', mimeType }));
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.kind).toBe('image');
    }
  });

  it('rejects a type the bucket does not accept', () => {
    for (const mimeType of ['text/plain', 'application/zip', 'image/svg+xml']) {
      const result = validateDocumentUpload(uploadDraft({ fileName: 'file.bin', mimeType }));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/PDF, PNG, JPEG or WebP/);
    }
  });

  it('rejects a file above the 10 MB limit and names the size', () => {
    const result = validateDocumentUpload(uploadDraft({ sizeBytes: DOCUMENT_MAX_BYTES + 1 }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('10 MB');
      expect(result.error).toMatch(/upload limit/i);
    }
  });

  it('accepts exactly the limit', () => {
    expect(validateDocumentUpload(uploadDraft({ sizeBytes: DOCUMENT_MAX_BYTES })).ok).toBe(true);
  });

  it('rejects an empty or unreadable file', () => {
    const empty = validateDocumentUpload(uploadDraft({ sizeBytes: 0 }));
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toMatch(/empty/i);

    const unreadable = validateDocumentUpload(uploadDraft({ sizeBytes: Number.NaN }));
    expect(unreadable.ok).toBe(false);
    if (!unreadable.ok) expect(unreadable.error).toMatch(/readable size/i);

    const negative = validateDocumentUpload(uploadDraft({ sizeBytes: -1 }));
    expect(negative.ok).toBe(false);
  });

  it('requires a chosen file', () => {
    const result = validateDocumentUpload(uploadDraft({ fileName: '   ' }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/choose a file/i);
  });

  it('uses the file name when the display name is blank', () => {
    const result = validateDocumentUpload(uploadDraft({ name: '   ' }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.name).toBe('Rafiul Islam — Passport.pdf');
  });

  it('maps a PDF and an image to the database kind', () => {
    expect(kindForMime('application/pdf')).toBe('pdf');
    expect(kindForMime('image/png')).toBe('image');
  });
});

describe('documentInsertPayload', () => {
  const path = buildObjectPath(TENANT, 'passport.pdf', OBJECT);

  it('attaches a candidate document in the active tenant and marks it real', () => {
    const payload = documentInsertPayload(validUpload(), TENANT, path, { type: 'candidate', id: 'file-1' });
    expect(payload).toEqual({
      tenant_id: TENANT,
      name: 'Rafiul Islam — Passport',
      folder: DOCUMENT_FOLDERS.candidate,
      kind: 'pdf',
      size_bytes: 482000,
      candidate_id: 'file-1',
      center_id: null,
      url: path,
      is_placeholder: false,
    });
    expect(Object.keys(payload).sort()).toEqual([
      'candidate_id',
      'center_id',
      'folder',
      'is_placeholder',
      'kind',
      'name',
      'size_bytes',
      'tenant_id',
      'url',
    ]);
    expect(payload).not.toHaveProperty('uploaded_by_user_id');
  });

  it('attaches a centre document with no candidate id', () => {
    const payload = documentInsertPayload(validUpload(), TENANT, path, { type: 'centre', id: 'center-1' });
    expect(payload.folder).toBe('Centres');
    expect(payload.center_id).toBe('center-1');
    expect(payload.candidate_id).toBeNull();
  });

  it('stores the object path, never a URL', () => {
    const payload = documentInsertPayload(validUpload(), TENANT, path, { type: 'candidate', id: 'file-1' });
    expect(payload.url).toBe(path);
    expect(payload.url).not.toMatch(/^https?:/);
    expect(payload.url.startsWith(`tenant/${TENANT}/`)).toBe(true);
  });

  it('refuses a path under another tenant prefix', () => {
    const foreign = buildObjectPath(OTHER_TENANT, 'passport.pdf', OBJECT);
    expect(() => documentInsertPayload(validUpload(), TENANT, foreign, { type: 'candidate', id: 'file-1' })).toThrow(
      /tenant prefix/i,
    );
  });

  it('requires a target and a tenant', () => {
    expect(() => documentInsertPayload(validUpload(), '', path, { type: 'candidate', id: 'file-1' })).toThrow(
      /active tenant/i,
    );
    expect(() => documentInsertPayload(validUpload(), TENANT, path, { type: 'candidate', id: '  ' })).toThrow(
      /candidate file or a centre/i,
    );
  });
});

describe('normalizeDocument', () => {
  it('maps a database row to the UI shape', () => {
    const row = normalizeDocument({
      id: 'd1',
      name: 'Nusrat Jahan — Offer letter.pdf',
      folder: 'Offers',
      kind: 'pdf',
      size_bytes: '221000',
      candidate_id: 'file-2',
      center_id: null,
      url: `tenant/${TENANT}/${OBJECT}-offer-letter.pdf`,
      is_placeholder: false,
      created_at: '2026-11-18T10:00:00Z',
    });
    expect(row).toEqual({
      id: 'd1',
      name: 'Nusrat Jahan — Offer letter.pdf',
      folder: 'Offers',
      kind: 'pdf',
      sizeBytes: 221000,
      candidateId: 'file-2',
      centerId: null,
      path: `tenant/${TENANT}/${OBJECT}-offer-letter.pdf`,
      isPlaceholder: false,
      createdAt: new Date('2026-11-18T10:00:00Z'),
    });
  });

  it('keeps a row readable when kind, size and date are missing or unknown', () => {
    const row = normalizeDocument({ id: 'd2', kind: 'spreadsheet', size_bytes: null, folder: '', name: '' });
    expect(row.kind).toBeNull();
    expect(documentKindLabel(row.kind)).toBe('File');
    expect(row.sizeBytes).toBe(0);
    expect(row.folder).toBe('General');
    expect(row.name).toBe('Untitled document');
    expect(row.createdAt).toBeNull();
    expect(formatDocumentDate(row.createdAt)).toBe('Not recorded');
  });

  it('treats a public or signed URL as no stored file', () => {
    expect(normalizeDocument({ id: 'd3', url: 'https://example.test/doc.pdf' }).path).toBe('');
    expect(normalizeDocument({ id: 'd4', url: 'tenant//signed?token=abc' }).path).toBe('');
    expect(isStoredPath(`tenant/${TENANT}/${OBJECT}-passport.pdf`)).toBe(true);
    expect(isStoredPath('tenant/abc/file.pdf')).toBe(false);
    expect(isStoredPath('https://example.test/file.pdf')).toBe(false);
    expect(isStoredPath('')).toBe(false);
  });

  it('marks only an explicit true as a sample row', () => {
    expect(normalizeDocument({ id: 'd5', is_placeholder: true }).isPlaceholder).toBe(true);
    expect(normalizeDocument({ id: 'd6' }).isPlaceholder).toBe(false);
  });

  it('reads an image kind and a missing created_at', () => {
    const row = normalizeDocument({ id: 'd7', kind: 'image', size_bytes: 840000, created_at: 'not a date' });
    expect(row.kind).toBe('image');
    expect(documentKindLabel(row.kind)).toBe('Image');
    expect(row.createdAt).toBeNull();
  });

  it('normalises only the two database kinds', () => {
    expect(normalizeDocumentKind('pdf')).toBe('pdf');
    expect(normalizeDocumentKind('IMAGE')).toBe('image');
    expect(normalizeDocumentKind('file')).toBeNull();
    expect(normalizeDocumentKind(null)).toBeNull();
  });
});

describe('list helpers', () => {
  it('puts the newest document first', () => {
    const sorted = sortDocuments([
      document('d1', { createdAt: new Date('2026-11-01T00:00:00Z') }),
      document('d2', { createdAt: new Date('2026-11-20T00:00:00Z') }),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(['d2', 'd1']);
  });

  it('searches name, folder and kind label', () => {
    const docs = [
      document('d1', { name: 'Rafiul Islam — Passport.pdf', folder: 'Candidates' }),
      document('d2', { name: 'Croatia onboarding photo.jpg', folder: 'Marketing', kind: 'image' }),
    ];
    expect(filterDocuments(docs, 'rafiul').map((item) => item.id)).toEqual(['d1']);
    expect(filterDocuments(docs, 'marketing').map((item) => item.id)).toEqual(['d2']);
    expect(filterDocuments(docs, 'image').map((item) => item.id)).toEqual(['d2']);
    expect(filterDocuments(docs, '   ')).toHaveLength(2);
  });

  it('formats sizes and download names', () => {
    expect(formatSize(0)).toBe('—');
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(482000)).toBe('470.7 KB');
    expect(formatSize(DOCUMENT_MAX_BYTES)).toBe('10 MB');
    expect(formatSize(1.5 * 1024 * 1024)).toBe('1.5 MB');

    expect(downloadFileName(document('d1', { name: 'Passport.pdf' }))).toBe('Passport.pdf');
    expect(downloadFileName(document('d2', { name: 'Passport', path: 'tenant/x/y-passport.pdf' }))).toBe(
      'Passport.pdf',
    );
    expect(downloadFileName(document('d3', { name: 'Rafiul Islam — Passport', path: '' }))).toBe(
      'Rafiul Islam — Passport',
    );
  });
});

describe('role gating', () => {
  it('lets an owner, an admin and a caller upload and delete', () => {
    expect(canEditDocuments('owner')).toBe(true);
    expect(canEditDocuments('admin')).toBe(true);
    expect(canEditDocuments('caller')).toBe(true);
  });

  it('keeps a viewer and a signed-out member read-only', () => {
    expect(canEditDocuments('viewer')).toBe(false);
    expect(canEditDocuments(null)).toBe(false);
  });
});

describe('error messages', () => {
  it('reads a policy denial as a denial', () => {
    expect(describeDocumentError({ code: '42501', message: 'new row violates row-level security policy' }, 'fallback')).toMatch(
      /denied this change/i,
    );
  });

  it('names a missing candidate file or centre', () => {
    expect(describeDocumentError({ code: '23503', message: 'violates foreign key' }, 'fallback')).toMatch(
      /no longer exists/i,
    );
  });

  it('surfaces a check-constraint message and falls back to the server text', () => {
    expect(describeDocumentError({ code: '23514', message: 'url is not an object path' }, 'fallback')).toBe(
      'url is not an object path',
    );
    expect(describeDocumentError({ code: 'XX000', message: 'Connection lost' }, 'fallback')).toBe('Connection lost');
    expect(describeDocumentError(null, 'Could not save the document record.')).toBe(
      'Could not save the document record.',
    );
  });

  it('reads the storage bucket rejections', () => {
    expect(describeStorageError({ message: 'The object exceeded the maximum allowed size' })).toMatch(/10 MB/);
    expect(describeStorageError({ statusCode: '413', message: 'Payload too large' })).toMatch(/10 MB/);
    expect(describeStorageError({ message: 'mime type text/plain is not supported' })).toMatch(
      /does not accept that file type/i,
    );
    expect(describeStorageError({ statusCode: '403', message: 'new row violates row-level security policy' })).toMatch(
      /denied this file/i,
    );
    expect(describeStorageError({ statusCode: '404', message: 'Object not found' })).toMatch(/no longer in the bucket/i);
    expect(describeStorageError({ message: 'Fetch failed' })).toBe('Fetch failed');
    expect(describeStorageError(null)).toMatch(/did not answer/i);
  });
});
