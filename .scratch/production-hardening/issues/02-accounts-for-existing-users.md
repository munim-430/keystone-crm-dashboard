# 02: Accounts for existing users

**What to build:** The five people in the `users` table get real accounts they
can sign in with, and each is linked to a membership in the Keystone tenant.
No one signs in through the new accounts yet; the old PIN and shared-password
paths still work during the transition.

**Blocked by:** 01.

**Status:** in progress — blocked on the five email addresses (2026-11-20)

- [ ] Each existing user has a Supabase Auth account and a membership row with the correct role and hub.
- [x] An owner can invite a new person by email from a server route; the invite creates an Auth user and a membership. (Route built and deployed; real invite waits for an email.)
- [ ] Invites expire and can be revoked.
- [ ] A user with no membership cannot read any domain table once RLS is on (verified in 05).
- [ ] No plaintext PIN remains in a table readable by the browser. (Ticket 05.)

## Implemented so far

- Migration `20261120_02_accounts.sql` adds `auth_user_id`, `email` and
  `invited_at`, unique indexes, and makes `pin` nullable.
- `POST /api/admin/invite` validates email, name, role and hub; creates the Auth
  user, profile and membership; returns a one-time invite link. No email is sent,
  so it works before SMTP is configured.
- `dryRun: true` validates without creating anything.
- Validation tests: 7 new cases; total suite 18 passing.
- Production: the route is deployed and a dry run returns 200; without a session
  it returns 401.

## Blocked on

The five real email addresses (owner, co-owner, three callers) and confirmation
that the four-digit PIN stays as a local unlock after the first sign-in. The
five Auth accounts cannot be created without them. The route is still gated by
the shared password until ticket 04 replaces it.
