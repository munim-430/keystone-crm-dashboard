import { defineConfig } from '@playwright/test';

// The smoke suite runs only against a deployed target. E2E_BASE_URL is a
// preview or staging origin (never production), supplied by the operator or the
// CI repository variable of the same name. `npm run test:e2e` exits 0 with a
// skip message when it is absent, so a local checkout needs no browser bundle.
const rawBaseURL = (process.env.E2E_BASE_URL || '').trim();
// Accept an origin with or without a scheme; the runbook's examples include
// one, but a bare host is a common copy-paste from a Vercel dashboard.
const baseURL = rawBaseURL && !/^https?:\/\//i.test(rawBaseURL) ? `https://${rawBaseURL}` : rawBaseURL;

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: false,
  // One worker: the sign-in rate limit is per address, and the specs share a
  // single owner account.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: baseURL || undefined,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
