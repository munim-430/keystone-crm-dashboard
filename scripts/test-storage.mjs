// Proves the ticket 13 storage contract without creating infrastructure.
//
// The script loads the ticket 05 policy migration and the ticket 13 storage
// migration, applies both inside a single begin … rollback through the Supabase
// Management API, creates two disposable tenants and their identities, and
// asserts:
//
//   - the bucket exists, is private, is limited to 10 MB and four content types;
//   - the three storage policies are granted to authenticated only, and read the
//     tenant and role through the ticket 05 claim helpers;
//   - an owner, an admin and a caller can insert, select and delete under their
//     own tenant prefix;
//   - tenant B cannot read, delete or write tenant A's prefix, even by naming it;
//   - a viewer can select but cannot insert or delete, and a delete removes zero
//     rows rather than raising;
//   - anonymous can select nothing and cannot insert;
//   - a metadata row cannot store a public or signed URL, and a caller cannot
//     forge a Sample row;
//   - the ks_documents caller write policies exist without widening the
//     ticket 05 select policies.
//
// Finally it queries the project again and proves nothing persisted: no fixture
// tenant, profile, document, policy, constraint or storage object remains, and
// the bucket did not exist before the run.
//
// Required environment:
//   SUPABASE_ACCESS_TOKEN   personal access token (environment or .env.local)
//   SUPABASE_PROJECT_REF    explicit project ref; there is no default
//
// The policy migration takes ACCESS EXCLUSIVE locks on every public table until
// the rollback, so the harness refuses the known production project unless
// --allow-production is passed. Creating a bucket inside storage.buckets is
// part of the transaction and is rolled back; no real bucket is created.
//
// Usage:
//   SUPABASE_PROJECT_REF=<staging-ref> npm run test:storage
//   SUPABASE_PROJECT_REF=myuvhvmdftaxvdhrwwmu npm run test:storage -- --allow-production
import {
  asIdentity,
  block,
  claimsFor,
  count,
  denied,
  error,
  lit,
  projectSettings,
  readSql,
  resultsScaffolding,
  rows,
  runQuery,
} from './lib/harness.mjs';

const args = process.argv.slice(2);
const allowProduction = args.includes('--allow-production');
const { token, ref, production } = projectSettings({ allowProduction });

const policyPath = 'supabase/migrations/20261120_03_rls_enforcement.sql';
const storagePath = 'supabase/migrations/20261120_05_documents_storage.sql';
const policySql = readSql(policyPath);
const storageSql = readSql(storagePath);

// ---------------------------------------------------------------------------
// Disposable fixtures. Every row is created inside the transaction.
// ---------------------------------------------------------------------------
const A = '77777777-7777-4777-8777-777777777777';
const B = '88888888-8888-4888-8888-888888888888';

const authOwnerA = 'eeeeeeee-0000-0000-0000-0000000000a1';
const authAdminA = 'eeeeeeee-0000-0000-0000-0000000000a2';
const authCallerA = 'eeeeeeee-0000-0000-0000-0000000000a3';
const authViewerA = 'eeeeeeee-0000-0000-0000-0000000000a4';
const authCallerB = 'eeeeeeee-0000-0000-0000-0000000000a5';
const authOwnerB = 'eeeeeeee-0000-0000-0000-0000000000b1';

const profileOwnerA = '77777777-0000-0000-0000-000000000001';
const profileAdminA = '77777777-0000-0000-0000-000000000002';
const profileCallerA = '77777777-0000-0000-0000-000000000003';
const profileViewerA = '77777777-0000-0000-0000-000000000004';
const profileCallerB = '77777777-0000-0000-0000-000000000005';
const profileOwnerB = '88888888-0000-0000-0000-000000000001';

// Object keys. The uuid in each name is fixed so the assertions can name the
// exact object, not a wildcard.
const ownerRead = `tenant/${A}/f0000000-0000-4000-8000-000000000001-owner-read.pdf`;
const ownerDelete = `tenant/${A}/f0000000-0000-4000-8000-000000000002-owner-delete.pdf`;
const adminDoc = `tenant/${A}/f0000000-0000-4000-8000-000000000003-admin.png`;
const callerDoc = `tenant/${A}/f0000000-0000-4000-8000-000000000004-caller.png`;
const callerSecond = `tenant/${A}/f0000000-0000-4000-8000-00000000000b-caller-second.png`;
const bDoc = `tenant/${B}/f0000000-0000-4000-8000-000000000005-owner-b.pdf`;
const crossTenant = `tenant/${B}/f0000000-0000-4000-8000-000000000006-cross.pdf`;
const noPrefix = 'f0000000-0000-4000-8000-000000000007-no-prefix.pdf';

// Metadata ids.
const docOwner = '99999999-0000-4000-8000-000000000001';
const docAdmin = '99999999-0000-4000-8000-000000000002';
const docCaller = '99999999-0000-4000-8000-000000000003';
const docPlaceholder = '99999999-0000-4000-8000-000000000004';
const docForgedSample = '99999999-0000-4000-8000-000000000005';
const docPublicUrl = '99999999-0000-4000-8000-000000000006';
const docCrossTenant = '99999999-0000-4000-8000-000000000007';
const docCallerSecond = '99999999-0000-4000-8000-000000000008';
const docCallerForged = '99999999-0000-4000-8000-000000000009';
const docPlaceholderOwner = '99999999-0000-4000-8000-00000000000a';
const docLegacy = '99999999-0000-4000-8000-00000000000c';

const fixtures = `
insert into public.tenants (id, slug, name, settings) values
  (${lit(A)}, 'storage-probe-a', 'Storage Probe A', '{}'::jsonb),
  (${lit(B)}, 'storage-probe-b', 'Storage Probe B', '{}'::jsonb);

insert into public.users (id, name, role, hub, is_active, tenant_id, auth_user_id, email) values
  (${lit(profileOwnerA)}, 'Owner A', 'admin', 'ALL', true, ${lit(A)}, ${lit(authOwnerA)}, 'owner-a@storage.test'),
  (${lit(profileAdminA)}, 'Admin A', 'admin', 'ALL', true, ${lit(A)}, ${lit(authAdminA)}, 'admin-a@storage.test'),
  (${lit(profileCallerA)}, 'Caller A', 'telecaller', 'CALLER_1', true, ${lit(A)}, ${lit(authCallerA)}, 'caller-a@storage.test'),
  (${lit(profileCallerB)}, 'Caller B', 'telecaller', 'CALLER_1', true, ${lit(A)}, ${lit(authCallerB)}, 'caller-b@storage.test'),
  (${lit(profileViewerA)}, 'Viewer A', 'counselor', 'ALL', true, ${lit(A)}, ${lit(authViewerA)}, 'viewer-a@storage.test'),
  (${lit(profileOwnerB)}, 'Owner B', 'admin', 'ALL', true, ${lit(B)}, ${lit(authOwnerB)}, 'owner-b@storage.test');

insert into public.memberships (tenant_id, user_id, role, status) values
  (${lit(A)}, ${lit(profileOwnerA)}, 'owner', 'active'),
  (${lit(A)}, ${lit(profileAdminA)}, 'admin', 'active'),
  (${lit(A)}, ${lit(profileCallerA)}, 'caller', 'active'),
  (${lit(A)}, ${lit(profileCallerB)}, 'caller', 'active'),
  (${lit(A)}, ${lit(profileViewerA)}, 'viewer', 'active'),
  (${lit(B)}, ${lit(profileOwnerB)}, 'owner', 'active');

-- Two sample rows in tenant A. They have no stored object and must stay
-- undeletable by a caller; an owner may delete one to prove staff are
-- tenant-wide (including sample rows).
insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder) values
  (${lit(docPlaceholder)}, ${lit(A)}, 'Sample candidate document.pdf', 'Candidates', 'pdf', 1000, '', true),
  (${lit(docPlaceholderOwner)}, ${lit(A)}, 'Sample employer contract.pdf', 'Employers', 'pdf', 2000, '', true);

-- A real row written before uploader attribution existed. The null uploader
-- must stay with staff: a caller cannot delete it.
insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder)
values (${lit(docLegacy)}, ${lit(A)}, 'Legacy record.pdf', 'General', 'pdf', 600, '', false);
`;

// ---------------------------------------------------------------------------
// Structural assertions: bucket shape, policy set, url invariant.
// ---------------------------------------------------------------------------
const structural = block('structure', [
  count(
    'structure',
    'the documents bucket exists, is private and is limited to 10 MB',
    `select count(*) from storage.buckets
     where id = 'documents' and name = 'documents' and public = false and file_size_limit = 10485760`,
    1,
  ),
  count(
    'structure',
    'the bucket accepts exactly PDF, PNG, JPEG and WebP',
    `select count(*) from storage.buckets
     where id = 'documents'
       and (select array(select unnest(allowed_mime_types) order by 1))
         = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[]`,
    1,
  ),
  count(
    'structure',
    'the three storage policies exist',
    `select count(*) from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and policyname in ('ks_documents_select_member', 'ks_documents_insert_editor', 'ks_documents_delete_editor')`,
    3,
  ),
  count(
    'structure',
    'every storage policy is granted to authenticated only',
    `select count(*) from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and policyname like 'ks_documents\\_%'
       and roles = array['authenticated']::name[]`,
    3,
  ),
  count(
    'structure',
    'no storage policy names anon or public',
    `select count(*) from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and policyname like 'ks_documents\\_%'
       and exists (select 1 from unnest(roles) r where r::text in ('anon', 'public'))`,
    0,
  ),
  count(
    'structure',
    'select reads the tenant claim helper',
    `select count(*) from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and policyname = 'ks_documents_select_member'
       and cmd = 'SELECT' and qual like '%current_tenant_id%'`,
    1,
  ),
  count(
    'structure',
    'insert reads the role claim helper and names the three editor roles',
    `select count(*) from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and policyname = 'ks_documents_insert_editor'
       and cmd = 'INSERT'
       and with_check like '%current_tenant_id%'
       and with_check like '%current_member_role%'
       and with_check like '%owner%' and with_check like '%admin%' and with_check like '%caller%'`,
    1,
  ),
  count(
    'structure',
    'delete reads the tenant and role claim helpers',
    `select count(*) from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and policyname = 'ks_documents_delete_editor'
       and cmd = 'DELETE'
       and qual like '%current_tenant_id%' and qual like '%current_member_role%'`,
    1,
  ),
  count(
    'structure',
    'caller delete also requires the object owner (owner_id = auth.uid())',
    `select count(*) from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and policyname = 'ks_documents_delete_editor'
       and cmd = 'DELETE'
       and qual like '%owner_id%' and qual like '%auth.uid%'`,
    1,
  ),
  count(
    'structure',
    'select stays tenant-scoped for every member, with no owner predicate',
    `select count(*) from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and policyname = 'ks_documents_select_member'
       and cmd = 'SELECT'
       and qual like '%current_tenant_id%' and qual not like '%owner_id%'`,
    1,
  ),
  count(
    'structure',
    'insert stays tenant/role-scoped and does not require an owner',
    `select count(*) from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and policyname = 'ks_documents_insert_editor'
       and cmd = 'INSERT'
       and with_check like '%current_tenant_id%' and with_check not like '%owner_id%'`,
    1,
  ),
  count(
    'structure',
    'no update policy lets an upload overwrite a stored object',
    `select count(*) from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and policyname like 'ks_documents\\_%' and cmd = 'UPDATE'`,
    0,
  ),
  count(
    'structure',
    'the ks_documents policy set is the two ticket 05 policies plus the two caller writes',
    `select count(*) from pg_policies where schemaname = 'public' and tablename = 'ks_documents'`,
    4,
  ),
  count(
    'structure',
    'the caller insert policy exists for authenticated',
    `select count(*) from pg_policies
     where schemaname = 'public' and tablename = 'ks_documents'
       and policyname = 'rls_ks_documents_insert_caller' and cmd = 'INSERT'
       and roles = array['authenticated']::name[]
       and with_check like '%uploaded_by_user_id%'
       and with_check like '%current_profile_id%'
       and with_check like '%is_placeholder%'`,
    1,
  ),
  count(
    'structure',
    'the caller delete policy exists for authenticated',
    `select count(*) from pg_policies
     where schemaname = 'public' and tablename = 'ks_documents'
       and policyname = 'rls_ks_documents_delete_caller' and cmd = 'DELETE'
       and roles = array['authenticated']::name[]
       and qual like '%uploaded_by_user_id%'
       and qual like '%current_profile_id%'
       and qual like '%is_placeholder%'`,
    1,
  ),
  count(
    'structure',
    'the caller policies scope the delete to the uploader profile',
    `select count(*) from pg_policies
     where schemaname = 'public' and tablename = 'ks_documents'
       and policyname in ('rls_ks_documents_insert_caller', 'rls_ks_documents_delete_caller')
       and coalesce(qual, with_check) like '%current_profile_id%'`,
    2,
  ),
  count(
    'structure',
    'the owner/admin policy is still tenant-wide and mentions no uploader',
    `select count(*) from pg_policies
     where schemaname = 'public' and tablename = 'ks_documents'
       and policyname = 'rls_ks_documents_manage_staff' and cmd = 'ALL'
       and roles = array['authenticated']::name[]
       and qual not like '%uploaded_by_user_id%'
       and with_check not like '%uploaded_by_user_id%'`,
    1,
  ),
  count(
    'structure',
    'the member select policy is unchanged',
    `select count(*) from pg_policies
     where schemaname = 'public' and tablename = 'ks_documents'
       and policyname = 'rls_ks_documents_select_tenant' and cmd = 'SELECT'
       and qual like '%current_tenant_id%' and qual not like '%uploaded_by_user_id%'`,
    1,
  ),
  count(
    'structure',
    'uploaded_by_user_id is a nullable uuid',
    `select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'ks_documents'
       and column_name = 'uploaded_by_user_id' and udt_name = 'uuid' and is_nullable = 'YES'`,
    1,
  ),
  count(
    'structure',
    'uploaded_by_user_id references the profile table and nulls on profile delete',
    `select count(*) from pg_constraint c
     join pg_class t on t.oid = c.conrelid
     where c.contype = 'f' and t.relnamespace = 'public'::regnamespace and t.relname = 'ks_documents'
       and c.confrelid = 'public.users'::regclass and c.confdeltype = 'n'
       and c.conkey = array[(select attnum from pg_attribute
                             where attrelid = t.oid and attname = 'uploaded_by_user_id')]`,
    1,
  ),
  count(
    'structure',
    'the uploader index exists',
    `select count(*) from pg_indexes
     where schemaname = 'public' and tablename = 'ks_documents'
       and indexname = 'ks_documents_uploaded_by_idx'`,
    1,
  ),
  count(
    'structure',
    'the uploader trigger runs before insert',
    `select count(*) from pg_trigger
     where tgrelid = 'public.ks_documents'::regclass
       and tgname = 'ks_documents_set_uploader' and not tgisinternal
       and position('BEFORE INSERT' in pg_get_triggerdef(oid)) > 0`,
    1,
  ),
  count(
    'structure',
    'the trigger calls the profile helper',
    `select count(*) from pg_proc
     where oid = 'public.set_document_uploader()'::regprocedure
       and prosrc like '%current_profile_id%'`,
    1,
  ),
  count(
    'structure',
    'the url check constraint limits a row to an object path',
    `select count(*) from pg_constraint c
     join pg_class t on t.oid = c.conrelid
     where c.contype = 'c' and t.relnamespace = 'public'::regnamespace
       and t.relname = 'ks_documents' and c.conname = 'ks_documents_url_object_path'`,
    1,
  ),
  count(
    'structure',
    'the url column comment forbids a public or signed URL',
    `select count(*) from pg_description d
     where d.objoid = 'public.ks_documents'::regclass
       and d.objsubid = (select attnum from pg_attribute
                         where attrelid = 'public.ks_documents'::regclass and attname = 'url')
       and d.description ilike '%never a public or signed url%'`,
    1,
  ),
]);

// ---------------------------------------------------------------------------
// Owner A: insert, select and delete its own prefix, and write metadata.
// ---------------------------------------------------------------------------
const ownerA = block('owner_a', [
  rows(
    'owner_a',
    'inserts an object under its own tenant prefix',
    `insert into storage.objects (bucket_id, name, owner_id) values ('documents', ${lit(ownerRead)}, ${lit(authOwnerA)})`,
    1,
  ),
  rows(
    'owner_a',
    'inserts an object with no recorded owner',
    `insert into storage.objects (bucket_id, name) values ('documents', ${lit(`tenant/${A}/f0000000-0000-4000-8000-00000000000c-unowned.pdf`)})`,
    1,
  ),
  rows(
    'owner_a',
    'inserts a second object to delete',
    `insert into storage.objects (bucket_id, name, owner_id) values ('documents', ${lit(ownerDelete)}, ${lit(authOwnerA)})`,
    1,
  ),
  count(
    'owner_a',
    'selects its objects in its own prefix',
    `select count(*) from storage.objects where bucket_id = 'documents' and name like ${lit(`tenant/${A}/%`)}`,
    3,
  ),
  count(
    'owner_a',
    'sees no object in tenant B',
    `select count(*) from storage.objects where bucket_id = 'documents' and name like ${lit(`tenant/${B}/%`)}`,
    0,
  ),
  denied(
    'owner_a',
    'cannot insert into tenant B\'s prefix',
    `insert into storage.objects (bucket_id, name) values ('documents', ${lit(crossTenant)})`,
  ),
  denied(
    'owner_a',
    'cannot insert an object outside the tenant prefix',
    `insert into storage.objects (bucket_id, name) values ('documents', ${lit(noPrefix)})`,
  ),
  rows(
    'owner_a',
    'deletes its own object',
    `delete from storage.objects where bucket_id = 'documents' and name = ${lit(ownerDelete)}`,
    1,
  ),
  count(
    'owner_a',
    'two objects remain in its prefix',
    `select count(*) from storage.objects where bucket_id = 'documents' and name like ${lit(`tenant/${A}/%`)}`,
    2,
  ),
  rows(
    'owner_a',
    'writes the metadata row for its object',
    `insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, center_id, url, is_placeholder)
     values (${lit(docOwner)}, ${lit(A)}, 'Owner document.pdf', 'Centres', 'pdf', 1000, 'probe-centre-a', ${lit(ownerRead)}, false)`,
    1,
  ),
  count(
    'owner_a',
    'selects the tenant metadata rows',
    `select count(*) from public.ks_documents where tenant_id = ${lit(A)}`,
    4,
  ),
  error(
    'owner_a',
    'cannot store a public URL in metadata',
    `insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder)
     values (${lit(docPublicUrl)}, ${lit(A)}, 'Public link.pdf', 'Centres', 'pdf', 1000, 'https://example.test/public.pdf', false)`,
    '23514',
  ),
  denied(
    'owner_a',
    'cannot write a metadata row into tenant B',
    `insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder)
     values (${lit(docCrossTenant)}, ${lit(B)}, 'Cross tenant.pdf', 'Centres', 'pdf', 1000, ${lit(bDoc)}, false)`,
  ),
  count(
    'owner_a',
    'cannot read tenant B metadata',
    `select count(*) from public.ks_documents where tenant_id = ${lit(B)}`,
    0,
  ),
]);

// ---------------------------------------------------------------------------
// Admin A: the same editor rights as an owner.
// ---------------------------------------------------------------------------
const adminA = block('admin_a', [
  rows(
    'admin_a',
    'inserts an object under the tenant prefix',
    `insert into storage.objects (bucket_id, name, owner_id) values ('documents', ${lit(adminDoc)}, ${lit(authAdminA)})`,
    1,
  ),
  rows(
    'admin_a',
    'writes the metadata row',
    `insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder)
     values (${lit(docAdmin)}, ${lit(A)}, 'Admin image.png', 'Centres', 'image', 2000, ${lit(adminDoc)}, false)`,
    1,
  ),
  count(
    'admin_a',
    'sees the tenant metadata rows',
    `select count(*) from public.ks_documents where tenant_id = ${lit(A)}`,
    5,
  ),
]);

// ---------------------------------------------------------------------------
// Caller A: upload. The row records A's profile, even when the request names
// another uploader.
// ---------------------------------------------------------------------------
const callerAUpload = block('caller_a', [
  rows(
    'caller_a',
    'inserts an object under the tenant prefix',
    `insert into storage.objects (bucket_id, name, owner_id)
     values ('documents', ${lit(callerDoc)}, ${lit(authCallerA)})`,
    1,
  ),
  rows(
    'caller_a',
    'inserts a second object to delete',
    `insert into storage.objects (bucket_id, name, owner_id)
     values ('documents', ${lit(callerSecond)}, ${lit(authCallerA)})`,
    1,
  ),
  count(
    'caller_a',
    'selects every object in the tenant prefix',
    `select count(*) from storage.objects where bucket_id = 'documents' and name like ${lit(`tenant/${A}/%`)}`,
    5,
  ),
  rows(
    'caller_a',
    'writes its first metadata row',
    `insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder)
     values (${lit(docCaller)}, ${lit(A)}, 'Caller image.png', 'Candidates', 'image', 3000, ${lit(callerDoc)}, false)`,
    1,
  ),
  count(
    'caller_a',
    'the row records caller A as uploader',
    `select count(*) from public.ks_documents
     where id = ${lit(docCaller)} and uploaded_by_user_id = ${lit(profileCallerA)}`,
    1,
  ),
  rows(
    'caller_a',
    'writes a second document for the owner to delete',
    `insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder)
     values (${lit(docCallerSecond)}, ${lit(A)}, 'Caller contract.pdf', 'Candidates', 'pdf', 4000, ${lit(callerDoc)}, false)`,
    1,
  ),
  rows(
    'caller_a',
    'writes a document while naming another uploader',
    `insert into public.ks_documents
       (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder, uploaded_by_user_id)
     values (${lit(docCallerForged)}, ${lit(A)}, 'Forged uploader.pdf', 'Candidates', 'pdf', 5000, ${lit(callerDoc)}, false, ${lit(profileCallerB)})`,
    1,
  ),
  count(
    'caller_a',
    'the supplied uploader is replaced by caller A',
    `select count(*) from public.ks_documents
     where id = ${lit(docCallerForged)}
       and uploaded_by_user_id = ${lit(profileCallerA)}
       and uploaded_by_user_id <> ${lit(profileCallerB)}`,
    1,
  ),
  count(
    'caller_a',
    'sees eight tenant metadata rows',
    `select count(*) from public.ks_documents where tenant_id = ${lit(A)}`,
    8,
  ),
]);

// ---------------------------------------------------------------------------
// Caller B: another caller in the same tenant. Can read, cannot delete A's rows
// and cannot delete a sample row.
// ---------------------------------------------------------------------------
const callerB = block('caller_b', [
  count(
    'caller_b',
    'selects every object in the tenant prefix',
    `select count(*) from storage.objects where bucket_id = 'documents' and name like ${lit(`tenant/${A}/%`)}`,
    5,
  ),
  rows(
    'caller_b',
    'cannot delete caller A\'s object',
    `delete from storage.objects where bucket_id = 'documents' and name = ${lit(callerDoc)}`,
    0,
  ),
  rows(
    'caller_b',
    'cannot delete caller A\'s second object',
    `delete from storage.objects where bucket_id = 'documents' and name = ${lit(callerSecond)}`,
    0,
  ),
  rows(
    'caller_b',
    'cannot delete an object with no recorded owner',
    `delete from storage.objects
     where bucket_id = 'documents'
       and name = ${lit(`tenant/${A}/f0000000-0000-4000-8000-00000000000c-unowned.pdf`)}`,
    0,
  ),
  count(
    'caller_b',
    'sees the tenant metadata rows',
    `select count(*) from public.ks_documents where tenant_id = ${lit(A)}`,
    8,
  ),
  rows(
    'caller_b',
    'cannot delete caller A\'s first document',
    `delete from public.ks_documents where id = ${lit(docCaller)}`,
    0,
  ),
  rows(
    'caller_b',
    'cannot delete caller A\'s second document',
    `delete from public.ks_documents where id = ${lit(docCallerSecond)}`,
    0,
  ),
  rows(
    'caller_b',
    'cannot delete a sample row',
    `delete from public.ks_documents where id = ${lit(docPlaceholder)}`,
    0,
  ),
  rows(
    'caller_b',
    'cannot delete a legacy row with no uploader',
    `delete from public.ks_documents where id = ${lit(docLegacy)}`,
    0,
  ),
]);

// ---------------------------------------------------------------------------
// Caller A again: can delete its own non-sample rows, not a sample row.
// ---------------------------------------------------------------------------
const callerADelete = block('caller_a', [
  rows(
    'caller_a',
    'deletes its own object',
    `delete from storage.objects where bucket_id = 'documents' and name = ${lit(callerSecond)}`,
    1,
  ),
  count(
    'caller_a',
    'four objects remain in the tenant prefix',
    `select count(*) from storage.objects where bucket_id = 'documents' and name like ${lit(`tenant/${A}/%`)}`,
    4,
  ),
  rows(
    'caller_a',
    'cannot delete an object owned by another member',
    `delete from storage.objects where bucket_id = 'documents' and name = ${lit(ownerRead)}`,
    0,
  ),
  rows(
    'caller_a',
    'deletes its own document',
    `delete from public.ks_documents where id = ${lit(docCaller)}`,
    1,
  ),
  count(
    'caller_a',
    'the deleted row is gone',
    `select count(*) from public.ks_documents where id = ${lit(docCaller)}`,
    0,
  ),
  rows(
    'caller_a',
    'deletes the row that named another uploader',
    `delete from public.ks_documents where id = ${lit(docCallerForged)}`,
    1,
  ),
  rows(
    'caller_a',
    'cannot delete a sample row',
    `delete from public.ks_documents where id = ${lit(docPlaceholder)}`,
    0,
  ),
  rows(
    'caller_a',
    'cannot delete a legacy row with no uploader',
    `delete from public.ks_documents where id = ${lit(docLegacy)}`,
    0,
  ),
  denied(
    'caller_a',
    'cannot forge a sample row',
    `insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder)
     values (${lit(docForgedSample)}, ${lit(A)}, 'Forged sample.pdf', 'Candidates', 'pdf', 1000, ${lit(ownerRead)}, true)`,
  ),
  denied(
    'caller_a',
    'cannot write a metadata row into tenant B',
    `insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder)
     values (${lit(docCrossTenant)}, ${lit(B)}, 'Cross tenant.pdf', 'Candidates', 'pdf', 1000, ${lit(bDoc)}, false)`,
  ),
  count(
    'caller_a',
    'sees six tenant metadata rows',
    `select count(*) from public.ks_documents where tenant_id = ${lit(A)}`,
    6,
  ),
]);

// ---------------------------------------------------------------------------
// Owner A again: can delete any document in the tenant, including a caller's
// upload and a sample row.
// ---------------------------------------------------------------------------
const ownerALate = block('owner_a', [
  rows(
    'owner_a',
    'deletes an object uploaded by a caller',
    `delete from storage.objects where bucket_id = 'documents' and name = ${lit(callerDoc)}`,
    1,
  ),
  count(
    'owner_a',
    'three objects remain in the tenant prefix',
    `select count(*) from storage.objects where bucket_id = 'documents' and name like ${lit(`tenant/${A}/%`)}`,
    3,
  ),
  rows(
    'owner_a',
    'deletes a document uploaded by a caller',
    `delete from public.ks_documents where id = ${lit(docCallerSecond)}`,
    1,
  ),
  rows(
    'owner_a',
    'deletes a sample row',
    `delete from public.ks_documents where id = ${lit(docPlaceholderOwner)}`,
    1,
  ),
  rows(
    'owner_a',
    'deletes a legacy row with no uploader',
    `delete from public.ks_documents where id = ${lit(docLegacy)}`,
    1,
  ),
  count(
    'owner_a',
    'three tenant metadata rows remain',
    `select count(*) from public.ks_documents where tenant_id = ${lit(A)}`,
    3,
  ),
]);

// ---------------------------------------------------------------------------
// Viewer A: select only. A delete removes zero rows, never raises.
// ---------------------------------------------------------------------------
const viewerA = block('viewer_a', [
  count(
    'viewer_a',
    'selects the tenant prefix',
    `select count(*) from storage.objects where bucket_id = 'documents' and name like ${lit(`tenant/${A}/%`)}`,
    3,
  ),
  denied(
    'viewer_a',
    'cannot insert an object',
    `insert into storage.objects (bucket_id, name)
     values ('documents', ${lit(`tenant/${A}/f0000000-0000-4000-8000-000000000008-viewer.png`)})`,
  ),
  rows(
    'viewer_a',
    'a delete removes zero rows',
    `delete from storage.objects where bucket_id = 'documents' and name = ${lit(adminDoc)}`,
    0,
  ),
  denied(
    'viewer_a',
    'cannot write a metadata row',
    `insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder)
     values ('99999999-0000-4000-8000-000000000010', ${lit(A)}, 'Viewer.pdf', 'Candidates', 'pdf', 1000, ${lit(ownerRead)}, false)`,
  ),
  rows(
    'viewer_a',
    'cannot delete another member\'s metadata row',
    `delete from public.ks_documents where id = ${lit(docOwner)}`,
    0,
  ),
  count(
    'viewer_a',
    'still sees the tenant metadata rows',
    `select count(*) from public.ks_documents where tenant_id = ${lit(A)}`,
    3,
  ),
]);

// ---------------------------------------------------------------------------
// Owner B: a separate tenant sees nothing of A, with a direct key or a guess.
// ---------------------------------------------------------------------------
const ownerB = block('owner_b', [
  rows(
    'owner_b',
    'inserts an object under its own prefix',
    `insert into storage.objects (bucket_id, name, owner_id) values ('documents', ${lit(bDoc)}, ${lit(authOwnerB)})`,
    1,
  ),
  count(
    'owner_b',
    'sees no object in tenant A',
    `select count(*) from storage.objects where bucket_id = 'documents' and name like ${lit(`tenant/${A}/%`)}`,
    0,
  ),
  count(
    'owner_b',
    'cannot read a guessed tenant A key',
    `select count(*) from storage.objects where bucket_id = 'documents' and name = ${lit(ownerRead)}`,
    0,
  ),
  count(
    'owner_b',
    'sees no tenant A metadata',
    `select count(*) from public.ks_documents where tenant_id = ${lit(A)}`,
    0,
  ),
  rows(
    'owner_b',
    'deletes nothing from tenant A with a guessed key',
    `delete from storage.objects where bucket_id = 'documents' and name = ${lit(ownerRead)}`,
    0,
  ),
  denied(
    'owner_b',
    'cannot insert into tenant A\'s prefix',
    `insert into storage.objects (bucket_id, name)
     values ('documents', ${lit(`tenant/${A}/f0000000-0000-4000-8000-000000000009-b.pdf`)})`,
  ),
  denied(
    'owner_b',
    'cannot write a metadata row into tenant A',
    `insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder)
     values ('99999999-0000-4000-8000-000000000011', ${lit(A)}, 'Cross tenant.pdf', 'Centres', 'pdf', 1000, ${lit(ownerRead)}, false)`,
  ),
]);

// ---------------------------------------------------------------------------
// Anonymous: no storage policy and no table privilege.
// ---------------------------------------------------------------------------
const anonymous = block('anonymous', [
  count(
    'anonymous',
    'selects no storage object',
    `select count(*) from storage.objects where bucket_id = 'documents'`,
    0,
  ),
  denied(
    'anonymous',
    'cannot insert a storage object',
    `insert into storage.objects (bucket_id, name)
     values ('documents', ${lit(`tenant/${A}/f0000000-0000-4000-8000-00000000000a-anon.pdf`)})`,
  ),
  rows(
    'anonymous',
    'a delete removes zero rows',
    `delete from storage.objects where bucket_id = 'documents' and name = ${lit(ownerRead)}`,
    0,
  ),
  denied(
    'anonymous',
    'cannot read the documents table',
    `select count(*) from public.ks_documents`,
  ),
  denied(
    'anonymous',
    'cannot write a metadata row',
    `insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder)
     values ('99999999-0000-4000-8000-00000000000a', ${lit(A)}, 'Anon.pdf', 'Centres', 'pdf', 1000, ${lit(ownerRead)}, false)`,
  ),
]);

// ---------------------------------------------------------------------------
// Assemble and run the transaction.
// ---------------------------------------------------------------------------
const sql = [
  'begin;',
  "set local lock_timeout = '5s';",
  // Supabase's storage schema refuses a direct DELETE unless the Storage API
  // has set this flag. The API sets it before deleting, so the harness sets the
  // same flag to let RLS — the thing under test — decide the row count.
  "select set_config('storage.allow_delete_query', 'true', true);",
  policySql,
  fixtures,
  storageSql,
  resultsScaffolding('storage_results'),
  structural,
  asIdentity(claimsFor(authOwnerA, A, 'owner', 'ALL')) + 'set local role authenticated;',
  ownerA,
  asIdentity(claimsFor(authAdminA, A, 'admin', 'ALL')) + 'set local role authenticated;',
  adminA,
  asIdentity(claimsFor(authCallerA, A, 'caller', 'CALLER_1')) + 'set local role authenticated;',
  callerAUpload,
  asIdentity(claimsFor(authCallerB, A, 'caller', 'CALLER_1')) + 'set local role authenticated;',
  callerB,
  asIdentity(claimsFor(authCallerA, A, 'caller', 'CALLER_1')) + 'set local role authenticated;',
  callerADelete,
  asIdentity(claimsFor(authOwnerA, A, 'owner', 'ALL')) + 'set local role authenticated;',
  ownerALate,
  asIdentity(claimsFor(authViewerA, A, 'viewer', 'ALL')) + 'set local role authenticated;',
  viewerA,
  asIdentity(claimsFor(authOwnerB, B, 'owner', 'ALL')) + 'set local role authenticated;',
  ownerB,
  asIdentity(JSON.stringify({ role: 'anon' })) + 'set local role anon;',
  anonymous,
  'reset role;',
  'select seq, identity, assertion, ok, detail from pg_temp.storage_results order by seq;',
  'rollback;',
].join('\n\n');

// The probe runs before the transaction so the post-run check can prove the
// bucket was created only inside the rollback.
let before;
try {
  before = await runQuery(
    ref,
    token,
    `select
       (select count(*) from storage.buckets where id = 'documents') as buckets,
       (select count(*) from storage.objects where bucket_id = 'documents') as objects,
       (select count(*) from pg_policies
        where schemaname = 'storage' and tablename = 'objects' and policyname like 'ks_documents\\_%') as policies,
       (select count(*) from pg_constraint c join pg_class t on t.oid = c.conrelid
        where c.contype = 'c' and t.relnamespace = 'public'::regnamespace
          and t.relname = 'ks_documents' and c.conname = 'ks_documents_url_object_path') as url_check,
       (select count(*) from information_schema.columns
        where table_schema = 'public' and table_name = 'ks_documents'
          and column_name = 'uploaded_by_user_id') as uploader_column,
       (select count(*) from pg_trigger
        where tgrelid = 'public.ks_documents'::regclass and tgname = 'ks_documents_set_uploader'
          and not tgisinternal) as uploader_trigger,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'set_document_uploader') as uploader_function,
       (select count(*) from pg_indexes
        where schemaname = 'public' and tablename = 'ks_documents'
          and indexname = 'ks_documents_uploaded_by_idx') as uploader_index,
       (select count(*) from pg_constraint
        where conname = 'ks_documents_uploaded_by_fk') as uploader_fk`,
  );
} catch (cause) {
  console.error(`Pre-run probe failed: ${cause.message}`);
  if (cause.body) console.error(cause.body.slice(0, 4000));
  process.exit(1);
}

console.log(`Storage harness: ${storagePath}`);
console.log(`Policies under test: ${policyPath}`);
console.log(`Project:    ${ref}${production ? ' (production, --allow-production)' : ''}`);
console.log('Lock window: ACCESS EXCLUSIVE on every public table until rollback (lock_timeout 5s).');
console.log('The bucket and its policies exist only inside begin … rollback; nothing is persisted.\n');

let results;
try {
  results = await runQuery(ref, token, sql);
} catch (cause) {
  console.error(cause.message);
  if (cause.body) console.error(cause.body.slice(0, 6000));
  console.error('Nothing was committed; the transcript rolls back on error.');
  process.exit(1);
}

if (!Array.isArray(results) || results.length === 0) {
  console.error('The harness returned no assertion rows.');
  console.error(JSON.stringify(results).slice(0, 4000));
  process.exit(1);
}

const identities = [...new Set(results.map((row) => row.identity))];
for (const identity of identities) {
  const group = results.filter((row) => row.identity === identity);
  console.log(`${identity} (${group.length})`);
  for (const row of group) {
    if (row.ok) console.log(`  ok    ${row.assertion}`);
    else console.log(`  FAIL  ${row.assertion} — ${row.detail ?? 'no detail'}`);
  }
  console.log('');
}

const failed = results.filter((row) => !row.ok);
console.log(`${results.length} assertions, ${failed.length} failed.`);

// Prove the rollback from a fresh transaction: no fixture row, policy,
// constraint or stored object may remain, and the bucket must be back to its
// pre-run state.
const objectNames = [ownerRead, ownerDelete, adminDoc, callerDoc, callerSecond, bDoc, crossTenant, noPrefix];
let after;
try {
  after = await runQuery(
    ref,
    token,
    `select
       (select count(*) from public.tenants where id in (${lit(A)}, ${lit(B)})) as tenants,
       (select count(*) from public.users
        where id in (${lit(profileOwnerA)}, ${lit(profileAdminA)}, ${lit(profileCallerA)}, ${lit(profileCallerB)},
                     ${lit(profileViewerA)}, ${lit(profileOwnerB)})) as profiles,
       (select count(*) from public.ks_documents
        where id in (${lit(docOwner)}, ${lit(docAdmin)}, ${lit(docCaller)}, ${lit(docPlaceholder)},
                     ${lit(docForgedSample)}, ${lit(docPublicUrl)}, ${lit(docCrossTenant)},
                     ${lit(docCallerSecond)}, ${lit(docCallerForged)}, ${lit(docPlaceholderOwner)},
                     ${lit(docLegacy)})) as documents,
       (select count(*) from storage.objects
        where bucket_id = 'documents' and name in (${objectNames.map(lit).join(', ')})) as objects,
       (select count(*) from storage.buckets where id = 'documents') as buckets,
       (select count(*) from storage.objects where bucket_id = 'documents') as all_objects,
       (select count(*) from pg_policies
        where schemaname = 'storage' and tablename = 'objects' and policyname like 'ks_documents\\_%') as policies,
       (select count(*) from pg_policies
        where schemaname = 'public' and tablename = 'ks_documents'
          and policyname in ('rls_ks_documents_insert_caller', 'rls_ks_documents_delete_caller')) as caller_policies,
       (select count(*) from pg_constraint c join pg_class t on t.oid = c.conrelid
        where c.contype = 'c' and t.relnamespace = 'public'::regnamespace
          and t.relname = 'ks_documents' and c.conname = 'ks_documents_url_object_path') as url_check,
       (select count(*) from information_schema.columns
        where table_schema = 'public' and table_name = 'ks_documents'
          and column_name = 'uploaded_by_user_id') as uploader_column,
       (select count(*) from pg_trigger
        where tgrelid = 'public.ks_documents'::regclass and tgname = 'ks_documents_set_uploader'
          and not tgisinternal) as uploader_trigger,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'set_document_uploader') as uploader_function,
       (select count(*) from pg_indexes
        where schemaname = 'public' and tablename = 'ks_documents'
          and indexname = 'ks_documents_uploaded_by_idx') as uploader_index,
       (select count(*) from pg_constraint
        where conname = 'ks_documents_uploaded_by_fk') as uploader_fk`,
  );
} catch (cause) {
  console.error(`Rollback check failed: ${cause.message}`);
  if (cause.body) console.error(cause.body.slice(0, 4000));
  process.exit(1);
}

const remaining = Array.isArray(after) && after[0] ? after[0] : null;
const expected = {
  tenants: 0,
  profiles: 0,
  documents: 0,
  objects: 0,
  buckets: Number(before?.[0]?.buckets ?? 0),
  all_objects: Number(before?.[0]?.objects ?? 0),
  policies: Number(before?.[0]?.policies ?? 0),
  caller_policies: 0,
  url_check: Number(before?.[0]?.url_check ?? 0),
  uploader_column: Number(before?.[0]?.uploader_column ?? 0),
  uploader_trigger: Number(before?.[0]?.uploader_trigger ?? 0),
  uploader_function: Number(before?.[0]?.uploader_function ?? 0),
  uploader_index: Number(before?.[0]?.uploader_index ?? 0),
  uploader_fk: Number(before?.[0]?.uploader_fk ?? 0),
};
const leaked = remaining
  ? Object.entries(expected).filter(([key, value]) => Number(remaining[key]) !== value)
  : [['rows', 'missing result']];
if (leaked.length > 0) {
  console.error(`Rollback failed: ${JSON.stringify(remaining)} (expected ${JSON.stringify(expected)})`);
  process.exit(1);
}
console.log('Rollback verified: no fixture tenant, profile, document, policy, constraint, column, trigger or storage object remains; the bucket is back to its pre-run state.');

if (failed.length > 0) {
  console.error('Storage policies failed.');
  process.exit(1);
}
console.log('Storage policies passed; the transaction was rolled back and nothing was persisted.');
