# 06: Tenant-aware data access and configuration

**What to build:** The React app and the 58 admin pages read the active tenant's
settings and data through one configuration path. Changing a tenant's settings
in the database changes both surfaces without a rebuild, and tenant A never
receives tenant B's configuration.

**Blocked by:** 05.

**Status:** ready-for-agent

- [ ] One endpoint returns the active tenant's name, logo, colours, corridors and fee schedule to a signed-in member.
- [ ] The React shell and the 58-page overlay both consume that endpoint; no brand or Supabase project is hardcoded in either surface.
- [ ] Changing the logo or name in `tenants.settings` appears on reload without a deploy.
- [ ] An unauthenticated request to the configuration endpoint is rejected.
- [ ] A member of tenant B cannot obtain tenant A's configuration.
- [ ] The duplicated table queries in the React data module and the page overlay are consolidated behind one contract.

## Decisions (2026-11-20)

- The anonymous branding branch of `GET /api/tenant/config` reads `tenants`
  with the service-role client during the transition. RLS is authored but not
  applied, and the policy matrix deliberately has no anonymous `tenants`
  policy, so an anon-client read is impossible today. The branch is active-only,
  slug or single-active-tenant scoped, returns a whitelisted branding shape and
  accepts no caller-supplied filters. Replace it with a column-limited anon RPC
  when ticket 05 is applied.
- The legacy `ks_session` branch also uses the service role; the shared
  password is the credential during the transition.
