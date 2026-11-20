# Production hardening and multi-tenant readiness — Keystone CRM

Status: draft for approval
Date: 2026-11-20
Repos affected: `keystone-crm-dashboard` (this repo) and `keystone-2026/crm` (the caller app)
Database: Supabase project `myuvhvmdftaxvdhrwwmu`

## Problem Statement

The dashboard and the caller app share one Supabase project, and every original
table accepts public reads and writes from the publishable key that ships in the
browser. The `users` table exposes staff PINs. The dashboard's only gate is one
shared six-digit password, and the 58 admin pages use a cosmetic check that
hides screens but leaves the rows readable. Branding, corridors and fee
schedules are hardcoded to Keystone, and placeholder rows sit in the production
database.

A client cannot be given this deployment: a leaked key exposes every tenant's
data, roles are unenforceable, there is no attribution or audit, and a second
client would need a fork of the code and the database.

## Solution

Harden the existing single-tenant Keystone deployment first, then make the same
foundation serve more than one tenant.

1. **Secure the data.** Real accounts, tenant-scoped row-level security, no
   public writes, staff PINs removed from readable storage, and a server-checked
   session for the 58 admin pages.
2. **Make tenancy explicit.** A `tenants` table, memberships and roles, a
   `tenant_id` on every domain table, and one session/tenant seam that every
   route and page uses.
3. **Make the product configurable.** Name, logo, colours, corridors and fee
   schedules come from tenant settings, not source code.
4. **Finish the product.** Remove placeholder rows, add create/edit/delete for
   the five modules, an audit trail, and the operational safety net: tests in
   CI, staging, monitoring, backups and rate limits.

Stage 1 (Keystone single tenant) must ship before any client data is stored.
Stage 2 (a second tenant) must ship before the product is sold to another
client.

## User Stories

### Owner

1. As an owner, I want my own account and password, so every action is attributable and revocable.
2. As an owner, I want to invite, disable and re-role staff, so access changes without a deployment.
3. As an owner, I want the database to reject reads and writes outside my tenant, so a leaked key cannot expose client data.
4. As an owner, I want a caller to see only their assigned centres, so territories and commission do not leak.
5. As an owner, I want an audit trail of status, fee and role changes, so disputes can be settled.
6. As an owner, I want demo rows gone from production, so reports reflect real work.
7. As an owner, I want sign-in attempts rate-limited and locked out, so a short password cannot be brute-forced.
8. As an owner, I want optional two-factor authentication on privileged accounts, so a stolen password is not enough.
9. As an owner, I want to see who is signed in and from where, so I can revoke a lost device.
10. As an owner, I want a second tenant created without forking code, so the product can be sold again.

### Caller

11. As a caller, I want to sign in on my phone once and stay signed in, so I do not re-enter credentials between calls.
12. As a caller, I want my four-digit PIN to unlock the app locally after the first sign-in, so the one-thumb workflow stays fast.
13. As a caller, I want only my hub's centres in my queue, so I never call another territory.
14. As a caller, I want my status changes attributed to me, so my work is measured.
15. As a caller, I want my session to survive a dropped connection, so a call is not lost.

### Client administrator

16. As a client administrator, I want to manage my own users and roles, so I do not depend on Keystone for day-to-day access.
17. As a client administrator, I want my own name, logo and colours, so the product looks like my business.
18. As a client administrator, I want my own corridors and fee schedule, so the numbers match my contracts.
19. As a client administrator, I want to import my centres from a spreadsheet, so onboarding does not start from zero.
20. As a client administrator, I want to export my records, so I am not locked in.

### Security and audit

21. As a security reviewer, I want no service-role key in the browser, so privilege escalation is impossible from the client.
22. As a security reviewer, I want row-level security tests for anonymous, cross-tenant and wrong-role access, so a policy regression fails CI.
23. As a security reviewer, I want staff PINs hashed or removed, so credentials are not readable in a table dump.
24. As a security reviewer, I want the publishable key to be safe by construction, so leaking it exposes nothing.
25. As an auditor, I want append-only events with actor, tenant, before and after, so history cannot be rewritten.
26. As an auditor, I want privileged actions to require a fresh session, so a stale cookie cannot change roles or fees.

### Developer and operator

27. As a developer, I want one session/tenant seam, so every route enforces the same rule.
28. As a developer, I want schema changes in versioned migrations, so they are reviewable and repeatable.
29. As a developer, I want unit, policy and end-to-end tests in CI, so a pull request cannot merge red.
30. As a developer, I want a staging environment with a disposable database, so tests never touch client rows.
31. As an operator, I want error tracking, uptime checks and backups with a tested restore, so incidents are visible and recoverable.
32. As an operator, I want security headers, a content security policy and request limits, so abuse is bounded.
33. As a support agent, I want a tenant lookup that does not require direct database access, so I can help without seeing everything.
34. As an onboarding client, I want a checklist that takes me from invite to first centre, so go-live is a day, not a project.

## Implementation Decisions

### Tenancy

- One Supabase project hosts multiple tenants. A `tenants` table holds the
  slug, display name, status and a `settings` JSON document (brand name, logo
  URL, colours, contact details, corridors, fee schedule).
- Every domain table gains a `tenant_id` with a foreign key and an index:
  centres, call logs, review queue, students, candidate files, services,
  outreach messages, pipelines, pipeline cards, documents, audit events.
- A `memberships` table maps `(tenant_id, user_id)` to one role:
  `owner`, `admin`, `caller`, `viewer`. A user may belong to more than one
  tenant with a different role in each. The active tenant travels in the
  session.
- A `security definer` function resolves the current tenant from the JWT and
  is the only place that decides it. Policies never trust a tenant id supplied
  by the client.

### Authentication

- Supabase Auth (email and password, with magic-link invitations) replaces the
  shared dashboard password and the PIN-only caller login.
- The caller app keeps its four-digit PIN as a **local unlock** after the first
  Supabase sign-in, bound to the device. The PIN is no longer an
  authentication factor and is stored hashed, never readable.
- Roles live in `memberships` and are mirrored into the JWT as a custom claim
  for fast policy checks. Changing a role forces a token refresh.
- Sign-in is rate-limited per IP and per account, with a temporary lockout.
  Owners and admins may enable TOTP two-factor authentication.
- The dashboard's `/api/login` shared-password endpoint is removed. A server
  endpoint exchanges a Supabase session for a short-lived, signed page cookie
  carrying `sub`, `tenant_id` and `role`, which the 58 static pages verify
  server-side before serving data.

### Data access

- The browser keeps using the publishable key. That is safe only once RLS
  enforces tenant and role on every table; until then the key is not safe.
- No service-role key is shipped to the browser or to the static pages.
  Privileged operations (invites, role changes, exports) run in server
  functions that verify the caller's JWT and tenant before using the service
  role.
- Both the React app and the 58-page overlay read through the same tenant-aware
  client configuration. The two copies of table queries are consolidated behind
  one data module so a policy or shape change lands once.

### Caller app compatibility

- `keystone-2026/crm` currently writes directly with the publishable key and
  authenticates with a client-side PIN map. Locking RLS without migrating it
  would break the callers. The caller app must ship Supabase Auth and use the
  user's JWT before the public-write policies are revoked.
- The migration order is: add accounts and memberships, migrate the caller app,
  verify writes carry a user JWT, then revoke anonymous writes.

### Configuration and branding

- Brand name, logo, colours, corridors, fee schedule and contact details come
  from `tenants.settings`. Keystone's values are the default tenant row, not
  constants in source.
- The React shell and the 58-page overlay both read the active tenant's
  settings from one endpoint, so a change does not require a rebuild.
- The supplied logo is a raster "Keystone Academy" lockup. An SVG is required
  before client use, and the operating entity (Academy versus Overseas) must be
  confirmed.

### Data and migrations

- Versioned SQL migrations under `supabase/migrations`, applied by a script and
  by CI; ad-hoc SQL in the dashboard is retired.
- Placeholder rows are deleted from production. Seeding is allowed only for a
  `demo` tenant and only when an explicit environment flag is set.
- Documents move to per-tenant storage buckets with policies that match the
  table rules.

### Product completeness

- Candidate files, services, outreach messages, pipelines and documents gain
  create, edit and delete with server-side validation and clear empty states.
- Every privileged mutation writes an append-only audit event: actor, tenant,
  action, target, before, after, timestamp. Audit reads are owner/admin only.

### Operations

- GitHub Actions runs type-check, unit tests, SQL policy tests and Playwright
  journeys on every pull request; a preview deployment is the e2e target.
- Staging uses a separate Supabase project (or branch) and a separate Vercel
  environment. Production data is never used in tests.
- Error tracking, uptime checks, database backups with a tested restore, CSP
  and security headers, and request rate limits are part of the release, not a
  later chore.
- The project moves from the personal Vercel account to a team account with a
  custom domain before client use.

## Testing Decisions

A good test asserts behaviour a user or an attacker can observe: "anonymous
cannot read centres", "caller A cannot see tenant B", "owner B cannot change
tenant A's fee". It does not assert that a function called another function.

### Seams (confirm before implementation)

1. **Session and tenant resolution.** One server function takes a request and
   returns `{ user, tenant, role }` or rejects. Every server route, the page
   cookie exchange and the data client use it. Test here first.
2. **Row-level security.** The database is the enforcement point. Tests run as
   anonymous, caller A, owner A and owner B against a disposable database and
   assert allowed and denied reads and writes for every table.
3. **Tenant configuration.** One endpoint returns the active tenant's settings;
   the React shell and the 58-page overlay both consume it. Test that a settings
   change appears without a rebuild and that tenant B never receives tenant A's
   settings.
4. **Critical journeys.** Playwright on the preview deployment: sign in, invite
   a user, create a candidate file, move a pipeline card, upload a document,
   open a static admin page, and attempt a cross-tenant read.

### Test layers

- **Unit:** pure tenant, role and derived-data functions, alongside the existing
  `data.test.ts` suite. Fast, no network.
- **Database policy:** a new harness. Each table gets allow/deny assertions for
  the four identities above. This is the highest-value suite in the project.
- **Server routes:** invite, role change, export and page-cookie exchange, with
  a real test database and a signed test JWT.
- **End-to-end:** the four critical journeys above, committed to the repo and
  run in CI against the preview URL. The ad-hoc Playwright scripts used during
  the build become the starting point.
- **Regression:** every security finding gets a failing policy or e2e test
  before the fix.

Prior art: `src/lib/data.test.ts` for unit tests; the browser sweeps used during
the build for e2e structure; no policy-test harness exists yet.

## Out of Scope

- Billing, subscriptions, invoicing or licence enforcement.
- A support portal or tenant impersonation UI beyond a read-only lookup.
- Native mobile apps; the caller app stays a PWA.
- Automated custom-domain provisioning and DNS.
- A full visual theme editor; settings cover name, logo, colours and content.
- Historical data migration from spreadsheets beyond a CSV import.
- An external penetration test; recommended before the first paying client, but
  procured separately.
- Marketing site, SEO and public content.

## Further Notes

- **The caller app is the critical dependency.** Revoking anonymous writes
  before `keystone-2026/crm` authenticates its users will stop the callers.
  Sequence the auth migration first, verify writes carry a JWT, then revoke.
- **Placeholder rows are live.** `ks_services`, `ks_candidate_files`,
  `ks_outreach_messages`, `ks_pipelines`, `ks_pipeline_cards` and `ks_documents`
  contain `is_placeholder = true` rows in production. The removal statements are
  in `supabase/ks_modules.sql`.
- **The publishable key is not the problem; the policies are.** A publishable
  key is designed to be public. It becomes safe only when every table's policy
  is correct.
- **The 58 pages are static.** Their guard must be server-verified. A client-side
  redirect is not a security control.
- **Brand:** the supplied artwork is a raster with an AI watermark, cropped for
  use. An SVG and a decision between "Keystone Academy" and "Keystone Overseas"
  are needed before client delivery.
