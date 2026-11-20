# Onboard a tenant

This is the operator checklist for ticket 16: an empty tenant becomes a working
dashboard for a client owner, with its own branding, corridors, fees and
centres, without a code change.

Target: **the first centre is visible in the client's dashboard within 30
minutes of starting**, including 5–10 minutes for the owner to accept the
invite. If the CSV is ready and the owner is at the keyboard, 15 minutes is
realistic.

Use staging first. Production runs the same commands against production
credentials, with a second person confirming the slug and name before the
non-dry run.

## 0. Preconditions

- The staging project has migrations 01–06 applied and the custom access-token
  hook enabled (see `docs/runbooks/staging.md`).
- The tenant slug is chosen and written down: lowercase letters, digits and
  single hyphens, 3–40 characters. It is permanent; do not reuse a slug.
- The owner's email address is confirmed. The owner must not already have a
  Supabase Auth account in this project.
- Brand assets are reachable. A `/brand/<file>` path must already exist in the
  deployment's `public/brand/` **and be deployed**; otherwise use an `https://`
  URL. The script writes settings, not image files.
- The CSV uses the columns in section 5.

## 1. Checklist (copy into the ticket)

- [ ] Slug, display name and owner email confirmed with the client.
- [ ] Settings JSON reviewed (brand, logo path/URL, corridors, fees, contact).
- [ ] Hub territory JSON reviewed, or deliberately empty.
- [ ] `--dry-run` output checked; slug is not an existing tenant.
- [ ] Tenant created; action link forwarded once to the owner.
- [ ] Owner accepted the invite, set a password, and signed in.
- [ ] Owner sees the client logo, the client brand and an empty dashboard.
- [ ] `/api/tenant/config` for that owner returns the client corridors and fees.
- [ ] CSV dry-run reviewed; rejected lines fixed or accepted.
- [ ] CSV imported; accepted/rejected counts recorded.
- [ ] First centre visible in Centers and counted on the dashboard.
- [ ] Candidate-file form shows the client corridors and fee defaults.
- [ ] Two-tenant isolation check passed (section 7).
- [ ] Tenant slug and deployment pins recorded in the operator register.

## 2. Credentials in the shell

Use the staging project and its service-role key. Read the key without echoing
it and without putting it in shell history:

```bash
export SUPABASE_URL="https://<staging-ref>.supabase.co"
read -r -s SUPABASE_SERVICE_ROLE_KEY; export SUPABASE_SERVICE_ROLE_KEY
export ONBOARDING_SITE_URL="https://<staging-origin>"
```

Never paste the service key, the action link or a password into the ticket.
The script prints the action link because the owner must forward it; treat that
link as a one-time credential.

The script does not read a project ref at all. It talks only to `SUPABASE_URL`,
so setting the wrong URL is the dangerous mistake: confirm the host before the
non-dry run.

## 3. Settings file

`acme.settings.json` (all keys are optional except the brand/legal names, which
default to `--name`):

```json
{
  "brandName": "Acme Academy",
  "legalName": "Acme Overseas Ltd",
  "logo": "/brand/acme.png",
  "mark": "/brand/acme-mark.png",
  "favicon": "/brand/acme.ico",
  "primaryColor": "#123ABC",
  "corridors": ["Germany", "Poland"],
  "stage1Fee": 25000,
  "stage2Fee": 150000,
  "currency": "BDT",
  "contact": {
    "phone": "+8801700000000",
    "email": "hello@acme.example",
    "address": "1 Example Road, Dhaka"
  }
}
```

Rules enforced by the script:

- `primaryColor` is `#RRGGBB`; `currency` is three uppercase letters.
- A logo/mark/favicon is a root-relative path or an `https://` URL, never a
  `javascript:` URL.
- Fees are non-negative numbers, or `null` to leave them unset.
- Corridors are unique strings; an unknown key is an error, not a silent
  omission. This is deliberate: a typo such as `corridor` would otherwise leave
  the client with the neutral defaults.
- The neutral default has no logo, no corridors, no fees and a neutral blue
  (`#2D6CDF`). It never inherits Keystone's name, corridors or fees.

## 4. Create the tenant

Dry run first. It reads the tenant table to check the slug, and prints only the
planned writes:

```bash
node scripts/onboard-tenant.mjs \
  --slug acme \
  --name "Acme Academy" \
  --owner-email owner@acme.example \
  --owner-name "Acme Owner" \
  --settings ./acme.settings.json \
  --hubs ./acme.hubs.json \
  --dry-run
```

Expected output ends with `DRY RUN — no writes were made.` and five planned
lines (tenant, settings, owner invite, hub rows, default pipeline). If the slug
already exists the script stops and names `--update-settings`; it does not
touch the existing tenant.

Run it for real by removing `--dry-run`:

```bash
node scripts/onboard-tenant.mjs \
  --slug acme \
  --name "Acme Academy" \
  --owner-email owner@acme.example \
  --owner-name "Acme Owner" \
  --settings ./acme.settings.json \
  --hubs ./acme.hubs.json
```

The script:

1. refuses an existing slug (or, with `--update-settings`, replaces **only**
   that tenant's settings and touches no owner, hub or pipeline row; the update
   run still requires the same arguments, and the owner/hub values are ignored);
2. creates the Supabase Auth invite first, so an email that already has an
   account fails before any tenant row exists;
3. inserts the tenant (`status = active`), the owner profile, an owner
   membership with status `invited`, the hub-district rows and one real
   `Recruitment` pipeline (`is_placeholder = false`) so the board is usable;
4. prints the tenant id, the owner email and a one-time action link;
5. on a failure after the invite, removes the half-created rows and the Auth
   user, then reports the original error.

No email is sent. Forward the action link to the owner over the agreed channel.
If no link is printed, configure the project's Site URL or pass
`--site-url https://<origin>`.

`acme.hubs.json` accepts either shape:

```json
{ "CALLER_1": ["Cumilla", "Feni"], "CALLER_2": ["Rajshahi"] }
```

```json
[
  { "hub": "CALLER_1", "district": "Cumilla" },
  { "hub": "CALLER_2", "district": "Rajshahi" }
]
```

The owner is `ALL`; hubs only matter when the client adds callers. A duplicate
hub/district pair is an error.

## 5. Owner acceptance

1. The owner opens the invite link, sets a password (at least 8 characters) and
   signs in.
2. The dashboard shows the client's logo and brand, an empty centre list and an
   empty pipeline board. A new tenant has no placeholder rows.
3. The owner's role badge reads `Owner`.
4. If this tenant has its own deployment, set `TENANT_SLUG`,
   `PAGE_TENANT_ID` and `VITE_TENANT_SLUG` in that deployment's environment and
   redeploy. No source change is needed. Do not set `TENANT_SLUG` on a shared
   multi-tenant staging deployment: signed-in members carry their tenant in the
   token, and the signed-out card falls back to the neutral brand unless
   `VITE_TENANT_SLUG` pins one. Per-tenant sign-in branding needs a deployment
   (or build) per tenant; the server's `?slug=` option is for API checks, not
   the React card.

Acceptance for the owner session:

```bash
curl -s "https://<origin>/api/tenant/config?slug=acme"
# mode "public"; only slug, name and branding. No corridors, fees or contact.

curl -s -H "Authorization: Bearer <owner-access-token>" \
  "https://<origin>/api/tenant/config"
# mode "member"; tenant.id is the new tenant; role "owner";
# corridors and fees are the client's, not Keystone's.
```

Do not keep the access token. Sign out of the browser when finished.

## 6. Import the centres

The CSV header (order does not matter; extra columns are reported and ignored):

| Column | Required | Rule |
| --- | --- | --- |
| `name` | yes | 1–160 characters; a quoted comma or newline is allowed |
| `district` | yes | 1–100 characters |
| `phone` | no | `+`, digits, spaces, brackets and hyphens |
| `url` | no | `http://` or `https://` only |
| `status` | no | `new` (default), `eager`, `follow_up`, `cold`, `rejected`, `partnered`; `follow-up`/`followup` are accepted |
| `priority` | no | `High`, `Medium` (default), `Low` |

Example:

```csv
name,district,phone,url,status,priority
"Acme, Dhanmondi",Dhaka,+8801700000000,https://acme.example,eager,High
Acme Feni,Feni,,,follow_up,Low
```

Dry run:

```bash
node scripts/import-centres.mjs --tenant acme --file ./acme-centres.csv --dry-run
```

Expected: `Accepted: N`, `Rejected: M`, and one line per rejected row with the
physical CSV line number and every reason. Duplicate rows inside the file are
rejected against the first occurrence; rows that already exist for this tenant
are rejected case-insensitively on name + district. Nothing is written.

Then run without `--dry-run`:

```bash
node scripts/import-centres.mjs --tenant acme --file ./acme-centres.csv
```

The rows are inserted into `b2b_partners` with the resolved tenant id. That is
the table the React dashboard and the 58 pages read, so the first centre shows
up immediately. `b2b_partners` has no `is_placeholder` column: the placeholder
convention belongs to the seeded `ks_*` modules. An imported centre is a real
row. A partial import is valid: the accepted rows land and the operator fixes
the rejected lines. If a later retry sends the whole original file, the
already-inserted rows are rejected as existing; re-run only the fixed lines.

Verify in the browser: Centers shows the imported rows, the dashboard totals
move, and the pipeline board has the `Recruitment` pipeline. Open
**Candidates → New** and confirm the corridor suggestions and the stage-1 /
stage-2 fee defaults are the client's settings, not Keystone's.

## 7. Two-tenant isolation check

The authoritative check is the RLS matrix, which runs two disposable tenants and
tries to read and write across them as owner, admin, caller and viewer:

```bash
SUPABASE_PROJECT_REF=<staging-ref> npm run test:policy
```

It must pass `test-rls`, `test-attribution`, `test-storage` and `test-audit`.
This is the same matrix CI runs on the nightly schedule.

Corroborate with the two real tenants, without looking at SQL as the service
role:

1. As tenant A's owner, create or note a uniquely named centre in a specific
   district (for example `Isolation Probe A`). Also note one candidate file,
   one outreach message, one pipeline and one document owned by A.
2. Sign out and sign in as tenant B's owner. Search Centers for
   `Isolation Probe A`: zero rows. Open Candidates, Messages, Pipelines and
   Documents: none of A's rows appears.
3. Reverse it: create `Isolation Probe B` as B, sign in as A, confirm zero
   rows. Both directions must fail closed.
4. Delete the probe rows from each tenant (or leave the centres and mark them
   clearly as test data; the audit log keeps the history).

The browser uses the user's JWT, not the service key, so a page that shows the
other tenant's row is a real policy failure, not a UI filter that can be
bypassed. Record the result in the ticket.

## 8. Time to first centre

| Phase | Expected elapsed |
| --- | --- |
| Confirm slug/name/owner and review settings | 5 min |
| Dry run and create the tenant | 2 min |
| Owner accepts the invite and signs in | 5–10 min |
| Prepare CSV, dry run, fix rejected lines | 5 min |
| Import and verify the first centre | 2 min |
| **Empty tenant to first centre** | **20–30 min** |
| **Valid CSV in hand to first centre** | **10–15 min** |

The long pole is the owner's invite acceptance, not the software. Send the
action link before preparing the CSV so both happen in parallel.

## 9. If onboarding must be undone

Before the owner accepts the invite, the script's best-effort cleanup has
already removed a failed half-created tenant. To remove a tenant created with
the wrong details, and only while it has no real activity:

1. Delete the Auth user in **Authentication → Users** (the profile id equals the
   Auth user id).
2. Delete the tenant's rows in dependency order through the SQL editor, with
   the slug written out explicitly:

   ```sql
   -- Replace 'acme' deliberately; never paste a tenant id from another tenant.
   delete from public.ks_documents
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.ks_pipeline_cards
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.ks_pipelines
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.ks_outreach_messages
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.ks_candidate_files
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.ks_services
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.b2b_call_logs
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.proposal_review_queue
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.student_call_logs
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.b2b_students
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.students
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.b2b_partners
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.hub_districts
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.memberships
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.users
     where tenant_id = (select id from public.tenants where slug = 'acme');
   delete from public.tenants where slug = 'acme';
   ```

3. If the tenant has already produced audit events (a sign-in or any change),
   do not delete it. Set `tenants.status = 'suspended'` instead so the history
   and the append-only audit trail stay intact.

A concurrent owner session may still hold a page cookie for up to 10 minutes;
the config and data calls re-read the membership, so a deleted membership
denies before the cookie expires.
