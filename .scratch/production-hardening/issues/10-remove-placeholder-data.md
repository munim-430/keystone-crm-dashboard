# 10: Remove placeholder data and gate demo seeds

**What to build:** Production contains no invented rows. The five module pages
show honest empty states until real records exist, and seeding is possible only
for a `demo` tenant behind an explicit environment flag.

**Blocked by:** 05, 09.

**Status:** ready-for-agent

- [ ] Every `is_placeholder = true` row is deleted from production.
- [ ] The dashboard totals and the 58 admin pages reflect only real records.
- [ ] The module pages show empty states with a create action, not fake rows.
- [ ] A seed script refuses to run in production unless `ALLOW_DEMO_SEED=1` and the target tenant is `demo`.
- [ ] The removal is verified by a query that returns zero placeholder rows.
