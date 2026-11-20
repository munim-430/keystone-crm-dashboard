// Applies supabase/migrations/*.sql in order through the Supabase Management API
// and records each version in public.schema_migrations.
//
// Required environment:
//   SUPABASE_ACCESS_TOKEN  personal access token (never commit it)
//   SUPABASE_PROJECT_REF   project ref; defaults to this project
//
// Usage: npm run db:migrate
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = process.env.SUPABASE_PROJECT_REF || 'myuvhvmdftaxvdhrwwmu';
if (!token) {
  console.error('SUPABASE_ACCESS_TOKEN is required.');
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
