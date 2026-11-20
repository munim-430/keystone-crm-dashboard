# 09: Branding and configuration provider

**What to build:** A tenant's name, logo, colours and corridors come from its
settings and drive the sign-in card, both sidebars, the page directory and the
document title. Keystone is the default tenant, not a constant in the source.

**Blocked by:** 06.

**Status:** ready-for-agent

- [ ] The sign-in card, React sidebar, 58-page sidebar and directory page render the tenant's logo and name from settings.
- [ ] A tenant with a different logo and name renders correctly without a code change.
- [ ] The favicon and browser title follow the tenant.
- [ ] Missing settings fall back to a neutral default, not to Keystone strings.
- [ ] A tenant cannot load another tenant's logo or settings.
