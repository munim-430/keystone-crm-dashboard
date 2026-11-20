// `npm run test:e2e` is a no-op without a target. Playwright itself is a dev
// dependency, but a checkout that has not installed browsers can still run the
// rest of the suite: this gate exits before Playwright loads.
import { spawnSync } from 'node:child_process';

const baseURL = (process.env.E2E_BASE_URL || '').trim();
if (!baseURL) {
  console.log('Skipped Playwright smoke: E2E_BASE_URL is not set.');
  console.log('Set E2E_BASE_URL to a preview or staging origin to run e2e/smoke.spec.ts.');
  process.exit(0);
}

const result = spawnSync('npx', ['--no-install', 'playwright', 'test'], {
  stdio: 'inherit',
  env: process.env,
});

if (result.error) {
  console.error(`Could not start Playwright: ${result.error.message}`);
  console.error('Run `npm ci` and `npx playwright install --with-deps chromium` first.');
  process.exit(1);
}

process.exit(result.status ?? 1);
