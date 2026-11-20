# 02: Accounts for existing users

**What to build:** The five people in the `users` table get real accounts they
can sign in with, and each is linked to a membership in the Keystone tenant.
No one signs in through the new accounts yet; the old PIN and shared-password
paths still work during the transition.

**Blocked by:** 01.

**Status:** done for account creation and invitations (2026-11-20); PIN removal and RLS criteria tracked in ticket 05

- [x] Each existing user has a Supabase Auth account and a membership row with the correct role and hub (invited; password set on accept).
- [x] An owner can invite a new person by email from a server route; the invite creates an Auth user and a membership. (Five real invites generated; accept flow verified with a disposable account.)
- [x] Invites expire (Supabase, 1 hour). Revocation is done by deleting the Auth user in the Supabase dashboard; no dedicated revoke route yet.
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

## Five accounts created

| PIN | Person | Email | Role | Hub |
|---|---|---|---|---|
| 1001 | Hasibul Munim | munim@keystoneoverseasbd.com | owner | ALL |
| 1002 | Co-Owner | fahim@keystoneoverseasbd.com | admin | ALL |
| 3001 | Caller 1 | farhabi@keystoneoverseasbd.com | caller | CALLER_1 |
| 3002 | Caller 2 | antara@keystoneoverseasbd.com | caller | CALLER_2 |
| 3003 | Caller 3 | munimm247r@gmail.com | caller | CALLER_3 |

All five profiles are linked (`auth_user_id` set), all five memberships are
`invited`. One-time links expire in **1 hour** and are stored outside the repo at
`/home/munim/keystone-invite-links.txt` (mode 600). The accept page sets a
password and was verified end to end with a disposable profile: invite link →
`/accept-invite` → password set → password grant returns a session.

The dashboard stays on the shared password until the owner asks for
`VITE_AUTH_MODE=supabase`; the invitee sees a "password set" page in the meantime.
