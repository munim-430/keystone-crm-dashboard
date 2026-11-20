// Shared plumbing for the rollback harnesses. A harness loads .env.local,
// demands an explicit project ref, refuses the production project unless the
// operator passes --allow-production, and sends one multi-statement query
// inside begin … rollback through the Supabase Management API. Nothing it
// writes survives the transaction.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PRODUCTION_REF = 'myuvhvmdftaxvdhrwwmu';

export function loadEnvFile(file) {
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

// The project is never guessed. A missing ref exits before any SQL is built.
export function projectSettings({ allowProduction }) {
  loadEnvFile(path.join(root, '.env.local'));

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
    console.error('The transaction takes ACCESS EXCLUSIVE locks on every public table until rollback.');
    console.error(`Re-run with: SUPABASE_PROJECT_REF=${PRODUCTION_REF} npm run test:attribution -- --allow-production`);
    process.exit(1);
  }

  return { token, ref, production: ref === PRODUCTION_REF };
}

export function readSql(relativePath) {
  const file = path.resolve(root, relativePath);
  if (!existsSync(file)) {
    console.error(`SQL file not found: ${file}`);
    process.exit(1);
  }
  return readFileSync(file, 'utf8');
}

export class HarnessHttpError extends Error {
  constructor(status, body) {
    super(`Management API returned HTTP ${status}`);
    this.name = 'HarnessHttpError';
    this.status = status;
    this.body = body;
  }
}

export async function runQuery(ref, token, sql, timeoutMs = 180_000) {
  let response;
  try {
    response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: sql }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new Error(`Could not reach the Supabase Management API: ${error.message}`);
  }

  const body = await response.text();
  if (!response.ok) throw new HarnessHttpError(response.status, body);
  if (!body) return [];
  try {
    return JSON.parse(body);
  } catch {
    throw new Error(`Management API returned a non-JSON response: ${body.slice(0, 2000)}`);
  }
}

// ---------------------------------------------------------------------------
// SQL assertion builders. A harness composes one block per identity.
// ---------------------------------------------------------------------------
export const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;

export const count = (identity, label, sql, expected) =>
  `  perform pg_temp.expect_count(${lit(identity)}, ${lit(label)}, $sql$${sql}$sql$, ${expected});`;

export const rows = (identity, label, sql, expected) =>
  `  perform pg_temp.expect_rows(${lit(identity)}, ${lit(label)}, $sql$${sql}$sql$, ${expected});`;

export const denied = (identity, label, sql) =>
  `  perform pg_temp.expect_denied(${lit(identity)}, ${lit(label)}, $sql$${sql}$sql$);`;

// A statement that must fail with a specific SQLSTATE. `denied` is the common
// 42501 case; this covers a CHECK constraint (23514) or another deliberate
// rejection without treating every error as a pass.
export const error = (identity, label, sql, sqlstate) =>
  `  perform pg_temp.expect_error(${lit(identity)}, ${lit(label)}, $sql$${sql}$sql$, ${lit(sqlstate)});`;

// The same, with the message matched too: two different guards can raise 42501
// (a table privilege and the append-only trigger), and the assertion usually
// cares which one spoke.
export const errorLike = (identity, label, sql, sqlstate, like) =>
  `  perform pg_temp.expect_error_like(${lit(identity)}, ${lit(label)}, $sql$${sql}$sql$, ${lit(sqlstate)}, ${lit(like)});`;

export const block = (identity, lines) => `do $$\nbegin\n${lines.join('\n')}\nend $$;`;

export const claimsFor = (sub, tenant, role, hub) =>
  JSON.stringify({ sub, role: 'authenticated', tenant_id: tenant, member_role: role, hub });

export const asIdentity = (claims) =>
  `reset role;\nselect set_config('request.jwt.claims', $claims$${claims}$claims$, true);\n`;

// The result table and helper functions are created inside the transaction and
// dropped by the rollback. Grants to public are necessary because the identity
// blocks run as anon/authenticated after `set local role`.
export const resultsScaffolding = (table) => `
create temporary table ${table} (
  seq serial primary key,
  identity text not null,
  assertion text not null,
  ok boolean not null,
  detail text
) on commit drop;
grant all on table ${table} to public;
grant all on sequence ${table}_seq_seq to public;

create or replace function pg_temp.record(
  p_identity text, p_assertion text, p_ok boolean, p_detail text default null
) returns void language sql as $fn$
  insert into ${table} (identity, assertion, ok, detail)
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

create or replace function pg_temp.expect_error(
  p_identity text, p_assertion text, p_sql text, p_state text
) returns void language plpgsql as $fn$
begin
  execute p_sql;
  perform pg_temp.record(p_identity, p_assertion, false, 'statement was allowed');
exception
  when others then
    perform pg_temp.record(p_identity, p_assertion, sqlstate = p_state,
      'expected ' || p_state || ', got ' || sqlstate || ': ' || sqlerrm);
end;
$fn$;

create or replace function pg_temp.expect_error_like(
  p_identity text, p_assertion text, p_sql text, p_state text, p_like text
) returns void language plpgsql as $fn$
begin
  execute p_sql;
  perform pg_temp.record(p_identity, p_assertion, false, 'statement was allowed');
exception
  when others then
    perform pg_temp.record(p_identity, p_assertion,
      sqlstate = p_state and sqlerrm ilike p_like,
      'expected ' || p_state || ' matching ' || p_like || ', got ' || sqlstate || ': ' || sqlerrm);
end;
$fn$;

grant execute on function pg_temp.record(text, text, boolean, text) to public;
grant execute on function pg_temp.expect_count(text, text, text, bigint) to public;
grant execute on function pg_temp.expect_rows(text, text, text, bigint) to public;
grant execute on function pg_temp.expect_denied(text, text, text) to public;
grant execute on function pg_temp.expect_error(text, text, text, text) to public;
grant execute on function pg_temp.expect_error_like(text, text, text, text, text) to public;
`;
