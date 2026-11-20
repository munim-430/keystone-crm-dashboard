# 04: Dashboard sign-in with accounts and roles

**What to build:** The owner signs in to the dashboard with their own account,
sees their tenant's data, and is denied when the password is wrong. The shared
six-digit `DASHBOARD_PASSWORD` path is gone, and the role is available to the UI
and to server routes.

**Blocked by:** 01, 02.

**Status:** ready-for-agent

- [ ] The sign-in card uses Supabase Auth; the password is never stored in the app or the repo.
- [ ] A wrong password shows an error and is rate-limited after repeated failures.
- [ ] The signed-in session carries `sub`, `tenant_id` and `role`.
- [ ] The owner sees the six dashboard totals from their tenant; a member of another tenant sees only theirs.
- [ ] Signing out ends the Supabase session and the page cookie.
- [ ] The old `/api/login` shared-password endpoint is removed from the deployment.
