# 05: RLS enforcement and public-write shutdown

**What to build:** Anonymous requests can no longer read or write any table. A
signed-in member can read and write only their tenant's rows, and only where
their role allows. The policy suite proves it for anonymous, caller A, owner A
and owner B.

**Blocked by:** 02, 03, 04.

**Spec:** `docs/specs/2026-11-20-rls-enforcement.md` (draft for approval).

**Status:** ready-for-agent

- [ ] Anonymous reads and writes are denied on every table, including `users` and the five `ks_*` tables.
- [ ] A member of tenant A cannot read or write a row of tenant B on any table.
- [ ] A caller can update only their assigned centres and their own call logs; an owner can update all rows in the tenant.
- [ ] `users.pin` is removed or stored as a non-readable hash; a table dump exposes no usable credential.
- [ ] A policy test suite runs as the four identities and fails on any regression.
- [ ] The caller app and the dashboard both work with RLS on.

## Spec decisions to confirm

- One active tenant per account for this ticket; multi-tenant switching later.
- Claims come from a custom access token hook (`tenant_id`, `role`, `hub`).
- A `hub_districts` reference table enforces caller territories in the database.
- Policy tests run as anonymous, caller A, owner A and owner B against a
  disposable database.
- The 58 admin pages must switch to the authenticated Supabase client before
  enforcement, or they will show empty data.
