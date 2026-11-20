# Production hardening — ticket index

Spec: `docs/specs/2026-11-20-production-hardening.md`

Work the frontier: any ticket whose blockers are done. Numbers are in dependency
order, but parallel branches are expected.

```
01 Tenancy foundation
├── 02 Accounts for existing users
│   ├── 03 Caller app sign-in + JWT writes
│   └── 04 Dashboard sign-in
├── 05 RLS enforcement (needs 02, 03, 04)
│   ├── 06 Tenant-aware data access + config
│   │   └── 09 Branding/config provider
│   │       └── 10 Remove placeholder data + demo gating
│   │           ├── 11 CRUD: candidate files & services
│   │           ├── 12 CRUD: messages & pipelines
│   │           └── 13 Documents & storage
│   │               └── 14 Audit log
│   ├── 07 Roles & permissions
│   ├── 08 Page session guard
│   └── 15 CI, staging, monitoring
└── 16 Second tenant onboarding (needs 09, 11, 12, 13, 15)
```

Current P0 state before any ticket: the database is publicly readable and
writable with the publishable key, and the caller app still writes anonymously.
Do not put client data in the project until 05 lands.

## Order of first three

1. **01** — tenancy schema and backfill.
2. **02** — real accounts for the five existing users.
3. **03 + 04 in parallel** — caller app and dashboard sign-in.

Then 05 closes the public policies.
