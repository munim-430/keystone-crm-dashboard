# Dashboard production hardening — remaining implementation

Spec: `docs/specs/2026-11-20-production-hardening.md`
Focused RLS spec: `docs/specs/2026-11-20-rls-enforcement.md`
Tickets: `.scratch/production-hardening/issues/`

## Global Constraints

- Work only in this worktree. Do not push, merge, deploy or apply a migration to the production database.
- Ticket 05 policies are verified inside a transaction that is rolled back. Nothing is enabled in production by this plan.
- Leave placeholder rows alone (user instruction). Do not run the ticket 10 deletion.
- Do not modify `keystone-2026` from this worktree.
- Every task ends with `npm test`, `npx tsc --noEmit`, `npm run build`; the 58-page build must stay green.
- Tests assert observable behaviour: an anonymous query returns zero rows, a caller cannot read tenant B, a viewer cannot write.
- Use the existing vocabulary: tenant, membership, centre, caller, owner, admin, viewer, candidate file, service, outreach message, pipeline, document, audit event.

## Task 1: RLS policy migration and policy test harness (ticket 05)

Read `docs/specs/2026-11-20-rls-enforcement.md` and `.scratch/production-hardening/issues/05-rls-enforcement.md` first. They are the requirements.

Deliver:
- A versioned migration that adds the claim helpers, `hub_districts`, and the full policy matrix for every public table.
- Enables RLS on `tenants`, `memberships` and `schema_migrations` in the same migration that gives them policies.
- Revokes `anon` privileges and drops the permissive policies.
- A policy test harness that applies the migration inside `begin … rollback` and runs as anonymous, caller A, owner A and owner B with JWT claims. Assert every table's allow/deny matrix, including cross-tenant reads and viewer writes.
- Do not apply the migration to production. The harness proves it in the rollback transaction.

Acceptance:
- Anonymous reads and writes return zero rows / are rejected on every table.
- Owner A reads and writes tenant A; owner B cannot read tenant A.
- Caller A reads hub centres, updates an assigned centre, cannot update another caller's centre, cannot read fees or students.
- Viewer reads but cannot write.
- `tenants`, `memberships` and `schema_migrations` have RLS enabled and tests cover them.
- The harness exits non-zero on a failed assertion.

## Task 2: Tenant configuration endpoint and branding (tickets 06 and 09)

Read ticket 06 and 09. Deliver one authenticated endpoint returning the active tenant's name, logo, colours, corridors and fee schedule, and make the React shell, sign-in card, directory page and 58-page overlay consume it. No hardcoded Keystone brand strings in the surfaces. A settings change must show without a rebuild. Tests cover unauthenticated denial and cross-tenant denial.

## Task 3: Role-aware dashboard and static-page session (tickets 07 and 08)

Read tickets 07 and 08. Deliver role-aware navigation and server-side denials for owner/admin/caller/viewer, and a static-page guard based on the Supabase session. A caller typing an owner-only address is denied; a signed-out page redirects. Tests use two accounts and two tenants.

## Task 4: Candidate files and services CRUD (ticket 11)

Read ticket 11. Deliver create, edit and delete for candidate files and services with validation, role checks and empty states. Callers and viewers cannot change fees. Tests cover the happy path and each denial.

## Task 5: Outreach messages and recruitment pipelines (ticket 12)

Read ticket 12. Deliver message logging, conversation view and board moves with attribution and role checks. Tests cover creation, persistence and denial.

## Task 6: Documents and per-tenant storage (ticket 13)

Read ticket 13. Deliver upload, list, download and delete for tenant documents with size/type limits and tenant isolation. Tests cover upload, download, cross-tenant denial and deletion.

## Task 7: Append-only audit log (ticket 14)

Read ticket 14. Deliver the audit table, event writes for privileged changes, an owner/admin read view, and a rejection of update/delete. Tests cover event creation, immutability and tenant isolation.

## Task 8: CI, staging and second-tenant onboarding (tickets 15 and 16)

Read tickets 15 and 16. Deliver the GitHub Actions workflow, the staging/preview test target, the security-header/rate-limit configuration and the tenant onboarding/CSV import with isolation tests. No production deployment.
