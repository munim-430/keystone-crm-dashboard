# 02: Accounts for existing users

**What to build:** The five people in the `users` table get real accounts they
can sign in with, and each is linked to a membership in the Keystone tenant.
No one signs in through the new accounts yet; the old PIN and shared-password
paths still work during the transition.

**Blocked by:** 01.

**Status:** ready-for-agent

- [ ] Each existing user has a Supabase Auth account and a membership row with the correct role and hub.
- [ ] An owner can invite a new person by email from a server route; the invite creates an Auth user and a membership.
- [ ] Invites expire and can be revoked.
- [ ] A user with no membership cannot read any domain table once RLS is on (verified in 05).
- [ ] No plaintext PIN remains in a table readable by the browser.
