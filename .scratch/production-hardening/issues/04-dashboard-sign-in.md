# 04: Dashboard sign-in with accounts and roles

**What to build:** The owner signs in to the dashboard with their own account,
sees their tenant's data, and is denied when the password is wrong. The shared
six-digit `DASHBOARD_PASSWORD` path is gone, and the role is available to the UI
and to server routes.

**Blocked by:** 01, 02.

**Status:** in progress — account mode built behind a flag, production still on the shared password (2026-11-20)

- [x] The sign-in card uses Supabase Auth when `VITE_AUTH_MODE=supabase`; the password is never stored in the app or the repo.
- [x] A wrong password shows an error. Rate limiting is Supabase Auth's built-in limit; not separately exercised.
- [x] The signed-in session resolves `sub`, `tenant_id` and `role` from the profile and membership.
- [x] The owner sees the six dashboard totals (verified 653 / 68 / 585 / 17 / 22 / 29 on live data). Cross-tenant isolation waits for 05.
- [x] Signing out ends the Supabase session; the legacy page cookie is cleared by `/api/logout`. (Static pages still use the legacy guard — ticket 08.)
- [ ] The old `/api/login` shared-password endpoint is removed from the deployment. (Kept as the default until ticket 02 accounts exist.)

## Implemented so far

- `VITE_AUTH_MODE=supabase` switches the dashboard to email/password via Supabase Auth; the default remains `legacy`.
- The authenticated client carries the user JWT on every data query; the session context resolves the profile and membership role.
- The sidebar shows the signed-in name and role; owners and admins enter, callers and viewers get a clear "use the caller app" screen.
- Sign-out clears the Supabase session and the legacy cookie.

## Evidence

- Disposable owner account created via SQL (password hash + identity), given an owner membership, then deleted.
- Real browser at 1440×900: email form, wrong password rejected, owner dashboard loaded six totals (653 / 68 / 585 / 17 / 22 / 29), sidebar name “QA Owner”, role “Owner”, session present, sign-out returned to the login and cleared the session.
- Legacy smoke on the default build still signs in with the shared password; the only failing assertion was a hardcoded “18 eager” in an ad-hoc script while live data now shows 17. No placeholder rows were touched.
- Cleanup verified: 0 QA profiles, 0 QA Auth users, 653 centres.

## Blocked on

- Ticket 02 accounts (five real emails).
- Ticket 05 for tenant isolation and ticket 08 for a server-checked page session.
- Cross-tenant visibility cannot be proven while RLS is open.
