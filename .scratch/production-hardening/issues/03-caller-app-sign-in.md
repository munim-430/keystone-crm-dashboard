# 03: Caller app sign-in with JWT writes

**What to build:** A caller signs in to the existing PWA with their own account,
stays signed in on their phone, and every status change is written with their
user JWT. The four-digit PIN becomes a local unlock after the first sign-in, not
the authentication factor.

**Blocked by:** 01, 02.

**Status:** in progress — code in the `keystone-2026-hardening` worktree, not merged (2026-11-20)

- [x] A caller signs in once with email and password (or an invite link), and the session survives a reload. (Dropped-connection test still open.)
- [x] The PIN screen unlocks the already-signed-in device; a wrong PIN does not create a session. (Lockout after five tries is coded; not yet exercised.)
- [x] The code stamps call logs with `user_id` and centres with `assigned_to_user_id`; a write made with the signed-in session carried `auth.uid()`. (The status-button path itself did not produce a log in the test and needs a follow-up.)
- [ ] A caller can see their own hub's centres but receives no rows from another hub. (Waits for RLS in 05.)
- [ ] The existing one-thumb dialer, notes and status flow still work on a phone. (App loads with the caller card; disposition path unverified.)
- [ ] Signing out clears the device session and the local unlock. (Coded; not exercised.)

## What exists where

- Worktree: `/home/munim/keystone-2026-hardening`, branch `hardening/caller-auth`.
- The branch contains the current uncommitted caller-app work as a baseline commit, then the auth commit `411bc5a`. Nothing was pushed to `munim430-ai/keystone-2026`.
- New: `AuthGate`, account sign-in, profile/membership lookup, hashed local PIN with lockout, session persistence, `user_id` on call logs and `assigned_to_user_id` on centres.
- Legacy PIN mode remains the default (`VITE_AUTH_MODE=legacy`); the production caller app is unchanged.

## Evidence

- Disposable Supabase account created, confirmed, given a caller profile and membership, then deleted.
- Sign-in, wrong password, set PIN, confirm PIN, app load, reload → unlock, wrong PIN rejection and correct PIN unlock all passed in a real browser at 430×900.
- The authenticated session inserted a `b2b_call_logs` row with `user_id` equal to the Auth user; deleted afterwards.
- Cleanup verified: zero QA profiles, zero QA Auth users, zero QA centres; `center-0098` still `new`; 653 centres.

## Blocked on

- Ticket 02's five real accounts (still needs their emails) before the flag can be flipped in production.
- Ticket 05 for hub isolation; RLS is still open, so "caller sees only their hub" is a UI filter, not a database guarantee.
- A follow-up on the disposition button: it did not create a call log in the test (the direct session write did). The app may be taking the legacy `b2b_centers` branch or the batch lease may exclude the test centre; needs a focused check before completion.
