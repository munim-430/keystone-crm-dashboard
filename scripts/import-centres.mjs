#!/usr/bin/env node
// Import centres from a CSV into one tenant. See
// docs/runbooks/tenant-onboarding.md for the column contract.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { parseArgs, requireValues } from './lib/args.mjs';
import { importCentres, parseCentreCsv } from './lib/centres.mjs';
import { loadEnvFile, root } from './lib/harness.mjs';
import { supabaseGateway } from './lib/supabase-gateway.mjs';

function printRejected(rejected) {
  if (!rejected.length) return;
  console.log('Rejected rows:');
  for (const row of rejected) {
    console.log(`  line ${row.line}: ${row.reasons.join(' ')}`);
  }
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2), {
    flags: ['dry-run'],
    values: ['tenant', 'file'],
  });
  requireValues(parsed, ['tenant', 'file']);

  const tenantSlug = parsed.values.get('tenant').trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tenantSlug)) {
    console.error('error: --tenant must be a tenant slug (lowercase letters, digits and hyphens).');
    process.exitCode = 1;
    return;
  }

  const file = parsed.values.get('file');
  let source;
  try {
    source = readFileSync(file, 'utf8');
  } catch (error) {
    console.error(`error: could not read "${file}": ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
    return;
  }

  const parsedCsv = parseCentreCsv(source);
  if (!parsedCsv.ok) {
    for (const error of parsedCsv.errors) console.error(`error: ${error}`);
    process.exitCode = 1;
    return;
  }
  if (parsedCsv.unknownColumns.length) {
    console.log(`Note: ignoring unknown column(s): ${parsedCsv.unknownColumns.join(', ')}.`);
  }

  loadEnvFile(path.join(root, '.env.local'));
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();
  if (!url || !key) {
    console.error('error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set for the target project.');
    process.exitCode = 1;
    return;
  }

  const admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const dryRun = parsed.flags.has('dry-run');
  const result = await importCentres({
    tenantSlug,
    rows: parsedCsv.rows,
    gateway: supabaseGateway(admin),
    dryRun,
  });

  if (!result.ok) {
    console.error(`error: ${result.error}`);
    process.exitCode = 1;
    return;
  }

  const { plan } = result;
  console.log(`Tenant: ${result.tenant.name} (${result.tenant.slug}), id ${result.tenant.id}`);
  console.log(`Rows read: ${parsedCsv.rows.length}`);
  console.log(`Accepted: ${plan.accepted.length}`);
  console.log(`Rejected: ${plan.rejected.length}`);
  printRejected(plan.rejected);
  if (dryRun) {
    console.log('DRY RUN — no rows were inserted.');
  } else {
    console.log(`Inserted: ${result.inserted}`);
  }

  // A partial import is useful: the valid rows land and the operator fixes the
  // rejected lines. A file with no accepted row at all is a failed import.
  if (!plan.accepted.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`error: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
