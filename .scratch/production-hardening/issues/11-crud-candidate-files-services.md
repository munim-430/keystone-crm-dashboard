# 11: Create, edit and delete candidate files and services

**What to build:** An owner or admin can create a candidate file, edit its stage,
fees and payment status, and delete it; can create and edit a service. A caller
can view but not change fees. Validation rejects impossible values.

**Blocked by:** 07, 10.

**Status:** ready-for-agent

- [ ] Creating a candidate file from the UI writes one row in the active tenant and shows it immediately.
- [ ] Stage, Stage 1, Stage 2 and payment status can be edited with validation (non-negative fees, known stages).
- [ ] Deleting asks for confirmation and removes the row; the list updates.
- [ ] A caller or viewer receives a server-side denial when attempting a fee change.
- [ ] Services can be created and edited with the same rules.
- [ ] The empty state explains what to create and links to the form.
