# 16: Onboard a second tenant

**What to build:** A new client goes from an empty tenant to a working dashboard
without a code change: create the tenant, invite its owner, set its branding and
fee schedule, import its centres, and verify that neither tenant can see the
other.

**Blocked by:** 09, 11, 12, 13, 15.

**Status:** ready-for-agent

- [ ] An operator creates a tenant with a name, slug and settings.
- [ ] The client owner receives an invite, signs in, and sees an empty dashboard with the client's logo.
- [ ] A CSV of centres imports with validation and reports rejected rows.
- [ ] The client's corridors and fee schedule drive its candidate-file pages.
- [ ] A cross-tenant read of centres, candidate files, messages, pipelines and documents is denied in both directions.
- [ ] An onboarding checklist documents the steps and the time to first centre.
