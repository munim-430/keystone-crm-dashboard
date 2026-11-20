// Proves the ticket 14 append-only audit log without applying it.
//
// The script loads the ticket 05 policy migration and the ticket 14 audit
// migration, applies both (the audit file twice, to prove it is idempotent)
// inside a single begin … rollback through the Supabase Management API, creates
// two disposable tenants and their identities, and asserts:
//
//   - an owner's candidate-file update writes one event with the actor, tenant,
//     before/after and the stable action name;
//   - a membership role change writes membership.role_changed once, and a no-op
//     role update writes nothing;
//   - deleting a candidate file writes candidate_file.deleted with the old row;
//   - uploading and deleting a document writes document.uploaded and
//     document.deleted;
//   - service, pipeline and centre triggers write their action names, and the
//     centre assignment event never contains the transitional caller PIN;
//   - no event contains pin, auth_user_id or assigned_caller_pin;
//   - a client UPDATE/DELETE on audit_events changes zero rows when the
//     privilege is temporarily present, and is refused (42501) in the shipped
//     state where the privilege is revoked;
//   - a privileged postgres/service-role UPDATE/DELETE raises 42501 from the
//     append-only trigger, and TRUNCATE is refused;
//   - owner B reads zero of tenant A's events, caller A and viewer A read zero,
//     anonymous reads zero;
//   - an owner can delete a profile that appears in an event; the event survives
//     with the same historical actor id and the name captured at write time,
//     and the actor filter still finds it by either the id or the name;
//   - a business change rolled back inside the transaction leaves no event.
//
// Finally it queries the project again and proves the fixture rows are gone and
// the audit table/policies/triggers/functions are back to their pre-run state.
//
// Required environment:
//   SUPABASE_ACCESS_TOKEN   personal access token (environment or .env.local)
//   SUPABASE_PROJECT_REF    explicit project ref; there is no default
//
// The policy migration takes ACCESS EXCLUSIVE locks on every public table until
// the rollback, so the harness refuses the known production project unless
// --allow-production is passed.
//
// Usage:
//   SUPABASE_PROJECT_REF=<staging-ref> npm run test:audit
//   SUPABASE_PROJECT_REF=myuvhvmdftaxvdhrwwmu npm run test:audit -- --allow-production
import {
  asIdentity,
  block,
  claimsFor,
  count,
  denied,
  errorLike,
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
const auditPath = 'supabase/migrations/20261120_06_audit_log.sql';
const policySql = readSql(policyPath);
const auditSql = readSql(auditPath);

// ---------------------------------------------------------------------------
// Disposable fixtures. Every row is created inside the transaction.
// ---------------------------------------------------------------------------
const A = '14141414-1414-4141-8141-141414141414';
const B = '15151515-1515-4151-8151-151515151515';

const authOwnerA = 'eeeeeeee-0000-0000-0000-0000000000c1';
const authAdminA = 'eeeeeeee-0000-0000-0000-0000000000c2';
const authCallerA = 'eeeeeeee-0000-0000-0000-0000000000c3';
const authViewerA = 'eeeeeeee-0000-0000-0000-0000000000c4';
const authOwnerB = 'eeeeeeee-0000-0000-0000-0000000000c5';
const authCallerDelete = 'eeeeeeee-0000-0000-0000-0000000000c6';

const profileOwnerA = '14141414-0000-0000-0000-000000000001';
const profileAdminA = '14141414-0000-0000-0000-000000000002';
const profileCallerA = '14141414-0000-0000-0000-000000000003';
const profileViewerA = '14141414-0000-0000-0000-000000000004';
const profileCallerDelete = '14141414-0000-0000-0000-000000000005';
const profileOwnerB = '15151515-0000-0000-0000-000000000001';

const membershipOwnerA = '14141414-0000-0000-0000-0000000000b1';
const membershipAdminA = '14141414-0000-0000-0000-0000000000b2';
const membershipCallerA = '14141414-0000-0000-0000-0000000000b3';
const membershipViewerA = '14141414-0000-0000-0000-0000000000b4';
const membershipCallerDelete = '14141414-0000-0000-0000-0000000000b5';
const membershipOwnerB = '15151515-0000-0000-0000-0000000000b1';

const serviceA = '14141414-0000-0000-0000-0000000000d1';
const serviceNew = '14141414-0000-0000-0000-0000000000d2';
const candidateA = '14141414-0000-0000-0000-0000000000e1';
const candidateDelete = '14141414-0000-0000-0000-0000000000e2';
const candidateB = '15151515-0000-0000-0000-0000000000e1';
const pipelineA = '14141414-0000-0000-0000-0000000000f1';
const docLegacy = '14141414-0000-0000-0000-0000000000a1';
const docNew = '14141414-0000-0000-0000-0000000000a2';
const centreA = 'audit-centre-a';
const pinSecret = 'P1N-9999';

const fixtures = `
insert into public.tenants (id, slug, name, settings) values
  (${lit(A)}, 'audit-probe-a', 'Audit Probe A', '{}'::jsonb),
  (${lit(B)}, 'audit-probe-b', 'Audit Probe B', '{}'::jsonb);

insert into public.users (id, name, role, hub, is_active, tenant_id, auth_user_id, email) values
  (${lit(profileOwnerA)}, 'Owner Audit', 'admin', 'ALL', true, ${lit(A)}, ${lit(authOwnerA)}, 'owner-a@audit.test'),
  (${lit(profileAdminA)}, 'Admin Audit', 'admin', 'ALL', true, ${lit(A)}, ${lit(authAdminA)}, 'admin-a@audit.test'),
  (${lit(profileCallerA)}, 'Caller Audit', 'telecaller', 'CALLER_1', true, ${lit(A)}, ${lit(authCallerA)}, 'caller-a@audit.test'),
  (${lit(profileViewerA)}, 'Viewer Audit', 'counselor', 'ALL', true, ${lit(A)}, ${lit(authViewerA)}, 'viewer-a@audit.test'),
  (${lit(profileCallerDelete)}, 'Caller Delete', 'telecaller', 'CALLER_1', true, ${lit(A)}, ${lit(authCallerDelete)}, 'caller-delete@audit.test'),
  (${lit(profileOwnerB)}, 'Owner Audit B', 'admin', 'ALL', true, ${lit(B)}, ${lit(authOwnerB)}, 'owner-b@audit.test');

insert into public.memberships (id, tenant_id, user_id, role, status) values
  (${lit(membershipOwnerA)}, ${lit(A)}, ${lit(profileOwnerA)}, 'owner', 'active'),
  (${lit(membershipAdminA)}, ${lit(A)}, ${lit(profileAdminA)}, 'admin', 'active'),
  (${lit(membershipCallerA)}, ${lit(A)}, ${lit(profileCallerA)}, 'caller', 'active'),
  (${lit(membershipViewerA)}, ${lit(A)}, ${lit(profileViewerA)}, 'viewer', 'active'),
  (${lit(membershipCallerDelete)}, ${lit(A)}, ${lit(profileCallerDelete)}, 'caller', 'active'),
  (${lit(membershipOwnerB)}, ${lit(B)}, ${lit(profileOwnerB)}, 'owner', 'active');

insert into public.ks_services (id, name, corridor, description, stage1_fee, stage2_fee, tenant_id)
values (${lit(serviceA)}, 'Audit Service A', 'Croatia', 'Seeded before the audit triggers.', 20000, 200000, ${lit(A)});

insert into public.ks_candidate_files
  (id, file_no, candidate_name, service_id, corridor, stage, stage1_fee, stage2_fee, payment_status, owner, notes, tenant_id)
values
  (${lit(candidateA)}, 'AUD-0001', 'Audit Candidate One', ${lit(serviceA)}, 'Croatia', 'lead', 20000, 200000, 'unpaid', 'Owner Audit', 'Seeded before the audit triggers.', ${lit(A)}),
  (${lit(candidateDelete)}, 'AUD-0002', 'Audit Candidate Two', null, 'Croatia', 'lead', 0, 0, 'unpaid', 'Owner Audit', '', ${lit(A)}),
  (${lit(candidateB)}, 'AUD-B001', 'Audit Candidate B', null, 'Croatia', 'lead', 0, 0, 'unpaid', 'Owner Audit B', '', ${lit(B)});

insert into public.ks_pipelines (id, name, employer, country, quota, status, tenant_id)
values (${lit(pipelineA)}, 'Audit Pipeline A', 'Audit Employer', 'Croatia', 5, 'open', ${lit(A)});

insert into public.ks_documents (id, name, folder, kind, size_bytes, url, tenant_id)
values (${lit(docLegacy)}, 'Legacy audit document.pdf', 'General', 'pdf', 1000, '', ${lit(A)});

insert into public.b2b_partners (id, name, district, phone, status, tenant_id, assigned_to_user_id)
values (${lit(centreA)}, 'Audit Centre A', 'Dhaka', '+8801700000001', 'cold', ${lit(A)}, ${lit(profileCallerA)});
`;

// ---------------------------------------------------------------------------
// Structural assertions: table shape, one read policy, no write policy,
// privileges, append-only trigger and the six writer triggers.
// ---------------------------------------------------------------------------
const structural = block('structure', [
  count(
    'structure',
    'audit_events has the eleven contract columns',
    `select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'audit_events'`,
    11,
  ),
  count(
    'structure',
    'id is a uuid with a generated default',
    `select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'audit_events'
       and column_name = 'id' and udt_name = 'uuid' and is_nullable = 'NO'
       and column_default like 'gen_random_uuid()%'`,
    1,
  ),
  count(
    'structure',
    'tenant_id, action, target_type, target_id and created_at are not null',
    `select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'audit_events'
       and column_name in ('tenant_id', 'action', 'target_type', 'target_id', 'created_at')
       and is_nullable = 'NO'`,
    5,
  ),
  count(
    'structure',
    'before and after are nullable jsonb',
    `select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'audit_events'
       and column_name in ('before', 'after') and udt_name = 'jsonb' and is_nullable = 'YES'`,
    2,
  ),
  count(
    'structure',
    'actor_user_id is a nullable uuid',
    `select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'audit_events'
       and column_name = 'actor_user_id' and udt_name = 'uuid' and is_nullable = 'YES'`,
    1,
  ),
  count(
    'structure',
    'actor_name is a nullable text snapshot',
    `select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'audit_events'
       and column_name = 'actor_name' and udt_name = 'text' and is_nullable = 'YES'`,
    1,
  ),
  count(
    'structure',
    'the primary key is the event id',
    `select count(*) from pg_constraint
     where conrelid = 'public.audit_events'::regclass and contype = 'p'`,
    1,
  ),
  count(
    'structure',
    'actor_user_id has no foreign key, so a profile deletion cannot rewrite the log',
    `select count(*) from pg_constraint c
     join pg_class t on t.oid = c.conrelid
     where c.contype = 'f' and t.relnamespace = 'public'::regnamespace and t.relname = 'audit_events'
       and c.conkey = array[(select attnum from pg_attribute
                             where attrelid = t.oid and attname = 'actor_user_id')]`,
    0,
  ),
  count(
    'structure',
    'tenant_id references the tenant table and restricts a tenant delete',
    `select count(*) from pg_constraint c
     join pg_class t on t.oid = c.conrelid
     where c.contype = 'f' and t.relnamespace = 'public'::regnamespace and t.relname = 'audit_events'
       and c.confrelid = 'public.tenants'::regclass and c.confdeltype = 'r'
       and c.conkey = array[(select attnum from pg_attribute
                             where attrelid = t.oid and attname = 'tenant_id')]`,
    1,
  ),
  count(
    'structure',
    'the tenant timeline index is (tenant_id, created_at desc)',
    `select count(*) from pg_indexes
     where schemaname = 'public' and tablename = 'audit_events'
       and indexname = 'audit_events_tenant_created_idx'
       and indexdef like '%(tenant_id, created_at DESC)%'`,
    1,
  ),
  count(
    'structure',
    'the actor timeline index is (tenant_id, actor_user_id, created_at desc)',
    `select count(*) from pg_indexes
     where schemaname = 'public' and tablename = 'audit_events'
       and indexname = 'audit_events_tenant_actor_created_idx'
       and indexdef like '%(tenant_id, actor_user_id, created_at DESC)%'`,
    1,
  ),
  count(
    'structure',
    'the historical actor name filter index is (tenant_id, actor_name, created_at desc)',
    `select count(*) from pg_indexes
     where schemaname = 'public' and tablename = 'audit_events'
       and indexname = 'audit_events_tenant_actor_name_created_idx'
       and indexdef like '%(tenant_id, actor_name, created_at DESC)%'`,
    1,
  ),
  count(
    'structure',
    'the record filter index is (tenant_id, target_type, target_id, created_at desc)',
    `select count(*) from pg_indexes
     where schemaname = 'public' and tablename = 'audit_events'
       and indexname = 'audit_events_tenant_target_created_idx'
       and indexdef like '%(tenant_id, target_type, target_id, created_at DESC)%'`,
    1,
  ),
  count(
    'structure',
    'row level security is enabled',
    `select count(*) from pg_class
     where oid = 'public.audit_events'::regclass and relrowsecurity`,
    1,
  ),
  count(
    'structure',
    'the only policy is owner/admin select for authenticated',
    `select count(*) from pg_policies
     where schemaname = 'public' and tablename = 'audit_events'
       and policyname = 'rls_audit_events_select_staff' and cmd = 'SELECT'
       and roles = array['authenticated']::name[]
       and qual like '%current_tenant_id%' and qual like '%current_member_role%'
       and qual like '%owner%' and qual like '%admin%'`,
    1,
  ),
  count(
    'structure',
    'there is no insert, update, delete or all policy',
    `select count(*) from pg_policies
     where schemaname = 'public' and tablename = 'audit_events'
       and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')`,
    0,
  ),
  count(
    'structure',
    'authenticated may select the audit table',
    `select count(*) from (select 1) s
     where has_table_privilege('authenticated', 'public.audit_events', 'SELECT')`,
    1,
  ),
  count(
    'structure',
    'authenticated has no insert, update, delete or truncate privilege',
    `select count(*) from (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) as p(priv)
     where not has_table_privilege('authenticated', 'public.audit_events', p.priv)`,
    4,
  ),
  count(
    'structure',
    'anonymous has no privilege at all',
    `select count(*) from (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) as p(priv)
     where not has_table_privilege('anon', 'public.audit_events', p.priv)`,
    5,
  ),
  count(
    'structure',
    'service_role keeps update but not truncate',
    `select count(*) from (select 1) s
     where has_table_privilege('service_role', 'public.audit_events', 'UPDATE')
       and not has_table_privilege('service_role', 'public.audit_events', 'TRUNCATE')`,
    1,
  ),
  count(
    'structure',
    'the append-only trigger runs before delete or update',
    `select count(*) from pg_trigger
     where tgrelid = 'public.audit_events'::regclass
       and tgname = 'audit_events_append_only' and not tgisinternal
       and tgtype = 27`,
    1,
  ),
  count(
    'structure',
    'the append-only function is definer, pathless and raises 42501',
    `select count(*) from pg_proc
     where oid = 'public.audit_events_append_only()'::regprocedure
       and prosecdef and proconfig = array['search_path=""']::text[]
       and prosrc like '%42501%'`,
    1,
  ),
  count(
    'structure',
    'the writer function is definer, pathless and reads the claim helpers and the actor name',
    `select count(*) from pg_proc
     where oid = 'public.record_audit_event()'::regprocedure
       and prosecdef and proconfig = array['search_path=""']::text[]
       and prosrc like '%current_tenant_id%'
       and prosrc like '%current_profile_id%'
       and prosrc like '%current_member_role%'
       and prosrc like '%actor_name%'
       and prosrc like '%public.users%'
       and prosrc like '%audit_redact%'`,
    1,
  ),
  count(
    'structure',
    'the redaction helper is pathless and drops the three secret fields',
    `select count(*) from pg_proc
     where oid = 'public.audit_redact(jsonb)'::regprocedure
       and proconfig = array['search_path=""']::text[]
       and prosrc like '%pin%' and prosrc like '%auth_user_id%' and prosrc like '%assigned_caller_pin%'`,
    1,
  ),
  count(
    'structure',
    'redaction keeps a business field and removes the credentials',
    `select count(*) from (
       select public.audit_redact(
         '{"pin":"1001","auth_user_id":"aaaaaaaa-0000-0000-0000-000000000001","assigned_caller_pin":"9999","stage":"lead"}'::jsonb
       ) as cleaned
     ) s
     where cleaned = '{"stage":"lead"}'::jsonb`,
    1,
  ),
  count(
    'structure',
    'six writer triggers exist, one per audited table',
    `select count(*) from pg_trigger
     where not tgisinternal and tgname in (
       'ks_candidate_files_audit', 'ks_services_audit', 'memberships_audit',
       'ks_documents_audit', 'b2b_partners_audit', 'ks_pipelines_audit'
     )`,
    6,
  ),
  count(
    'structure',
    'the candidate-file trigger runs after insert, delete or update',
    `select count(*) from pg_trigger
     where tgrelid = 'public.ks_candidate_files'::regclass and tgname = 'ks_candidate_files_audit'
       and not tgisinternal and tgtype = 29`,
    1,
  ),
  count(
    'structure',
    'the service trigger runs after insert, delete or update',
    `select count(*) from pg_trigger
     where tgrelid = 'public.ks_services'::regclass and tgname = 'ks_services_audit'
       and not tgisinternal and tgtype = 29`,
    1,
  ),
  count(
    'structure',
    'the membership trigger runs after update of role',
    `select count(*) from pg_trigger
     where tgrelid = 'public.memberships'::regclass and tgname = 'memberships_audit'
       and not tgisinternal and position('AFTER UPDATE OF role' in pg_get_triggerdef(oid)) > 0`,
    1,
  ),
  count(
    'structure',
    'the document trigger runs after insert or delete',
    `select count(*) from pg_trigger
     where tgrelid = 'public.ks_documents'::regclass and tgname = 'ks_documents_audit'
       and not tgisinternal and position('AFTER INSERT OR DELETE' in pg_get_triggerdef(oid)) > 0`,
    1,
  ),
  count(
    'structure',
    'the centre trigger watches status, assignment, pin and lease',
    `select count(*) from pg_trigger
     where tgrelid = 'public.b2b_partners'::regclass and tgname = 'b2b_partners_audit'
       and not tgisinternal
       and position('AFTER UPDATE OF' in pg_get_triggerdef(oid)) > 0
       and pg_get_triggerdef(oid) like '%status%'
       and pg_get_triggerdef(oid) like '%assigned_to_user_id%'
       and pg_get_triggerdef(oid) like '%assigned_caller_pin%'
       and pg_get_triggerdef(oid) like '%lease_expires_at%'`,
    1,
  ),
  count(
    'structure',
    'the pipeline trigger runs after update of status',
    `select count(*) from pg_trigger
     where tgrelid = 'public.ks_pipelines'::regclass and tgname = 'ks_pipelines_audit'
       and not tgisinternal and position('AFTER UPDATE OF status' in pg_get_triggerdef(oid)) > 0`,
    1,
  ),
  count(
    'structure',
    'the fixture inserts, made before the migration, wrote no event',
    `select count(*) from public.audit_events`,
    0,
  ),
]);

// ---------------------------------------------------------------------------
// Owner A: every business trigger writes one event with the claim attribution.
// ---------------------------------------------------------------------------
const ownerWrites = block('owner_a', [
  rows(
    'owner_a',
    'updates a candidate file stage and fee',
    `update public.ks_candidate_files
     set stage = 'visa', stage1_fee = 25000
     where id = ${lit(candidateA)}`,
    1,
  ),
  count(
    'owner_a',
    'the update writes one candidate_file.updated event with actor, tenant and diff',
    `select count(*) from public.audit_events
     where tenant_id = ${lit(A)} and action = 'candidate_file.updated'
       and target_type = 'candidate_file' and target_id = ${lit(candidateA)}
       and actor_user_id = ${lit(profileOwnerA)} and actor_name = 'Owner Audit' and actor_role = 'owner'
       and before->>'stage' = 'lead' and after->>'stage' = 'visa'
       and (before->>'stage1_fee')::numeric = 20000
       and (after->>'stage1_fee')::numeric = 25000`,
    1,
  ),
  rows(
    'owner_a',
    'changes a membership role',
    `update public.memberships set role = 'viewer' where id = ${lit(membershipCallerA)}`,
    1,
  ),
  count(
    'owner_a',
    'the role change writes one membership.role_changed event',
    `select count(*) from public.audit_events
     where tenant_id = ${lit(A)} and action = 'membership.role_changed'
       and target_type = 'membership' and target_id = ${lit(membershipCallerA)}
       and actor_user_id = ${lit(profileOwnerA)}
       and before->>'role' = 'caller' and after->>'role' = 'viewer'`,
    1,
  ),
  rows(
    'owner_a',
    'sets the same role again',
    `update public.memberships set role = 'viewer' where id = ${lit(membershipCallerA)}`,
    1,
  ),
  count(
    'owner_a',
    'a no-op role update writes no second event',
    `select count(*) from public.audit_events
     where action = 'membership.role_changed' and target_id = ${lit(membershipCallerA)}`,
    1,
  ),
  rows(
    'owner_a',
    'deletes a candidate file',
    `delete from public.ks_candidate_files where id = ${lit(candidateDelete)}`,
    1,
  ),
  count(
    'owner_a',
    'the delete writes candidate_file.deleted with the old row and no after',
    `select count(*) from public.audit_events
     where tenant_id = ${lit(A)} and action = 'candidate_file.deleted'
       and target_type = 'candidate_file' and target_id = ${lit(candidateDelete)}
       and actor_user_id = ${lit(profileOwnerA)}
       and before->>'file_no' = 'AUD-0002' and after is null`,
    1,
  ),
  rows(
    'owner_a',
    'uploads a document row',
    `insert into public.ks_documents (id, name, folder, kind, size_bytes, url, tenant_id)
     values (${lit(docNew)}, 'Audit upload.pdf', 'Candidates', 'pdf', 2000, '', ${lit(A)})`,
    1,
  ),
  count(
    'owner_a',
    'the upload writes document.uploaded with no before',
    `select count(*) from public.audit_events
     where tenant_id = ${lit(A)} and action = 'document.uploaded'
       and target_type = 'document' and target_id = ${lit(docNew)}
       and actor_user_id = ${lit(profileOwnerA)}
       and before is null and after->>'name' = 'Audit upload.pdf'`,
    1,
  ),
  rows(
    'owner_a',
    'deletes the document row',
    `delete from public.ks_documents where id = ${lit(docNew)}`,
    1,
  ),
  count(
    'owner_a',
    'the delete writes document.deleted with the old row',
    `select count(*) from public.audit_events
     where action = 'document.deleted' and target_id = ${lit(docNew)}
       and before->>'name' = 'Audit upload.pdf' and after is null`,
    1,
  ),
  rows(
    'owner_a',
    'creates a service',
    `insert into public.ks_services (id, name, corridor, description, stage1_fee, stage2_fee, tenant_id)
     values (${lit(serviceNew)}, 'Audit Service New', 'Hungary', 'Created for the audit probe.', 15000, 150000, ${lit(A)})`,
    1,
  ),
  count(
    'owner_a',
    'the create writes service.created',
    `select count(*) from public.audit_events
     where action = 'service.created' and target_type = 'service' and target_id = ${lit(serviceNew)}
       and before is null and after->>'name' = 'Audit Service New'`,
    1,
  ),
  rows(
    'owner_a',
    'edits the service fee',
    `update public.ks_services set stage1_fee = 18000 where id = ${lit(serviceNew)}`,
    1,
  ),
  count(
    'owner_a',
    'the fee edit writes service.updated with the old and new fee',
    `select count(*) from public.audit_events
     where action = 'service.updated' and target_id = ${lit(serviceNew)}
       and (before->>'stage1_fee')::numeric = 15000
       and (after->>'stage1_fee')::numeric = 18000`,
    1,
  ),
  rows(
    'owner_a',
    'deletes the service',
    `delete from public.ks_services where id = ${lit(serviceNew)}`,
    1,
  ),
  count(
    'owner_a',
    'the delete writes service.deleted with the old row',
    `select count(*) from public.audit_events
     where action = 'service.deleted' and target_id = ${lit(serviceNew)}
       and before->>'name' = 'Audit Service New' and after is null`,
    1,
  ),
  rows(
    'owner_a',
    'pauses a pipeline',
    `update public.ks_pipelines set status = 'paused' where id = ${lit(pipelineA)}`,
    1,
  ),
  count(
    'owner_a',
    'the status move writes pipeline.status_changed',
    `select count(*) from public.audit_events
     where action = 'pipeline.status_changed' and target_type = 'pipeline'
       and target_id = ${lit(pipelineA)}
       and before->>'status' = 'open' and after->>'status' = 'paused'`,
    1,
  ),
  rows(
    'owner_a',
    'moves a centre status',
    `update public.b2b_partners set status = 'eager' where id = ${lit(centreA)}`,
    1,
  ),
  count(
    'owner_a',
    'the centre move writes centre.status_changed',
    `select count(*) from public.audit_events
     where action = 'centre.status_changed' and target_type = 'centre'
       and target_id = ${lit(centreA)}
       and before->>'status' = 'cold' and after->>'status' = 'eager'`,
    1,
  ),
  rows(
    'owner_a',
    'reassigns the centre to an admin',
    `update public.b2b_partners set assigned_to_user_id = ${lit(profileAdminA)} where id = ${lit(centreA)}`,
    1,
  ),
  count(
    'owner_a',
    'the assignment writes centre.assignment_changed with both profiles',
    `select count(*) from public.audit_events
     where action = 'centre.assignment_changed' and target_id = ${lit(centreA)}
       and before->>'assigned_to_user_id' = ${lit(profileCallerA)}
       and after->>'assigned_to_user_id' = ${lit(profileAdminA)}`,
    1,
  ),
  rows(
    'owner_a',
    'writes the transitional caller PIN',
    `update public.b2b_partners set assigned_caller_pin = ${lit(pinSecret)} where id = ${lit(centreA)}`,
    1,
  ),
  count(
    'owner_a',
    'the business write stored the PIN on the centre',
    `select count(*) from public.b2b_partners
     where id = ${lit(centreA)} and assigned_caller_pin = ${lit(pinSecret)}`,
    1,
  ),
  count(
    'owner_a',
    'the audit event never stored the PIN field',
    `select count(*) from public.audit_events
     where target_id = ${lit(centreA)}
       and (coalesce(before, '{}'::jsonb) ? 'assigned_caller_pin'
            or coalesce(after, '{}'::jsonb) ? 'assigned_caller_pin')`,
    0,
  ),
  count(
    'owner_a',
    'the PIN value appears in no before or after snapshot',
    `select count(*) from public.audit_events
     where coalesce(before, '{}'::jsonb)::text like ${lit(`%${pinSecret}%`)}
        or coalesce(after, '{}'::jsonb)::text like ${lit(`%${pinSecret}%`)}`,
    0,
  ),
  rows(
    'owner_a',
    'takes a batch lease on the centre',
    `update public.b2b_partners set lease_expires_at = now() + interval '1 day' where id = ${lit(centreA)}`,
    1,
  ),
  count(
    'owner_a',
    'the three assignment writes produced three assignment events',
    `select count(*) from public.audit_events
     where action = 'centre.assignment_changed' and target_id = ${lit(centreA)}`,
    3,
  ),
  count(
    'owner_a',
    'the thirteen owner writes produced thirteen events',
    `select count(*) from public.audit_events where tenant_id = ${lit(A)}`,
    13,
  ),
]);

// A direct server write has no JWT. The tenant falls back to the row; the actor
// and role stay null. This is attribution, not a client-chosen value.
const directWrite = block('direct', [
  rows(
    'direct',
    'a direct postgres update of a candidate file succeeds',
    `update public.ks_candidate_files set notes = 'Direct server note.' where id = ${lit(candidateA)}`,
    1,
  ),
  count(
    'direct',
    'the event falls back to the row tenant and records no actor',
    `select count(*) from public.audit_events
     where action = 'candidate_file.updated' and target_id = ${lit(candidateA)}
       and tenant_id = ${lit(A)} and actor_user_id is null and actor_name is null and actor_role is null
       and after->>'notes' = 'Direct server note.'`,
    1,
  ),
  count(
    'direct',
    'tenant A now has fourteen events',
    `select count(*) from public.audit_events where tenant_id = ${lit(A)}`,
    14,
  ),
]);

const ownerBWrites = block('owner_b', [
  rows(
    'owner_b',
    'moves its own candidate file',
    `update public.ks_candidate_files set stage = 'offer' where id = ${lit(candidateB)}`,
    1,
  ),
  count(
    'owner_b',
    'tenant B has one event',
    `select count(*) from public.audit_events where tenant_id = ${lit(B)}`,
    1,
  ),
  count(
    'owner_b',
    'the tenant B event snapshots its own actor name',
    `select count(*) from public.audit_events
     where tenant_id = ${lit(B)} and actor_user_id = ${lit(profileOwnerB)}
       and actor_name = 'Owner Audit B'`,
    1,
  ),
]);

// ---------------------------------------------------------------------------
// Reads: owner and admin see their tenant; caller, viewer and tenant B do not.
// ---------------------------------------------------------------------------
const ownerAReads = block('owner_a', [
  count(
    'owner_a',
    'reads the fourteen tenant A events',
    `select count(*) from public.audit_events where tenant_id = ${lit(A)}`,
    14,
  ),
  count(
    'owner_a',
    'reads no tenant B event',
    `select count(*) from public.audit_events where tenant_id = ${lit(B)}`,
    0,
  ),
  count(
    'owner_a',
    'sees no pin or auth_user_id key in any snapshot',
    `select count(*) from public.audit_events
     where coalesce(before, '{}'::jsonb) ? 'pin'
        or coalesce(before, '{}'::jsonb) ? 'auth_user_id'
        or coalesce(after, '{}'::jsonb) ? 'pin'
        or coalesce(after, '{}'::jsonb) ? 'auth_user_id'`,
    0,
  ),
  count(
    'owner_a',
    'every event names an action and a target',
    `select count(*) from public.audit_events
     where action = '' or target_type = '' or target_id = ''`,
    0,
  ),
]);

const adminAReads = block('admin_a', [
  count(
    'admin_a',
    'reads the same fourteen events as the owner',
    `select count(*) from public.audit_events where tenant_id = ${lit(A)}`,
    14,
  ),
]);

const callerAReads = block('caller_a', [
  count(
    'caller_a',
    'reads zero events',
    `select count(*) from public.audit_events`,
    0,
  ),
]);

const viewerAReads = block('viewer_a', [
  count(
    'viewer_a',
    'reads zero events',
    `select count(*) from public.audit_events`,
    0,
  ),
]);

const ownerBReads = block('owner_b', [
  count(
    'owner_b',
    'reads its one event',
    `select count(*) from public.audit_events`,
    1,
  ),
  count(
    'owner_b',
    'reads zero of tenant A\'s events',
    `select count(*) from public.audit_events where tenant_id = ${lit(A)}`,
    0,
  ),
]);

// ---------------------------------------------------------------------------
// A profile that appears in the log can still be deleted. The event keeps the
// historical id and the name captured at write time; no FK action mutates the
// append-only table. The b2b_partners FK does null the centre assignment, which
// writes its own assignment event as the owner.
// ---------------------------------------------------------------------------
const ownerAssignsForDeletion = block('owner_a', [
  rows(
    'owner_a',
    'assigns the centre to a caller who will be deleted',
    `update public.b2b_partners
     set assigned_to_user_id = ${lit(profileCallerDelete)}, assigned_caller_pin = null
     where id = ${lit(centreA)}`,
    1,
  ),
  count(
    'owner_a',
    'the reassignment writes one assignment event for the new caller',
    `select count(*) from public.audit_events
     where action = 'centre.assignment_changed' and target_id = ${lit(centreA)}
       and after->>'assigned_to_user_id' = ${lit(profileCallerDelete)}`,
    1,
  ),
]);

const callerDeleteWrites = block('caller_delete', [
  rows(
    'caller_delete',
    'updates the centre assigned to it',
    `update public.b2b_partners set status = 'follow_up' where id = ${lit(centreA)}`,
    1,
  ),
]);

const deleteProfileWithHistory = block('owner_a', [
  rows(
    'owner_a',
    'deletes a profile that appears in an audit event',
    `delete from public.users where id = ${lit(profileCallerDelete)}`,
    1,
  ),
  count(
    'owner_a',
    'the deleted profile is gone',
    `select count(*) from public.users where id = ${lit(profileCallerDelete)}`,
    0,
  ),
  count(
    'owner_a',
    'the membership cascaded away with the profile',
    `select count(*) from public.memberships where user_id = ${lit(profileCallerDelete)}`,
    0,
  ),
  count(
    'owner_a',
    'the historical event survives with the same actor id',
    `select count(*) from public.audit_events
     where action = 'centre.status_changed' and target_id = ${lit(centreA)}
       and actor_user_id = ${lit(profileCallerDelete)}`,
    1,
  ),
  count(
    'owner_a',
    'the historical event still carries the deleted actor name',
    `select count(*) from public.audit_events
     where action = 'centre.status_changed' and target_id = ${lit(centreA)}
       and actor_name = 'Caller Delete'`,
    1,
  ),
  count(
    'owner_a',
    'the historical id and name still match each other',
    `select count(*) from public.audit_events
     where actor_user_id = ${lit(profileCallerDelete)} and actor_name = 'Caller Delete'`,
    1,
  ),
  count(
    'owner_a',
    'the historical event still shows the caller role and the status change',
    `select count(*) from public.audit_events
     where action = 'centre.status_changed' and target_id = ${lit(centreA)}
       and actor_user_id = ${lit(profileCallerDelete)}
       and actor_name = 'Caller Delete' and actor_role = 'caller'
       and before->>'status' = 'eager' and after->>'status' = 'follow_up'`,
    1,
  ),
  count(
    'owner_a',
    'the actor filter by id still finds the deleted actor',
    `select count(*) from public.audit_events where actor_user_id = ${lit(profileCallerDelete)}`,
    1,
  ),
  count(
    'owner_a',
    'the actor filter by name still finds the deleted actor',
    `select count(*) from public.audit_events where actor_name = 'Caller Delete'`,
    1,
  ),
  count(
    'owner_a',
    'the centre assignment was nulled by the users foreign key',
    `select count(*) from public.b2b_partners
     where id = ${lit(centreA)} and assigned_to_user_id is null`,
    1,
  ),
  count(
    'owner_a',
    'the foreign-key nulling wrote its own assignment event',
    `select count(*) from public.audit_events
     where action = 'centre.assignment_changed' and target_id = ${lit(centreA)}
       and before->>'assigned_to_user_id' = ${lit(profileCallerDelete)}
       and after->>'assigned_to_user_id' is null
       and actor_user_id = ${lit(profileOwnerA)}`,
    1,
  ),
  denied(
    'owner_a',
    'the historical event still cannot be updated after the profile delete',
    `update public.audit_events set actor_name = 'forged' where actor_user_id = ${lit(profileCallerDelete)}`,
  ),
  denied(
    'owner_a',
    'the historical event still cannot be deleted after the profile delete',
    `delete from public.audit_events where actor_user_id = ${lit(profileCallerDelete)}`,
  ),
  count(
    'owner_a',
    'the deletion and its two writes leave seventeen tenant A events',
    `select count(*) from public.audit_events where tenant_id = ${lit(A)}`,
    17,
  ),
]);

// ---------------------------------------------------------------------------
// Append-only. The shipped state revokes UPDATE/DELETE, so a client is refused
// before RLS. The temporary grant proves the policy layer would return zero
// rows even if a future grant widened the table; the trigger is the guard for
// privileged writers that bypass RLS.
// ---------------------------------------------------------------------------
const ownerPolicyOnlyBlock = block('owner_a', [
  rows(
    'owner_a',
    'an update changes zero rows with the privilege present and no update policy',
    `update public.audit_events set action = 'tampered' where action is not null`,
    0,
  ),
  rows(
    'owner_a',
    'a delete removes zero rows with the privilege present and no delete policy',
    `delete from public.audit_events where action is not null`,
    0,
  ),
]);

const ownerDeniedBlock = block('owner_a', [
  denied(
    'owner_a',
    'the owner cannot update an event',
    `update public.audit_events set action = 'tampered' where action is not null`,
  ),
  denied(
    'owner_a',
    'the owner cannot delete an event',
    `delete from public.audit_events where action is not null`,
  ),
  denied(
    'owner_a',
    'the owner cannot truncate the log',
    `truncate public.audit_events`,
  ),
]);

const adminDeniedBlock = block('admin_a', [
  denied(
    'admin_a',
    'an admin cannot update an event',
    `update public.audit_events set action = 'tampered' where action is not null`,
  ),
  denied(
    'admin_a',
    'an admin cannot delete an event',
    `delete from public.audit_events where action is not null`,
  ),
]);

const callerDeniedBlock = block('caller_a', [
  denied(
    'caller_a',
    'a caller cannot update an event',
    `update public.audit_events set action = 'tampered' where action is not null`,
  ),
  denied(
    'caller_a',
    'a caller cannot delete an event',
    `delete from public.audit_events where action is not null`,
  ),
]);

const privilegedBlock = block('privileged', [
  errorLike(
    'privileged',
    'postgres cannot update an event: the append-only trigger speaks',
    `update public.audit_events set action = 'tampered' where action is not null`,
    '42501',
    '%append-only%',
  ),
  errorLike(
    'privileged',
    'postgres cannot delete an event: the append-only trigger speaks',
    `delete from public.audit_events where action is not null`,
    '42501',
    '%append-only%',
  ),
]);

const serviceRoleBlock = block('service_role', [
  errorLike(
    'service_role',
    'service_role cannot update an event',
    `update public.audit_events set action = 'tampered' where action is not null`,
    '42501',
    '%append-only%',
  ),
  errorLike(
    'service_role',
    'service_role cannot delete an event',
    `delete from public.audit_events where action is not null`,
    '42501',
    '%append-only%',
  ),
  denied(
    'service_role',
    'service_role cannot truncate the log',
    `truncate public.audit_events`,
  ),
]);

// ---------------------------------------------------------------------------
// Anonymous. The temporary select proves the policy returns zero; the shipped
// state has no table privilege at all.
// ---------------------------------------------------------------------------
const anonymousZeroBlock = block('anonymous', [
  count(
    'anonymous',
    'reads zero events with a temporary select grant',
    `select count(*) from public.audit_events`,
    0,
  ),
]);

const anonymousDeniedBlock = block('anonymous', [
  denied(
    'anonymous',
    'cannot read the audit table',
    `select count(*) from public.audit_events`,
  ),
]);

// ---------------------------------------------------------------------------
// Transactionality: a savepoint rolls the business change and its event back
// together. The event count for the record is unchanged afterwards.
// ---------------------------------------------------------------------------
const rollbackChecks = block('rollback', [
  count(
    'rollback',
    'the rolled-back update left no event',
    `select count(*) from public.audit_events
     where target_id = ${lit(candidateA)} and after->>'notes' = 'AUDIT-ROLLBACK-MARKER'`,
    0,
  ),
  count(
    'rollback',
    'the rolled-back update left the row unchanged',
    `select count(*) from public.ks_candidate_files
     where id = ${lit(candidateA)} and notes = 'AUDIT-ROLLBACK-MARKER'`,
    0,
  ),
  count(
    'rollback',
    'the record still has exactly its two committed update events',
    `select count(*) from public.audit_events
     where action = 'candidate_file.updated' and target_id = ${lit(candidateA)}`,
    2,
  ),
  count(
    'rollback',
    'the tenant event count did not move',
    `select count(*) from public.audit_events where tenant_id = ${lit(A)}`,
    17,
  ),
]);

// ---------------------------------------------------------------------------
// Assemble and run the transaction.
// ---------------------------------------------------------------------------
const sql = [
  'begin;',
  "set local lock_timeout = '5s';",
  policySql,
  fixtures,
  auditSql,
  auditSql,
  resultsScaffolding('audit_results'),
  structural,
  asIdentity(claimsFor(authOwnerA, A, 'owner', 'ALL')) + 'set local role authenticated;',
  ownerWrites,
  'reset role;',
  "select set_config('request.jwt.claims', '{}', true);",
  directWrite,
  asIdentity(claimsFor(authOwnerB, B, 'owner', 'ALL')) + 'set local role authenticated;',
  ownerBWrites,
  asIdentity(claimsFor(authOwnerA, A, 'owner', 'ALL')) + 'set local role authenticated;',
  ownerAReads,
  asIdentity(claimsFor(authAdminA, A, 'admin', 'ALL')) + 'set local role authenticated;',
  adminAReads,
  asIdentity(claimsFor(authCallerA, A, 'caller', 'CALLER_1')) + 'set local role authenticated;',
  callerAReads,
  asIdentity(claimsFor(authViewerA, A, 'viewer', 'ALL')) + 'set local role authenticated;',
  viewerAReads,
  asIdentity(claimsFor(authOwnerB, B, 'owner', 'ALL')) + 'set local role authenticated;',
  ownerBReads,
  asIdentity(claimsFor(authOwnerA, A, 'owner', 'ALL')) + 'set local role authenticated;',
  ownerAssignsForDeletion,
  asIdentity(claimsFor(authCallerDelete, A, 'caller', 'CALLER_1')) + 'set local role authenticated;',
  callerDeleteWrites,
  asIdentity(claimsFor(authOwnerA, A, 'owner', 'ALL')) + 'set local role authenticated;',
  deleteProfileWithHistory,
  // A temporary grant lets the policy layer answer with zero rows. It is
  // revoked before the shipped-state assertions, all inside the transaction.
  'reset role;',
  'grant update, delete on public.audit_events to authenticated;',
  asIdentity(claimsFor(authOwnerA, A, 'owner', 'ALL')) + 'set local role authenticated;',
  ownerPolicyOnlyBlock,
  'reset role;',
  'revoke update, delete on public.audit_events from authenticated;',
  asIdentity(claimsFor(authOwnerA, A, 'owner', 'ALL')) + 'set local role authenticated;',
  ownerDeniedBlock,
  asIdentity(claimsFor(authAdminA, A, 'admin', 'ALL')) + 'set local role authenticated;',
  adminDeniedBlock,
  asIdentity(claimsFor(authCallerA, A, 'caller', 'CALLER_1')) + 'set local role authenticated;',
  callerDeniedBlock,
  'reset role;',
  "select set_config('request.jwt.claims', '{}', true);",
  privilegedBlock,
  'set local role service_role;',
  serviceRoleBlock,
  'reset role;',
  'grant select on public.audit_events to anon;',
  asIdentity(JSON.stringify({ role: 'anon' })) + 'set local role anon;',
  anonymousZeroBlock,
  'reset role;',
  'revoke select on public.audit_events from anon;',
  asIdentity(JSON.stringify({ role: 'anon' })) + 'set local role anon;',
  anonymousDeniedBlock,
  'reset role;',
  "select set_config('request.jwt.claims', '{}', true);",
  'savepoint audit_rollback_probe;',
  asIdentity(claimsFor(authOwnerA, A, 'owner', 'ALL')) + 'set local role authenticated;',
  `update public.ks_candidate_files set notes = 'AUDIT-ROLLBACK-MARKER' where id = ${lit(candidateA)};`,
  'reset role;',
  'rollback to savepoint audit_rollback_probe;',
  asIdentity(claimsFor(authOwnerA, A, 'owner', 'ALL')) + 'set local role authenticated;',
  rollbackChecks,
  'reset role;',
  'select seq, identity, assertion, ok, detail from pg_temp.audit_results order by seq;',
  'rollback;',
].join('\n\n');

// The pre-run probe makes the post-run check honest when the audit migration
// has already been applied somewhere: the table, policies, triggers and
// functions must be back to exactly this shape.
const probeColumns = `
  case when to_regclass('public.audit_events') is null then 0 else 1 end as audit_table_present,
  (select count(*) from pg_policies
   where schemaname = 'public' and tablename = 'audit_events') as audit_policies,
  (select count(*) from pg_trigger
   where tgrelid = to_regclass('public.audit_events') and not tgisinternal) as audit_triggers,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('record_audit_event', 'audit_redact', 'audit_events_append_only')) as audit_functions`;

const probeSql = `select ${probeColumns}`;

let before;
try {
  before = await runQuery(ref, token, probeSql);
} catch (cause) {
  console.error(`Pre-run probe failed: ${cause.message}`);
  if (cause.body) console.error(cause.body.slice(0, 4000));
  process.exit(1);
}

console.log(`Audit harness: ${auditPath}`);
console.log(`Policies under test: ${policyPath}`);
console.log(`Project:    ${ref}${production ? ' (production, --allow-production)' : ''}`);
console.log('Lock window: ACCESS EXCLUSIVE on every public table until rollback (lock_timeout 5s).');
console.log('Applying inside begin … rollback; nothing is persisted.\n');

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

// Prove the rollback: no fixture row may remain, and the audit objects must be
// back to the pre-run state.
let after;
try {
  after = await runQuery(
    ref,
    token,
    `select
       (select count(*) from public.tenants where id in (${lit(A)}, ${lit(B)})) as tenants,
       (select count(*) from public.users
        where id in (${lit(profileOwnerA)}, ${lit(profileAdminA)}, ${lit(profileCallerA)},
                     ${lit(profileViewerA)}, ${lit(profileCallerDelete)}, ${lit(profileOwnerB)})) as profiles,
       (select count(*) from public.memberships
        where id in (${lit(membershipOwnerA)}, ${lit(membershipAdminA)}, ${lit(membershipCallerA)},
                     ${lit(membershipViewerA)}, ${lit(membershipCallerDelete)}, ${lit(membershipOwnerB)})) as memberships,
       (select count(*) from public.ks_services where id in (${lit(serviceA)}, ${lit(serviceNew)})) as services,
       (select count(*) from public.ks_candidate_files
        where id in (${lit(candidateA)}, ${lit(candidateDelete)}, ${lit(candidateB)})) as candidates,
       (select count(*) from public.ks_pipelines where id = ${lit(pipelineA)}) as pipelines,
       (select count(*) from public.ks_documents where id in (${lit(docLegacy)}, ${lit(docNew)})) as documents,
       (select count(*) from public.b2b_partners where id = ${lit(centreA)}) as centres,
       ${probeColumns}`,
  );
} catch (cause) {
  console.error(`Rollback check failed: ${cause.message}`);
  if (cause.body) console.error(cause.body.slice(0, 4000));
  process.exit(1);
}

const remaining = Array.isArray(after) && after[0] ? after[0] : null;
const preRun = Array.isArray(before) && before[0] ? before[0] : {};
const expected = {
  tenants: 0,
  profiles: 0,
  memberships: 0,
  services: 0,
  candidates: 0,
  pipelines: 0,
  documents: 0,
  centres: 0,
  audit_table_present: Number(preRun.audit_table_present ?? 0),
  audit_policies: Number(preRun.audit_policies ?? 0),
  audit_triggers: Number(preRun.audit_triggers ?? 0),
  audit_functions: Number(preRun.audit_functions ?? 0),
};
const leaked = remaining
  ? Object.entries(expected).filter(([key, value]) => Number(remaining[key]) !== value)
  : [['rows', 'missing result']];
if (leaked.length > 0) {
  console.error(`Rollback failed: ${JSON.stringify(remaining)} (expected ${JSON.stringify(expected)})`);
  process.exit(1);
}
console.log(
  'Rollback verified: no fixture tenant, profile, membership, service, candidate, pipeline, document or centre remains; the audit table, policies, triggers and functions are back to their pre-run state.',
);

if (failed.length > 0) {
  console.error('Audit log failed.');
  process.exit(1);
}
console.log('Audit log passed; the transaction was rolled back and nothing was persisted.');
