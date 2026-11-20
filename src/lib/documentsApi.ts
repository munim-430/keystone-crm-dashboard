import { supabase } from './supabase';
import {
  buildObjectPath,
  describeDocumentError,
  describeStorageError,
  DOCUMENTS_BUCKET,
  documentInsertPayload,
  normalizeDocument,
  validateDocumentUpload,
  type Document,
  type DocumentTarget,
  type DocumentTargets,
  type DocumentUploadDraft,
} from './documents';

// The only module that talks to Supabase for ticket 13.
//
// Reads and writes use the browser client with the signed-in user's JWT. There
// is no service-role path here on purpose: the storage policies in
// 20261120_05_documents_storage.sql and the ks_documents policies are the
// authority, and the page's role gate only mirrors them. Downloads go through
// download(), never a public or signed URL, so an address copied out of the
// page carries no credential.

const PAGE = 1000;

async function selectAll(table: string, columns: string, orderBy: string, ascending = true): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .order(orderBy, { ascending })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as unknown as Record<string, unknown>[]));
    if (!data || data.length < PAGE) return rows;
  }
}

export async function fetchDocuments(): Promise<Document[]> {
  const rows = await selectAll('ks_documents', '*', 'created_at', false);
  return rows.map(normalizeDocument);
}

// The upload targets. A caller only sees the centres in their hub and the
// candidate files their tenant allows; the picker therefore offers exactly the
// records the caller may attach a document to.
export async function fetchDocumentTargets(): Promise<DocumentTargets> {
  const [candidates, centres] = await Promise.all([
    selectAll('ks_candidate_files', 'id,file_no,candidate_name', 'file_no'),
    selectAll('b2b_partners', 'id,name', 'name'),
  ]);

  return {
    candidates: candidates
      .map((row) => {
        const id = row.id == null ? '' : String(row.id);
        const fileNo = row.file_no == null ? '' : String(row.file_no).trim();
        const name = row.candidate_name == null ? '' : String(row.candidate_name).trim();
        const label = [fileNo, name].filter(Boolean).join(' — ');
        return { id, label: label || 'Candidate file' };
      })
      .filter((option) => option.id),
    centres: centres
      .map((row) => {
        const id = row.id == null ? '' : String(row.id);
        const name = row.name == null ? '' : String(row.name).trim();
        return { id, label: name || 'Centre' };
      })
      .filter((option) => option.id),
  };
}

export interface UploadDocumentInput {
  file: File;
  draft: DocumentUploadDraft;
  tenantId: string;
  target: DocumentTarget;
  // A retry can pin the object id; the page lets this module allocate a fresh
  // one so an upload never overwrites an existing object.
  objectId?: string;
}

export async function uploadDocument(input: UploadDocumentInput): Promise<void> {
  const checked = validateDocumentUpload(input.draft);
  if (!checked.ok) throw new Error(checked.error);

  const path = buildObjectPath(input.tenantId, checked.value.fileName, input.objectId ?? crypto.randomUUID());

  const { error: uploadError } = await supabase.storage.from(DOCUMENTS_BUCKET).upload(path, input.file, {
    contentType: checked.value.mimeType,
    cacheControl: '3600',
    upsert: false,
  });
  if (uploadError) throw new Error(describeStorageError(uploadError));

  const { data: metadataRows, error: metadataError } = await supabase
    .from('ks_documents')
    .insert(documentInsertPayload(checked.value, input.tenantId, path, input.target))
    .select('id');

  if (metadataError || !metadataRows?.length) {
    // The object is uploaded but no row points at it. Remove it rather than
    // leave an orphan the tenant can neither see nor delete from this page.
    const { error: cleanupError } = await supabase.storage.from(DOCUMENTS_BUCKET).remove([path]);
    const reason = metadataError
      ? describeDocumentError(metadataError, 'Could not save the document record. Try again.')
      : 'The server did not save the document record. Try again.';
    throw new Error(
      cleanupError
        ? `${reason} The uploaded file could not be removed; ask an owner or admin to clean it up.`
        : reason,
    );
  }
}

export async function downloadDocument(document: Document): Promise<Blob> {
  if (!document.path) throw new Error('This record has no stored file to download.');

  const { data, error } = await supabase.storage.from(DOCUMENTS_BUCKET).download(document.path);
  if (error) throw new Error(describeStorageError(error));
  if (!data) throw new Error('The storage server returned an empty file. Try again.');
  return data;
}

export async function deleteDocument(document: Document): Promise<void> {
  if (document.isPlaceholder) throw new Error('Sample records are not deleted from this page.');

  // The metadata row is the authority check the page can observe: a policy
  // denial leaves zero rows. Only then remove the object, so a member who may
  // not delete the record never touches the stored file.
  const { data, error } = await supabase.from('ks_documents').delete().eq('id', document.id).select('id');
  if (error) throw new Error(describeDocumentError(error, 'Could not delete the document record. Try again.'));
  if (!data?.length) throw new Error('The server did not allow this delete. Ask an owner or admin.');

  if (!document.path) return;

  const { error: removeError } = await supabase.storage.from(DOCUMENTS_BUCKET).remove([document.path]);
  if (removeError) {
    throw new Error(
      `The record was deleted, but the stored file could not be removed. ${describeStorageError(removeError)} Ask an owner or admin to clean it up.`,
    );
  }
}
