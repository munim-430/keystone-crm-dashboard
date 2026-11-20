# 07: Roles and permissions

**What to build:** Owner, admin, caller and viewer each see and can do only what
their role allows, in both the UI and the server. A caller cannot open an
owner-only screen by typing its address, and cannot change a record outside
their assignment.

**Blocked by:** 04, 05.

**Status:** ready-for-agent

- [ ] The signed-in role is visible in the UI and drives navigation and actions.
- [ ] A caller sees only their hub's centres; an owner and admin see the whole tenant; a viewer sees data but no mutations.
- [ ] A caller attempting an owner-only route receives a denial from the server, not just a hidden button.
- [ ] Role changes take effect on the next request; a stale token cannot keep old privileges.
- [ ] A role change is impossible across tenant boundaries.
