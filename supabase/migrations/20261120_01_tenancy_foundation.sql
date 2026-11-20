-- 01 — Tenancy foundation.
--
-- Adds tenants and memberships, puts a tenant_id on every domain table, and
-- backfills everything to the Keystone tenant. No policy is changed here: the
-- existing apps keep working, and old inserts receive the Keystone tenant by
-- default until the auth migration and RLS enforcement land.
--
-- Idempotent. The migration runner wraps this file in a transaction.

create table if not exists public.tenants (
  id uuid primary key,
  slug text not null unique,
  name text not null,
  status text not null default 'active' check (status in ('active', 'suspended', 'demo')),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.tenants (id, slug, name, status, settings)
values (
  '00000000-0000-0000-0000-000000000001',
  'keystone',
  'Keystone Overseas',
  'active',
  '{
    "brandName": "Keystone Academy",
    "legalName": "Keystone Overseas",
    "logo": "/brand/keystone-academy.png",
    "mark": "/brand/keystone-mark.png",
    "favicon": "/brand/favicon.png",
    "primaryColor": "#1ABB9C",
    "corridors": ["South Cyprus", "Hungary", "Croatia", "Romania", "South Korea", "Malaysia"],
    "stage1Fee": 20000,
    "currency": "BDT",
    "contact": {
      "phone": "+8801941646278",
      "email": "munim.m247@gmail.com",
      "address": "House 7, Mirpur Road, Sobhanbag, Dhanmondi, Dhaka"
    }
  }'::jsonb
)
on conflict (id) do update
  set slug = excluded.slug,
      name = excluded.name,
      status = excluded.status,
      settings = excluded.settings,
      updated_at = now();

-- The profile table. A membership is the link between a profile and a tenant;
-- the Auth account is attached to the profile in ticket 02.
create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'caller', 'viewer')),
  status text not null default 'active' check (status in ('invited', 'active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, user_id)
);

create index if not exists memberships_user_idx on public.memberships (user_id);
create index if not exists memberships_tenant_role_idx on public.memberships (tenant_id, role);

do $$
declare
  keystone uuid := '00000000-0000-0000-0000-000000000001';
  t text;
  tables text[] := array[
    'b2b_partners', 'b2b_centers', 'b2b_call_logs', 'proposal_review_queue',
    'students', 'student_call_logs', 'b2b_students', 'users',
    'ks_services', 'ks_candidate_files', 'ks_outreach_messages',
    'ks_pipelines', 'ks_pipeline_cards', 'ks_documents'
  ];
begin
  foreach t in array tables loop
    execute format('alter table public.%I add column if not exists tenant_id uuid', t);
    execute format('update public.%I set tenant_id = %L where tenant_id is null', t, keystone);
    execute format('alter table public.%I alter column tenant_id set default %L', t, keystone);
    execute format('alter table public.%I alter column tenant_id set not null', t);
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_tenant_fk');
    execute format(
      'alter table public.%I add constraint %I foreign key (tenant_id) references public.tenants(id) on delete restrict',
      t, t || '_tenant_fk'
    );
    execute format('create index if not exists %I on public.%I (tenant_id)', t || '_tenant_idx', t);
  end loop;
end $$;

-- A service, a candidate file, a pipeline and a document must belong to the
-- same tenant as the row they point at. These composite keys make that a
-- database guarantee rather than an application convention.
create unique index if not exists ks_services_id_tenant_idx on public.ks_services (id, tenant_id);
create unique index if not exists ks_candidate_files_id_tenant_idx on public.ks_candidate_files (id, tenant_id);
create unique index if not exists ks_pipelines_id_tenant_idx on public.ks_pipelines (id, tenant_id);

alter table public.ks_candidate_files drop constraint if exists ks_candidate_files_service_tenant_fk;
alter table public.ks_candidate_files
  add constraint ks_candidate_files_service_tenant_fk
  foreign key (service_id, tenant_id) references public.ks_services (id, tenant_id);

alter table public.ks_pipeline_cards drop constraint if exists ks_pipeline_cards_pipeline_tenant_fk;
alter table public.ks_pipeline_cards
  add constraint ks_pipeline_cards_pipeline_tenant_fk
  foreign key (pipeline_id, tenant_id) references public.ks_pipelines (id, tenant_id);

alter table public.ks_documents drop constraint if exists ks_documents_candidate_tenant_fk;
alter table public.ks_documents
  add constraint ks_documents_candidate_tenant_fk
  foreign key (candidate_id, tenant_id) references public.ks_candidate_files (id, tenant_id);

-- The five existing people become the first memberships. 1001 is the owner,
-- 1002 an admin, and the three caller accounts are callers.
insert into public.memberships (tenant_id, user_id, role, status)
select
  '00000000-0000-0000-0000-000000000001',
  u.id,
  case
    when u.pin = '1001' then 'owner'
    when u.role = 'admin' then 'admin'
    when u.role = 'telecaller' then 'caller'
    else 'viewer'
  end,
  case when u.is_active is false then 'disabled' else 'active' end
from public.users u
on conflict (tenant_id, user_id) do update
  set role = excluded.role,
      status = excluded.status,
      updated_at = now();

comment on table public.tenants is 'One row per client. settings drives branding, corridors and fees.';
comment on table public.memberships is 'Profile-to-tenant link with a role. Auth accounts attach in ticket 02.';
comment on column public.tenants.settings is 'Branding, corridors, fees and contact details; consumed by the dashboard and the 58 admin pages.';
