# 15: CI, staging and operational safety

**What to build:** A pull request runs type-check, unit tests, database policy
tests and the critical browser journeys against a preview deployment. Staging
has its own database, production has error tracking, uptime checks, backups and
security headers, and the project lives in a team account with a custom domain.

**Blocked by:** 05, 07, 08.

**Status:** ready-for-agent

- [ ] GitHub Actions runs type-check, unit tests, policy tests and Playwright journeys on every pull request; a red check blocks merge.
- [ ] The e2e suite runs against a Vercel preview with a disposable Supabase database, never production.
- [ ] Staging and production use separate Supabase projects (or branches) and separate environment variables.
- [ ] Error tracking captures a forced server and client error with the release and tenant context.
- [ ] Uptime checks alert on the sign-in and configuration endpoints.
- [ ] A database backup is restored into staging and verified.
- [ ] CSP, security headers and sign-in rate limits are enabled in production.
- [ ] The Vercel project is owned by a team account and serves a custom domain.
