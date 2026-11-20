# Staging, CI and production operations

This runbook is the operator half of ticket 15. It covers a staging target that
is separate from production, how a pull request is checked, and the production
services that cannot be configured from this repository (error tracking,
uptime, backups, team ownership, custom domain). It does not deploy anything.

The code half is `.github/workflows/ci.yml`, `playwright.config.ts`,
`e2e/smoke.spec.ts`, `vercel.json` and `api/_rateLimit.js`. Nothing in those
files targets a real Supabase project; this document supplies the real values.

## 1. Separation model

| Concern | Staging | Production |
| --- | --- | --- |
| Supabase | its own project, or a Supabase branch of the production project | the live project |
| Database ref | `STAGING_SUPABASE_PROJECT_REF` (GitHub secret) | never stored in CI |
| Vercel | its own project or a preview environment | the live project |
| Environment variables | staging values in the staging Vercel project | production values only in production |
| Person data | test tenants only; never a copy of live candidate files | real |
| Browser suite | `E2E_BASE_URL` points at staging | not a target |

Two rules make the separation real:

1. A migration or policy harness needs `SUPABASE_PROJECT_REF` in the shell.
   There is no default. Production also needs `--allow-production`, deliberately
   typed by a person.
2. CI never receives the production ref. The policy job reads only
   `STAGING_SUPABASE_PROJECT_REF`; the harness itself is the last guard and
   refuses the production ref without the explicit flag.

A Supabase branch is acceptable as the staging database. It has its own project
ref and its own management API target, so the rules above still apply.

## 2. Create the staging database

1. In the Supabase dashboard, create a project named for staging
   (`keystone-crm-staging`) in the same organisation, or create a branch from
   the production project. Record the project ref in the team password manager.
   Do not put it in a ticket, a commit or a client document.
2. Apply the schema in order. The runner records each file in
   `public.schema_migrations`, so a re-run skips what is already there:

   ```bash
   export SUPABASE_ACCESS_TOKEN=...        # personal access token; never echo it
   export SUPABASE_PROJECT_REF=<staging-ref>
   npm run db:migrate
   ```

   The six files, in order:

   | File | What it adds |
   | --- | --- |
   | `20261120_01_tenancy_foundation.sql` | `tenants`, `memberships`, `tenant_id` on every domain table |
   | `20261120_02_accounts.sql` | `users.auth_user_id`, `email`, `invited_at`; nullable PIN |
   | `20261120_03_rls_enforcement.sql` | token claims, `hub_districts`, the policy matrix |
   | `20261120_04_attribution.sql` | trigger-owned message author and card mover |
   | `20261120_05_documents_storage.sql` | private `documents` bucket and storage policies |
   | `20261120_06_audit_log.sql` | append-only `audit_events` |

3. Verify the schema really landed:

   ```bash
   # A read-only query through the Management API; no row is changed.
   curl -s -X POST \
     -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
     -H "Content-Type: application/json" \
     "https://api.supabase.com/v1/projects/$SUPABASE_PROJECT_REF/database/query" \
     -d '{"query":"select version from public.schema_migrations order by version"}'
   ```

   Acceptance: six rows, `20261120_01` … `20261120_06`.

4. Enable the custom access-token hook. Migration 03 creates
   `public.custom_access_token_hook(jsonb)` and grants it to
   `supabase_auth_admin`, but Supabase does not enable a hook from SQL.
   In **Authentication → Hooks → Custom Access Token**, select the `public`
   schema and `custom_access_token_hook`, then save. Do this before any client
   sends a user JWT.

   Acceptance: sign in on staging, then inspect a freshly issued access token
   (do not paste it into a ticket). It carries `tenant_id`, `member_role` and
   `hub`. Without those claims the policy matrix denies every row, which looks
   like an empty dashboard, not a permission error.

5. The `documents` bucket is created by migration 05, not by hand:

   ```sql
   select id, public, file_size_limit, allowed_mime_types
   from storage.buckets where id = 'documents';
   ```

   Acceptance: one row, `public = false`, a 10 MB limit. If the row is missing,
   re-run migration 05; do not create a public bucket as a workaround.

## 3. Vercel staging project and environment variables

Create a separate Vercel project (or a dedicated preview environment) for
staging. It is owned by the team, not a personal account; that is required for a
custom domain and for shared on-call access.

Set these in **Vercel → Project → Settings → Environment Variables**, scoped to
the staging environment only:

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | `https://<staging-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | staging service-role key, server-only |
| `VITE_SUPABASE_URL` | the same staging URL (shipped to the browser) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | staging publishable key |
| `PAGE_SESSION_SECRET` | 32+ random bytes (`openssl rand -base64 48`) |
| `PAGE_TENANT_ID` | the staging tenant UUID the pages are pinned to |
| `TENANT_SLUG` | the same tenant's slug |
| `VITE_TENANT_SLUG` | the same slug for the signed-out card |
| `VITE_AUTH_MODE` | `supabase` for account mode |
| `ONBOARDING_SITE_URL` | `https://<staging-origin>` (used by the onboarding script) |

Do not set `DASHBOARD_PASSWORD` on a staging project that uses account mode:
the legacy route stays closed, and `/api/login` answers 500 if someone finds it.
`PAGE_SESSION_SECRET` must never be reused between staging and production.

Acceptance for the staging deployment:

```bash
curl -s https://<staging-origin>/api/health
# {"ok":true,"version":"<deployed-sha>"}

curl -sI https://<staging-origin>/ | grep -iE 'content-security-policy|x-frame-options|strict-transport-security|permissions-policy|cross-origin-opener-policy'
# all five header groups are present

curl -s "https://<staging-origin>/api/tenant/config?slug=<staging-slug>"
# branding for that tenant only; no corridors, fees or contact on the public branch
```

`/api/health` returns exactly `{ ok, version }`. It is deliberately the only
endpoint an uptime service needs; it reveals no tenant.

## 4. CI secrets, variables and branch protection

Add these in **GitHub → Settings → Secrets and variables → Actions**:

| Kind | Name | Purpose |
| --- | --- | --- |
| Secret | `SUPABASE_ACCESS_TOKEN` | management API token used by the policy harnesses |
| Secret | `STAGING_SUPABASE_PROJECT_REF` | the only project ref CI may query |
| Secret | `E2E_PASSWORD` | the staging owner password for Playwright |
| Secret | `E2E_EMAIL` | the staging owner email, account mode only |
| Variable | `E2E_BASE_URL` | staging or preview origin; the e2e job skips when unset |
| Variable | `E2E_AUTH_MODE` | `supabase` or `legacy`; must match the deployment's `VITE_AUTH_MODE` |
| Variable | `E2E_BRAND_NAME` | optional expected brand text on the sign-in card |

`E2E_BASE_URL` is a variable because it is only an origin. The password and
the token are secrets. Never add the production project ref as a CI secret.

What each job does:

- `checks` runs on every pull request and every push to `main`: `npm ci`,
  `npm test`, `npx tsc --noEmit`, then `npm run build` with sentinel
  `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` values. The build
  never talks to a real project.
- `policy` runs only on the nightly schedule and `workflow_dispatch`. It
  installs nothing and does nothing when either staging secret is absent; it
  posts a notice instead of failing. It never runs on a pull request, so a fork
  cannot reach the staging project. It runs the four rollback harnesses
  (`test:policy`) with `SUPABASE_PROJECT_REF` set from the staging secret. The
  harness refuses the production ref without `--allow-production`; CI never
  passes that flag.
- `e2e` exists only when `E2E_BASE_URL` is set. It installs Chromium and runs
  the smoke suite against that staging origin; authenticated specs skip when
  `E2E_PASSWORD` is absent. Local `npm run test:e2e` exits 0 with a skip message
  when the variable is unset. The sign-in limiter is 10 attempts per 15 minutes
  per address, so do not run the suite more than twice in that window from one
  address; hosted runners normally receive a different address per job.

Branch protection on `main`:

1. Require a pull request before merging; no direct pushes.
2. Require the `checks` status check. Add `e2e` once `E2E_BASE_URL` is set.
3. Do not require `policy`: it is nightly/manual by design, and a red policy run
   should page the operator, not block an unrelated documentation PR.
4. Require branches to be up to date before merging, and dismiss stale
   approvals after a push.
5. Keep the workflow's default `permissions: contents: read`. Do not grant
   Actions write access for this repository.

Acceptance: open a trivial pull request. `checks` runs and is required; `policy`
does not appear. With `E2E_BASE_URL` unset, `e2e` is skipped, not red.

## 5. Production-only operator steps

These items cannot be faked from code. Each has an acceptance check, and none
is claimed complete until the check has been performed.

### 5.1 Team ownership and custom domain

1. Transfer the Vercel project to the team account; add at least two owners and
   the on-call engineer.
2. Add the custom domain, for example `crm.example.com`, and let Vercel issue
   the certificate. Keep the `*.vercel.app` address as a fallback.
3. Set the production environment variables in the team-owned project, not in a
   personal one.

Acceptance: a second team member can open the project, deploy and read the
environment variable names (not values); `https://<custom-domain>/api/health`
returns 200 with a valid certificate and no certificate warning.

### 5.2 Error tracking

The application logs to `console` today. A provider (Sentry, Highlight, or the
Vercel integration) must be installed by the operator; do not claim coverage
from the console alone.

1. Install the provider for the Vercel project and set its DSN as a server
   environment variable. If the browser SDK is used, expose only the public DSN
   through a `VITE_` variable.
2. Tag events with the release (`VERCEL_GIT_COMMIT_SHA`) and the tenant slug.
   The tenant comes from `/api/tenant/config`, not from a browser guess.
3. Force one server error and one client error in staging.

Acceptance: both events arrive, each shows the deployed release SHA, and the
server event carries the tenant slug. Delete the forced test tenant/rows after
the check.

### 5.3 Uptime checks

Monitor two endpoints from an external service:

| Check | URL | Expected |
| --- | --- | --- |
| Liveness | `https://<origin>/api/health` | 200, body `{ "ok": true, "version": ... }`, `Cache-Control: no-store` |
| Configuration / sign-in data | `https://<origin>/api/tenant/config?slug=<tenant-slug>` | 200, `mode: "public"`, branding for that slug |

The health route proves the function is running; the config route proves the
database and the tenant row are reachable. A check that only pings the static
home page cannot tell those apart.

Acceptance: pause the check or point it at a closed port, receive the alert,
then restore it. Record the alert channel and the on-call rotation.

### 5.4 Backups and a restore drill

Backups are a Supabase plan feature, not something this repository can enable.

1. Confirm the production project's backup schedule (daily backups or PITR) and
   the retention window. Record the plan and the window.
2. Restore a backup into a new Supabase branch or a throwaway project. Never
   restore over staging while staging is the only test target, and never point
   a staging deployment at the restored copy until the drill is over.
3. Verify the restore: `schema_migrations` has 01–06, the tenant count matches
   the backup timestamp, and a sample of centres, candidate files, messages,
   pipelines and documents is present.

Acceptance: a written drill record with the restore timestamp, the source
backup, the verification query results and the time to restore. A backup that
has never been restored is not a verified backup.

### 5.5 Durable rate limiting

`api/_rateLimit.js` keeps a fixed window in the memory of one serverless
instance. It stops a single-process password loop; it does not stop an attacker
who spreads requests across instances or source addresses, and a cold start
resets the counters.

The application limit is a speed bump by design. For a durable limit, add
Upstash Redis (or the Vercel WAF rate-limit rule) and change `createRateLimiter`
to use it. Until then, keep the platform's own DDoS protection enabled.

Acceptance for the current state: ten wrong passwords from one address receive
`429` with `Retry-After`; the eleventh correct password from that address is
also refused until the window ends. Document the durable-limiter follow-up in
the operator backlog.

### 5.6 CSP inline allowance

The CSP in `vercel.json` allows `'unsafe-inline'` for scripts and styles because
the 58 vendored Gentelella pages carry an inline theme bootstrap, the page guard
and inline layout CSS. It is a transitional allowance, not a permanent choice.

Follow-up: move those inline blocks into hashed files (or add per-file hashes),
then remove `'unsafe-inline'` from `script-src` and `style-src`. The map page
also loads Leaflet CSS from `https://unpkg.com`; vendor that file locally before
tightening `style-src` so the map page keeps rendering.

Acceptance for the follow-up: load every one of the 58 pages plus the React
shell with the stricter policy and no CSP violation in the browser console.

## 6. Routine checks before a release

```bash
npm test                 # unit and contract tests
npx tsc --noEmit         # type check
npm run build            # React shell plus 58 Gentelella pages
npm run test:e2e         # skips without E2E_BASE_URL
SUPABASE_PROJECT_REF=<staging-ref> npm run test:policy
```

`test:policy` applies each migration inside `begin … rollback`. Even so, the RLS
migration takes `ACCESS EXCLUSIVE` locks until the rollback; run it against
staging, never during a production busy period. The production opt-in is a
separate, deliberate command with `--allow-production`.
