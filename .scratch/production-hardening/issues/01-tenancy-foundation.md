# 01: Tenancy foundation

**What to build:** Every record belongs to a tenant, and every person is a member
of a tenant with a role. The Keystone tenant exists, all current rows are
backfilled to it, and the five existing users have memberships. Nothing visible
changes yet.

**Blocked by:** None (can start immediately).

**Status:** done (2026-11-20)

- [x] A `tenants` table exists with a Keystone row (name, slug, status, settings).
- [x] A `memberships` table maps users to tenants with `owner`, `admin`, `caller` or `viewer`.
- [x] Every domain table has a non-null, indexed `tenant_id` referencing `tenants`.
- [x] All 653 centres and every existing call log, review-queue row, student, candidate file, service, message, pipeline, card and document are backfilled to the Keystone tenant.
- [x] A migration is idempotent and can be applied to staging and production.
- [x] The existing apps still work unchanged (old auth and queries).

## Evidence

- Migration `supabase/migrations/20261120_01_tenancy_foundation.sql` applied through `npm run db:migrate`; a second run reports `skip`.
- One tenant: `keystone` / Keystone Overseas, with branding, corridors and fees in `settings`.
- Memberships: 1 owner, 1 admin, 3 callers, all active.
- `tenant_id` is present, non-null and indexed on all 14 tables; 653 centres, 5 users and all seeded module rows are backfilled.
- A caller-app style insert into `b2b_call_logs` with no `tenant_id` succeeded and received the Keystone tenant by default; the test row was deleted.
- Dashboard smoke test: sign-in, totals (653/68/585/18/22/28), eager filter and centre pop-up all still pass.
