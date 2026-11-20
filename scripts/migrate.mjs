// Applies supabase/migrations/*.sql in order through the Supabase Management API
// and records each version in public.schema_migrations.
//
// Required environment:
//   SUPABASE_ACCESS_TOKEN  personal access token (never commit it)
//   SUPABASE_PROJECT_REF   project ref; there is no default
//
// Usage:
//   SUPABASE_PROJECT_REF=<staging-ref> npm run db:migrate
//   SUPABASE_PROJECT_REF=<production-ref> npm run db:migrate -- --allow-production
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCTION_REF } from './lib/harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = (process.env.SUPABASE_PROJECT_REF || '').trim();
const allowProduction = process.argv.includes('--allow-production');

if (!token) {
  console.error('SUPABASE_ACCESS_TOKEN is required.');
  process.exit(1);
}
if (!ref) {
  console.error('SUPABASE_PROJECT_REF is required; this runner will not guess a project.');
  console.error('Use a staging project ref, or pass the production ref with --allow-production.');
  process.exit(1);
}
if (ref === PRODUCTION_REF && !allowProduction) {
  console.error('Refusing to apply migrations to production without --allow-production.');
  console.error(`Re-run with: SUPABASE_PROJECT_REF=${PRODUCTION_REF} npm run db:migrate -- --allow-production`);
  process.exit(1);
}

async function sql(query) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`Supabase ${response.status}: ${body.slice(0, 600)}`);
  return body ? JSON.parse(body) : [];
}

const dir = path.join(root, 'supabase/migrations');
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

await sql('create table if not exists public.schema_migrations (version text primary key, applied_at timestamptz not null default now())');
const applied = new Set((await sql('select version from public.schema_migrations')).map((r) => r.version));

for (const file of files) {
  if (applied.has(file)) {
    console.log(`skip  ${file}`);
    continue;
  }
  const body = readFileSync(path.join(dir, file), 'utf8');
  console.log(`apply ${file}`);
  await sql(`begin;\n${body}\ninsert into public.schema_migrations (version) values ('${file}') on conflict do nothing;\ncommit;`);
}

console.log(`done: ${files.length} migration(s) known`);
