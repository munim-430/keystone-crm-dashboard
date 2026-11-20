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
