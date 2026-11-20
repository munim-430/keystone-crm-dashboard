# 08: Server-checked session for the 58 admin pages

**What to build:** The 58 static admin pages require a server-verified page
session tied to the Supabase user and tenant. A signed-out visitor is redirected
to sign in; a member of another tenant is denied; the current client-side guard
is no longer the only check.

**Blocked by:** 04, 05.

**Status:** ready-for-agent

- [ ] A signed-in member exchanges their Supabase session for a short-lived, signed page cookie carrying `sub`, `tenant_id` and `role`.
- [ ] A page request without a valid cookie is redirected before any tenant data is fetched.
- [ ] A forged or expired cookie is rejected server-side.
- [ ] A member of tenant B cannot open tenant A's pages or receive its embedded configuration.
- [ ] Signing out clears the page cookie.
- [ ] The guard remains invisible to a signed-in user (no flash of hidden content).
