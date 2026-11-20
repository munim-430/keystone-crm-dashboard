-- 05 — Documents and per-tenant storage.
--
-- One private bucket, `documents`, for candidate-file and centre documents.
-- Object keys are
--
--   tenant/<tenant_id>/<uuid>-<safe-name>
--
-- The first path segment after the bucket is always the tenant id. Storage
-- policies read the tenant and the membership role from the signed JWT through
-- the ticket 05 claim helpers, never from the object name or a request value:
-- an object named tenant/<other tenant>/... is unreachable because the policy
-- compares the prefix with public.current_tenant_id(), not with the caller's
-- claim of where the object lives. A guessed URL therefore grants nothing.
--
-- `public.ks_documents.url` stores that object path, never a public or signed
-- URL. Download goes through the authenticated storage client, which applies
-- these policies on every request.
--
-- Depends on the claim helpers in 20261120_03_rls_enforcement.sql; apply in
-- name order. Not applied by this branch, and no bucket exists until this file
-- runs.
--
-- Idempotent. The migration runner wraps this file in a transaction.
--
-- Rollback: drop the three storage policies, the two caller policies on
-- ks_documents and the url check constraint, then delete the bucket row. No
-- object is removed by a rollback; delete stored objects first if the bucket
-- has data.

-- ---------------------------------------------------------------------------
-- 1. The bucket
-- ---------------------------------------------------------------------------

-- Private, 10 MB, four accepted content types. The upsert keeps the bucket
-- definition in this file: a re-run corrects a bucket that was edited by hand
-- instead of failing on the duplicate id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents',
  'documents',
  false,
  10485760,
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp']::text[]
)
on conflict (id) do update
  set name = excluded.name,
      public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

comment on column public.ks_documents.url is
  'Object path in the private documents bucket: tenant/<tenant_id>/<uuid>-<safe-name>. Never a public or signed URL; download reads the object through the authenticated storage client.';

-- A metadata row can only name an object path inside the bucket. An empty url
-- stays valid for a placeholder row and for a legacy row that has no file.
alter table public.ks_documents
  drop constraint if exists ks_documents_url_object_path;
alter table public.ks_documents
  add constraint ks_documents_url_object_path
  check (url = '' or url like 'tenant/%');

-- ---------------------------------------------------------------------------
-- 2. Storage policies
-- ---------------------------------------------------------------------------

-- Select: any member whose tenant matches the key prefix. This is what the
-- storage API checks for a download or a list, so a viewer and a caller can
-- read their tenant's files and nobody can read another tenant's.
drop policy if exists ks_documents_select_member on storage.objects;
create policy ks_documents_select_member on storage.objects
for select to authenticated
using (
  bucket_id = 'documents'
  and (storage.foldername(name))[1] = 'tenant'
  and (storage.foldername(name))[2] = (select public.current_tenant_id()::text)
);

-- Insert: owner, admin and caller, and only under their own tenant prefix.
-- A caller may upload a candidate or centre document (ticket 13); a viewer may
-- not write at all.
drop policy if exists ks_documents_insert_editor on storage.objects;
create policy ks_documents_insert_editor on storage.objects
for insert to authenticated
with check (
  bucket_id = 'documents'
  and (storage.foldername(name))[1] = 'tenant'
  and (storage.foldername(name))[2] = (select public.current_tenant_id()::text)
  and (select public.current_member_role()) in ('owner', 'admin', 'caller')
);

-- Delete: the same three roles over the same prefix. A viewer's delete matches
-- no row and removes nothing.
drop policy if exists ks_documents_delete_editor on storage.objects;
create policy ks_documents_delete_editor on storage.objects
for delete to authenticated
using (
  bucket_id = 'documents'
  and (storage.foldername(name))[1] = 'tenant'
  and (storage.foldername(name))[2] = (select public.current_tenant_id()::text)
  and (select public.current_member_role()) in ('owner', 'admin', 'caller')
);

-- There is deliberately no update policy: the application never overwrites an
-- object. A replacement is a new key and a new metadata row, so an upload
-- cannot silently change a file another member already opened.

-- ---------------------------------------------------------------------------
-- 3. Metadata write policy for a caller
-- ---------------------------------------------------------------------------

-- Ticket 05 gives a caller select only on ks_documents. Ticket 13 makes a
-- caller an uploader and deleter, so the table needs the matching insert and
-- delete policies: the storage policy alone would let the object through and
-- then fail the metadata row, or leave an orphan when the row is deleted.
-- A caller cannot forge a "Sample" row: is_placeholder must be false.
drop policy if exists rls_ks_documents_insert_caller on public.ks_documents;
create policy rls_ks_documents_insert_caller on public.ks_documents
for insert to authenticated
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and is_placeholder = false
);

drop policy if exists rls_ks_documents_delete_caller on public.ks_documents;
create policy rls_ks_documents_delete_caller on public.ks_documents
for delete to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and is_placeholder = false
);
