# 14: Append-only audit log

**What to build:** Every privileged change records who did it, in which tenant,
what changed, and when. An owner or admin can read the history; nobody can edit
or delete an event.

**Blocked by:** 11, 12, 13.

**Status:** ready-for-agent

- [ ] Status changes, fee edits, role changes, deletions and document uploads each produce an audit event with actor, tenant, target, before and after.
- [ ] The audit table rejects updates and deletes for every role, including the owner.
- [ ] An owner can filter the log by person, date and record.
- [ ] A cross-tenant request returns no events.
- [ ] The event survives a transaction rollback of the business change only when the change committed (no phantom events).
- [ ] The audit page is reachable from the admin navigation.

## Decisions

- **Clients have no write privilege at all.** `anon` and `authenticated` are
  revoked, then `authenticated` is granted SELECT only. This is stronger than
  the ticket's "zero rows" phrasing: an owner's UPDATE is refused with 42501
  before RLS is considered. The harness also grants UPDATE/DELETE temporarily
  inside the transaction to prove the policy layer alone returns zero rows,
  then revokes the grant again. A privileged `postgres`/`service_role` writer
  bypasses RLS, so the `before update or delete` trigger is what refuses it
  with 42501. TRUNCATE has no row trigger, so it is revoked from `service_role`
  too.
- **The event writer is one security-definer function for six tables.** The
  tenant comes from `public.current_tenant_id()` and falls back to the written
  row's tenant only when a direct server write carries no claim; the actor is
  always `public.current_profile_id()` and the role always
  `public.current_member_role()`. The row and the client never choose the
  actor.
- **Two action names extend the brief's list because the trigger coverage
  requires them.** `ks_services` fires on insert/update/delete, so
  `service.created` and `service.deleted` join `service.updated`; the
  `b2b_partners` trigger also watches assignment and lease columns, so a
  non-status change is `centre.assignment_changed` while a status move stays
  `centre.status_changed`.
- **The transitional `assigned_caller_pin` is redacted like `users.pin`.** The
  b2b trigger needs to notice a PIN change, but the before/after snapshot must
  not store a credential. `public.audit_redact()` removes `pin`, `auth_user_id`
  and `assigned_caller_pin` from every snapshot.
- **The actor is a historical snapshot, not a foreign key.** `actor_user_id`
  has no FK to `public.users` and `actor_name` is captured from
  `public.users.name` at write time. An `ON DELETE SET NULL` would be an
  internal UPDATE on the append-only table, so the guard would block deleting
  any profile that appears in the log. Keeping the id and the captured name
  lets the profile be deleted while the attribution survives; the actor filter
  works by id and by name. The tenant FK stays `on delete restrict`, so tenant
  offboarding needs an explicit archival step.
- **The table and its select policy live in migration 06.** Migration 03's
  conditional block is a no-op in name order; the policy name matches that
  block so a database that already has the table does not end up with two
  select policies. Migration 03 is not modified.
