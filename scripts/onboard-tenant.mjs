#!/usr/bin/env node
// Create one tenant and its owner invite. See docs/runbooks/tenant-onboarding.md.
//
// This script never creates anything unless --dry-run is absent and the target
// is explicit. It prints where each row will go, never the service key.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { parseArgs, requireValues } from './lib/args.mjs';
import { loadEnvFile, root } from './lib/harness.mjs';
import { onboardTenant, validateOnboarding } from './lib/onboarding.mjs';
import { supabaseGateway } from './lib/supabase-gateway.mjs';

function readJsonFile(label, file) {
  try {
    const source = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(source);
  } catch (error) {
    throw new Error(`Could not read ${label} file "${file}": ${error instanceof Error ? error.message : error}`);
  }
}

function printResult(result) {
  if (!result.ok) {
    console.error(result.error);
    process.exitCode = 1;
    return;
  }

  if (result.dryRun) {
    console.log('DRY RUN — no writes were made.');
    console.log(`Planned action: ${result.action}`);
    for (const line of result.writes) console.log(`  - ${line}`);
    return;
  }

  if (result.action === 'update-settings') {
    console.log(`Settings updated for tenant ${result.tenantId}.`);
    console.log('No owner, hub or pipeline row was touched.');
    return;
  }

  const { plan } = result;
  console.log('Tenant created.');
  console.log(`  slug:     ${plan.tenant.slug}`);
  console.log(`  name:     ${plan.tenant.name}`);
  console.log(`  id:       ${plan.tenant.id}`);
  console.log(`  owner:    ${plan.owner.email} (membership owner, status invited)`);
  console.log(`  hubs:     ${plan.hubs.length} district row(s)`);
  console.log(`  pipeline: ${plan.pipeline.name} (${plan.pipeline.id})`);
  if (result.actionLink) {
    console.log('');
    console.log('Owner invite link (one-time; forward it, do not paste it in a ticket):');
    console.log(result.actionLink);
  } else {
    console.log('');
    console.log('No action link was returned. Configure the Supabase Site URL or pass --site-url.');
  }
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2), {
    flags: ['dry-run', 'update-settings'],
    values: ['slug', 'name', 'owner-email', 'owner-name', 'settings', 'hubs', 'site-url'],
  });
  requireValues(parsed, ['slug', 'name', 'owner-email', 'owner-name']);

  const settings = parsed.values.has('settings') ? readJsonFile('settings', parsed.values.get('settings')) : undefined;
  const hubs = parsed.values.has('hubs') ? readJsonFile('hubs', parsed.values.get('hubs')) : undefined;

  const check = validateOnboarding({
    slug: parsed.values.get('slug'),
    name: parsed.values.get('name'),
    ownerEmail: parsed.values.get('owner-email'),
    ownerName: parsed.values.get('owner-name'),
    settings,
    hubs,
  });
  if (!check.ok) {
    for (const error of check.errors) console.error(`error: ${error}`);
    process.exitCode = 1;
    return;
  }

  // .env.local is convenient locally; CI and an operator shell may set the
  // variables directly. Existing variables always win.
  loadEnvFile(path.join(root, '.env.local'));
  const siteUrl = parsed.values.get('site-url') || process.env.ONBOARDING_SITE_URL || '';
  if (siteUrl && !/^https?:\/\//i.test(siteUrl)) {
    console.error('error: --site-url must start with http:// or https://.');
    process.exitCode = 1;
    return;
  }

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
  const value = {
    ...check.value,
    dryRun: parsed.flags.has('dry-run'),
    updateSettings: parsed.flags.has('update-settings'),
  };

  const result = await onboardTenant(value, supabaseGateway(admin, { siteUrl }), { dryRun: value.dryRun });
  printResult(result);
}

main().catch((error) => {
  console.error(`error: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
