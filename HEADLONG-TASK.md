# Headlong task: finish the Keystone CRM hardening branch

You are working in `/work`, a clean clone of the Keystone CRM dashboard on
branch `headlong/complete` at commit `f6598c3`. Do not touch
`/home/munim/keystone-crm-dashboard-hardening` or any other checkout.

## What is done

A production-hardening plan with 8 tasks is nearly complete. Tasks 1–7 are
reviewed and clean. Task 8 (CI, Playwright smoke, security headers, rate
limits, `/api/health`, tenant onboarding/CSV scripts and runbooks) is
committed at `79ea48b`, with three small self-review edits carried in
`f6598c3`. Task 8 has **not** had its task review or the final whole-branch
review.

Read the plan and the ledger first:

- `docs/plans/2026-11-20-dashboard-hardening.md`
- `docs/specs/2026-11-20-production-hardening.md`
- `docs/specs/2026-11-20-rls-enforcement.md`
- `.scratch/production-hardening/README.md` and `issues/`
- `.superpowers/sdd/2026-11-20-dashboard-hardening/progress.md` (the ledger:
  rulings, fix rounds, and deferred minors)

## Your job

1. **Task 8 review.** Review `79ea48b` plus `f6598c3` against the Task 8
   section of the plan and tickets 15/16. Fix Critical/Important findings in
   one round; record minors for the final review.
2. **Whole-branch final review.** Review `02f921c..HEAD` against the plan,
   both specs and the tickets. Triage every deferred-minor line in the ledger
   and decide which must be fixed before merge. Do one fix wave, then a
   scoped re-review of that wave. Do not open a second wave.
3. **Write `HEADLONG-REPORT.md`** at `/work/HEADLONG-REPORT.md`: Task 8
   verdict, final-review findings, what you fixed, test evidence, what you
   deferred and why, and anything you refused to do.
4. Commit your work to `headlong/complete`. Leave the tree clean.

## Constraints

- **No push, merge, deploy, or migration apply.** The branch is local.
- **No live secrets.** `.env.local` has sentinel values only. Do not add real
  Supabase tokens or service keys anywhere.
- **Do not run the database harnesses** (`test:rls`, `test:attribution`,
  `test:storage`, `test:audit`): they need `SUPABASE_ACCESS_TOKEN`, which is
  absent, and must never touch production. Review their code and the reported
  past runs instead.
- **Leave placeholder rows and data alone.** Do not run ticket 10's deletion.
- Keep `npm test`, `npx tsc --noEmit`, `npm run build` and the 58-page build
  green. `npm run test:e2e` may be skipped without a preview URL.
- Work only in `/work`. Use the domain vocabulary in the docs.
- If a finding is load-bearing but you cannot fix it without a deploy or a
  live database, record it in `HEADLONG-REPORT.md` as an operator step rather
  than faking it.
