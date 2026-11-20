# 03: Caller app sign-in with JWT writes

**What to build:** A caller signs in to the existing PWA with their own account,
stays signed in on their phone, and every status change is written with their
user JWT. The four-digit PIN becomes a local unlock after the first sign-in, not
the authentication factor.

**Blocked by:** 01, 02.

**Status:** ready-for-agent

- [ ] A caller signs in once with email and password (or an invite link), and the session survives a reload and a dropped connection.
- [ ] The PIN screen unlocks the already-signed-in device; a wrong PIN does not create a session and is rate-limited.
- [ ] Every write to centres, call logs and the review queue carries the caller's JWT and `auth.uid()` is present in the database.
- [ ] A caller can see their own hub's centres but receives no rows from another hub.
- [ ] The existing one-thumb dialer, notes and status flow still work on a phone.
- [ ] Signing out clears the device session and the local unlock.
