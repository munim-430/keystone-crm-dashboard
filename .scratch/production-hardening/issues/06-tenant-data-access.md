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
