-- 03 — Row-level security enforcement.
--
-- Replaces every permissive policy in the public schema with the matrix in
-- docs/specs/2026-11-20-rls-enforcement.md. After this file the database is the
-- security boundary: a request sees only its tenant, and only where its
-- membership role allows.
--
-- Claim names: tenant_id, member_role, hub.
--
--   The spec calls the membership role claim "role". A JWT's top-level role
--   claim is reserved by Supabase/PostgREST for the database role
--   (anon/authenticated/service_role): auth.role() reads it and PostgREST uses
--   it to SET ROLE. Writing "owner" there would make every request fail with
--   "role owner does not exist". The hook therefore writes "member_role", and
--   every policy reads it through public.current_member_role(). No policy reads
--   a tenant id or role from a request body, query string or header.
--
-- Idempotent. The migration runner wraps this file in a transaction. Do not
-- apply it before both apps send the user's JWT: enforcement hides every row
-- from a request that has no tenant claim.
--
-- Rollback: this file deliberately ships no permissive down-migration. To
-- reverse enforcement, restore the pre-migration backup, or run the inverse in
-- a transaction: drop the guard triggers and functions and the rls_* policies,
-- restore the previous policy set and grants, and disable RLS on the tenancy
-- layer. Never recreate a permanent USING (true) fallback.

-- ---------------------------------------------------------------------------
-- 1. Claim helpers
-- ---------------------------------------------------------------------------

-- The only place that decides the current tenant. Stable, so a policy wrapped
-- in (select ...) evaluates it once per query rather than once per row.
create or replace function public.current_tenant_id()
returns uuid
language sql
stable
as $$
  select nullif(auth.jwt() ->> 'tenant_id', '')::uuid
$$;

comment on function public.current_tenant_id() is
  'Tenant from the signed JWT claim. Null when the account has no active membership; every policy then denies.';

create or replace function public.current_member_role()
returns text
language sql
stable
as $$
  select nullif(auth.jwt() ->> 'member_role', '')
$$;

comment on function public.current_member_role() is
  'Membership role from the signed JWT claim: owner, admin, caller or viewer. Read through this seam, never a raw claim name.';

create or replace function public.current_hub()
returns text
language sql
stable
as $$
  select nullif(auth.jwt() ->> 'hub', '')
$$;

comment on function public.current_hub() is
  'Caller hub from the signed JWT claim. The hub_districts mapping turns it into a district list.';

-- The profile id is the app-facing identity. Auth account ids and profile ids
-- are different UUIDs in production, so a policy must never compare a profile
-- column with auth.uid() directly. Security definer: resolving the caller's own
-- profile must not depend on the users policy, and this avoids a recursive RLS
-- lookup.
create or replace function public.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id
  from public.users u
  where u.auth_user_id = auth.uid()
  order by u.created_at asc
  limit 1
$$;

comment on function public.current_profile_id() is
  'The public.users profile for the signed-in Auth account. RLS comparisons on assignment and attribution columns use this id.';

-- Transitional: the legacy caller app writes assigned_caller_pin. Removed once
-- every caller is on an account and users.pin is dropped.
create or replace function public.current_caller_pin()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.pin
  from public.users u
  where u.auth_user_id = auth.uid()
  order by u.created_at asc
  limit 1
$$;

comment on function public.current_caller_pin() is
  'Transitional PIN fallback for centre writes made by the legacy caller app. Drop with users.pin.';

revoke all on function public.current_tenant_id() from public;
revoke all on function public.current_member_role() from public;
revoke all on function public.current_hub() from public;
revoke all on function public.current_profile_id() from public;
revoke all on function public.current_caller_pin() from public;

grant execute on function public.current_tenant_id() to authenticated, service_role;
grant execute on function public.current_member_role() to authenticated, service_role;
grant execute on function public.current_hub() to authenticated, service_role;
grant execute on function public.current_profile_id() to authenticated, service_role;
grant execute on function public.current_caller_pin() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Custom access-token hook
-- ---------------------------------------------------------------------------

-- Supabase Auth calls this on every token issue and refresh. It reads the
-- account's oldest active membership and copies tenant, role and hub into the
-- claims. An account with no active membership gets no tenancy claims, which
-- means every policy denies it.
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  claims jsonb := coalesce(event -> 'claims', '{}'::jsonb);
  membership record;
begin
  select m.tenant_id, m.role, u.hub
    into membership
  from public.memberships m
  join public.users u on u.id = m.user_id
  where u.auth_user_id = (event ->> 'user_id')::uuid
    and m.status = 'active'
  order by m.created_at asc, m.id asc
  limit 1;

  if membership.tenant_id is null then
    -- No active membership: remove any stale tenancy claims.
    claims := claims - 'tenant_id' - 'member_role' - 'hub';
  else
    claims := jsonb_set(claims, '{tenant_id}', to_jsonb(membership.tenant_id), true);
    claims := jsonb_set(claims, '{member_role}', to_jsonb(membership.role), true);
    claims := jsonb_set(claims, '{hub}', to_jsonb(membership.hub), true);
  end if;

  return jsonb_set(event, '{claims}', claims, true);
end;
$$;

comment on function public.custom_access_token_hook(jsonb) is
  'Adds tenant_id, member_role and hub to the access token. The oldest active membership wins; no active membership means no tenancy claims.';

revoke all on function public.custom_access_token_hook(jsonb) from public;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;

-- ---------------------------------------------------------------------------
-- 3. Caller hub reference data
-- ---------------------------------------------------------------------------

-- The hub-to-district mapping is data, not code. A caller read policy joins it
-- so moving a district between hubs is a row update, not a policy deploy.
create table if not exists public.hub_districts (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  hub text not null,
  district text not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, hub, district)
);

comment on table public.hub_districts is
  'Read-only hub territory: which districts a caller hub covers. Seeded from the caller app''s three hub lists.';
comment on column public.hub_districts.hub is
  'Caller hub identifier carried in the JWT hub claim, for example CALLER_1.';
comment on column public.hub_districts.district is
  'District spelling as stored on b2b_partners.district and b2b_centers.district.';

insert into public.hub_districts (tenant_id, hub, district) values
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Cumilla'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Feni'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Noakhali'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Brahmanbaria'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Chandpur'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Laxmipur'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'CoxsBazar'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Moulvibazar'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Habiganj'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Sunamganj'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Kishoreganj'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Mymensingh'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Jamalpur'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Sherpur'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_1', 'Netrokona'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Rajshahi'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Bogura'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Pabna'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Sirajganj'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Natore'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Naogaon'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Joypurhat'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Rangpur'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Dinajpur'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Thakurgaon'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Nilphamari'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Gaibandha'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Panchagarh'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Kurigram'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_2', 'Lalmonirhat'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Khulna'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Kushtia'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Jashore'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Jhenaidah'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Bagerhat'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Narail'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Chuadanga'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Satkhira'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Magura'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Barishal'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Madaripur'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Gopalganj'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Pirojpur'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Shariatpur'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Bhola'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Faridpur'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Barguna'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Patuakhali'),
  ('00000000-0000-0000-0000-000000000001', 'CALLER_3', 'Tangail')
on conflict (tenant_id, hub, district) do nothing;

alter table public.hub_districts enable row level security;

-- The reference table is read-only to clients; the service role seeds it.
-- Its select policy is created in section 5, after the old policy set is
-- dropped, so a re-run cannot leave the table enabled without a policy.
revoke insert, update, delete, truncate, references, trigger on public.hub_districts from authenticated;
grant select on public.hub_districts to authenticated;

-- Policy predicates on the tenancy layer and caller territories read these.
create index if not exists memberships_user_status_idx on public.memberships (user_id, status);

-- ---------------------------------------------------------------------------
-- 4. Remove the old policy set
-- ---------------------------------------------------------------------------

-- Drop this migration's rls_* policy names and every permissive
-- USING (true) / WITH CHECK (true) policy in the schema. This file owns the
-- rls_ prefix; later migrations use their own names and are left alone.
do $$
declare
  p record;
begin
  for p in
    select policyname, schemaname, tablename
    from pg_policies
    where schemaname = 'public'
      and (
        policyname like 'rls\_%'
        or (qual = 'true' and ('anon' = any (roles) or 'authenticated' = any (roles) or 'public' = any (roles)))
        or (with_check = 'true' and ('anon' = any (roles) or 'authenticated' = any (roles) or 'public' = any (roles)))
      )
  loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Policy matrix
-- ---------------------------------------------------------------------------

-- hub_districts: read-only reference data, scoped to the member's tenant.
create policy rls_hub_districts_select_tenant on public.hub_districts
for select to authenticated
using (tenant_id = (select public.current_tenant_id()));

-- tenants: any member reads their own tenant; only the owner changes it.
create policy rls_tenants_select_member on public.tenants
for select to authenticated
using (id = (select public.current_tenant_id()));

create policy rls_tenants_update_owner on public.tenants
for update to authenticated
using (
  id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'owner'
)
with check (
  id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'owner'
);

-- memberships: owner manages the tenant; admin manages everything except an
-- owner row and except granting the owner role. Callers and viewers see their
-- own membership only.
create policy rls_memberships_select_staff on public.memberships
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

create policy rls_memberships_select_self on public.memberships
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and user_id = (select public.current_profile_id())
);

create policy rls_memberships_manage_owner on public.memberships
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'owner'
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'owner'
  and exists (
    select 1 from public.users u
    where u.id = user_id
      and u.tenant_id = (select public.current_tenant_id())
  )
);

create policy rls_memberships_manage_admin on public.memberships
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'admin'
  and role <> 'owner'
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'admin'
  and role <> 'owner'
  and exists (
    select 1 from public.users u
    where u.id = user_id
      and u.tenant_id = (select public.current_tenant_id())
  )
);

-- users: staff see the tenant directory, callers and viewers see themselves,
-- a caller edits their own profile without moving tenant or auth identity.
create policy rls_users_select_staff on public.users
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

create policy rls_users_select_self on public.users
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and auth_user_id = (select auth.uid())
);

-- A caller may edit their own contact fields. The hub and the transitional PIN
-- are pinned to the current token values: the access-token hook reads
-- users.hub on refresh, so a free hub edit would let a caller grant themselves
-- another territory.
create policy rls_users_update_self on public.users
for update to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and auth_user_id = (select auth.uid())
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and auth_user_id = (select auth.uid())
  and hub = (select public.current_hub())
  and pin is not distinct from (select public.current_caller_pin())
);

-- The owner manages every profile. An admin manages profiles in the tenant
-- except a profile that carries an owner membership: an admin must not be able
-- to rewrite the owner's account link, PIN or profile out from under the
-- owner. The auth_user_id/PIN columns are pinned by the guard trigger below,
-- because row policies cannot compare OLD and NEW columns.
create policy rls_users_manage_owner on public.users
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'owner'
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'owner'
);

-- The admin policy is split by command on purpose. A FOR ALL policy's USING
-- expression also applies to SELECT; if it queried memberships, the memberships
-- policy's "profile belongs to this tenant" check would query users and recurse.
create policy rls_users_manage_admin_insert on public.users
for insert to authenticated
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'admin'
  and not exists (
    select 1 from public.memberships m
    where m.tenant_id = users.tenant_id
      and m.user_id = users.id
      and m.role = 'owner'
  )
);

create policy rls_users_manage_admin_update on public.users
for update to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'admin'
  and not exists (
    select 1 from public.memberships m
    where m.tenant_id = users.tenant_id
      and m.user_id = users.id
      and m.role = 'owner'
  )
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'admin'
  and not exists (
    select 1 from public.memberships m
    where m.tenant_id = users.tenant_id
      and m.user_id = users.id
      and m.role = 'owner'
  )
);

create policy rls_users_manage_admin_delete on public.users
for delete to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'admin'
  and not exists (
    select 1 from public.memberships m
    where m.tenant_id = users.tenant_id
      and m.user_id = users.id
      and m.role = 'owner'
  )
);

-- Only an owner (or a service-role server function with no membership claim)
-- may link an Auth account or set a PIN. This closes the two-step escalation
-- where an admin nulls their own auth_user_id and then points the owner
-- profile at their own Auth account. It also keeps the legacy PIN, which is a
-- caller write key in the transition, out of an admin's reach.
create or replace function public.guard_user_credentials()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role text := public.current_member_role();
begin
  if actor_role is null or actor_role = 'owner' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.auth_user_id is distinct from old.auth_user_id then
      raise exception 'only an owner can change a profile account link' using errcode = '42501';
    end if;
    if new.pin is distinct from old.pin then
      raise exception 'only an owner can change a profile PIN' using errcode = '42501';
    end if;
  elsif tg_op = 'INSERT' then
    if new.auth_user_id is not null or new.pin is not null then
      raise exception 'only an owner can create a profile account link or PIN' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

comment on function public.guard_user_credentials() is
  'Pins users.auth_user_id and users.pin for non-owner clients; an admin cannot rewrite an account link or PIN.';

drop trigger if exists users_guard_credentials on public.users;
create trigger users_guard_credentials
before insert or update on public.users
for each row execute function public.guard_user_credentials();

-- b2b_partners: staff and viewers read the tenant; a caller reads the districts
-- in their hub plus the centres assigned to them, and updates a centre assigned
-- to them. Assignment is the write authority: an owner can assign a centre
-- outside the caller's hub, and the caller must still see and work it. Claiming
-- unassigned or expired work is limited to the caller's hub, which is what the
-- batch lease does.
create policy rls_b2b_partners_select_staff on public.b2b_partners
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin', 'viewer')
);

create policy rls_b2b_partners_select_caller on public.b2b_partners
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and (
    assigned_to_user_id = (select public.current_profile_id())
    or assigned_caller_pin = (select public.current_caller_pin())
    or exists (
      select 1 from public.hub_districts hd
      where hd.tenant_id = b2b_partners.tenant_id
        and hd.hub = (select public.current_hub())
        and hd.district = b2b_partners.district
    )
  )
);

create policy rls_b2b_partners_manage_staff on public.b2b_partners
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

-- An owner may assign a centre outside the caller's hub, so assignment alone
-- authorises an update. The row must end assigned to that caller by profile id
-- or by the caller's own PIN; a caller cannot hand a centre to another caller
-- or write another caller's PIN.
create policy rls_b2b_partners_update_assigned_caller on public.b2b_partners
for update to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and (
    assigned_to_user_id = (select public.current_profile_id())
    or assigned_caller_pin = (select public.current_caller_pin())
  )
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and (
    (
      assigned_to_user_id = (select public.current_profile_id())
      and (
        assigned_caller_pin is null
        or assigned_caller_pin = (select public.current_caller_pin())
      )
    )
    or (
      assigned_to_user_id is null
      and assigned_caller_pin = (select public.current_caller_pin())
    )
  )
);

-- The batch lease claims work that belongs to nobody: both assignment fields
-- null, or an expired lease. A row carrying another caller's PIN with no
-- expiry is not claimable. The claim must stay inside the caller's hub, and
-- the result must end assigned to the caller.
create policy rls_b2b_partners_claim_caller on public.b2b_partners
for update to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and (
    (assigned_to_user_id is null and assigned_caller_pin is null)
    or lease_expires_at < now()
  )
  and exists (
    select 1 from public.hub_districts hd
    where hd.tenant_id = b2b_partners.tenant_id
      and hd.hub = (select public.current_hub())
      and hd.district = b2b_partners.district
  )
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and exists (
    select 1 from public.hub_districts hd
    where hd.tenant_id = b2b_partners.tenant_id
      and hd.hub = (select public.current_hub())
      and hd.district = b2b_partners.district
  )
  and (
    (
      assigned_to_user_id = (select public.current_profile_id())
      and (
        assigned_caller_pin is null
        or assigned_caller_pin = (select public.current_caller_pin())
      )
    )
    or (
      assigned_to_user_id is null
      and assigned_caller_pin = (select public.current_caller_pin())
    )
  )
);

-- b2b_centers: the legacy denormalised centre table. It has no assignment
-- column, so the transitional worker identity is employee = the caller's PIN.
create policy rls_b2b_centers_select_staff on public.b2b_centers
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin', 'viewer')
);

create policy rls_b2b_centers_select_caller on public.b2b_centers
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and (
    employee = (select public.current_caller_pin())
    or exists (
      select 1 from public.hub_districts hd
      where hd.tenant_id = b2b_centers.tenant_id
        and hd.hub = (select public.current_hub())
        and hd.district = b2b_centers.district
    )
  )
);

create policy rls_b2b_centers_manage_staff on public.b2b_centers
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

create policy rls_b2b_centers_update_caller on public.b2b_centers
for update to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and employee = (select public.current_caller_pin())
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and employee = (select public.current_caller_pin())
);

-- Row policies cannot compare OLD and NEW districts. This trigger keeps a
-- caller inside their territory: a district change is allowed only when both
-- the old and the new district are in the caller's hub. A caller can still
-- update the status or notes of an assigned centre outside the hub, but cannot
-- drag it somewhere else.
create or replace function public.guard_caller_centre_district()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role text := public.current_member_role();
  old_in_hub boolean;
  new_in_hub boolean;
begin
  if actor_role is distinct from 'caller' then
    return new;
  end if;

  if new.district is not distinct from old.district then
    return new;
  end if;

  select exists (
    select 1 from public.hub_districts hd
    where hd.tenant_id = old.tenant_id
      and hd.hub = public.current_hub()
      and hd.district = old.district
  ) into old_in_hub;

  select exists (
    select 1 from public.hub_districts hd
    where hd.tenant_id = new.tenant_id
      and hd.hub = public.current_hub()
      and hd.district = new.district
  ) into new_in_hub;

  if old_in_hub and new_in_hub then
    return new;
  end if;

  raise exception 'a caller cannot move a centre out of their hub' using errcode = '42501';
end;
$$;

comment on function public.guard_caller_centre_district() is
  'Callers may move a centre only between districts in their own hub; assigned out-of-hub centres stay put.';

drop trigger if exists b2b_partners_guard_caller_district on public.b2b_partners;
create trigger b2b_partners_guard_caller_district
before update on public.b2b_partners
for each row execute function public.guard_caller_centre_district();

drop trigger if exists b2b_centers_guard_caller_district on public.b2b_centers;
create trigger b2b_centers_guard_caller_district
before update on public.b2b_centers
for each row execute function public.guard_caller_centre_district();

-- b2b_call_logs: staff and viewers read the tenant; a caller writes and reads
-- only their own log, and only against a centre in the tenant.
create policy rls_b2b_call_logs_select_staff on public.b2b_call_logs
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin', 'viewer')
);

create policy rls_b2b_call_logs_select_caller on public.b2b_call_logs
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and user_id = (select public.current_profile_id())
);

create policy rls_b2b_call_logs_manage_staff on public.b2b_call_logs
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

create policy rls_b2b_call_logs_insert_caller on public.b2b_call_logs
for insert to authenticated
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and user_id = (select public.current_profile_id())
  and exists (
    select 1 from public.b2b_partners p
    where p.id = partner_id
      and p.tenant_id = (select public.current_tenant_id())
  )
);

-- proposal_review_queue: a caller submits as themselves and reads their own
-- submissions; staff and viewers read the tenant. Callers cannot pre-approve.
create policy rls_proposal_review_queue_select_staff on public.proposal_review_queue
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin', 'viewer')
);

create policy rls_proposal_review_queue_select_caller on public.proposal_review_queue
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and submitted_by_user_id = (select public.current_profile_id())
);

create policy rls_proposal_review_queue_manage_staff on public.proposal_review_queue
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

create policy rls_proposal_review_queue_insert_caller on public.proposal_review_queue
for insert to authenticated
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
  and submitted_by_user_id = (select public.current_profile_id())
  and status = 'pending'
  and reviewed_by_user_id is null
  and reviewed_at is null
  and exists (
    select 1 from public.b2b_partners p
    where p.id = partner_id
      and p.tenant_id = (select public.current_tenant_id())
  )
);

-- students, b2b_students and student_call_logs: student records and their fee
-- fields are staff-and-viewer data. Callers have no policy and see zero rows.
create policy rls_students_select_tenant on public.students
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin', 'viewer')
);

create policy rls_students_manage_staff on public.students
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

create policy rls_b2b_students_select_tenant on public.b2b_students
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin', 'viewer')
);

create policy rls_b2b_students_manage_staff on public.b2b_students
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

create policy rls_student_call_logs_select_tenant on public.student_call_logs
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin', 'viewer')
);

create policy rls_student_call_logs_manage_staff on public.student_call_logs
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

-- Services and fee schedules are readable by every member, editable by staff.
create policy rls_ks_services_select_tenant on public.ks_services
for select to authenticated
using (tenant_id = (select public.current_tenant_id()));

create policy rls_ks_services_manage_staff on public.ks_services
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

create policy rls_ks_candidate_files_select_tenant on public.ks_candidate_files
for select to authenticated
using (tenant_id = (select public.current_tenant_id()));

create policy rls_ks_candidate_files_manage_staff on public.ks_candidate_files
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

create policy rls_ks_outreach_messages_select_tenant on public.ks_outreach_messages
for select to authenticated
using (tenant_id = (select public.current_tenant_id()));

create policy rls_ks_outreach_messages_manage_staff on public.ks_outreach_messages
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

create policy rls_ks_outreach_messages_insert_caller on public.ks_outreach_messages
for insert to authenticated
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) = 'caller'
);

create policy rls_ks_pipelines_select_tenant on public.ks_pipelines
for select to authenticated
using (tenant_id = (select public.current_tenant_id()));

create policy rls_ks_pipelines_manage_staff on public.ks_pipelines
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

create policy rls_ks_pipeline_cards_select_tenant on public.ks_pipeline_cards
for select to authenticated
using (tenant_id = (select public.current_tenant_id()));

create policy rls_ks_pipeline_cards_manage_staff on public.ks_pipeline_cards
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

create policy rls_ks_documents_select_tenant on public.ks_documents
for select to authenticated
using (tenant_id = (select public.current_tenant_id()));

create policy rls_ks_documents_manage_staff on public.ks_documents
for all to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
)
with check (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

-- audit_events belongs to ticket 14. Add its read policy in the same migration
-- that creates the table, but do it here when the table already exists so the
-- policy set is complete for whichever order the migrations run.
do $$
begin
  if to_regclass('public.audit_events') is not null then
    execute 'alter table public.audit_events enable row level security';
    execute $policy$
      create policy rls_audit_events_select_staff on public.audit_events
      for select to authenticated
      using (
        tenant_id = (select public.current_tenant_id())
        and (select public.current_member_role()) in ('owner', 'admin')
      )
    $policy$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Enable RLS (policies already exist)
-- ---------------------------------------------------------------------------

-- The tenancy layer was the soft spot: these three had RLS disabled. Enable it
-- only now that every policy above exists, so there is never a window where a
-- table is protected with no policy.
alter table public.tenants enable row level security;
alter table public.memberships enable row level security;
alter table public.schema_migrations enable row level security;
alter table public.hub_districts enable row level security;

-- The domain tables already had RLS on; repeating it keeps this file the one
-- source of truth if a later reset loses a flag.
alter table public.users enable row level security;
alter table public.b2b_partners enable row level security;
alter table public.b2b_centers enable row level security;
alter table public.b2b_call_logs enable row level security;
alter table public.proposal_review_queue enable row level security;
alter table public.students enable row level security;
alter table public.b2b_students enable row level security;
alter table public.student_call_logs enable row level security;
alter table public.ks_services enable row level security;
alter table public.ks_candidate_files enable row level security;
alter table public.ks_outreach_messages enable row level security;
alter table public.ks_pipelines enable row level security;
alter table public.ks_pipeline_cards enable row level security;
alter table public.ks_documents enable row level security;

-- ---------------------------------------------------------------------------
-- 7. Shut the anonymous door
-- ---------------------------------------------------------------------------

-- A signed-in PostgREST request uses authenticated; anonymous requests use anon.
-- With no anon table privilege the publishable key exposes nothing, even if a
-- policy is ever written too loosely. service_role keeps its bypass and stays
-- server-side only.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- Version history is not client data.
revoke all on table public.schema_migrations from authenticated;

comment on table public.tenants is
  'One row per client. settings drives branding, corridors and fees. RLS: a member reads only their own tenant.';
comment on table public.memberships is
  'Profile-to-tenant link with a role. RLS: owner manages the tenant, admin manages all but owner, a member reads their own.';
