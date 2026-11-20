import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRODUCTION_REF, root } from './harness.mjs';

const workflow = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
const onboarding = readFileSync(path.join(root, 'scripts/onboard-tenant.mjs'), 'utf8');
const importer = readFileSync(path.join(root, 'scripts/import-centres.mjs'), 'utf8');
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

describe('CI workflow contract', () => {
  it('runs the unit suite, type check and build on every pull request', () => {
    expect(workflow).toContain('pull_request:');
    expect(workflow).toContain('push:');
    expect(workflow).toContain('npm test');
    expect(workflow).toContain('npx tsc --noEmit');
    expect(workflow).toContain('npm run build');
  });

  it('builds with sentinel Supabase values, never a real project', () => {
    expect(workflow).toContain('VITE_SUPABASE_URL: https://ci-sentinel.supabase.co');
    expect(workflow).toContain('VITE_SUPABASE_PUBLISHABLE_KEY: ci-sentinel-publishable-key');
    expect(workflow).not.toContain(PRODUCTION_REF);
  });

  it('runs the policy harnesses only on a schedule or by hand', () => {
    expect(workflow).toContain("if: github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'");
    expect(workflow).toContain('STAGING_SUPABASE_PROJECT_REF');
    expect(workflow).toContain('SUPABASE_PROJECT_REF: ${{ secrets.STAGING_SUPABASE_PROJECT_REF }}');
    expect(workflow).toContain('npm run test:policy');
    expect(workflow).toContain('Policy harnesses skipped');
    // The harness's own guard is the only place that knows the production ref.
    expect(workflow).not.toContain('--allow-production');
  });

  it('skips Playwright cleanly until E2E_BASE_URL is configured', () => {
    expect(workflow).toContain("if: vars.E2E_BASE_URL != ''");
    expect(workflow).toContain('npx playwright install --with-deps chromium');
    expect(workflow).toContain('npm run test:e2e');
    expect(workflow).toContain('E2E_PASSWORD: ${{ secrets.E2E_PASSWORD }}');
    expect(workflow).toContain('E2E_EMAIL: ${{ secrets.E2E_EMAIL }}');
  });
});

describe('onboarding scripts', () => {
  it('never hardcodes a tenant id or the production project', () => {
    for (const source of [onboarding, importer]) {
      expect(source.match(UUID)).toBeNull();
      expect(source).not.toContain(PRODUCTION_REF);
    }
  });
});
