# Keystone CRM dashboard

Owner dashboard for the Keystone Overseas B2B outreach CRM. It uses the
[Gentelella v4](https://github.com/ColorlibHQ/gentelella) admin look, reads live
data from the existing Supabase project, and sits behind a password.

This is a working prototype. It is separate from the caller app in
`keystone-2026/crm` and does not change it or the database.

## Status

This is a working prototype, not a production-ready product. It is safe to show,
not safe to hold client data: the database policies are still open and the shared
password is not a real account system. The hardening plan is in
`docs/specs/2026-11-20-production-hardening.md`, with the ticket list under
`.scratch/production-hardening/issues/`.

## What it shows

**The dashboard** — sign in, dashboard and centers table.

| Screen | Contents |
| --- | --- |
| Sign in | One password field, on a liquid-glass card |
| Dashboard | Totals, call outcomes, activity chart, recent call notes, eager centers, follow-up queue, districts, carriers, caller hubs |
| Centers | Sortable, searchable, filterable table of every center; click a row for its call notes; CSV export |

**The admin pages** — all 58 of Gentelella v4's pages, at `/pages/production/`,
behind the same sign-in. They share one sidebar: the Keystone CRM links, then
the template's groups. The template's own domains are renamed to what the pages
now hold:

| Gentelella group | Now holds | Source |
| --- | --- | --- |
| Dashboards | Coverage, pipeline, data-feeds dashboards | Live `b2b_partners` |
| Tables | All centers, searchable centers | Live `b2b_partners` |
| Charts | Districts, status, notes, priority, caller assignment | Live `b2b_partners` |
| Calendar | Call notes plotted on this month's calendar | Live `b2b_partners.notes` |
| Map | District coverage for all 49 districts | Live `b2b_partners` |
| Users / User management / Profile | System users and the owner account | Live `users` |
| Alerts | Eager, follow-up, not-called, rejected counts | Live `b2b_partners` |
| Candidates & fees | Candidate files, services, file detail, fee invoice, fee schedule | `ks_candidate_files`, `ks_services` |
| Outreach | Conversations and message log | `ks_outreach_messages` |
| Recruitment | Employers, employer detail, recruitment board | `ks_pipelines`, `ks_pipeline_cards` |
| Documents | Files and media | `ks_documents` |
| Audit log | Owner/admin history of every privileged change | `audit_events` (ticket 14, migration not applied) |
| UI library / Forms / Layouts | Components, forms, icons, typography, layouts | Static, no data |

Every number on the live pages comes from Supabase. The five `ks_*` tables are
seeded with **placeholder rows** so the modules look complete before real data
arrives. Those rows are marked `is_placeholder = true`, every page that shows
them carries a "Placeholder data" badge, and the SQL file ends with the exact
`delete` statements that remove them. Nothing placeholder is presented as a
Keystone record.

"Called" means a center's status is no longer `new`. Activity is counted from
the dated call notes stored on each center.

## Placeholder data

The seed lives in `supabase/ks_modules.sql`. To remove every placeholder row:

```sql
delete from public.ks_documents where is_placeholder;
delete from public.ks_pipeline_cards where is_placeholder;
delete from public.ks_pipelines where is_placeholder;
delete from public.ks_outreach_messages where is_placeholder;
delete from public.ks_candidate_files where is_placeholder;
delete from public.ks_services where is_placeholder;
```

The tables themselves stay, so the pages keep working with empty states.

## Database migrations

Schema changes live in `supabase/migrations/` and are applied with the Supabase
Management API:

```bash
export SUPABASE_ACCESS_TOKEN=...   # personal access token, never commit it
export SUPABASE_PROJECT_REF=<staging-ref>
npm run db:migrate
```

There is no default project. The runner refuses the production ref unless
`--allow-production` is passed explicitly:

```bash
SUPABASE_PROJECT_REF=<production-ref> npm run db:migrate -- --allow-production
```

The runner records each file in `public.schema_migrations` and skips what is
already applied. The first migration adds `tenants`, `memberships` and a
`tenant_id` on every domain table.

### RLS enforcement (ticket 05)

`supabase/migrations/20261120_03_rls_enforcement.sql` is authored but **not
applied**. It adds the token claims, the `hub_districts` reference table and the
policy matrix, then revokes `anon` grants. Applying it before the dashboard and
the caller app send the user's JWT will blank every page and block every caller.

Prove it without persisting the migration. The harness needs an explicit target;
it has no default and refuses the production project unless `--allow-production`
is passed.

```bash
# Routine run: a staging project.
SUPABASE_PROJECT_REF=<staging-ref> npm run test:rls

# The current production project, deliberately opted in.
SUPABASE_PROJECT_REF=myuvhvmdftaxvdhrwwmu npm run test:rls -- --allow-production
```

Even inside `begin … rollback`, the migration runs `ALTER TABLE … ENABLE RLS`
and `REVOKE ALL` on every public table, which takes **ACCESS EXCLUSIVE locks
until the rollback**. The harness sets `lock_timeout = 5s`, so it fails fast
rather than queueing behind a busy table. Run it in a maintenance window, never
while the dashboard or caller app is serving; use staging for routine runs.

The harness applies the migration inside `begin … rollback` through the
Management API, runs the matrix as anonymous, owner A, owner B, caller A, caller
A2, admin A and viewer A, and exits non-zero if any assertion fails. It seeds
two disposable tenants; nothing is persisted.

There is no permissive down-migration. To reverse enforcement, restore the
pre-migration backup or run the inverse in a transaction: drop the guard
triggers and functions and the `rls_*` policies, restore the previous policy set
and grants, and disable RLS on the tenancy layer. Do not ship a permanent
`USING (true)` fallback.

Claim names: `tenant_id`, `member_role`, `hub`. The top-level JWT `role` claim
belongs to PostgREST (`authenticated`/`anon`); the membership role is
`member_role` and every policy reads it through `public.current_member_role()`.

### Documents storage (ticket 13)

`supabase/migrations/20261120_05_documents_storage.sql` is authored but **not
applied**, and no bucket exists. It creates one private bucket, `documents`,
with a 10 MB limit and four content types (PDF, PNG, JPEG, WebP). Object keys are
`tenant/<tenant_id>/<uuid>-<safe-name>`; the storage policies compare that prefix
with `public.current_tenant_id()` and the role with
`public.current_member_role()`, never with a request value. `ks_documents.url`
stores the object path only — never a public or signed URL — and the browser
downloads through the authenticated storage client.

Ticket 13 makes a caller an uploader and deleter, so the migration adds the two
caller write policies on `ks_documents` that the ticket 05 matrix did not have.
A caller may delete only a row whose `uploaded_by_user_id` is their own profile;
that column is set by a before-insert trigger from
`public.current_profile_id()`, never by the browser. The storage delete policy
matches: a caller may remove only an object whose `owner_id` is their auth uid,
while owner and admin delete any object in the tenant. Select stays tenant-wide
for every member. Owner and admin remain tenant-wide, sample rows stay
undeletable by a caller, and legacy rows with a null uploader stay with staff.

Prove the policy set without persisting it:

```bash
SUPABASE_PROJECT_REF=<staging-ref> npm run test:storage

SUPABASE_PROJECT_REF=myuvhvmdftaxvdhrwwmu npm run test:storage -- --allow-production
```

The harness applies `03` and `05` inside `begin … rollback`, creates two
disposable tenants and asserts owner/admin/caller writes, viewer reads, tenant B
denial and anonymous denial. The bucket, its policies and its objects exist only
inside the transaction; the post-run check proves nothing remains.

### Audit log (ticket 14)

`supabase/migrations/20261120_06_audit_log.sql` is authored but **not applied**.
It creates `public.audit_events` and one after-trigger on each audited table
(`ks_candidate_files`, `ks_services`, `memberships`, `ks_documents`,
`b2b_partners` and `ks_pipelines`). The trigger writes the tenant from
`public.current_tenant_id()`, the actor from `public.current_profile_id()` and
the role from `public.current_member_role()`; a client request cannot choose any
of them. `before`/`after` snapshots are the row, redacted through
`public.audit_redact()` — no `pin`, `auth_user_id` or transitional
`assigned_caller_pin` reaches the log. The trigger runs after the business row
change, in the same transaction, so a rollback leaves no event.

The table is append-only for every role. There is one select policy for an owner
or an admin in the tenant and no insert, update or delete policy. `anon` and
`authenticated` have SELECT only (no INSERT/UPDATE/DELETE/TRUNCATE);
`service_role` keeps update/delete so the append-only `before update or delete`
trigger is what refuses a privileged writer with SQLSTATE `42501`, and its
TRUNCATE is revoked because row triggers cannot guard truncation. The actor is a
historical snapshot: `actor_user_id` has no foreign key and `actor_name` is
read from `public.users.name` at write time, so deleting or renaming a profile
neither blocks nor rewrites the log. The tenant reference stays `on delete
restrict`, so removing a tenant with history needs an explicit archival step.
The page at `/audit` is linked for an owner and an admin only, filters by actor,
UTC date range and record, orders by `created_at desc, id desc` and shows the
diff collapsed. A caller and a viewer get no link and no rows; the server policy
is the authority. When the table does not exist, the page shows the migration
step instead of crashing.

Prove the contract without persisting it:

```bash
SUPABASE_PROJECT_REF=<staging-ref> npm run test:audit

SUPABASE_PROJECT_REF=myuvhvmdftaxvdhrwwmu npm run test:audit -- --allow-production
```

The harness applies `03` and `06` (twice, to prove the migration is
idempotent) inside `begin … rollback`, creates two disposable tenants, exercises
every trigger and asserts the append-only, tenant, role and rollback rules. A
savepoint rolls a business change back and proves no event survives it.

## Accounts and invitations

`POST /api/admin/invite` (owner session) takes `{ email, name, role, hub, dryRun? }`,
creates the Supabase Auth user, the profile and the membership, and returns a
one-time `actionLink` for the owner to forward. No email is sent, so it works
before SMTP is configured. `dryRun: true` validates the payload without creating
anything. The route is still gated by the shared password until ticket 04.

## Tenant configuration and branding

`GET /api/tenant/config` is the one contract the React shell, sign-in card,
directory page and 58-page overlay read a tenant from. No tenant id, brand name
or logo path is hardcoded in the endpoint or the surfaces.

| Caller | Result |
| --- | --- |
| `Authorization: Bearer <access token>` | The tenant on the caller's membership. `?slug` is ignored, so a member of tenant B cannot ask for tenant A. Invalid token: 401. No usable membership: 403. |
| Valid `ks_page` page session | The tenant on the session's fresh membership read. The role and hub come from that read, not from the cookie; a cookie minted for another tenant: 403. |
| Legacy `ks_session` cookie | The deployment tenant: `TENANT_SLUG` if set, otherwise the single `status = 'active'` tenant. Several active tenants and no slug: 503 rather than a guess. |
| Signed out with `?slug=` | Branding only: name, brandName, legalName, logo, mark, colours and the document title. Corridors, fees and contact details are never returned. Unknown or suspended slug: 404. |
| Signed out without a slug | Branding only for the deployment tenant, resolved like the legacy branch: `TENANT_SLUG` if set, otherwise the single active tenant. Several active tenants: 404 rather than a guess. |

Branding, corridors, fees and contact details come from `tenants.settings`, so a
change appears on reload without a rebuild. Missing settings render a neutral
`CRM` with no logo, never another tenant's brand.

A caller also receives `hubDistricts` from `hub_districts` (the reference table
that arrives with ticket 05's migration). The React snapshot is limited to those
districts, and the tenant-wide row totals are withheld from a hub-scoped caller.
When the reference table is unavailable the caller sees no centres: the client
fails closed, while the server policies remain the row authority.

The endpoint reads with the server-only service-role client. Ticket 05's RLS
matrix is authored but not applied, so this is the only path that works for a
shared-password session today; the token path verifies the account with Supabase
Auth and reads that account's membership before touching the tenant. Set
`SUPABASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` and
`SUPABASE_SERVICE_ROLE_KEY` for the deployment. There is no fallback Supabase
project: a build without `VITE_SUPABASE_URL` fails in `build:pages`, and the
server client refuses to start without `SUPABASE_URL`. The signed-out sign-in
card requests the deployment's public branding without a slug;
`VITE_TENANT_SLUG` is only an optional override for that slug.

## Run it locally

```bash
npm install
cp .env.example .env.local   # set DASHBOARD_PASSWORD, SUPABASE_URL,
                             # VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY
                             # and SUPABASE_SERVICE_ROLE_KEY
npm run dev                  # builds the 58 pages, then http://localhost:5173
```

`npm run dev` and `npm run build` both run `build:pages` first, which builds the
vendored Gentelella pages into `public/pages/` and applies the overlay (sign-in
guard, sidebar links, self-hosted fonts, live-data scripts). The overlay's
Supabase URL and publishable key are injected from the environment at that step;
they are never literals in `scripts/pages-overlay/`.

`npm test` loads the committed `.env.test` sentinel values, so the unit suite
never needs a real Supabase project or a `.env.local`.

Other commands:

```bash
npm test         # unit and contract tests
npm run build    # type-check and build into dist/
npm run preview  # serve the built app, including the sign-in API
npm run test:e2e # Playwright smoke; skips cleanly without E2E_BASE_URL
npm run test:policy # rollback harnesses; needs SUPABASE_PROJECT_REF (staging)
```

The browser suite needs a deployed target, an owner password and, in account
mode, an email: `E2E_BASE_URL`, `E2E_PASSWORD`, `E2E_EMAIL` and
`E2E_AUTH_MODE`. It never carries a hardcoded password. The staging setup,
required CI secrets and branch-protection expectations are in
`docs/runbooks/staging.md`; tenant onboarding is in
`docs/runbooks/tenant-onboarding.md`.

## Deploy to Vercel

1. In Vercel, choose **Add New → Project** and import this repository.
2. Leave the detected settings as they are (framework Vite, output `dist`).
3. Under **Environment Variables**, add `DASHBOARD_PASSWORD` with the password;
   `SUPABASE_URL` and `VITE_SUPABASE_URL` with the project URL;
   `VITE_SUPABASE_PUBLISHABLE_KEY` with the browser-safe key; and
   `SUPABASE_SERVICE_ROLE_KEY` (server only) for the config and invite routes.
   Add `PAGE_SESSION_SECRET` (server only) to sign the static-page cookie, and
   `TENANT_SLUG` for the deployment tenant. Optionally add `VITE_TENANT_SLUG`
   to override the sign-in card's slug and `PAGE_TENANT_ID` to pin page
   sessions to one tenant.
4. Deploy.

`vercel.json` already routes every page to the app and leaves `/api/*` to the
sign-in functions. Changing `DASHBOARD_PASSWORD` later signs everyone out; redeploy
after changing it.

### Security headers, rate limits and health

`vercel.json` sets `X-Frame-Options: DENY`, HSTS, COOP/CORP, a restrictive
`Permissions-Policy` and a CSP. The CSP allows `'unsafe-inline'` for script and
style because the vendored Gentelella pages carry inline theme and guard code;
that is a documented transitional allowance, not a permanent choice. It allows
the Supabase connection and the map's Leaflet stylesheet.

`api/_rateLimit.js` is a fixed-window limiter keyed by client IP and route. It
guards the legacy password sign-in (10 attempts per 15 minutes) and the page
session mint (30 per 15 minutes), and answers `429` with `Retry-After`. The
counters live in one serverless instance's memory; durable limiting needs
Upstash or the Vercel WAF and is an operator follow-up.

`GET /api/health` returns exactly `{ ok, version }` with `Cache-Control:
no-store`: no tenant, no database read. Use it for an uptime check, alongside
the public tenant configuration.

## How sign-in works

`api/login.js` compares the submitted password with `DASHBOARD_PASSWORD` on the
server and sets a signed, HTTP-only cookie that lasts 12 hours. The password is
never in the repository or in the browser code.

## The 58 admin pages

`middleware.js` (Vercel Routing Middleware, matcher `/pages/:path*`) is the
server check in front of the 58 static pages. It verifies the signed `ks_page`
cookie: payload `sub`, `tenant_id` and `role`; HMAC-SHA256 with
`PAGE_SESSION_SECRET`; base64url; ten minutes; `HttpOnly; Secure; SameSite=Lax;
Path=/`. `POST /api/session/page` mints it from a verified Supabase token and a
fresh membership read; `DELETE` clears it, and both sign-out paths call the
clear. A valid legacy `ks_session` is still admitted as the deployment owner
during the transition. Without either cookie, the request is redirected to `/`
before any page HTML is served.

The route map lives in `shared/roles.js` and is imported by the middleware, the
React shell, the directory build and the page overlay. `user_management` and
`settings` are owner-only; `tables`, `tables_dynamic`, `map`, `notifications`,
`calendar`, `widgets`, `invoice`, `orders` and `pricing_tables` are owner/admin.
The map is a fast denial, not the authority: `/api/tenant/config` re-reads the
membership on every request, so a role change applies on the next request and a
stale page cookie can open at most a generic shell that redirects on its first
config call.

Set `PAGE_SESSION_SECRET` on the deployment or `POST /api/session/page` answers
503: account-mode page sessions cannot be minted, and only a valid legacy
`ks_session` still reaches the static pages. `PAGE_TENANT_ID` is optional: when
set, a page cookie minted for another tenant is denied.

## Security limits to know about

- **The sign-in hides the screens, not the data.** The browser reads Supabase
  directly with the project's publishable key, and the database currently allows
  public read and write on the original tables. The five `ks_*` tables allow
  public read and only authenticated writes, but that still means the data is
  readable by anyone with the key. Until row-level security is tightened,
  neither the React app nor the 58 pages protect the rows themselves.
- **The shared password has no durable lockout.** Failed sign-ins are slowed
  down and capped at 10 per 15 minutes per address in one instance. The counter
  is in memory, so several instances or a cold start share less than one
  durable quota; use a longer password and add Upstash/WAF limiting for a
  public deployment.

## How it is built

- React 19, Vite 8, TypeScript.
- `src/styles/gentelella/` is Gentelella v4's SCSS, unmodified. Pages reuse its
  markup and class names, so the look is the template's own. `src/styles/app.scss`
  adds a small layer on top.
- `vendor/gentelella/` is the template's source, pinned and unmodified except for
  removing its bundle-analyser plugin. `scripts/build-pages.mjs` builds it and
  applies the overlay; `scripts/pages-overlay/` holds the guard, branding and
  live-data renderers.
- Charts use ECharts with the same options as Gentelella's dashboard.
- [liquid-glass-react](https://github.com/rdev/liquid-glass-react) renders the
  sign-in card, top bar, menus and the center pop-up. The bending effect shows in
  Chrome and Edge; Safari and Firefox show frosted blur.
- Inter and Noto Sans Bengali are bundled, so nothing loads from a font CDN.

## Branding

Branding is tenant data, not source code. `tenants.settings` holds `brandName`,
`legalName`, `logo`, `mark`, `favicon` and `primaryColor`; the React shell,
sign-in card, directory page and 58-page overlay render it from
`GET /api/tenant/config`. The files in `public/brand/` are the current tenant's
assets, referenced from that tenant's settings row. A different tenant supplies
different paths and nothing in the build changes.

The supplied artwork is a raster image; an SVG would be sharper at every size.
It reads "Keystone Academy" while the CRM's operating entity is Keystone
Overseas — confirm which name belongs in `settings.brandName` before this goes
to clients.

## Credits

- Gentelella v4 © Aigars Silkalns & Colorlib, MIT. Licence text:
  `src/styles/gentelella/LICENSE.txt`.
- liquid-glass-react © Max Rovensky, MIT.
- ECharts, Apache-2.0.
