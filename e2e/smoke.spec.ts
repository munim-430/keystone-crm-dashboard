import { expect, test, type Page } from '@playwright/test';

// A smoke suite for the deployed shell, not a replacement for the unit tests.
// It uses one owner account and no hardcoded password: the operator supplies
// E2E_PASSWORD (and E2E_EMAIL in account mode). Authenticated specs skip when
// the credential is absent, so a branding-only run still checks the public
// surface.
const baseURL = (process.env.E2E_BASE_URL || '').trim();
const authMode = (process.env.E2E_AUTH_MODE || 'legacy').trim().toLowerCase();
const accountMode = authMode === 'supabase';
const email = (process.env.E2E_EMAIL || '').trim();
const password = process.env.E2E_PASSWORD || '';
const brandName = (process.env.E2E_BRAND_NAME || '').trim();
const canSignIn = Boolean(password && (!accountMode || email));

test.beforeEach(() => {
  test.skip(!baseURL, 'E2E_BASE_URL is not set.');
});

async function signIn(page: Page) {
  if (accountMode) await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.sidebar')).toBeVisible({ timeout: 20_000 });
}

test('the sign-in screen shows the tenant branding and the configured fields', async ({ page }) => {
  await page.goto('/');

  const brand = page.locator('.auth-brand');
  await expect(brand).toBeVisible();
  await expect(brand).not.toHaveText('');
  if (brandName) await expect(brand).toContainText(brandName);

  await expect(page.locator('#password')).toBeVisible();
  if (accountMode) {
    await expect(page.locator('#email')).toBeVisible();
  } else {
    await expect(page.locator('#email')).toHaveCount(0);
  }
});

test('a wrong credential is rejected and stays on the sign-in screen', async ({ page }) => {
  test.skip(accountMode && !email, 'E2E_EMAIL is required to try a wrong account password.');
  await page.goto('/');

  if (accountMode) await page.locator('#email').fill(email);
  await page.locator('#password').fill('not-the-right-password');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.locator('#login-error')).toBeVisible();
  await expect(page.locator('#login-error')).not.toHaveText('');
  await expect(page.locator('.sidebar')).toHaveCount(0);
});

test('the owner signs in and sees the dashboard shell and role badge', async ({ page }) => {
  test.skip(!canSignIn, 'E2E_PASSWORD (and E2E_EMAIL in account mode) is required.');
  await page.goto('/');
  await signIn(page);

  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.locator('.sidebar-user .role')).toBeVisible();
  // The legacy shared password is the deployment owner; an account owner is
  // labelled Owner by the fresh tenant configuration.
  await expect(page.locator('.sidebar-user .role')).toHaveText(/owner/i);
});

test('a signed-out request to /pages/ returns to the sign-in screen', async ({ page }) => {
  await page.goto('/pages/');

  // The Vercel middleware redirects to `/`; the in-page guard used by
  // `vite preview` adds a `?next=` query. Both land on the sign-in screen.
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.locator('#password')).toBeVisible();
});

test('the owner opens /pages/ and an owner-only page', async ({ page }) => {
  test.skip(!canSignIn, 'E2E_PASSWORD (and E2E_EMAIL in account mode) is required.');
  await page.goto('/');
  await signIn(page);
  // The config call mints the page cookie after the role is known; waiting for
  // the owner badge avoids racing the static-page guard.
  await expect(page.locator('.sidebar-user .role')).toHaveText(/owner/i);

  await page.goto('/pages/');
  await expect(page).toHaveURL(/\/pages\/$/);
  await expect(page.locator('body')).toContainText('Admin pages');

  await page.goto('/pages/production/user_management.html');
  await expect(page).toHaveURL(/\/pages\/production\/user_management\.html$/);
  // The served page identifies itself; the h1 proves the shell rendered. This
  // does not depend on live rows, so a data outage is not mistaken for a role
  // denial (the middleware would have redirected to `/`).
  await expect(page.locator('body')).toHaveAttribute('data-page', 'user_management');
  await expect(page.locator('h1.page-title')).toBeVisible();
});

test('signing out returns to the sign-in screen', async ({ page }) => {
  test.skip(!canSignIn, 'E2E_PASSWORD (and E2E_EMAIL in account mode) is required.');
  await page.goto('/');
  await signIn(page);

  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();

  await expect(page.locator('#password')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.sidebar')).toHaveCount(0);
});
