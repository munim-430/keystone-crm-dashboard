# 01: Tenancy foundation

**What to build:** Every record belongs to a tenant, and every person is a member
of a tenant with a role. The Keystone tenant exists, all current rows are
backfilled to it, and the five existing users have memberships. Nothing visible
changes yet.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] A `tenants` table exists with a Keystone row (name, slug, status, settings).
- [ ] A `memberships` table maps users to tenants with `owner`, `admin`, `caller` or `viewer`.
- [ ] Every domain table has a non-null, indexed `tenant_id` referencing `tenants`.
- [ ] All 653 centres and every existing call log, review-queue row, student, candidate file, service, message, pipeline, card and document are backfilled to the Keystone tenant.
- [ ] A migration is idempotent and can be applied to staging and production.
- [ ] The existing apps still work unchanged (old auth and queries).
