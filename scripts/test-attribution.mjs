// Proves the ticket 12 attribution triggers without changing production.
//
// The script applies the ticket 05 policy migration plus the unpublished
// attribution migration inside a single begin … rollback, creates a disposable
// tenant and its identities, and asserts:
//
//   - a message insert records the caller's profile id as author;
//   - a card insert and a stage move record the mover and a fresh timestamp;
//   - an anonymous or direct write cannot name another person as author or
//     mover — the trigger overwrites whatever the writer supplied;
//   - a caller cannot edit a message or move a card (ticket 05 matrix);
//   - existing rows survive the migration with null attribution;
//   - no policy changed.
//
// Finally it queries the project again and asserts every fixture row is gone:
// the transaction rolled back.
//
// Required environment:
//   SUPABASE_ACCESS_TOKEN   personal access token (environment or .env.local)
//   SUPABASE_PROJECT_REF    explicit project ref; there is no default
//
// The policy migration takes ACCESS EXCLUSIVE locks on every public table
// until the rollback, so the harness refuses the known production project
// unless --allow-production is passed.
//
// Usage:
//   SUPABASE_PROJECT_REF=<staging-ref> npm run test:attribution
//   SUPABASE_PROJECT_REF=myuvhvmdftaxvdhrwwmu npm run test:attribution -- --allow-production
import {
  asIdentity,
  block,
  claimsFor,
  count,
  denied,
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
const attributionPath = 'supabase/migrations/20261120_04_attribution.sql';
const policySql = readSql(policyPath);
const attributionSql = readSql(attributionPath);

// ---------------------------------------------------------------------------
// Disposable fixtures. Every row is created inside the transaction.
// ---------------------------------------------------------------------------
const T = '44444444-4444-4444-4444-444444444444';
const pipeline = '44444444-0000-0000-0000-0000000000f1';

const authOwner = 'eeeeeeee-0000-0000-0000-000000000001';
const authCaller = 'eeeeeeee-0000-0000-0000-000000000002';
const authCaller2 = 'eeeeeeee-0000-0000-0000-000000000003';
const profileOwner = '44444444-0000-0000-0000-000000000001';
const profileCaller = '44444444-0000-0000-0000-000000000002';
const profileCaller2 = '44444444-0000-0000-0000-000000000003';

const msgLegacy = '44444444-0000-0000-0000-0000000000a1';
const msgOwner = '44444444-0000-0000-0000-0000000000a2';
const msgOwnerForged = '44444444-0000-0000-0000-0000000000a3';
const msgCaller = '44444444-0000-0000-0000-0000000000a4';
const msgCallerForged = '44444444-0000-0000-0000-0000000000a5';
const msgDirect = '44444444-0000-0000-0000-0000000000a6';
const msgAnonymous = '44444444-0000-0000-0000-0000000000a7';

const cardLegacy = '44444444-0000-0000-0000-0000000000b1';
const cardOwner = '44444444-0000-0000-0000-0000000000b2';
const cardDirect = '44444444-0000-0000-0000-0000000000b3';
const cardAnonymous = '44444444-0000-0000-0000-0000000000b4';

// Rows that exist before the attribution migration is applied. They prove the
// migration rolls forward on live data: no backfill, no rewritten timestamps.
const fixtures = `
insert into public.tenants (id, slug, name, settings)
values (${lit(T)}, 'attribution-test', 'Attribution Test Tenant', '{}'::jsonb);

insert into public.users (id, name, role, hub, is_active, tenant_id, auth_user_id, email) values
  (${lit(profileOwner)}, 'Owner Attribution', 'admin', 'ALL', true, ${lit(T)}, ${lit(authOwner)}, 'owner@attribution.test'),
  (${lit(profileCaller)}, 'Caller Attribution', 'telecaller', 'CALLER_1', true, ${lit(T)}, ${lit(authCaller)}, 'caller@attribution.test'),
  (${lit(profileCaller2)}, 'Caller Two', 'telecaller', 'CALLER_1', true, ${lit(T)}, ${lit(authCaller2)}, 'caller-two@attribution.test');

insert into public.memberships (tenant_id, user_id, role, status) values
  (${lit(T)}, ${lit(profileOwner)}, 'owner', 'active'),
  (${lit(T)}, ${lit(profileCaller)}, 'caller', 'active');

insert into public.ks_pipelines (id, name, employer, country, quota, status, tenant_id)
values (${lit(pipeline)}, 'Attribution Test Pipeline', 'Test Employer', 'Poland', 5, 'open', ${lit(T)});

-- Pre-migration rows: nullable attribution means no backfill is needed.
insert into public.ks_outreach_messages (id, thread_key, center_name, body, tenant_id)
values (${lit(msgLegacy)}, 'attribution-legacy-thread', 'Legacy Centre', 'Written before the attribution migration.', ${lit(T)});

insert into public.ks_pipeline_cards (id, pipeline_id, title, stage, position, candidate_name, tenant_id)
values (${lit(cardLegacy)}, ${lit(pipeline)}, 'Legacy Card', 'sourced', 1, 'Legacy Candidate', ${lit(T)});
`;

// ---------------------------------------------------------------------------
// Structural assertions: columns, keys, index, triggers, unchanged policies.
// ---------------------------------------------------------------------------
const structural = block('structure', [
  count(
    'structure',
    'author_user_id is a nullable uuid',
    `select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'ks_outreach_messages'
       and column_name = 'author_user_id' and udt_name = 'uuid' and is_nullable = 'YES'`,
    1,
  ),
  count(
    'structure',
    'moved_by_user_id is a nullable uuid',
    `select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'ks_pipeline_cards'
       and column_name = 'moved_by_user_id' and udt_name = 'uuid' and is_nullable = 'YES'`,
    1,
  ),
  count(
    'structure',
    'moved_at is a nullable timestamptz',
    `select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'ks_pipeline_cards'
       and column_name = 'moved_at' and udt_name = 'timestamptz' and is_nullable = 'YES'`,
    1,
  ),
  count(
    'structure',
    'author_user_id references the profile table',
    `select count(*) from pg_constraint c
     join pg_class t on t.oid = c.conrelid
     where c.contype = 'f' and t.relname = 'ks_outreach_messages'
       and c.confrelid = 'public.users'::regclass
       and c.conkey = array[(select attnum from pg_attribute where attrelid = t.oid and attname = 'author_user_id')]`,
    1,
  ),
  count(
    'structure',
    'moved_by_user_id references the profile table',
    `select count(*) from pg_constraint c
     join pg_class t on t.oid = c.conrelid
     where c.contype = 'f' and t.relname = 'ks_pipeline_cards'
       and c.confrelid = 'public.users'::regclass
       and c.conkey = array[(select attnum from pg_attribute where attrelid = t.oid and attname = 'moved_by_user_id')]`,
    1,
  ),
  count(
    'structure',
    'the author index exists',
    `select count(*) from pg_indexes
     where schemaname = 'public' and tablename = 'ks_outreach_messages'
       and indexname = 'ks_outreach_messages_author_idx'`,
    1,
  ),
  count(
    'structure',
    'the message trigger runs before insert',
    `select count(*) from pg_trigger
     where tgrelid = 'public.ks_outreach_messages'::regclass
       and tgname = 'ks_outreach_messages_attribution' and not tgisinternal
       and position('BEFORE INSERT' in pg_get_triggerdef(oid)) > 0`,
    1,
  ),
  count(
    'structure',
    'the card trigger runs before insert or update',
    `select count(*) from pg_trigger
     where tgrelid = 'public.ks_pipeline_cards'::regclass
       and tgname = 'ks_pipeline_cards_attribution' and not tgisinternal
       and position('BEFORE INSERT OR UPDATE' in pg_get_triggerdef(oid)) > 0`,
    1,
  ),
  count(
    'structure',
    'the message policy set is unchanged (three policies)',
    `select count(*) from pg_policies where schemaname = 'public' and tablename = 'ks_outreach_messages'`,
    3,
  ),
  count(
    'structure',
    'the card policy set is unchanged (two policies)',
    `select count(*) from pg_policies where schemaname = 'public' and tablename = 'ks_pipeline_cards'`,
    2,
  ),
  count(
    'structure',
    'the pre-migration message survived without an author',
    `select count(*) from public.ks_outreach_messages where id = ${lit(msgLegacy)} and author_user_id is null`,
    1,
  ),
  count(
    'structure',
    'the pre-migration card survived without a mover',
    `select count(*) from public.ks_pipeline_cards
     where id = ${lit(cardLegacy)} and moved_by_user_id is null and moved_at is null`,
    1,
  ),
]);

// ---------------------------------------------------------------------------
// A direct SQL writer with no JWT cannot name an author or mover.
// ---------------------------------------------------------------------------
const direct = block('direct', [
  rows(
    'direct',
    'a direct message insert succeeds under the table owner',
    `insert into public.ks_outreach_messages
       (id, thread_key, center_name, body, tenant_id, author_user_id)
     values (${lit(msgDirect)}, 'attribution-direct-thread', 'Direct Centre', 'Direct write.', ${lit(T)}, ${lit(profileCaller2)})`,
    1,
  ),
  count(
    'direct',
    'a direct insert records no author instead of the supplied profile',
    `select count(*) from public.ks_outreach_messages where id = ${lit(msgDirect)} and author_user_id is null`,
    1,
  ),
  count(
    'direct',
    'the supplied profile was never stored',
    `select count(*) from public.ks_outreach_messages where id = ${lit(msgDirect)} and author_user_id = ${lit(profileCaller2)}`,
    0,
  ),
  rows(
    'direct',
    'a direct card insert succeeds under the table owner',
    `insert into public.ks_pipeline_cards
       (id, pipeline_id, title, stage, position, candidate_name, tenant_id, moved_by_user_id, moved_at)
     values (${lit(cardDirect)}, ${lit(pipeline)}, 'Direct Card', 'sourced', 2, 'Direct Candidate', ${lit(T)}, ${lit(profileCaller2)}, '2000-01-01T00:00:00Z')`,
    1,
  ),
  count(
    'direct',
    'a direct card insert records no mover and a fresh timestamp',
    `select count(*) from public.ks_pipeline_cards
     where id = ${lit(cardDirect)} and moved_by_user_id is null and moved_at > '2000-01-02T00:00:00Z'`,
    1,
  ),
]);

// ---------------------------------------------------------------------------
// Owner A: inserts and moves, and cannot forge either attribution.
// ---------------------------------------------------------------------------
const owner = block('owner_a', [
  rows(
    'owner_a',
    'inserts a message without naming an author',
    `insert into public.ks_outreach_messages (id, thread_key, center_name, body, tenant_id)
     values (${lit(msgOwner)}, 'attribution-owner-thread', 'Owner Centre', 'Owner hello.', ${lit(T)})`,
    1,
  ),
  count(
    'owner_a',
    'the insert records the owner profile as author',
    `select count(*) from public.ks_outreach_messages where id = ${lit(msgOwner)} and author_user_id = ${lit(profileOwner)}`,
    1,
  ),
  rows(
    'owner_a',
    'inserts a message while naming another author',
    `insert into public.ks_outreach_messages
       (id, thread_key, center_name, body, tenant_id, author_user_id)
     values (${lit(msgOwnerForged)}, 'attribution-owner-thread', 'Owner Centre', 'Forged author.', ${lit(T)}, ${lit(profileCaller2)})`,
    1,
  ),
  count(
    'owner_a',
    'the supplied author is replaced by the owner',
    `select count(*) from public.ks_outreach_messages
     where id = ${lit(msgOwnerForged)} and author_user_id = ${lit(profileOwner)} and author_user_id <> ${lit(profileCaller2)}`,
    1,
  ),
  rows(
    'owner_a',
    'moves the pre-migration card to Screened',
    `update public.ks_pipeline_cards set stage = 'screened' where id = ${lit(cardLegacy)}`,
    1,
  ),
  count(
    'owner_a',
    'the move records the owner as mover',
    `select count(*) from public.ks_pipeline_cards where id = ${lit(cardLegacy)} and moved_by_user_id = ${lit(profileOwner)}`,
    1,
  ),
  count(
    'owner_a',
    'the move records a timestamp',
    `select count(*) from public.ks_pipeline_cards where id = ${lit(cardLegacy)} and moved_at is not null`,
    1,
  ),
  rows(
    'owner_a',
    'inserts a card while naming another mover and an old time',
    `insert into public.ks_pipeline_cards
       (id, pipeline_id, title, stage, position, candidate_name, tenant_id, moved_by_user_id, moved_at)
     values (${lit(cardOwner)}, ${lit(pipeline)}, 'Owner Card', 'sourced', 3, 'Owner Candidate', ${lit(T)}, ${lit(profileCaller2)}, '2000-01-01T00:00:00Z')`,
    1,
  ),
  count(
    'owner_a',
    'the insert records the owner and a fresh timestamp',
    `select count(*) from public.ks_pipeline_cards
     where id = ${lit(cardOwner)} and moved_by_user_id = ${lit(profileOwner)} and moved_at > '2000-01-02T00:00:00Z'`,
    1,
  ),
  count(
    'owner_a',
    'the supplied mover was never stored',
    `select count(*) from public.ks_pipeline_cards where id = ${lit(cardOwner)} and moved_by_user_id = ${lit(profileCaller2)}`,
    0,
  ),
]);

// Plant an old timestamp with the trigger off, then move the card again: the
// update must overwrite both attribution columns. This runs as the table owner,
// so it is a direct write and cannot borrow the trigger's authority.
const sentinel = `
reset role;
alter table public.ks_pipeline_cards disable trigger ks_pipeline_cards_attribution;
update public.ks_pipeline_cards
set moved_at = '2000-01-01T00:00:00Z', moved_by_user_id = null
where id = ${lit(cardOwner)};
alter table public.ks_pipeline_cards enable trigger ks_pipeline_cards_attribution;
`;

const ownerSecondMove = block('owner_a', [
  rows(
    'owner_a',
    'moves the card again',
    `update public.ks_pipeline_cards set stage = 'visa' where id = ${lit(cardOwner)}`,
    1,
  ),
  count(
    'owner_a',
    'the second move keeps the owner as mover',
    `select count(*) from public.ks_pipeline_cards where id = ${lit(cardOwner)} and moved_by_user_id = ${lit(profileOwner)}`,
    1,
  ),
  count(
    'owner_a',
    'the second move replaces the planted old timestamp',
    `select count(*) from public.ks_pipeline_cards where id = ${lit(cardOwner)} and moved_at > '2000-01-02T00:00:00Z'`,
    1,
  ),
]);

// ---------------------------------------------------------------------------
// Caller A: may insert messages, may not edit or delete, may not move cards.
// ---------------------------------------------------------------------------
const caller = block('caller_a', [
  rows(
    'caller_a',
    'writes a message without naming an author',
    `insert into public.ks_outreach_messages (id, thread_key, center_name, body, tenant_id)
     values (${lit(msgCaller)}, 'attribution-caller-thread', 'Caller Centre', 'Caller hello.', ${lit(T)})`,
    1,
  ),
  count(
    'caller_a',
    'the caller profile is recorded as author',
    `select count(*) from public.ks_outreach_messages where id = ${lit(msgCaller)} and author_user_id = ${lit(profileCaller)}`,
    1,
  ),
  rows(
    'caller_a',
    'writes a message while naming another author',
    `insert into public.ks_outreach_messages
       (id, thread_key, center_name, body, tenant_id, author_user_id)
     values (${lit(msgCallerForged)}, 'attribution-caller-thread', 'Caller Centre', 'Forged caller author.', ${lit(T)}, ${lit(profileCaller2)})`,
    1,
  ),
  count(
    'caller_a',
    'the forged author is replaced by the caller',
    `select count(*) from public.ks_outreach_messages
     where id = ${lit(msgCallerForged)} and author_user_id = ${lit(profileCaller)}`,
    1,
  ),
  count(
    'caller_a',
    'the other caller was never stored as author',
    `select count(*) from public.ks_outreach_messages where author_user_id = ${lit(profileCaller2)}`,
    0,
  ),
  rows(
    'caller_a',
    'cannot update a message',
    `update public.ks_outreach_messages set body = 'edited' where id = ${lit(msgCaller)}`,
    0,
  ),
  rows(
    'caller_a',
    'cannot delete a message',
    `delete from public.ks_outreach_messages where id = ${lit(msgCaller)}`,
    0,
  ),
  denied(
    'caller_a',
    'cannot insert a pipeline card',
    `insert into public.ks_pipeline_cards (id, pipeline_id, title, stage, position, candidate_name, tenant_id)
     values (${lit('44444444-0000-0000-0000-0000000000b5')}, ${lit(pipeline)}, 'Caller Card', 'sourced', 4, 'Caller Candidate', ${lit(T)})`,
  ),
  rows(
    'caller_a',
    'cannot move a pipeline card',
    `update public.ks_pipeline_cards set stage = 'offer' where id = ${lit(cardOwner)}`,
    0,
  ),
]);

// ---------------------------------------------------------------------------
// Anonymous: no table privilege, so no forged attribution reaches a row.
// ---------------------------------------------------------------------------
const anonymous = block('anonymous', [
  denied(
    'anonymous',
    'cannot insert a message naming another author',
    `insert into public.ks_outreach_messages
       (id, thread_key, center_name, body, tenant_id, author_user_id)
     values (${lit(msgAnonymous)}, 'attribution-anon-thread', 'Anon Centre', 'Anon.', ${lit(T)}, ${lit(profileCaller2)})`,
  ),
  denied(
    'anonymous',
    'cannot insert a card naming another mover',
    `insert into public.ks_pipeline_cards
       (id, pipeline_id, title, stage, position, candidate_name, tenant_id, moved_by_user_id)
     values (${lit(cardAnonymous)}, ${lit(pipeline)}, 'Anon Card', 'sourced', 5, 'Anon Candidate', ${lit(T)}, ${lit(profileCaller2)})`,
  ),
  denied(
    'anonymous',
    'cannot move a card',
    `update public.ks_pipeline_cards set stage = 'deployed' where id = ${lit(cardOwner)}`,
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
  attributionSql,
  resultsScaffolding('attribution_results'),
  structural,
  direct,
  asIdentity(claimsFor(authOwner, T, 'owner', 'ALL')) + 'set local role authenticated;',
  owner,
  sentinel,
  asIdentity(claimsFor(authOwner, T, 'owner', 'ALL')) + 'set local role authenticated;',
  ownerSecondMove,
  asIdentity(claimsFor(authCaller, T, 'caller', 'CALLER_1')) + 'set local role authenticated;',
  caller,
  asIdentity(JSON.stringify({ role: 'anon' })) + 'set local role anon;',
  anonymous,
  'reset role;',
  'select seq, identity, assertion, ok, detail from pg_temp.attribution_results order by seq;',
  'rollback;',
].join('\n\n');

console.log(`Attribution harness: ${attributionPath}`);
console.log(`Policies under test: ${policyPath}`);
console.log(`Project:    ${ref}${production ? ' (production, --allow-production)' : ''}`);
console.log('Lock window: ACCESS EXCLUSIVE on every public table until rollback (lock_timeout 5s).');
console.log('Applying inside begin … rollback; nothing is persisted.\n');

let results;
try {
  results = await runQuery(ref, token, sql);
} catch (error) {
  console.error(error.message);
  if (error.body) console.error(error.body.slice(0, 6000));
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

// Prove the rollback from a fresh transaction: no fixture row may remain.
let rollback;
try {
  rollback = await runQuery(
    ref,
    token,
    `select
       (select count(*) from public.tenants where id = ${lit(T)}) as tenants,
       (select count(*) from public.users where id in (${lit(profileOwner)}, ${lit(profileCaller)}, ${lit(profileCaller2)})) as profiles,
       (select count(*) from public.ks_outreach_messages where id in (${lit(msgLegacy)}, ${lit(msgOwner)}, ${lit(msgOwnerForged)}, ${lit(msgCaller)}, ${lit(msgCallerForged)}, ${lit(msgDirect)})) as messages,
       (select count(*) from public.ks_pipelines where id = ${lit(pipeline)}) as pipelines,
       (select count(*) from public.ks_pipeline_cards where id in (${lit(cardLegacy)}, ${lit(cardOwner)}, ${lit(cardDirect)})) as cards`,
  );
} catch (error) {
  console.error(`Rollback check failed: ${error.message}`);
  if (error.body) console.error(error.body.slice(0, 4000));
  process.exit(1);
}

const remaining = Array.isArray(rollback) && rollback[0] ? rollback[0] : null;
const leaked = remaining
  ? Object.entries(remaining).filter(([, value]) => Number(value) !== 0)
  : [['rows', 'missing result']];
if (leaked.length > 0) {
  console.error(`Rollback failed: fixture rows remain: ${JSON.stringify(remaining)}`);
  process.exit(1);
}
console.log('Rollback verified: no fixture tenant, profile, message, pipeline or card remains.');

if (failed.length > 0) {
  console.error('Attribution triggers failed.');
  process.exit(1);
}
console.log('Attribution triggers passed; the transaction was rolled back and nothing was persisted.');
