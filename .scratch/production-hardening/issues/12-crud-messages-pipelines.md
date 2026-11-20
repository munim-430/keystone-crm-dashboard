# 12: Outreach messages and recruitment pipelines

**What to build:** A member can log an outreach message against a centre, open
the thread, and move a candidate card across the recruitment board. Every move
persists and is attributed to the person who made it.

**Blocked by:** 07, 10.

**Status:** ready-for-agent

- [ ] Logging a message on a centre writes one row with channel, direction, body and author, and appears in the thread.
- [ ] A conversation can be opened from the message log and from the centre record.
- [ ] A pipeline card can be created and moved between stages; the move survives a reload.
- [ ] A caller can log a message for their centres but cannot edit another caller's message.
- [ ] Invalid stage moves and empty messages are rejected with a clear error.
- [ ] Empty boards and empty threads explain the next action.
