// Proves the RLS policy matrix without changing production.
//
// The script loads the versioned migration, applies it inside a single
// begin … rollback through the Supabase Management API, creates two disposable
// tenants and their identities, asserts the allow/deny matrix as anonymous,
// owner A, owner B, caller A, admin A and viewer A, and then rolls everything
// back. Nothing from this run survives.
//
// Required environment:
//   SUPABASE_ACCESS_TOKEN   personal access token (environment or .env.local)
//   SUPABASE_PROJECT_REF    explicit project ref; there is no default
//
// The migration takes ACCESS EXCLUSIVE locks on every public table
// (ALTER TABLE … ENABLE RLS, REVOKE ALL) until the rollback, so the harness
// refuses the known production project unless --allow-production is passed.
//
// Usage:
//   SUPABASE_PROJECT_REF=<staging-ref> npm run test:rls
//   SUPABASE_PROJECT_REF=myuvhvmdftaxvdhrwwmu npm run test:rls -- --allow-production
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadEnvFile(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (/^\s*#/.test(line)) continue;
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[match[1]] === undefined) process.env[match[1]] = value;
  }
}

loadEnvFile(path.join(root, '.env.local'));

const PRODUCTION_REF = 'myuvhvmdftaxvdhrwwmu';
const args = process.argv.slice(2);
const allowProduction = args.includes('--allow-production');
const migrationArg = args.find((arg) => !arg.startsWith('--'));

const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = process.env.SUPABASE_PROJECT_REF;
if (!token) {
  console.error('SUPABASE_ACCESS_TOKEN is required (environment or .env.local).');
  process.exit(1);
}
if (!ref) {
  console.error('SUPABASE_PROJECT_REF is required; the harness will not guess a project.');
  console.error('Use a staging project ref, or pass the production ref with --allow-production.');
  process.exit(1);
}
if (ref === PRODUCTION_REF && !allowProduction) {
  console.error('Refusing to run against production without --allow-production.');
  console.error('The migration takes ACCESS EXCLUSIVE locks on every public table until rollback.');
  console.error(`Re-run with: SUPABASE_PROJECT_REF=${PRODUCTION_REF} npm run test:rls -- --allow-production`);
  process.exit(1);
}

const migrationPath = migrationArg
  ? path.resolve(root, migrationArg)
  : path.join(root, 'supabase/migrations/20261120_03_rls_enforcement.sql');
if (!existsSync(migrationPath)) {
  console.error(`Migration not found: ${migrationPath}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Disposable identities. All of these are created inside the transaction.
// ---------------------------------------------------------------------------
const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
const KEYSTONE = '00000000-0000-0000-0000-000000000001';

const authOwnerA = 'aaaaaaaa-0000-0000-0000-000000000001';
const authCallerA = 'aaaaaaaa-0000-0000-0000-000000000002';
const authCallerA2 = 'aaaaaaaa-0000-0000-0000-000000000003';
const authViewerA = 'aaaaaaaa-0000-0000-0000-000000000004';
const authAdminA = 'aaaaaaaa-0000-0000-0000-000000000005';
const authSpareA = 'aaaaaaaa-0000-0000-0000-000000000006';
const authOwnerB = 'bbbbbbbb-0000-0000-0000-000000000001';
const authNoMember = 'cccccccc-0000-0000-0000-000000000001';
const authDisabled = 'cccccccc-0000-0000-0000-000000000002';
const authMulti = 'cccccccc-0000-0000-0000-000000000003';

const profileOwnerA = '11111111-0000-0000-0000-000000000001';
const profileCallerA = '11111111-0000-0000-0000-000000000002';
const profileCallerA2 = '11111111-0000-0000-0000-000000000003';
const profileViewerA = '11111111-0000-0000-0000-000000000004';
const profileAdminA = '11111111-0000-0000-0000-000000000005';
const profileSpareA = '11111111-0000-0000-0000-000000000006';
const profileOwnerB = '22222222-0000-0000-0000-000000000001';
const profileNoMember = '11111111-0000-0000-0000-000000000007';
const profileDisabled = '11111111-0000-0000-0000-000000000008';
const profileMulti = '11111111-0000-0000-0000-000000000009';

// Fixture ids used by the assertions.
const partnerAssigned = 'rls-a-assigned';
const partnerOther = 'rls-a-other';
const partnerFar = 'rls-a-far';
const partnerAssignedFar = 'rls-a-assigned-far';
const partnerPinned = 'rls-a-pinned';
const partnerClaimPin = 'rls-a-claim-pin';
const partnerFree = 'rls-a-free';
const partnerB = 'rls-b-one';
const logA = '11111111-0000-0000-0000-0000000000a1';
const logA2 = '11111111-0000-0000-0000-0000000000a2';
const logB = '22222222-0000-0000-0000-0000000000b1';
const queueA = '11111111-0000-0000-0000-0000000000c1';
const queueA2 = '11111111-0000-0000-0000-0000000000c2';
const queueB = '22222222-0000-0000-0000-0000000000d1';
const studentA = '11111111-0000-0000-0000-0000000000e1';
const studentB = '22222222-0000-0000-0000-0000000000e2';
const serviceA = '11111111-0000-0000-0000-000000000101';
const serviceB = '22222222-0000-0000-0000-000000000101';
const candidateA = '11111111-0000-0000-0000-000000000102';
const candidateB = '22222222-0000-0000-0000-000000000102';
const outreachA = '11111111-0000-0000-0000-000000000103';
const outreachB = '22222222-0000-0000-0000-000000000103';
const pipelineA = '11111111-0000-0000-0000-000000000104';
const pipelineB = '22222222-0000-0000-0000-000000000104';
const cardA = '11111111-0000-0000-0000-000000000105';
const cardB = '22222222-0000-0000-0000-000000000105';
const docA = '11111111-0000-0000-0000-000000000106';
const docB = '22222222-0000-0000-0000-000000000106';

// ---------------------------------------------------------------------------
// SQL helpers
// ---------------------------------------------------------------------------
const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;
const count = (identity, label, sql, expected) => `  perform pg_temp.expect_count(${lit(identity)}, ${lit(label)}, $sql$${sql}$sql$, ${expected});`;
const rows = (identity, label, sql, expected) => `  perform pg_temp.expect_rows(${lit(identity)}, ${lit(label)}, $sql$${sql}$sql$, ${expected});`;
const denied = (identity, label, sql) => `  perform pg_temp.expect_denied(${lit(identity)}, ${lit(label)}, $sql$${sql}$sql$);`;
const block = (identity, lines) => `do $$\nbegin\n${lines.join('\n')}\nend $$;`;

const claimsFor = (sub, tenant, role, hub) => JSON.stringify({ sub, role: 'authenticated', tenant_id: tenant, member_role: role, hub });
const asIdentity = (claims) => `reset role;\nselect set_config('request.jwt.claims', $claims$${claims}$claims$, true);\n`;

// ---------------------------------------------------------------------------
// Fixtures: two tenants, memberships, hub districts and one row per table.
// ---------------------------------------------------------------------------
const fixtures = `
-- Test tenants. The Keystone tenant and its 653 centres are never touched.
insert into public.tenants (id, slug, name, settings) values
  (${lit(A)}, 'rls-test-a', 'RLS Test Tenant A', '{}'::jsonb),
  (${lit(B)}, 'rls-test-b', 'RLS Test Tenant B', '{}'::jsonb);

-- Profiles. auth_user_id is an Auth account id and is deliberately different
-- from the profile id, exactly as in production.
insert into public.users (id, name, role, hub, is_active, tenant_id, auth_user_id, email, pin) values
  (${lit(profileOwnerA)}, 'Owner A', 'admin', 'ALL', true, ${lit(A)}, ${lit(authOwnerA)}, 'owner-a@rls.test', null),
  (${lit(profileAdminA)}, 'Admin A', 'admin', 'ALL', true, ${lit(A)}, ${lit(authAdminA)}, 'admin-a@rls.test', null),
  (${lit(profileCallerA)}, 'Caller A', 'telecaller', 'CALLER_1', true, ${lit(A)}, ${lit(authCallerA)}, 'caller-a@rls.test', '9001'),
  (${lit(profileCallerA2)}, 'Caller A2', 'telecaller', 'CALLER_1', true, ${lit(A)}, ${lit(authCallerA2)}, 'caller-a2@rls.test', '9002'),
  (${lit(profileViewerA)}, 'Viewer A', 'counselor', 'ALL', true, ${lit(A)}, ${lit(authViewerA)}, 'viewer-a@rls.test', null),
  (${lit(profileSpareA)}, 'Spare A', 'counselor', 'ALL', true, ${lit(A)}, ${lit(authSpareA)}, 'spare-a@rls.test', null),
  (${lit(profileOwnerB)}, 'Owner B', 'admin', 'ALL', true, ${lit(B)}, ${lit(authOwnerB)}, 'owner-b@rls.test', null),
  (${lit(profileNoMember)}, 'No Membership', 'counselor', 'ALL', true, ${lit(A)}, ${lit(authNoMember)}, 'no-member@rls.test', null),
  (${lit(profileDisabled)}, 'Disabled Member', 'telecaller', 'CALLER_1', true, ${lit(A)}, ${lit(authDisabled)}, 'disabled@rls.test', '9102'),
  (${lit(profileMulti)}, 'Multi Tenant', 'telecaller', 'CALLER_1', true, ${lit(A)}, ${lit(authMulti)}, 'multi@rls.test', '9103');

insert into public.memberships (tenant_id, user_id, role, status) values
  (${lit(A)}, ${lit(profileOwnerA)}, 'owner', 'active'),
  (${lit(A)}, ${lit(profileAdminA)}, 'admin', 'active'),
  (${lit(A)}, ${lit(profileCallerA)}, 'caller', 'active'),
  (${lit(A)}, ${lit(profileCallerA2)}, 'caller', 'active'),
  (${lit(A)}, ${lit(profileViewerA)}, 'viewer', 'active'),
  (${lit(B)}, ${lit(profileOwnerB)}, 'owner', 'active');

-- Hook fixtures: no membership, one disabled membership, and two active
-- memberships where the oldest must win.
insert into public.memberships (tenant_id, user_id, role, status, created_at) values
  (${lit(A)}, ${lit(profileDisabled)}, 'caller', 'disabled', now() - interval '1 day'),
  (${lit(A)}, ${lit(profileMulti)}, 'caller', 'active', now() - interval '2 days'),
  (${lit(B)}, ${lit(profileMulti)}, 'viewer', 'active', now() - interval '1 day');

insert into public.hub_districts (tenant_id, hub, district) values
  (${lit(A)}, 'CALLER_1', 'Cumilla'),
  (${lit(A)}, 'CALLER_1', 'Feni'),
  (${lit(A)}, 'CALLER_2', 'Rajshahi'),
  (${lit(B)}, 'CALLER_1', 'Cumilla');

insert into public.b2b_partners (id, name, district, phone, status, assigned_to_user_id, assigned_caller_pin, tenant_id) values
  (${lit(partnerAssigned)}, 'A Assigned', 'Cumilla', '+8801700000001', 'cold', ${lit(profileCallerA)}, '9001', ${lit(A)}),
  (${lit(partnerOther)}, 'A Other', 'Feni', '+8801700000002', 'cold', ${lit(profileCallerA2)}, '9002', ${lit(A)}),
  (${lit(partnerFar)}, 'A Far', 'Rajshahi', '+8801700000003', 'cold', null, null, ${lit(A)}),
  (${lit(partnerAssignedFar)}, 'A Assigned Far', 'Rajshahi', '+8801700000006', 'cold', ${lit(profileCallerA)}, '9001', ${lit(A)}),
  (${lit(partnerPinned)}, 'A Pinned', 'Cumilla', '+8801700000007', 'cold', null, '9001', ${lit(A)}),
  (${lit(partnerClaimPin)}, 'A Claim Pin', 'Cumilla', '+8801700000008', 'cold', null, null, ${lit(A)}),
  (${lit(partnerFree)}, 'A Free', 'Cumilla', '+8801700000004', 'cold', null, null, ${lit(A)}),
  (${lit(partnerB)}, 'B One', 'Cumilla', '+8801700000005', 'cold', null, null, ${lit(B)});

insert into public.b2b_centers (id, name, district, employee, tenant_id) values
  (${lit(partnerAssigned)}, 'A Assigned', 'Cumilla', '9001', ${lit(A)}),
  (${lit(partnerOther)}, 'A Other', 'Feni', '9002', ${lit(A)}),
  (${lit(partnerFar)}, 'A Far', 'Rajshahi', null, ${lit(A)}),
  (${lit(partnerAssignedFar)}, 'A Assigned Far', 'Rajshahi', '9001', ${lit(A)}),
  (${lit(partnerPinned)}, 'A Pinned', 'Cumilla', '9001', ${lit(A)}),
  (${lit(partnerFree)}, 'A Free', 'Cumilla', null, ${lit(A)}),
  (${lit(partnerB)}, 'B One', 'Cumilla', null, ${lit(B)});

insert into public.b2b_call_logs (id, partner_id, user_id, caller_pin, caller_name, status, notes, tenant_id) values
  (${lit(logA)}, ${lit(partnerAssigned)}, ${lit(profileCallerA)}, '9001', 'Caller A', 'cold', 'own log', ${lit(A)}),
  (${lit(logA2)}, ${lit(partnerOther)}, ${lit(profileCallerA2)}, '9002', 'Caller A2', 'cold', 'other log', ${lit(A)}),
  (${lit(logB)}, ${lit(partnerB)}, ${lit(profileOwnerB)}, null, 'Owner B', 'cold', 'tenant b log', ${lit(B)});

insert into public.proposal_review_queue (id, partner_id, partner_name, district, phone, submitted_by_user_id, submitted_by_caller_name, submitted_by_caller_pin, status, tenant_id) values
  (${lit(queueA)}, ${lit(partnerAssigned)}, 'A Assigned', 'Cumilla', '+8801700000001', ${lit(profileCallerA)}, 'Caller A', '9001', 'pending', ${lit(A)}),
  (${lit(queueA2)}, ${lit(partnerOther)}, 'A Other', 'Feni', '+8801700000002', ${lit(profileCallerA2)}, 'Caller A2', '9002', 'pending', ${lit(A)}),
  (${lit(queueB)}, ${lit(partnerB)}, 'B One', 'Cumilla', '+8801700000005', ${lit(profileOwnerB)}, 'Owner B', null, 'pending', ${lit(B)});

insert into public.students (id, name, phone, district, tenant_id) values
  (${lit(studentA)}, 'Student A', '+8801800000001', 'Cumilla', ${lit(A)}),
  (${lit(studentB)}, 'Student B', '+8801800000002', 'Cumilla', ${lit(B)});

insert into public.b2b_students (id, name, tenant_id) values
  ('rls-student-a', 'B2B Student A', ${lit(A)}),
  ('rls-student-b', 'B2B Student B', ${lit(B)});

insert into public.student_call_logs (id, student_id, user_id, notes, tenant_id) values
  ('11111111-0000-0000-0000-0000000000f1', ${lit(studentA)}, ${lit(profileCallerA)}, 'student note A', ${lit(A)}),
  ('22222222-0000-0000-0000-0000000000f2', ${lit(studentB)}, ${lit(profileOwnerB)}, 'student note B', ${lit(B)});

insert into public.ks_services (id, name, corridor, tenant_id) values
  (${lit(serviceA)}, 'Service A', 'South Cyprus', ${lit(A)}),
  (${lit(serviceB)}, 'Service B', 'Hungary', ${lit(B)});

insert into public.ks_candidate_files (id, file_no, candidate_name, service_id, tenant_id) values
  (${lit(candidateA)}, 'RLS-A-001', 'Candidate A', ${lit(serviceA)}, ${lit(A)}),
  (${lit(candidateB)}, 'RLS-B-001', 'Candidate B', ${lit(serviceB)}, ${lit(B)});

insert into public.ks_outreach_messages (id, thread_key, center_name, body, tenant_id) values
  (${lit(outreachA)}, 'rls-thread-a', 'A Assigned', 'hello A', ${lit(A)}),
  (${lit(outreachB)}, 'rls-thread-b', 'B One', 'hello B', ${lit(B)});

insert into public.ks_pipelines (id, name, tenant_id) values
  (${lit(pipelineA)}, 'Pipeline A', ${lit(A)}),
  (${lit(pipelineB)}, 'Pipeline B', ${lit(B)});

insert into public.ks_pipeline_cards (id, pipeline_id, title, tenant_id) values
  (${lit(cardA)}, ${lit(pipelineA)}, 'Card A', ${lit(A)}),
  (${lit(cardB)}, ${lit(pipelineB)}, 'Card B', ${lit(B)});

insert into public.ks_documents (id, name, tenant_id) values
  (${lit(docA)}, 'Document A', ${lit(A)}),
  (${lit(docB)}, 'Document B', ${lit(B)});
`;

// ---------------------------------------------------------------------------
// Assertion plumbing
// ---------------------------------------------------------------------------
const scaffolding = `
create temporary table rls_results (
  seq serial primary key,
  identity text not null,
  assertion text not null,
  ok boolean not null,
  detail text
) on commit drop;
grant all on table rls_results to public;
grant all on sequence rls_results_seq_seq to public;

create or replace function pg_temp.record(
  p_identity text, p_assertion text, p_ok boolean, p_detail text default null
) returns void language sql as $fn$
  insert into pg_temp.rls_results (identity, assertion, ok, detail)
  values (p_identity, p_assertion, p_ok, p_detail);
$fn$;

create or replace function pg_temp.expect_count(
  p_identity text, p_assertion text, p_sql text, p_expected bigint
) returns void language plpgsql as $fn$
declare
  n bigint;
begin
  execute p_sql into n;
  perform pg_temp.record(p_identity, p_assertion, n = p_expected,
    format('expected %s row(s), got %s', p_expected, n));
exception when others then
  perform pg_temp.record(p_identity, p_assertion, false, sqlstate || ': ' || sqlerrm);
end;
$fn$;

create or replace function pg_temp.expect_rows(
  p_identity text, p_assertion text, p_sql text, p_expected bigint
) returns void language plpgsql as $fn$
declare
  n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  perform pg_temp.record(p_identity, p_assertion, n = p_expected,
    format('expected %s row(s), got %s', p_expected, n));
exception when others then
  perform pg_temp.record(p_identity, p_assertion, false, sqlstate || ': ' || sqlerrm);
end;
$fn$;

create or replace function pg_temp.expect_denied(
  p_identity text, p_assertion text, p_sql text
) returns void language plpgsql as $fn$
begin
  execute p_sql;
  perform pg_temp.record(p_identity, p_assertion, false, 'statement was allowed');
exception
  when insufficient_privilege then
    perform pg_temp.record(p_identity, p_assertion, true, sqlstate);
  when others then
    perform pg_temp.record(p_identity, p_assertion, false, sqlstate || ': ' || sqlerrm);
end;
$fn$;

grant execute on function pg_temp.record(text, text, boolean, text) to public;
grant execute on function pg_temp.expect_count(text, text, text, bigint) to public;
grant execute on function pg_temp.expect_rows(text, text, text, bigint) to public;
grant execute on function pg_temp.expect_denied(text, text, text) to public;
`;

// ---------------------------------------------------------------------------
// Structural and claim-hook assertions (run as postgres, before identities)
// ---------------------------------------------------------------------------
const structural = `
do $$
declare
  result jsonb;
begin
  perform pg_temp.expect_count('structure', 'lock_timeout is bounded',
    $sql$select case when current_setting('lock_timeout') = '5s' then 1 else 0 end$sql$, 1);
  perform pg_temp.expect_count('structure', 'every public table has RLS enabled',
    $sql$select count(*) from pg_tables where schemaname = 'public' and not rowsecurity$sql$, 0);
  perform pg_temp.expect_count('structure', 'no permissive true policy remains',
    $sql$select count(*) from pg_policies where schemaname = 'public' and (qual = 'true' or with_check = 'true')$sql$, 0);
  perform pg_temp.expect_count('structure', 'only schema_migrations has RLS without a policy',
    $sql$select count(*)
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public'
            and c.relkind = 'r'
            and c.relrowsecurity
            and c.relname <> 'schema_migrations'
            and not exists (
              select 1 from pg_policies p
              where p.schemaname = 'public' and p.tablename = c.relname
            )$sql$, 0);
  perform pg_temp.expect_count('structure', 'anon holds no table privilege',
    $sql$select count(*) from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon'$sql$, 0);
  perform pg_temp.expect_count('structure', 'authenticated cannot read schema_migrations',
    $sql$select count(*) from information_schema.role_table_grants where table_schema = 'public' and grantee = 'authenticated' and table_name = 'schema_migrations'$sql$, 0);
  perform pg_temp.expect_count('structure', 'Keystone hub districts seeded',
    $sql$select count(*) from public.hub_districts where tenant_id = ${lit(KEYSTONE)}$sql$, 49);
  perform pg_temp.expect_count('structure', 'tenant A hub districts seeded',
    $sql$select count(*) from public.hub_districts where tenant_id = ${lit(A)}$sql$, 3);
  perform pg_temp.expect_count('structure', 'tenants has two policies',
    $sql$select count(*) from pg_policies where schemaname = 'public' and tablename = 'tenants'$sql$, 2);
  perform pg_temp.expect_count('structure', 'memberships has four policies',
    $sql$select count(*) from pg_policies where schemaname = 'public' and tablename = 'memberships'$sql$, 4);
  perform pg_temp.expect_count('structure', 'users has seven policies',
    $sql$select count(*) from pg_policies where schemaname = 'public' and tablename = 'users'$sql$, 7);
  perform pg_temp.expect_count('structure', 'hub_districts has one read policy',
    $sql$select count(*) from pg_policies where schemaname = 'public' and tablename = 'hub_districts'$sql$, 1);
  perform pg_temp.expect_count('structure', 'schema_migrations has no client policy',
    $sql$select count(*) from pg_policies where schemaname = 'public' and tablename = 'schema_migrations'$sql$, 0);

  -- The claim hook: active membership wins, oldest wins when there are two,
  -- and the standard role claim is never overwritten (PostgREST needs it).
  result := public.custom_access_token_hook(jsonb_build_object(
    'user_id', ${lit(authCallerA)},
    'claims', jsonb_build_object('sub', ${lit(authCallerA)}, 'role', 'authenticated')
  ));
  perform pg_temp.record('hook', 'caller A receives tenant, member_role and hub',
    result -> 'claims' ->> 'tenant_id' = ${lit(A)}
    and result -> 'claims' ->> 'member_role' = 'caller'
    and result -> 'claims' ->> 'hub' = 'CALLER_1',
    result::text);
  perform pg_temp.record('hook', 'hook preserves the PostgREST role claim',
    result -> 'claims' ->> 'role' = 'authenticated',
    result::text);
  perform pg_temp.record('hook', 'hook preserves the subject claim',
    result -> 'claims' ->> 'sub' = ${lit(authCallerA)},
    result::text);

  result := public.custom_access_token_hook(jsonb_build_object(
    'user_id', ${lit(authOwnerB)},
    'claims', jsonb_build_object('sub', ${lit(authOwnerB)}, 'role', 'authenticated')
  ));
  perform pg_temp.record('hook', 'owner B receives tenant B and owner role',
    result -> 'claims' ->> 'tenant_id' = ${lit(B)}
    and result -> 'claims' ->> 'member_role' = 'owner'
    and result -> 'claims' ->> 'hub' = 'ALL',
    result::text);

  result := public.custom_access_token_hook(jsonb_build_object(
    'user_id', ${lit(authNoMember)},
    'claims', jsonb_build_object('sub', ${lit(authNoMember)}, 'role', 'authenticated')
  ));
  perform pg_temp.record('hook', 'account with no membership receives no tenancy claim',
    not (result -> 'claims' ? 'tenant_id')
    and not (result -> 'claims' ? 'member_role')
    and not (result -> 'claims' ? 'hub'),
    result::text);

  result := public.custom_access_token_hook(jsonb_build_object(
    'user_id', ${lit(authDisabled)},
    'claims', jsonb_build_object('sub', ${lit(authDisabled)}, 'role', 'authenticated')
  ));
  perform pg_temp.record('hook', 'disabled membership receives no tenancy claim',
    not (result -> 'claims' ? 'tenant_id')
    and not (result -> 'claims' ? 'member_role')
    and not (result -> 'claims' ? 'hub'),
    result::text);

  result := public.custom_access_token_hook(jsonb_build_object(
    'user_id', ${lit(authMulti)},
    'claims', jsonb_build_object('sub', ${lit(authMulti)}, 'role', 'authenticated')
  ));
  perform pg_temp.record('hook', 'oldest active membership wins',
    result -> 'claims' ->> 'tenant_id' = ${lit(A)}
    and result -> 'claims' ->> 'member_role' = 'caller',
    result::text);
end $$;

delete from public.memberships
where user_id in (${lit(profileNoMember)}, ${lit(profileDisabled)}, ${lit(profileMulti)});
delete from public.users
where id in (${lit(profileNoMember)}, ${lit(profileDisabled)}, ${lit(profileMulti)});
`;

// ---------------------------------------------------------------------------
// Anonymous: no table privilege anywhere.
// ---------------------------------------------------------------------------
const anonymousTables = [
  'tenants', 'memberships', 'users', 'hub_districts', 'schema_migrations',
  'b2b_partners', 'b2b_centers', 'b2b_call_logs', 'proposal_review_queue',
  'students', 'b2b_students', 'student_call_logs',
  'ks_services', 'ks_candidate_files', 'ks_outreach_messages',
  'ks_pipelines', 'ks_pipeline_cards', 'ks_documents',
];
const anonymous = `
do $$
declare
  t text;
begin
  foreach t in array array[${anonymousTables.map(lit).join(', ')}] loop
    perform pg_temp.expect_denied('anonymous', 'select ' || t,
      format('select count(*) from public.%I', t));
    perform pg_temp.expect_denied('anonymous', 'insert ' || t,
      format('insert into public.%I select * from public.%I limit 0', t, t));
    perform pg_temp.expect_denied('anonymous', 'delete ' || t,
      format('delete from public.%I where false', t));
  end loop;
end $$;
`;

// ---------------------------------------------------------------------------
// Owner A: full tenant access, nothing from tenant B.
// ---------------------------------------------------------------------------
const ownerA = block('owner_a', [
  count('owner_a', 'reads own tenant only', 'select count(*) from public.tenants', 1),
  count('owner_a', 'cannot read tenant B tenant row', `select count(*) from public.tenants where id = '${B}'`, 0),
  rows('owner_a', 'updates own tenant', `update public.tenants set name = name || ' (checked)' where id = '${A}'`, 1),
  rows('owner_a', 'cannot update tenant B tenant row', `update public.tenants set name = name where id = '${B}'`, 0),
  rows('owner_a', 'cannot delete a tenant', `delete from public.tenants where id = '${A}'`, 0),
  denied('owner_a', 'cannot create a tenant', `insert into public.tenants (id, slug, name) values ('33333333-3333-3333-3333-333333333333', 'rls-test-c', 'RLS Test C')`),

  count('owner_a', 'reads five memberships in tenant A', 'select count(*) from public.memberships', 5),
  count('owner_a', 'cannot read tenant B memberships', `select count(*) from public.memberships where tenant_id = '${B}'`, 0),
  rows('owner_a', 'adds a viewer membership', `insert into public.memberships (tenant_id, user_id, role, status) values ('${A}', '${profileSpareA}', 'viewer', 'active')`, 1),
  rows('owner_a', 'updates the new membership', `update public.memberships set role = 'admin' where tenant_id = '${A}' and user_id = '${profileSpareA}'`, 1),
  rows('owner_a', 'deletes the new membership', `delete from public.memberships where tenant_id = '${A}' and user_id = '${profileSpareA}'`, 1),
  denied('owner_a', 'cannot add a membership to tenant B', `insert into public.memberships (tenant_id, user_id, role, status) values ('${B}', '${profileSpareA}', 'viewer', 'active')`),

  count('owner_a', 'reads six profiles in tenant A', 'select count(*) from public.users', 6),
  count('owner_a', 'cannot read the tenant B profile', `select count(*) from public.users where tenant_id = '${B}'`, 0),
  rows('owner_a', 'adds a profile', `insert into public.users (id, name, role, hub, tenant_id, email) values ('11111111-0000-0000-0000-0000000000aa', 'Throwaway Profile', 'counselor', 'ALL', '${A}', 'throwaway@rls.test')`, 1),
  rows('owner_a', 'updates the new profile', `update public.users set name = 'Throwaway Profile 2' where id = '11111111-0000-0000-0000-0000000000aa'`, 1),
  rows('owner_a', 'deletes the new profile', `delete from public.users where id = '11111111-0000-0000-0000-0000000000aa'`, 1),
  denied('owner_a', 'cannot add a profile to tenant B', `insert into public.users (id, name, role, hub, tenant_id) values (gen_random_uuid(), 'X', 'counselor', 'ALL', '${B}')`),

  count('owner_a', 'reads the tenant A hub map', 'select count(*) from public.hub_districts', 3),
  count('owner_a', 'cannot read the tenant B hub map', `select count(*) from public.hub_districts where tenant_id = '${B}'`, 0),
  denied('owner_a', 'cannot edit hub reference data', `insert into public.hub_districts (tenant_id, hub, district) values ('${A}', 'CALLER_3', 'Tangail')`),

  count('owner_a', 'reads seven tenant A centres', 'select count(*) from public.b2b_partners', 7),
  count('owner_a', 'cannot read the tenant B centre', `select count(*) from public.b2b_partners where tenant_id = '${B}'`, 0),
  rows('owner_a', 'updates a tenant A centre', `update public.b2b_partners set notes = '[]'::jsonb where id = '${partnerAssigned}'`, 1),
  rows('owner_a', 'cannot update the tenant B centre', `update public.b2b_partners set notes = '[]'::jsonb where id = '${partnerB}'`, 0),
  rows('owner_a', 'inserts a tenant A centre', `insert into public.b2b_partners (id, name, district, phone, tenant_id) values ('rls-a-owner-new', 'Owner New', 'Cumilla', '+8801700000099', '${A}')`, 1),
  rows('owner_a', 'updates the new centre', `update public.b2b_partners set status = 'follow_up' where id = 'rls-a-owner-new'`, 1),
  rows('owner_a', 'deletes the new centre', `delete from public.b2b_partners where id = 'rls-a-owner-new'`, 1),
  denied('owner_a', 'cannot insert a tenant B centre', `insert into public.b2b_partners (id, name, district, phone, tenant_id) values ('rls-b-owner-new', 'Owner New', 'Cumilla', '+8801700000098', '${B}')`),

  count('owner_a', 'reads six tenant A legacy centres', 'select count(*) from public.b2b_centers', 6),
  count('owner_a', 'cannot read the tenant B legacy centre', `select count(*) from public.b2b_centers where tenant_id = '${B}'`, 0),
  rows('owner_a', 'inserts a tenant A legacy centre', `insert into public.b2b_centers (id, name, district, tenant_id) values ('rls-a-owner-new', 'Owner New', 'Cumilla', '${A}')`, 1),
  rows('owner_a', 'updates the new legacy centre', `update public.b2b_centers set status = 'FollowUp' where id = 'rls-a-owner-new'`, 1),
  rows('owner_a', 'deletes the new legacy centre', `delete from public.b2b_centers where id = 'rls-a-owner-new'`, 1),
  denied('owner_a', 'cannot insert a tenant B legacy centre', `insert into public.b2b_centers (id, name, district, tenant_id) values ('rls-b-owner-new', 'Owner New', 'Cumilla', '${B}')`),

  count('owner_a', 'reads two tenant A call logs', 'select count(*) from public.b2b_call_logs', 2),
  count('owner_a', 'cannot read tenant B call logs', `select count(*) from public.b2b_call_logs where tenant_id = '${B}'`, 0),
  rows('owner_a', 'inserts a call log', `insert into public.b2b_call_logs (id, partner_id, user_id, status, notes, tenant_id) values ('11111111-0000-0000-0000-0000000000a9', '${partnerAssigned}', '${profileOwnerA}', 'cold', 'owner log', '${A}')`, 1),
  rows('owner_a', 'updates the call log', `update public.b2b_call_logs set status = 'follow_up' where id = '11111111-0000-0000-0000-0000000000a9'`, 1),
  rows('owner_a', 'deletes the call log', `delete from public.b2b_call_logs where id = '11111111-0000-0000-0000-0000000000a9'`, 1),
  denied('owner_a', 'cannot insert a tenant B call log', `insert into public.b2b_call_logs (partner_id, user_id, status, notes, tenant_id) values ('${partnerB}', '${profileOwnerA}', 'cold', 'x', '${B}')`),

  count('owner_a', 'reads two tenant A review items', 'select count(*) from public.proposal_review_queue', 2),
  count('owner_a', 'cannot read tenant B review items', `select count(*) from public.proposal_review_queue where tenant_id = '${B}'`, 0),
  rows('owner_a', 'inserts a review item', `insert into public.proposal_review_queue (id, partner_id, partner_name, district, phone, submitted_by_user_id, status, tenant_id) values ('11111111-0000-0000-0000-0000000000c9', '${partnerAssigned}', 'A Assigned', 'Cumilla', '+8801700000097', '${profileOwnerA}', 'pending', '${A}')`, 1),
  rows('owner_a', 'updates the review item', `update public.proposal_review_queue set status = 'approved' where id = '11111111-0000-0000-0000-0000000000c9'`, 1),
  rows('owner_a', 'deletes the review item', `delete from public.proposal_review_queue where id = '11111111-0000-0000-0000-0000000000c9'`, 1),
  denied('owner_a', 'cannot insert a tenant B review item', `insert into public.proposal_review_queue (partner_id, partner_name, district, phone, submitted_by_user_id, status, tenant_id) values ('${partnerB}', 'B One', 'Cumilla', '+8801700000005', '${profileOwnerA}', 'pending', '${B}')`),

  count('owner_a', 'reads the tenant A student', 'select count(*) from public.students', 1),
  count('owner_a', 'cannot read the tenant B student', `select count(*) from public.students where tenant_id = '${B}'`, 0),
  rows('owner_a', 'inserts a student', `insert into public.students (id, name, phone, district, tenant_id) values ('11111111-0000-0000-0000-0000000000ea', 'Owner Student', '+8801800000099', 'Cumilla', '${A}')`, 1),
  rows('owner_a', 'updates the student', `update public.students set name = 'Owner Student 2' where id = '11111111-0000-0000-0000-0000000000ea'`, 1),
  rows('owner_a', 'deletes the student', `delete from public.students where id = '11111111-0000-0000-0000-0000000000ea'`, 1),
  denied('owner_a', 'cannot insert a tenant B student', `insert into public.students (id, name, phone, district, tenant_id) values (gen_random_uuid(), 'X', '+8801800000098', 'Cumilla', '${B}')`),

  count('owner_a', 'reads the tenant A b2b student', 'select count(*) from public.b2b_students', 1),
  count('owner_a', 'cannot read the tenant B b2b student', `select count(*) from public.b2b_students where tenant_id = '${B}'`, 0),
  rows('owner_a', 'inserts a b2b student', `insert into public.b2b_students (id, name, tenant_id) values ('rls-a-student-owner', 'Owner B2B Student', '${A}')`, 1),
  rows('owner_a', 'updates the b2b student', `update public.b2b_students set stage = 'Screened' where id = 'rls-a-student-owner'`, 1),
  rows('owner_a', 'deletes the b2b student', `delete from public.b2b_students where id = 'rls-a-student-owner'`, 1),
  denied('owner_a', 'cannot insert a tenant B b2b student', `insert into public.b2b_students (id, name, tenant_id) values ('rls-b-student-owner', 'X', '${B}')`),

  count('owner_a', 'reads the tenant A student call log', 'select count(*) from public.student_call_logs', 1),
  count('owner_a', 'cannot read tenant B student call logs', `select count(*) from public.student_call_logs where tenant_id = '${B}'`, 0),
  rows('owner_a', 'inserts a student call log', `insert into public.student_call_logs (id, student_id, user_id, notes, tenant_id) values ('11111111-0000-0000-0000-0000000000f9', '${studentA}', '${profileOwnerA}', 'owner note', '${A}')`, 1),
  rows('owner_a', 'updates the student call log', `update public.student_call_logs set notes = 'owner note 2' where id = '11111111-0000-0000-0000-0000000000f9'`, 1),
  rows('owner_a', 'deletes the student call log', `delete from public.student_call_logs where id = '11111111-0000-0000-0000-0000000000f9'`, 1),
  denied('owner_a', 'cannot insert a tenant B student call log', `insert into public.student_call_logs (student_id, user_id, notes, tenant_id) values ('${studentB}', '${profileOwnerA}', 'x', '${B}')`),

  count('owner_a', 'reads the tenant A service', 'select count(*) from public.ks_services', 1),
  count('owner_a', 'cannot read the tenant B service', `select count(*) from public.ks_services where tenant_id = '${B}'`, 0),
  rows('owner_a', 'inserts a service', `insert into public.ks_services (id, name, tenant_id) values ('11111111-0000-0000-0000-000000000111', 'Owner Service', '${A}')`, 1),
  rows('owner_a', 'updates the service', `update public.ks_services set stage1_fee = 25000 where id = '11111111-0000-0000-0000-000000000111'`, 1),
  rows('owner_a', 'deletes the service', `delete from public.ks_services where id = '11111111-0000-0000-0000-000000000111'`, 1),
  denied('owner_a', 'cannot insert a tenant B service', `insert into public.ks_services (id, name, tenant_id) values ('22222222-0000-0000-0000-000000000111', 'X', '${B}')`),

  count('owner_a', 'reads the tenant A candidate file', 'select count(*) from public.ks_candidate_files', 1),
  count('owner_a', 'cannot read the tenant B candidate file', `select count(*) from public.ks_candidate_files where tenant_id = '${B}'`, 0),
  rows('owner_a', 'inserts a candidate file', `insert into public.ks_candidate_files (id, file_no, candidate_name, tenant_id) values ('11111111-0000-0000-0000-000000000112', 'RLS-A-002', 'Owner Candidate', '${A}')`, 1),
  rows('owner_a', 'updates the candidate file', `update public.ks_candidate_files set stage = 'application' where id = '11111111-0000-0000-0000-000000000112'`, 1),
  rows('owner_a', 'deletes the candidate file', `delete from public.ks_candidate_files where id = '11111111-0000-0000-0000-000000000112'`, 1),
  denied('owner_a', 'cannot insert a tenant B candidate file', `insert into public.ks_candidate_files (id, file_no, candidate_name, tenant_id) values ('22222222-0000-0000-0000-000000000112', 'RLS-B-002', 'X', '${B}')`),

  count('owner_a', 'reads the tenant A outreach message', 'select count(*) from public.ks_outreach_messages', 1),
  count('owner_a', 'cannot read the tenant B outreach message', `select count(*) from public.ks_outreach_messages where tenant_id = '${B}'`, 0),
  rows('owner_a', 'inserts an outreach message', `insert into public.ks_outreach_messages (id, thread_key, center_name, body, tenant_id) values ('11111111-0000-0000-0000-000000000113', 'rls-owner-thread-a', 'A Assigned', 'owner hello', '${A}')`, 1),
  rows('owner_a', 'updates the outreach message', `update public.ks_outreach_messages set status = 'sent' where id = '11111111-0000-0000-0000-000000000113'`, 1),
  rows('owner_a', 'deletes the outreach message', `delete from public.ks_outreach_messages where id = '11111111-0000-0000-0000-000000000113'`, 1),
  denied('owner_a', 'cannot insert a tenant B outreach message', `insert into public.ks_outreach_messages (id, thread_key, center_name, body, tenant_id) values ('22222222-0000-0000-0000-000000000113', 'rls-owner-thread-b', 'B One', 'x', '${B}')`),

  count('owner_a', 'reads the tenant A pipeline', 'select count(*) from public.ks_pipelines', 1),
  count('owner_a', 'cannot read the tenant B pipeline', `select count(*) from public.ks_pipelines where tenant_id = '${B}'`, 0),
  rows('owner_a', 'inserts a pipeline', `insert into public.ks_pipelines (id, name, tenant_id) values ('11111111-0000-0000-0000-000000000114', 'Owner Pipeline', '${A}')`, 1),
  rows('owner_a', 'updates the pipeline', `update public.ks_pipelines set quota = 5 where id = '11111111-0000-0000-0000-000000000114'`, 1),
  rows('owner_a', 'deletes the pipeline', `delete from public.ks_pipelines where id = '11111111-0000-0000-0000-000000000114'`, 1),
  denied('owner_a', 'cannot insert a tenant B pipeline', `insert into public.ks_pipelines (id, name, tenant_id) values ('22222222-0000-0000-0000-000000000114', 'X', '${B}')`),

  count('owner_a', 'reads the tenant A pipeline card', 'select count(*) from public.ks_pipeline_cards', 1),
  count('owner_a', 'cannot read the tenant B pipeline card', `select count(*) from public.ks_pipeline_cards where tenant_id = '${B}'`, 0),
  rows('owner_a', 'inserts a pipeline card', `insert into public.ks_pipeline_cards (id, title, tenant_id) values ('11111111-0000-0000-0000-000000000115', 'Owner Card', '${A}')`, 1),
  rows('owner_a', 'updates the pipeline card', `update public.ks_pipeline_cards set position = 1 where id = '11111111-0000-0000-0000-000000000115'`, 1),
  rows('owner_a', 'deletes the pipeline card', `delete from public.ks_pipeline_cards where id = '11111111-0000-0000-0000-000000000115'`, 1),
  denied('owner_a', 'cannot insert a tenant B pipeline card', `insert into public.ks_pipeline_cards (id, title, tenant_id) values ('22222222-0000-0000-0000-000000000115', 'X', '${B}')`),

  count('owner_a', 'reads the tenant A document', 'select count(*) from public.ks_documents', 1),
  count('owner_a', 'cannot read the tenant B document', `select count(*) from public.ks_documents where tenant_id = '${B}'`, 0),
  rows('owner_a', 'inserts a document', `insert into public.ks_documents (id, name, tenant_id) values ('11111111-0000-0000-0000-000000000116', 'Owner Document', '${A}')`, 1),
  rows('owner_a', 'updates the document', `update public.ks_documents set folder = 'Owner' where id = '11111111-0000-0000-0000-000000000116'`, 1),
  rows('owner_a', 'deletes the document', `delete from public.ks_documents where id = '11111111-0000-0000-0000-000000000116'`, 1),
  denied('owner_a', 'cannot insert a tenant B document', `insert into public.ks_documents (id, name, tenant_id) values ('22222222-0000-0000-0000-000000000116', 'X', '${B}')`),

  denied('owner_a', 'cannot read schema_migrations', 'select count(*) from public.schema_migrations'),
]);

// ---------------------------------------------------------------------------
// Owner B: the same rights in tenant B, zero rows of tenant A.
// ---------------------------------------------------------------------------
const ownerB = block('owner_b', [
  count('owner_b', 'reads own tenant only', 'select count(*) from public.tenants', 1),
  count('owner_b', 'cannot read the tenant A tenant row', `select count(*) from public.tenants where id = '${A}'`, 0),
  count('owner_b', 'reads own membership only', 'select count(*) from public.memberships', 1),
  count('owner_b', 'cannot read tenant A memberships', `select count(*) from public.memberships where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own profile only', 'select count(*) from public.users', 1),
  count('owner_b', 'cannot read tenant A profiles', `select count(*) from public.users where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own hub map', 'select count(*) from public.hub_districts', 1),
  count('owner_b', 'cannot read the tenant A hub map', `select count(*) from public.hub_districts where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own centre', 'select count(*) from public.b2b_partners', 1),
  count('owner_b', 'cannot read tenant A centres', `select count(*) from public.b2b_partners where tenant_id = '${A}'`, 0),
  rows('owner_b', 'cannot update a tenant A centre', `update public.b2b_partners set notes = '[]'::jsonb where id = '${partnerAssigned}'`, 0),
  rows('owner_b', 'updates own centre', `update public.b2b_partners set notes = '[]'::jsonb where id = '${partnerB}'`, 1),
  denied('owner_b', 'cannot insert a tenant A centre', `insert into public.b2b_partners (id, name, district, phone, tenant_id) values ('rls-a-from-b', 'X', 'Cumilla', '+8801700000096', '${A}')`),
  count('owner_b', 'reads own legacy centre', 'select count(*) from public.b2b_centers', 1),
  count('owner_b', 'cannot read tenant A legacy centres', `select count(*) from public.b2b_centers where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own call log', 'select count(*) from public.b2b_call_logs', 1),
  count('owner_b', 'cannot read tenant A call logs', `select count(*) from public.b2b_call_logs where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own review item', 'select count(*) from public.proposal_review_queue', 1),
  count('owner_b', 'cannot read tenant A review items', `select count(*) from public.proposal_review_queue where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own student', 'select count(*) from public.students', 1),
  count('owner_b', 'cannot read tenant A students', `select count(*) from public.students where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own b2b student', 'select count(*) from public.b2b_students', 1),
  count('owner_b', 'cannot read tenant A b2b students', `select count(*) from public.b2b_students where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own student call log', 'select count(*) from public.student_call_logs', 1),
  count('owner_b', 'cannot read tenant A student call logs', `select count(*) from public.student_call_logs where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own service', 'select count(*) from public.ks_services', 1),
  count('owner_b', 'cannot read tenant A services', `select count(*) from public.ks_services where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own candidate file', 'select count(*) from public.ks_candidate_files', 1),
  count('owner_b', 'cannot read tenant A candidate files', `select count(*) from public.ks_candidate_files where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own outreach message', 'select count(*) from public.ks_outreach_messages', 1),
  count('owner_b', 'cannot read tenant A outreach messages', `select count(*) from public.ks_outreach_messages where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own pipeline', 'select count(*) from public.ks_pipelines', 1),
  count('owner_b', 'cannot read tenant A pipelines', `select count(*) from public.ks_pipelines where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own pipeline card', 'select count(*) from public.ks_pipeline_cards', 1),
  count('owner_b', 'cannot read tenant A pipeline cards', `select count(*) from public.ks_pipeline_cards where tenant_id = '${A}'`, 0),
  count('owner_b', 'reads own document', 'select count(*) from public.ks_documents', 1),
  count('owner_b', 'cannot read tenant A documents', `select count(*) from public.ks_documents where tenant_id = '${A}'`, 0),
  denied('owner_b', 'cannot read schema_migrations', 'select count(*) from public.schema_migrations'),
]);

// ---------------------------------------------------------------------------
// Viewer A: reads the tenant, writes nothing.
// ---------------------------------------------------------------------------
const viewerA = block('viewer_a', [
  count('viewer_a', 'reads own tenant only', 'select count(*) from public.tenants', 1),
  rows('viewer_a', 'cannot update the tenant', `update public.tenants set name = name where id = '${A}'`, 0),
  count('viewer_a', 'reads own membership only', 'select count(*) from public.memberships', 1),
  rows('viewer_a', 'cannot update own membership', `update public.memberships set status = 'disabled' where user_id = '${profileViewerA}'`, 0),
  denied('viewer_a', 'cannot insert a membership', `insert into public.memberships (tenant_id, user_id, role, status) values ('${A}', '${profileViewerA}', 'viewer', 'active')`),
  count('viewer_a', 'reads own profile only', 'select count(*) from public.users', 1),
  rows('viewer_a', 'cannot update own profile', `update public.users set name = name where id = '${profileViewerA}'`, 0),
  count('viewer_a', 'reads the tenant A hub map', 'select count(*) from public.hub_districts', 3),
  denied('viewer_a', 'cannot insert hub reference data', `insert into public.hub_districts (tenant_id, hub, district) values ('${A}', 'CALLER_3', 'Khulna')`),
  count('viewer_a', 'reads seven tenant A centres', 'select count(*) from public.b2b_partners', 7),
  rows('viewer_a', 'cannot update a centre', `update public.b2b_partners set notes = '[]'::jsonb where id = '${partnerAssigned}'`, 0),
  denied('viewer_a', 'cannot insert a centre', `insert into public.b2b_partners (id, name, district, phone, tenant_id) values ('rls-a-viewer-new', 'X', 'Cumilla', '+8801700000095', '${A}')`),
  rows('viewer_a', 'cannot delete a centre', `delete from public.b2b_partners where id = '${partnerFree}'`, 0),
  count('viewer_a', 'reads six tenant A legacy centres', 'select count(*) from public.b2b_centers', 6),
  rows('viewer_a', 'cannot update a legacy centre', `update public.b2b_centers set employee = employee where id = '${partnerAssigned}'`, 0),
  count('viewer_a', 'reads two call logs', 'select count(*) from public.b2b_call_logs', 2),
  denied('viewer_a', 'cannot insert a call log', `insert into public.b2b_call_logs (partner_id, user_id, status, notes, tenant_id) values ('${partnerAssigned}', '${profileViewerA}', 'cold', 'x', '${A}')`),
  count('viewer_a', 'reads two review items', 'select count(*) from public.proposal_review_queue', 2),
  denied('viewer_a', 'cannot insert a review item', `insert into public.proposal_review_queue (partner_id, partner_name, district, phone, submitted_by_user_id, status, tenant_id) values ('${partnerAssigned}', 'A Assigned', 'Cumilla', '+8801700000001', '${profileViewerA}', 'pending', '${A}')`),
  count('viewer_a', 'reads the tenant A student', 'select count(*) from public.students', 1),
  rows('viewer_a', 'cannot update a student', `update public.students set name = name where id = '${studentA}'`, 0),
  count('viewer_a', 'reads the tenant A b2b student', 'select count(*) from public.b2b_students', 1),
  rows('viewer_a', 'cannot update a b2b student', `update public.b2b_students set name = name where id = 'rls-student-a'`, 0),
  count('viewer_a', 'reads the tenant A student call log', 'select count(*) from public.student_call_logs', 1),
  rows('viewer_a', 'cannot update a student call log', `update public.student_call_logs set notes = notes where id = '11111111-0000-0000-0000-0000000000f1'`, 0),
  count('viewer_a', 'reads the tenant A service', 'select count(*) from public.ks_services', 1),
  rows('viewer_a', 'cannot update a service', `update public.ks_services set stage1_fee = 0 where id = '${serviceA}'`, 0),
  count('viewer_a', 'reads the tenant A candidate file', 'select count(*) from public.ks_candidate_files', 1),
  rows('viewer_a', 'cannot update a candidate file', `update public.ks_candidate_files set stage1_fee = 0 where id = '${candidateA}'`, 0),
  count('viewer_a', 'reads the tenant A outreach message', 'select count(*) from public.ks_outreach_messages', 1),
  denied('viewer_a', 'cannot insert an outreach message', `insert into public.ks_outreach_messages (thread_key, center_name, body, tenant_id) values ('viewer-thread', 'A Assigned', 'x', '${A}')`),
  count('viewer_a', 'reads the tenant A pipeline', 'select count(*) from public.ks_pipelines', 1),
  rows('viewer_a', 'cannot update a pipeline', `update public.ks_pipelines set quota = 0 where id = '${pipelineA}'`, 0),
  count('viewer_a', 'reads the tenant A pipeline card', 'select count(*) from public.ks_pipeline_cards', 1),
  rows('viewer_a', 'cannot update a pipeline card', `update public.ks_pipeline_cards set position = 9 where id = '${cardA}'`, 0),
  count('viewer_a', 'reads the tenant A document', 'select count(*) from public.ks_documents', 1),
  rows('viewer_a', 'cannot update a document', `update public.ks_documents set name = name where id = '${docA}'`, 0),
  denied('viewer_a', 'cannot read schema_migrations', 'select count(*) from public.schema_migrations'),
]);

// ---------------------------------------------------------------------------
// Admin A: operations, but no owner grant.
// ---------------------------------------------------------------------------
const adminA = block('admin_a', [
  count('admin_a', 'reads the tenant directory', 'select count(*) from public.users', 6),
  count('admin_a', 'reads every membership', 'select count(*) from public.memberships', 5),
  rows('admin_a', 'updates own profile', `update public.users set name = name where id = '${profileAdminA}'`, 1),
  rows('admin_a', 'updates a non-owner profile', `update public.users set name = name where id = '${profileCallerA}'`, 1),
  denied('admin_a', 'cannot unlink own Auth account', `update public.users set auth_user_id = null where id = '${profileAdminA}'`),
  denied('admin_a', 'cannot change own PIN', `update public.users set pin = '9999' where id = '${profileAdminA}'`),
  denied('admin_a', 'cannot insert a profile with an Auth link', `insert into public.users (id, name, role, hub, tenant_id, auth_user_id) values ('11111111-0000-0000-0000-0000000000ab', 'Admin Made', 'counselor', 'ALL', '${A}', 'dddddddd-0000-0000-0000-000000000001')`),
  rows('admin_a', 'cannot rewrite the owner Auth account', `update public.users set auth_user_id = '${authAdminA}' where id = '${profileOwnerA}'`, 0),
  rows('admin_a', 'cannot change the owner PIN', `update public.users set pin = '9999' where id = '${profileOwnerA}'`, 0),
  rows('admin_a', 'cannot delete the owner profile', `delete from public.users where id = '${profileOwnerA}'`, 0),
  rows('admin_a', 'cannot update the tenant settings', `update public.tenants set name = name where id = '${A}'`, 0),
  rows('admin_a', 'updates a centre', `update public.b2b_partners set notes = '[]'::jsonb where id = '${partnerAssigned}'`, 1),
  rows('admin_a', 'updates a call log', `update public.b2b_call_logs set notes = notes where id = '${logA}'`, 1),
  rows('admin_a', 'updates a student', `update public.students set name = name where id = '${studentA}'`, 1),
  rows('admin_a', 'updates a service', `update public.ks_services set name = name where id = '${serviceA}'`, 1),
  rows('admin_a', 'updates a document', `update public.ks_documents set name = name where id = '${docA}'`, 1),
  count('admin_a', 'cannot read tenant B centres', `select count(*) from public.b2b_partners where tenant_id = '${B}'`, 0),
  rows('admin_a', 'cannot update a tenant B centre', `update public.b2b_partners set notes = '[]'::jsonb where id = '${partnerB}'`, 0),
  rows('admin_a', 'adds a viewer membership', `insert into public.memberships (tenant_id, user_id, role, status) values ('${A}', '${profileSpareA}', 'viewer', 'active')`, 1),
  rows('admin_a', 'promotes the spare to admin', `update public.memberships set role = 'admin' where tenant_id = '${A}' and user_id = '${profileSpareA}'`, 1),
  denied('admin_a', 'cannot grant the owner role', `update public.memberships set role = 'owner' where tenant_id = '${A}' and user_id = '${profileSpareA}'`),
  rows('admin_a', 'cannot touch the owner membership', `update public.memberships set status = 'disabled' where tenant_id = '${A}' and user_id = '${profileOwnerA}'`, 0),
  rows('admin_a', 'deletes the spare membership', `delete from public.memberships where tenant_id = '${A}' and user_id = '${profileSpareA}'`, 1),
  denied('admin_a', 'cannot read schema_migrations', 'select count(*) from public.schema_migrations'),
]);

// ---------------------------------------------------------------------------
// Caller A: hub reads, assigned writes, no fees or students.
// ---------------------------------------------------------------------------
const callerA = block('caller_a', [
  count('caller_a', 'reads own tenant only', 'select count(*) from public.tenants', 1),
  rows('caller_a', 'cannot update the tenant', `update public.tenants set name = name where id = '${A}'`, 0),
  count('caller_a', 'reads own membership only', 'select count(*) from public.memberships', 1),
  rows('caller_a', 'cannot update own membership', `update public.memberships set status = 'disabled' where user_id = '${profileCallerA}'`, 0),
  denied('caller_a', 'cannot insert a membership', `insert into public.memberships (tenant_id, user_id, role, status) values ('${A}', '${profileCallerA}', 'caller', 'active')`),
  count('caller_a', 'reads own profile only', 'select count(*) from public.users', 1),
  rows('caller_a', 'updates own profile', `update public.users set name = 'Caller A (checked)' where id = '${profileCallerA}'`, 1),
  denied('caller_a', 'cannot move own profile to another hub', `update public.users set hub = 'CALLER_2' where id = '${profileCallerA}'`),
  denied('caller_a', 'cannot change own transitional pin', `update public.users set pin = '9999' where id = '${profileCallerA}'`),
  rows('caller_a', 'cannot update another profile', `update public.users set name = name where id = '${profileCallerA2}'`, 0),
  count('caller_a', 'reads the tenant A hub map', 'select count(*) from public.hub_districts', 3),

  count('caller_a', 'reads six centres including assigned work', 'select count(*) from public.b2b_partners', 6),
  count('caller_a', 'cannot read the other hub centre', `select count(*) from public.b2b_partners where id = '${partnerFar}'`, 0),
  count('caller_a', 'cannot read the tenant B centre', `select count(*) from public.b2b_partners where tenant_id = '${B}'`, 0),
  count('caller_a', 'reads an assigned centre outside the hub', `select count(*) from public.b2b_partners where id = '${partnerAssignedFar}'`, 1),
  count('caller_a', 'reads a pin-assigned centre', `select count(*) from public.b2b_partners where id = '${partnerPinned}'`, 1),
  count('caller_a', 'reads the unclaimed pin-claim centre', `select count(*) from public.b2b_partners where id = '${partnerClaimPin}'`, 1),
  rows('caller_a', 'updates an assigned centre', `update public.b2b_partners set status = 'follow_up' where id = '${partnerAssigned}'`, 1),
  rows('caller_a', 'updates an assigned centre outside the hub', `update public.b2b_partners set status = 'follow_up' where id = '${partnerAssignedFar}'`, 1),
  rows('caller_a', 'updates a pin-assigned centre', `update public.b2b_partners set status = 'follow_up' where id = '${partnerPinned}'`, 1),
  denied('caller_a', 'cannot move an assigned centre to another tenant', `update public.b2b_partners set tenant_id = '${B}' where id = '${partnerAssigned}'`),
  denied('caller_a', 'cannot assign a centre to another caller', `update public.b2b_partners set assigned_to_user_id = '${profileCallerA2}' where id = '${partnerAssigned}'`),
  denied('caller_a', 'cannot write another caller pin on an assigned centre', `update public.b2b_partners set assigned_caller_pin = '9002' where id = '${partnerAssigned}'`),
  denied('caller_a', 'cannot move an assigned centre out of the hub', `update public.b2b_partners set district = 'Rajshahi' where id = '${partnerPinned}'`),
  rows('caller_a', 'can move an assigned centre within the hub', `update public.b2b_partners set district = 'Feni' where id = '${partnerPinned}'`, 1),
  rows('caller_a', 'cannot update another caller centre', `update public.b2b_partners set status = 'follow_up' where id = '${partnerOther}'`, 0),
  rows('caller_a', 'cannot update an unassigned centre outside the hub', `update public.b2b_partners set status = 'follow_up' where id = '${partnerFar}'`, 0),
  rows('caller_a', 'claims an unassigned centre in the hub', `update public.b2b_partners set assigned_to_user_id = '${profileCallerA}', assigned_caller_pin = '9001' where id = '${partnerFree}'`, 1),
  rows('caller_a', 'claims an unassigned centre by pin only', `update public.b2b_partners set assigned_caller_pin = '9001' where id = '${partnerClaimPin}'`, 1),
  denied('caller_a', 'cannot insert a centre', `insert into public.b2b_partners (id, name, district, phone, tenant_id) values ('rls-a-caller-new', 'X', 'Cumilla', '+8801700000094', '${A}')`),
  rows('caller_a', 'cannot delete a centre', `delete from public.b2b_partners where id = '${partnerFree}'`, 0),

  count('caller_a', 'reads five legacy centres including assigned work', 'select count(*) from public.b2b_centers', 5),
  rows('caller_a', 'updates own legacy centre', `update public.b2b_centers set status = 'FollowUp' where id = '${partnerAssigned}'`, 1),
  rows('caller_a', 'updates own legacy centre outside the hub', `update public.b2b_centers set status = 'FollowUp' where id = '${partnerAssignedFar}'`, 1),
  rows('caller_a', 'updates a pin-assigned legacy centre', `update public.b2b_centers set status = 'FollowUp' where id = '${partnerPinned}'`, 1),
  rows('caller_a', 'cannot update another caller legacy centre', `update public.b2b_centers set status = 'FollowUp' where id = '${partnerOther}'`, 0),
  denied('caller_a', 'cannot write another caller pin on a legacy centre', `update public.b2b_centers set employee = '9002' where id = '${partnerAssigned}'`),
  denied('caller_a', 'cannot move a legacy centre out of the hub', `update public.b2b_centers set district = 'Rajshahi' where id = '${partnerPinned}'`),

  count('caller_a', 'reads own call log only', 'select count(*) from public.b2b_call_logs', 1),
  rows('caller_a', 'writes an own call log', `insert into public.b2b_call_logs (id, partner_id, user_id, status, notes, tenant_id) values ('11111111-0000-0000-0000-0000000000a7', '${partnerAssigned}', '${profileCallerA}', 'cold', 'caller log', '${A}')`, 1),
  count('caller_a', 'reads the new own call log', 'select count(*) from public.b2b_call_logs', 2),
  denied('caller_a', 'cannot forge another caller log', `insert into public.b2b_call_logs (partner_id, user_id, status, notes, tenant_id) values ('${partnerAssigned}', '${profileCallerA2}', 'cold', 'x', '${A}')`),
  denied('caller_a', 'cannot log against tenant B', `insert into public.b2b_call_logs (partner_id, user_id, status, notes, tenant_id) values ('${partnerB}', '${profileCallerA}', 'cold', 'x', '${B}')`),
  rows('caller_a', 'cannot update a call log', `update public.b2b_call_logs set notes = 'x' where id = '11111111-0000-0000-0000-0000000000a7'`, 0),
  rows('caller_a', 'cannot delete a call log', `delete from public.b2b_call_logs where id = '11111111-0000-0000-0000-0000000000a7'`, 0),

  count('caller_a', 'reads own review item only', 'select count(*) from public.proposal_review_queue', 1),
  rows('caller_a', 'submits an own review item', `insert into public.proposal_review_queue (id, partner_id, partner_name, district, phone, submitted_by_user_id, status, tenant_id) values ('11111111-0000-0000-0000-0000000000c7', '${partnerAssigned}', 'A Assigned', 'Cumilla', '+8801700000001', '${profileCallerA}', 'pending', '${A}')`, 1),
  count('caller_a', 'reads the new own review item', 'select count(*) from public.proposal_review_queue', 2),
  denied('caller_a', 'cannot submit for another caller', `insert into public.proposal_review_queue (partner_id, partner_name, district, phone, submitted_by_user_id, status, tenant_id) values ('${partnerAssigned}', 'A Assigned', 'Cumilla', '+8801700000001', '${profileCallerA2}', 'pending', '${A}')`),
  denied('caller_a', 'cannot pre-approve a review item', `insert into public.proposal_review_queue (partner_id, partner_name, district, phone, submitted_by_user_id, status, tenant_id) values ('${partnerAssigned}', 'A Assigned', 'Cumilla', '+8801700000001', '${profileCallerA}', 'approved', '${A}')`),
  rows('caller_a', 'cannot update a review item', `update public.proposal_review_queue set status = 'approved' where id = '11111111-0000-0000-0000-0000000000c7'`, 0),

  count('caller_a', 'cannot read student records', 'select count(*) from public.students', 0),
  rows('caller_a', 'cannot update a student', `update public.students set name = name where id = '${studentA}'`, 0),
  count('caller_a', 'cannot read b2b student records', 'select count(*) from public.b2b_students', 0),
  rows('caller_a', 'cannot update a b2b student', `update public.b2b_students set name = name where id = 'rls-student-a'`, 0),
  count('caller_a', 'cannot read student call logs', 'select count(*) from public.student_call_logs', 0),
  rows('caller_a', 'cannot update a student call log', `update public.student_call_logs set notes = notes where id = '11111111-0000-0000-0000-0000000000f1'`, 0),

  count('caller_a', 'reads services and fees', 'select count(*) from public.ks_services', 1),
  rows('caller_a', 'cannot update a service fee', `update public.ks_services set stage1_fee = 0 where id = '${serviceA}'`, 0),
  denied('caller_a', 'cannot insert a service', `insert into public.ks_services (id, name, tenant_id) values ('11111111-0000-0000-0000-000000000118', 'X', '${A}')`),
  count('caller_a', 'reads candidate files', 'select count(*) from public.ks_candidate_files', 1),
  rows('caller_a', 'cannot update a candidate file fee', `update public.ks_candidate_files set stage1_fee = 0 where id = '${candidateA}'`, 0),
  count('caller_a', 'reads outreach messages', 'select count(*) from public.ks_outreach_messages', 1),
  rows('caller_a', 'writes an outreach message', `insert into public.ks_outreach_messages (id, thread_key, center_name, body, tenant_id) values ('11111111-0000-0000-0000-000000000117', 'rls-caller-thread-a', 'A Assigned', 'caller hello', '${A}')`, 1),
  count('caller_a', 'reads the new outreach message', 'select count(*) from public.ks_outreach_messages', 2),
  rows('caller_a', 'cannot update an outreach message', `update public.ks_outreach_messages set status = 'sent' where id = '11111111-0000-0000-0000-000000000117'`, 0),
  count('caller_a', 'reads pipelines', 'select count(*) from public.ks_pipelines', 1),
  rows('caller_a', 'cannot update a pipeline', `update public.ks_pipelines set quota = 9 where id = '${pipelineA}'`, 0),
  count('caller_a', 'reads pipeline cards', 'select count(*) from public.ks_pipeline_cards', 1),
  count('caller_a', 'reads documents', 'select count(*) from public.ks_documents', 1),
  rows('caller_a', 'cannot update a document', `update public.ks_documents set name = name where id = '${docA}'`, 0),
  denied('caller_a', 'cannot read schema_migrations', 'select count(*) from public.schema_migrations'),
]);

// ---------------------------------------------------------------------------
// Caller A2: same hub, but caller A's work is untouchable.
// ---------------------------------------------------------------------------
const callerA2 = block('caller_a2', [
  count('caller_a2', 'reads own membership only', 'select count(*) from public.memberships', 1),
  count('caller_a2', 'reads own profile only', 'select count(*) from public.users', 1),
  count('caller_a2', 'reads five centres in the hub', 'select count(*) from public.b2b_partners', 5),
  count('caller_a2', 'cannot read the tenant B centre', `select count(*) from public.b2b_partners where tenant_id = '${B}'`, 0),
  rows('caller_a2', 'updates own assigned centre', `update public.b2b_partners set status = 'follow_up' where id = '${partnerOther}'`, 1),
  rows('caller_a2', 'cannot update the centre caller A claimed by profile', `update public.b2b_partners set status = 'follow_up' where id = '${partnerFree}'`, 0),
  rows('caller_a2', 'cannot update the centre caller A claimed by pin', `update public.b2b_partners set status = 'follow_up' where id = '${partnerClaimPin}'`, 0),
  rows('caller_a2', 'cannot steal the pin-claimed centre', `update public.b2b_partners set assigned_caller_pin = '9002' where id = '${partnerClaimPin}'`, 0),
  rows('caller_a2', 'cannot take the pin-claimed centre by user id', `update public.b2b_partners set assigned_to_user_id = '${profileCallerA2}', assigned_caller_pin = '9002' where id = '${partnerClaimPin}'`, 0),
  rows('caller_a2', 'cannot write another caller pin on a hub centre', `update public.b2b_partners set assigned_caller_pin = '9002' where id = '${partnerPinned}'`, 0),
  denied('caller_a2', 'cannot hand own centre to another caller', `update public.b2b_partners set assigned_to_user_id = '${profileCallerA}' where id = '${partnerOther}'`),
  denied('caller_a2', 'cannot move own centre out of the hub', `update public.b2b_partners set district = 'Rajshahi' where id = '${partnerOther}'`),
  denied('caller_a2', 'cannot read schema_migrations', 'select count(*) from public.schema_migrations'),
]);

// ---------------------------------------------------------------------------
// Assemble and run the transaction.
// ---------------------------------------------------------------------------
const migration = readFileSync(migrationPath, 'utf8');
const sql = [
  'begin;',
  "set local lock_timeout = '5s';",
  migration,
  fixtures,
  scaffolding,
  structural,
  asIdentity(JSON.stringify({ role: 'anon' })) + 'set local role anon;',
  anonymous,
  asIdentity(claimsFor(authOwnerA, A, 'owner', 'ALL')) + 'set local role authenticated;',
  ownerA,
  asIdentity(claimsFor(authOwnerB, B, 'owner', 'ALL')) + 'set local role authenticated;',
  ownerB,
  asIdentity(claimsFor(authViewerA, A, 'viewer', 'ALL')) + 'set local role authenticated;',
  viewerA,
  asIdentity(claimsFor(authAdminA, A, 'admin', 'ALL')) + 'set local role authenticated;',
  adminA,
  asIdentity(claimsFor(authCallerA, A, 'caller', 'CALLER_1')) + 'set local role authenticated;',
  callerA,
  asIdentity(claimsFor(authCallerA2, A, 'caller', 'CALLER_1')) + 'set local role authenticated;',
  callerA2,
  'reset role;',
  'select seq, identity, assertion, ok, detail from pg_temp.rls_results order by seq;',
  'rollback;',
].join('\n\n');

console.log(`RLS harness: ${path.relative(root, migrationPath)}`);
console.log(`Project:    ${ref}${ref === PRODUCTION_REF ? ' (production, --allow-production)' : ''}`);
console.log('Lock window: ACCESS EXCLUSIVE on every public table until rollback (lock_timeout 5s).');
console.log('Applying inside begin … rollback; nothing is persisted.\n');

let response;
try {
  response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
    signal: AbortSignal.timeout(180_000),
  });
} catch (error) {
  console.error(`Could not reach the Supabase Management API: ${error.message}`);
  console.error('Nothing was committed; the harness never sends a commit.');
  process.exit(1);
}

const body = await response.text();
if (!response.ok) {
  console.error(`Management API rejected the transaction (HTTP ${response.status}).`);
  console.error('Nothing was committed; the transcript rolls back on error.');
  console.error(body.slice(0, 6000));
  process.exit(1);
}

let results;
try {
  results = JSON.parse(body);
} catch {
  console.error('Management API returned a non-JSON response.');
  console.error(body.slice(0, 4000));
  process.exit(1);
}
if (!Array.isArray(results)) {
  console.error('Management API returned no assertion rows.');
  console.error(body.slice(0, 4000));
  process.exit(1);
}

const identities = [...new Set(results.map((r) => r.identity))];
for (const identity of identities) {
  const group = results.filter((r) => r.identity === identity);
  console.log(`${identity} (${group.length})`);
  for (const row of group) {
    if (row.ok) {
      console.log(`  ok    ${row.assertion}`);
    } else {
      console.log(`  FAIL  ${row.assertion} — ${row.detail ?? 'no detail'}`);
    }
  }
  console.log('');
}

const failed = results.filter((r) => !r.ok);
console.log(`${results.length} assertions, ${failed.length} failed.`);
if (failed.length > 0) {
  console.error('RLS matrix failed.');
  process.exit(1);
}
console.log('RLS matrix passed; the transaction was rolled back and nothing was persisted.');
