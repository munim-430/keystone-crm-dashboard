-- 06 — Append-only audit log.
--
-- One row per privileged change: who did it, in which tenant, what changed and
-- when. An owner or an admin reads the tenant's history. No client may insert,
-- update, delete or truncate an event; the triggers are the only client writer,
-- and a privileged writer is refused every update and delete by the append-only
-- trigger.
--
-- Not applied by this branch. The page reads the table when it exists and shows
-- a provisioning state when it does not, so the dashboard builds and runs
-- before the migration is applied.
--
-- Depends on public.current_tenant_id(), public.current_profile_id() and
-- public.current_member_role() from 20261120_03; apply in name order.
--
-- Idempotent. The migration runner wraps this file in a transaction.
--
-- Rollback: drop the six writer triggers and public.record_audit_event(), drop
-- the trigger on audit_events and public.audit_events_append_only(), drop
-- public.audit_redact(), then drop public.audit_events. Nothing else depends on
-- the table.

-- ---------------------------------------------------------------------------
-- 1. The event table
-- ---------------------------------------------------------------------------

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  actor_user_id uuid,
  actor_name text,
  actor_role text,
  action text not null,
  target_type text not null,
  target_id text not null,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);

-- The historical-snapshot columns are also added in place for a database that
-- already has an early draft of this table. actor_user_id deliberately has no
-- foreign key: ON DELETE SET NULL would be an internal UPDATE on this
-- append-only table, and the guard below would refuse it, blocking a profile
-- deletion. The event keeps the id and the captured name instead.
alter table public.audit_events add column if not exists actor_name text;
alter table public.audit_events drop constraint if exists audit_events_actor_user_id_fkey;

comment on table public.audit_events is
  'Append-only history of privileged changes. Triggers write it; no client may insert, update, delete or truncate. RLS: owner and admin read the tenant.';
comment on column public.audit_events.actor_user_id is
  'Historical profile id, from public.current_profile_id(). No foreign key: the event must outlive a deleted profile. Null for a direct server or service-role write.';
comment on column public.audit_events.actor_name is
  'The actor profile name captured at write time from public.users.name. Survives a deleted or renamed profile.';
comment on column public.audit_events.actor_role is
  'Membership role at the time of the change, from public.current_member_role(). Null for a direct write.';
comment on column public.audit_events.action is
  'Stable action name, for example candidate_file.updated or membership.role_changed.';
comment on column public.audit_events.target_type is
  'candidate_file, service, membership, document, centre or pipeline.';
comment on column public.audit_events.target_id is
  'The affected row id as text. A membership target is the membership row, not the profile.';
comment on column public.audit_events.before is
  'The row before an update or delete, redacted: no PIN and no auth_user_id. Null on insert.';
comment on column public.audit_events.after is
  'The row after an insert or update, redacted: no PIN and no auth_user_id. Null on delete.';

-- Newest first for the log. The target index serves the record filter.
create index if not exists audit_events_tenant_created_idx
  on public.audit_events (tenant_id, created_at desc);
create index if not exists audit_events_tenant_actor_created_idx
  on public.audit_events (tenant_id, actor_user_id, created_at desc);
create index if not exists audit_events_tenant_actor_name_created_idx
  on public.audit_events (tenant_id, actor_name, created_at desc);
create index if not exists audit_events_tenant_target_created_idx
  on public.audit_events (tenant_id, target_type, target_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 2. Append-only: the belt and the braces
-- ---------------------------------------------------------------------------

-- The braces: a client has no write privilege at all. This is stronger than an
-- RLS zero-row result: an UPDATE is refused before any row is considered.
revoke all on table public.audit_events from anon;
revoke all on table public.audit_events from authenticated;
grant select on table public.audit_events to authenticated;

-- service_role keeps its read/write bypass for server-side administration, but
-- TRUNCATE has no row trigger, so it is revoked outright. postgres owns the
-- table; the trigger below is what stops that privileged writer.
revoke truncate on table public.audit_events from service_role;

-- The belt: a row trigger for every privileged writer, including postgres and
-- service_role (both bypass RLS), and for any future grant that widens access.
create or replace function public.audit_events_append_only()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'audit events are append-only; % is not permitted', tg_op
    using errcode = '42501',
          hint = 'The audit log records history. It cannot be changed or removed.';
end;
$$;

comment on function public.audit_events_append_only() is
  'Refuses every UPDATE and DELETE on public.audit_events with SQLSTATE 42501. The revoke is the brace; this trigger is the belt for privileged writers.';

revoke all on function public.audit_events_append_only() from public;
grant execute on function public.audit_events_append_only() to authenticated, service_role;

drop trigger if exists audit_events_append_only on public.audit_events;
create trigger audit_events_append_only
before update or delete on public.audit_events
for each row execute function public.audit_events_append_only();

-- ---------------------------------------------------------------------------
-- 3. Redaction
-- ---------------------------------------------------------------------------

-- A before/after snapshot is the whole row, minus the credentials. The audited
-- tables do not carry users.pin or auth_user_id today, but a future column and
-- the transitional assigned_caller_pin must never reach the log.
create or replace function public.audit_redact(payload jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select payload - 'pin' - 'auth_user_id' - 'assigned_caller_pin';
$$;

comment on function public.audit_redact(jsonb) is
  'Removes PIN and auth identity fields from an audit before/after snapshot. Applied by every audit trigger.';

revoke all on function public.audit_redact(jsonb) from public;

-- ---------------------------------------------------------------------------
-- 4. The writer
-- ---------------------------------------------------------------------------

-- One security-definer writer for every audited table. The caller cannot choose
-- the tenant, the actor or the role: the tenant comes from current_tenant_id()
-- (falling back to the row's tenant only for a direct server write with no
-- claim), the actor from current_profile_id(), the role from
-- current_member_role(). The actor name is a snapshot from public.users.name,
-- so a later rename or deletion cannot rewrite the history. TG_TABLE_NAME and
-- TG_OP decide the stable action name.
--
-- AFTER triggers run in the same transaction as the business change, so a
-- rolled-back change leaves no event, and a committed change always carries
-- its event.
create or replace function public.record_audit_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_before jsonb;
  v_after jsonb;
  v_action text;
  v_target_type text;
  v_target_id text;
  v_tenant uuid;
  v_actor uuid;
  v_actor_name text;
begin
  if tg_op = 'INSERT' then
    v_row := to_jsonb(new);
    v_before := null;
    v_after := public.audit_redact(v_row);
  elsif tg_op = 'UPDATE' then
    v_row := to_jsonb(new);
    v_before := public.audit_redact(to_jsonb(old));
    v_after := public.audit_redact(v_row);
  else
    v_row := to_jsonb(old);
    v_before := public.audit_redact(v_row);
    v_after := null;
  end if;

  case tg_table_name
    when 'ks_candidate_files' then
      v_target_type := 'candidate_file';
      v_action := 'candidate_file.' || case tg_op
        when 'INSERT' then 'created'
        when 'UPDATE' then 'updated'
        else 'deleted'
      end;
    when 'ks_services' then
      v_target_type := 'service';
      v_action := 'service.' || case tg_op
        when 'INSERT' then 'created'
        when 'UPDATE' then 'updated'
        else 'deleted'
      end;
    when 'ks_documents' then
      v_target_type := 'document';
      v_action := case tg_op when 'INSERT' then 'document.uploaded' else 'document.deleted' end;
    when 'memberships' then
      v_target_type := 'membership';
      v_action := 'membership.role_changed';
    when 'ks_pipelines' then
      v_target_type := 'pipeline';
      v_action := 'pipeline.status_changed';
    when 'b2b_partners' then
      v_target_type := 'centre';
      v_action := case
        when old.status is distinct from new.status then 'centre.status_changed'
        else 'centre.assignment_changed'
      end;
    else
      -- A trigger was attached to a table this function does not describe.
      -- Fail the business write rather than record a misleading event.
      raise exception 'audit trigger is not configured for table %', tg_table_name
        using errcode = '0A000';
  end case;

  v_target_id := coalesce(v_row ->> 'id', '');
  v_tenant := public.current_tenant_id();
  if v_tenant is null then
    v_tenant := (v_row ->> 'tenant_id')::uuid;
  end if;

  -- The actor id and name are a snapshot. The name is read here, at write
  -- time, because the profile may later be renamed or deleted while the event
  -- must keep the attribution.
  v_actor := public.current_profile_id();
  if v_actor is not null then
    select u.name into v_actor_name from public.users u where u.id = v_actor;
  end if;

  insert into public.audit_events (
    tenant_id, actor_user_id, actor_name, actor_role, action, target_type, target_id, before, after
  ) values (
    v_tenant,
    v_actor,
    v_actor_name,
    public.current_member_role(),
    v_action,
    v_target_type,
    v_target_id,
    v_before,
    v_after
  );

  return null;
end;
$$;

comment on function public.record_audit_event() is
  'Writes one append-only audit event per audited change. Tenant, actor, actor name and role come from the claim helpers at write time, never from the row or the client; the name survives a deleted profile.';

revoke all on function public.record_audit_event() from public;
grant execute on function public.record_audit_event() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Trigger coverage
-- ---------------------------------------------------------------------------

-- Status, fees, payment and deletion on a candidate file.
drop trigger if exists ks_candidate_files_audit on public.ks_candidate_files;
create trigger ks_candidate_files_audit
after insert or update or delete on public.ks_candidate_files
for each row execute function public.record_audit_event();

-- The service catalogue: create, price/description edits and delete.
drop trigger if exists ks_services_audit on public.ks_services;
create trigger ks_services_audit
after insert or update or delete on public.ks_services
for each row execute function public.record_audit_event();

-- A role change is the membership event. A no-op update is not a change.
drop trigger if exists memberships_audit on public.memberships;
create trigger memberships_audit
after update of role on public.memberships
for each row
when (old.role is distinct from new.role)
execute function public.record_audit_event();

-- A document row is created after an upload; deleting it removes the record.
-- There is deliberately no update trigger: a document is uploaded or deleted,
-- never edited in place.
drop trigger if exists ks_documents_audit on public.ks_documents;
create trigger ks_documents_audit
after insert or delete on public.ks_documents
for each row execute function public.record_audit_event();

-- A centre's status, assignment and batch lease. One event per update, named
-- centre.status_changed when the status moved and centre.assignment_changed
-- otherwise.
drop trigger if exists b2b_partners_audit on public.b2b_partners;
create trigger b2b_partners_audit
after update of status, assigned_to_user_id, assigned_caller_pin, lease_expires_at
on public.b2b_partners
for each row
when (
  old.status is distinct from new.status
  or old.assigned_to_user_id is distinct from new.assigned_to_user_id
  or old.assigned_caller_pin is distinct from new.assigned_caller_pin
  or old.lease_expires_at is distinct from new.lease_expires_at
)
execute function public.record_audit_event();

-- A pipeline opens, pauses or closes.
drop trigger if exists ks_pipelines_audit on public.ks_pipelines;
create trigger ks_pipelines_audit
after update of status on public.ks_pipelines
for each row
when (old.status is distinct from new.status)
execute function public.record_audit_event();

-- ---------------------------------------------------------------------------
-- 6. Read policy
-- ---------------------------------------------------------------------------

alter table public.audit_events enable row level security;

-- The conditional block in 20261120_03 creates this policy when the table
-- already exists. In name order 03 runs first and skips; this file owns the
-- table and the policy. The name matches that block, so a database that has
-- the table before 03 never ends up with two select policies for the log.
drop policy if exists rls_audit_events_select_staff on public.audit_events;
create policy rls_audit_events_select_staff on public.audit_events
for select to authenticated
using (
  tenant_id = (select public.current_tenant_id())
  and (select public.current_member_role()) in ('owner', 'admin')
);

-- No insert, update or delete policy exists on purpose. The only writer is
-- public.record_audit_event(), which runs as the table owner.
