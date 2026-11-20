# Row-level security enforcement and public-write shutdown

Ticket: 05 in `.scratch/production-hardening/issues/`
Parent spec: `docs/specs/2026-11-20-production-hardening.md`
Status: draft for approval
Date: 2026-11-20

## Problem Statement

Every public table still accepts anonymous reads and writes with the publishable
key that ships in the browser. The five accounts now exist, but the dashboard
still signs in with the shared owner password, the caller app still uses the
four-digit PIN, and the 58 admin pages still fetch data with no user token.
`tenants` and `memberships` do not even have row-level security enabled.

Anyone with the key can read every centre, every candidate file, every staff
PIN, and can write or delete any row. A leaked key is a full data breach. The
accounts are a lock without a door: nothing yet uses the identity they carry.

## Solution

Make the database the security boundary. Give every signed-in account a
`tenant_id`, a `role` and a `hub` in its token, write a policy for every table
that checks those claims, migrate both apps to send the user's JWT, then revoke
anonymous access and the legacy credentials.

Roll out in this order so no caller loses a call:

1. Add the token claims, the hub-district reference and the policies in staging.
2. Deploy the dashboard and caller app in account mode while the old permissive
   policies still allow the transition.
3. Confirm every write carries `auth.uid()`.
4. Enable the new policies table by table in production.
5. Revoke anonymous grants and the legacy password/PIN paths.

RLS is the security control. The static-page guard is only a convenience: the
page HTML contains no tenant data, and its data calls must carry the JWT.

## User Stories

### Owner and administrator

1. As an owner, I want anonymous requests to read zero rows from every table, so a leaked publishable key exposes nothing.
2. As an owner, I want a signed-in member of another tenant to read zero rows of mine, so client data is isolated.
3. As an owner, I want to manage my tenant's memberships, so access changes without a database console.
4. As an owner, I want to update my tenant's branding, corridors and fee schedule, so the product stays configurable.
5. As an owner, I want an admin to manage centres and candidate files but not to change the owner role, so authority is bounded.
6. As an owner, I want every staff PIN removed from readable storage, so credentials cannot be harvested.
7. As an owner, I want a caller to change only centres assigned to them, so two callers cannot overwrite each other's work.
8. As an owner, I want to see every call log and review-queue item in my tenant, so I can audit the team.
9. As an owner, I want the legacy shared password and PIN login retired, so there is one identity per person.
10. As an owner, I want a rollback plan tested before enforcement, so a mistake does not stop the callers.

### Administrator

11. As an admin, I want to read and write centres, candidate files, services, messages, pipelines, cards and documents in my tenant, so I can run operations.
12. As an admin, I want to read the membership list but not grant the owner role, so I cannot escalate myself.
13. As an admin, I want to see staff profiles in my tenant but not another tenant's, so the team directory is private.
14. As an admin, I want to read student records but keep callers out of them, so candidate privacy is preserved.

### Caller

15. As a caller, I want to read the centres in my hub, so I only call my territory.
16. As a caller, I want to update the status and notes of a centre assigned to me, so my work is recorded.
17. As a caller, I want my call log to carry my account id, so my activity is attributable.
18. As a caller, I want to submit an eager centre to the owner review queue, so the proposal is approved.
19. As a caller, I want to read services and fee schedules but not edit them, so I can quote correctly without changing prices.
20. As a caller, I want to be denied another caller's centres and logs, so territories and commissions do not leak.
21. As a caller, I want my phone session to keep working after the policy change, so enforcement does not interrupt calls.

### Viewer and auditor

22. As a viewer, I want read-only access to my tenant's dashboard records, so I can observe without changing anything.
23. As an auditor, I want write attempts by a viewer to be denied by the database, not just hidden in the UI.
24. As an auditor, I want the audit trail to be append-only once ticket 14 lands, so history cannot be rewritten.

### Security and developer

25. As a security reviewer, I want a test that runs as anonymous, caller A, owner A and owner B against every table, so a policy regression fails CI.
26. As a security reviewer, I want the service-role key to exist only in server functions, so the browser can never bypass RLS.
27. As a security reviewer, I want `tenants`, `memberships` and `schema_migrations` to have RLS enabled, so the tenancy layer is not the soft spot.
28. As a developer, I want one claim-resolution seam, so every policy reads the same tenant, role and hub.
29. As a developer, I want policy tests in a disposable database, so they never touch production.
30. As a developer, I want the 58 admin pages to use the same authenticated client as the React app, so enforcement does not blank them.
31. As an operator, I want a table-by-table rollout and a tested rollback, so a bad policy is a minutes-long incident, not an outage.
32. As an operator, I want a post-enforcement check that the caller app still writes, so the first call after the change is not the test.

## Implementation Decisions

### Claims

- A Supabase **custom access token hook** adds three claims to every access
  token: `tenant_id`, `role` and `hub`.
- The hook reads the user's active membership. For this ticket an account has
  **one active tenant**; multi-tenant switching is out of scope. If a user has
  more than one active membership, the oldest is used and the account is
  flagged for cleanup.
- A user with no active membership receives no tenant claim. Every policy
  denies, which is the intended default.
- Claim changes take effect on the next token refresh. A role change forces a
  refresh; the session is not trusted for longer than the access-token lifetime.

### Tenant and role helpers

- Policies read claims through `(select auth.jwt() ->> 'tenant_id')` and
  `(select auth.jwt() ->> 'role')`. The `select` wrapper is deliberate: it lets
  Postgres evaluate the function once per query instead of once per row.
- A `hub_districts` reference table maps `(tenant_id, hub, district)`. It is
  seeded from the caller app's three hub lists and is read-only to clients.
  Caller read policies for centres join it; the JWT `hub` alone is not enough
  because the mapping is data, not code.
- No policy trusts a tenant id or role supplied in a request body, query string
  or header.

### Policy matrix

| Table | anon | owner | admin | caller | viewer |
|---|---|---|---|---|---|
| `tenants` | none | select/update own | select own | select own | select own |
| `memberships` | none | all in tenant | select tenant, no owner grant | select own | select own |
| `users` | none | all in tenant | all in tenant except role escalation | select/update own | select own |
| `hub_districts` | none | select tenant | select tenant | select tenant | select tenant |
| `b2b_partners`, `b2b_centers` | none | all in tenant | all in tenant | select hub; update assigned only | select tenant |
| `b2b_call_logs` | none | all in tenant | all in tenant | insert own; select own | select tenant |
| `proposal_review_queue` | none | all in tenant | all in tenant | insert own; select own | select tenant |
| `students`, `b2b_students`, `student_call_logs` | none | all in tenant | all in tenant | none | select tenant |
| `ks_services` | none | all in tenant | all in tenant | select tenant | select tenant |
| `ks_candidate_files` | none | all in tenant | all in tenant | select tenant | select tenant |
| `ks_outreach_messages` | none | all in tenant | all in tenant | select/insert tenant | select tenant |
| `ks_pipelines`, `ks_pipeline_cards` | none | all in tenant | all in tenant | select tenant | select tenant |
| `ks_documents` | none | all in tenant | all in tenant | select tenant; insert/delete own non-sample | select tenant |
| `audit_events` (14) | none | select tenant | select tenant | none | none |
| `schema_migrations` | none | none | none | none | none |

- Ticket 13 extends the caller cell for `ks_documents`: a caller may upload and delete documents they uploaded, never sample rows. The policy is tenant-scoped and uploader-scoped.
- "All in tenant" always carries `tenant_id = claim tenant_id`. The policy never
  exists without that predicate.
- Caller updates to a centre require the caller's profile id
  (`public.current_profile_id()`, which resolves `auth.uid()` to `users.id`) or
  `assigned_caller_pin = claim pin` during the transition. The pin fallback is
  removed once every caller is on an account.
- A caller may claim work the batch lease has left with nobody: both assignment
  fields null, or an expired `lease_expires_at`, and only when the centre's
  district is in the caller's hub. The claim must end assigned to that caller
  (profile id or own PIN); a caller cannot claim another caller's centre, write
  another caller's PIN, hand a centre to another caller, or move a centre out of
  the hub. `lease_b2b_batch` uses this path.
- Caller inserts into `b2b_call_logs` require `user_id = auth.uid()` and the
  centre's tenant to match. A caller cannot forge another person's log.
- Eager review-queue inserts require `submitted_by_user_id = auth.uid()`.
- Owner/admin writes to memberships must not grant `owner` unless the caller is
  the owner. The check is a policy predicate, not a UI rule.
- `tenants` and `memberships` currently have RLS **disabled**. Policies are
  created first, then RLS is enabled in the same migration; there is never a
  window where they are enabled with no policy.
- `schema_migrations` gets RLS enabled and all grants revoked from `anon` and
  `authenticated`.

### Revoking anonymous access

- Drop every `Allow public read/write …` policy.
- Revoke table privileges from `anon` on every public table. A signed-in request
  uses the `authenticated` role; anonymous PostgREST requests use `anon`.
- Keep the publishable key. It is safe once `anon` has no privileges and every
  policy is tenant-scoped.
- `service_role` keeps bypass; it is used only by server functions that verify
  the caller first.

### Application migration

- **Dashboard:** flip `VITE_AUTH_MODE=supabase` after the owner accepts the
  invite. The client already persists the session and sends the JWT. Remove the
  shared `/api/login` path and its page cookie once no one depends on it.
- **Caller app:** deploy the account mode from the `keystone-2026-hardening`
  worktree, then remove `SYSTEM_USERS`, the PIN keypad and `/api/auth`. Every
  write already sets `user_id` and `assigned_to_user_id` in the ticket 03 code.
- **58 admin pages:** the overlay currently fetches with the publishable key and
  no `Authorization` header. Replace that with the Supabase browser client using
  the persisted session, or pass the access token explicitly. Without this,
  enforcement will blank every page.
- **Static-page guard:** it can remain a client-side session check. The page
  HTML contains no tenant data; RLS protects every row. A server-checked page
  cookie (ticket 08) is defence in depth, not the boundary.
- **Server functions:** invites, role changes and any future privileged action
  verify the caller's JWT, tenant and role before using the service role.

### PIN removal

- Drop the `pin` column from `users`, or replace it with a non-readable hash if
  the caller app still needs a local unlock. The local unlock is a device
  feature; it is not an authentication factor.
- Remove the hardcoded `SYSTEM_USERS` map and the `/api/auth` Cloudflare
  function after the caller app is on accounts.
- Remove the legacy shared password from Vercel after the owner account is
  active and the invite list is closed.

### Rollout and rollback

- **Staging first:** a separate Supabase project (or branch) with two tenants,
  two owners, two callers and a small centre set. Every policy and app path is
  exercised there before production.
- **Production order:** claims hook → hub_districts → policies for tenancy and
  read-only tables → centres → logs and queue → module tables → students →
  revoke `anon`.
- **Transition window:** both apps must be on account mode before the policy
  swap. The old permissive policies stay until the JWT write check passes.
- **Verification after each table:** a signed-in read, a signed-in write, an
  anonymous read denied, a cross-tenant read denied.
- **Rollback:** keep a versioned rollback migration that restores the previous
  policy set for the affected table, and a tested restore of the database. Do
  not keep a permanent permissive fallback; that recreates the breach.

### Performance

- Index every `tenant_id`, every `user_id`, `memberships(user_id, status)`,
  `hub_districts(tenant_id, hub, district)` and the centre assignment columns.
- Policies use claim comparisons and indexed columns; avoid functions that
  prevent index use.
- Measure the dashboard's snapshot query and the caller's batch lease after
  enforcement; 653 centres should stay in the low milliseconds.

## Testing Decisions

A good test asserts what a user or attacker can observe: "anonymous reads zero
rows", "caller A cannot read tenant B", "a viewer's insert is rejected". It does
not assert that a policy string contains a predicate.

### Seams (confirm before implementation)

1. **Policy seam (primary).** Postgres as four identities: anonymous, caller A,
   owner A, owner B. Run against a disposable database with
   `set local role authenticated` and a JWT claims object. Every table gets
   positive and negative cases.
2. **Claim seam.** The custom access token hook and `hub_districts` mapping;
   test that a token carries the right tenant/role/hub and that a user with no
   membership gets none.
3. **Application data seam.** Both apps' Supabase clients must send the JWT;
   test a write as a caller and read it back as the owner, and the reverse.
4. **Cross-tenant e2e seam.** Playwright against staging with two tenants:
   sign in as each, attempt the other's records, and attempt anonymous HTTP.

### Layers

- **Policy tests:** a new harness. Plain SQL assertions or pgTAP; run in CI
  against a disposable Supabase branch/project. Every table and every role in
  the matrix, including the negative cases.
- **Hook tests:** call the hook function with a user id and assert the claims;
  no membership, disabled membership, multiple memberships.
- **Application integration:** the dashboard snapshot and the caller's
  `logCallOutcome` against the disposable database with a real JWT.
- **End-to-end:** two accounts, two tenants, cross-tenant reads and writes,
  anonymous key requests, and a caller attempting an owner-only mutation.
- **Regression:** every discovered leak gets a failing policy test before the
  policy change.

Prior art: `src/lib/data.test.ts` for units, `api/_invite.test.js` for route
validation, and the browser sweeps used during the build. No policy harness
exists yet; this ticket creates it.

## Out of Scope

- Multi-tenant switching inside one session; one active tenant per account.
- SSO, SCIM, 2FA enforcement (available, not enforced here).
- Billing, licensing and tenant suspension automation.
- The audit UI and audit retention (ticket 14).
- Storage bucket policies for documents (ticket 13).
- Data retention, deletion and export workflows.
- A permanent break-glass shared password. Any emergency access is a documented,
  time-boxed server-side action, not a public endpoint.

## Further Notes

- **Current exposure:** all public tables have `USING (true)` policies for
  `anon` and `authenticated`; `tenants`, `memberships` and `schema_migrations`
  have RLS disabled entirely. This is the first thing to fix.
- **Accounts are invited, not active.** The five links expire in one hour.
  The owner must accept before the dashboard flips to account mode.
- **The caller app is not deployed in account mode.** Its code is in the
  `keystone-2026-hardening` worktree. Enforcing RLS before it ships stops the
  callers.
- **The 58 pages have no JWT.** Their data layer must change before enforcement,
  or every page will show empty data.
- **Placeholder rows stay.** RLS hides them from anonymous requests; ticket 10
  removes them. This ticket does not delete any data.
- **Performance risk:** the dashboard counts multiple tables on load. Measure
  after enforcement; add composite indexes if the snapshot exceeds the budget.
- **The publishable key remains public.** That is its design. Its safety comes
  entirely from the absence of `anon` privileges and the correctness of every
  policy.
