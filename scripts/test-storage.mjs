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
const authOwnerB = 'eeeeeeee-0000-0000-0000-0000000000b1';

const profileOwnerA = '77777777-0000-0000-0000-000000000001';
const profileAdminA = '77777777-0000-0000-0000-000000000002';
const profileCallerA = '77777777-0000-0000-0000-000000000003';
const profileViewerA = '77777777-0000-0000-0000-000000000004';
const profileOwnerB = '88888888-0000-0000-0000-000000000001';

// Object keys. The uuid in each name is fixed so the assertions can name the
// exact object, not a wildcard.
const ownerRead = `tenant/${A}/f0000000-0000-4000-8000-000000000001-owner-read.pdf`;
const ownerDelete = `tenant/${A}/f0000000-0000-4000-8000-000000000002-owner-delete.pdf`;
const adminDoc = `tenant/${A}/f0000000-0000-4000-8000-000000000003-admin.png`;
const callerDoc = `tenant/${A}/f0000000-0000-4000-8000-000000000004-caller.png`;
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

const fixtures = `
insert into public.tenants (id, slug, name, settings) values
  (${lit(A)}, 'storage-probe-a', 'Storage Probe A', '{}'::jsonb),
  (${lit(B)}, 'storage-probe-b', 'Storage Probe B', '{}'::jsonb);

insert into public.users (id, name, role, hub, is_active, tenant_id, auth_user_id, email) values
  (${lit(profileOwnerA)}, 'Owner A', 'admin', 'ALL', true, ${lit(A)}, ${lit(authOwnerA)}, 'owner-a@storage.test'),
  (${lit(profileAdminA)}, 'Admin A', 'admin', 'ALL', true, ${lit(A)}, ${lit(authAdminA)}, 'admin-a@storage.test'),
  (${lit(profileCallerA)}, 'Caller A', 'telecaller', 'CALLER_1', true, ${lit(A)}, ${lit(authCallerA)}, 'caller-a@storage.test'),
  (${lit(profileViewerA)}, 'Viewer A', 'counselor', 'ALL', true, ${lit(A)}, ${lit(authViewerA)}, 'viewer-a@storage.test'),
  (${lit(profileOwnerB)}, 'Owner B', 'admin', 'ALL', true, ${lit(B)}, ${lit(authOwnerB)}, 'owner-b@storage.test');

insert into public.memberships (tenant_id, user_id, role, status) values
  (${lit(A)}, ${lit(profileOwnerA)}, 'owner', 'active'),
  (${lit(A)}, ${lit(profileAdminA)}, 'admin', 'active'),
  (${lit(A)}, ${lit(profileCallerA)}, 'caller', 'active'),
  (${lit(A)}, ${lit(profileViewerA)}, 'viewer', 'active'),
  (${lit(B)}, ${lit(profileOwnerB)}, 'owner', 'active');

-- A sample row in tenant A. It has no stored object and must stay undeletable
-- by a caller, who may only touch real records.
insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder)
values (${lit(docPlaceholder)}, ${lit(A)}, 'Sample candidate document.pdf', 'Candidates', 'pdf', 1000, '', true);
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
       and qual like '%is_placeholder%'`,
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
    `insert into storage.objects (bucket_id, name) values ('documents', ${lit(ownerRead)})`,
    1,
  ),
  rows(
    'owner_a',
    'inserts a second object to delete',
    `insert into storage.objects (bucket_id, name) values ('documents', ${lit(ownerDelete)})`,
    1,
  ),
  count(
    'owner_a',
    'selects both objects in its own prefix',
    `select count(*) from storage.objects where bucket_id = 'documents' and name like ${lit(`tenant/${A}/%`)}`,
    2,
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
    'one object remains in its prefix',
    `select count(*) from storage.objects where bucket_id = 'documents' and name like ${lit(`tenant/${A}/%`)}`,
    1,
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
    2,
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
    `insert into storage.objects (bucket_id, name) values ('documents', ${lit(adminDoc)})`,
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
    3,
  ),
]);

// ---------------------------------------------------------------------------
// Caller A: upload and delete, but not the sample row and not another tenant.
// ---------------------------------------------------------------------------
const callerA = block('caller_a', [
  rows(
    'caller_a',
    'inserts an object under the tenant prefix',
    `insert into storage.objects (bucket_id, name) values ('documents', ${lit(callerDoc)})`,
    1,
  ),
  count(
    'caller_a',
    'selects every object in the tenant prefix',
    `select count(*) from storage.objects where bucket_id = 'documents' and name like ${lit(`tenant/${A}/%`)}`,
    3,
  ),
  rows(
    'caller_a',
    'writes its metadata row',
    `insert into public.ks_documents (id, tenant_id, name, folder, kind, size_bytes, url, is_placeholder)
     values (${lit(docCaller)}, ${lit(A)}, 'Caller image.png', 'Candidates', 'image', 3000, ${lit(callerDoc)}, false)`,
    1,
  ),
  rows(
    'caller_a',
    'deletes its own metadata row',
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
    'cannot delete a sample row',
    `delete from public.ks_documents where id = ${lit(docPlaceholder)}`,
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
     values ('99999999-0000-4000-8000-000000000008', ${lit(A)}, 'Viewer.pdf', 'Candidates', 'pdf', 1000, ${lit(ownerRead)}, false)`,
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
    `insert into storage.objects (bucket_id, name) values ('documents', ${lit(bDoc)})`,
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
     values ('99999999-0000-4000-8000-000000000009', ${lit(A)}, 'Cross tenant.pdf', 'Centres', 'pdf', 1000, ${lit(ownerRead)}, false)`,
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
  callerA,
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
          and t.relname = 'ks_documents' and c.conname = 'ks_documents_url_object_path') as url_check`,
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
const objectNames = [ownerRead, ownerDelete, adminDoc, callerDoc, bDoc, crossTenant, noPrefix];
let after;
try {
  after = await runQuery(
    ref,
    token,
    `select
       (select count(*) from public.tenants where id in (${lit(A)}, ${lit(B)})) as tenants,
       (select count(*) from public.users
        where id in (${lit(profileOwnerA)}, ${lit(profileAdminA)}, ${lit(profileCallerA)}, ${lit(profileViewerA)}, ${lit(profileOwnerB)})) as profiles,
       (select count(*) from public.ks_documents
        where id in (${lit(docOwner)}, ${lit(docAdmin)}, ${lit(docCaller)}, ${lit(docPlaceholder)},
                     ${lit(docForgedSample)}, ${lit(docPublicUrl)}, ${lit(docCrossTenant)})) as documents,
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
          and t.relname = 'ks_documents' and c.conname = 'ks_documents_url_object_path') as url_check`,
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
};
const leaked = remaining
  ? Object.entries(expected).filter(([key, value]) => Number(remaining[key]) !== value)
  : [['rows', 'missing result']];
if (leaked.length > 0) {
  console.error(`Rollback failed: ${JSON.stringify(remaining)} (expected ${JSON.stringify(expected)})`);
  process.exit(1);
}
console.log('Rollback verified: no fixture tenant, profile, document, policy, constraint or storage object remains; the bucket is back to its pre-run state.');

if (failed.length > 0) {
  console.error('Storage policies failed.');
  process.exit(1);
}
console.log('Storage policies passed; the transaction was rolled back and nothing was persisted.');
