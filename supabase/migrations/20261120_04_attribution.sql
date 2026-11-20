-- 04 — Attribution for outreach messages and pipeline cards.
--
-- Records who wrote a message and who last moved a card. The columns are
-- nullable and the triggers only fire on new writes, so this file rolls
-- forward on the existing rows without a backfill and without touching the
-- ticket 05 policy matrix. Not applied by this branch.
--
-- The trigger is the attribution guard: it always overwrites the column from
-- public.current_profile_id(), so a client that sends author_user_id or
-- moved_by_user_id — including a forged profile id — cannot choose the
-- attribution. A request with no profile (the service role, a direct SQL
-- connection) records null rather than another person's id.
--
-- Depends on public.current_profile_id() from 20261120_03; apply in name order.
--
-- Idempotent. The migration runner wraps this file in a transaction.
--
-- Rollback: drop the two triggers and functions, drop
-- ks_outreach_messages_author_idx, then drop the three columns. No policy or
-- grant depends on them.

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------

alter table public.ks_outreach_messages
  add column if not exists author_user_id uuid;

alter table public.ks_outreach_messages
  drop constraint if exists ks_outreach_messages_author_user_fk;
alter table public.ks_outreach_messages
  add constraint ks_outreach_messages_author_user_fk
  foreign key (author_user_id) references public.users(id) on delete set null;

-- The profile id, not the Auth uid: public.users.id and auth.uid() are
-- different UUIDs in production (see current_profile_id()).
create index if not exists ks_outreach_messages_author_idx
  on public.ks_outreach_messages (author_user_id);

alter table public.ks_pipeline_cards
  add column if not exists moved_by_user_id uuid;
alter table public.ks_pipeline_cards
  add column if not exists moved_at timestamptz;

alter table public.ks_pipeline_cards
  drop constraint if exists ks_pipeline_cards_moved_by_user_fk;
alter table public.ks_pipeline_cards
  add constraint ks_pipeline_cards_moved_by_user_fk
  foreign key (moved_by_user_id) references public.users(id) on delete set null;

comment on column public.ks_outreach_messages.author_user_id is
  'Profile that wrote the message. Set by the before-insert trigger; never sent by a client.';
comment on column public.ks_pipeline_cards.moved_by_user_id is
  'Profile that last moved the card. Set by the before-insert-or-update trigger; never sent by a client.';
comment on column public.ks_pipeline_cards.moved_at is
  'When the card was last moved. Set by the before-insert-or-update trigger.';

-- ---------------------------------------------------------------------------
-- 2. Triggers
-- ---------------------------------------------------------------------------

create or replace function public.set_outreach_message_author()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Deliberately unconditional: a value supplied by the writer is replaced.
  new.author_user_id := public.current_profile_id();
  return new;
end;
$$;

comment on function public.set_outreach_message_author() is
  'Stamps ks_outreach_messages.author_user_id from the caller''s profile on insert; a client cannot forge it.';

create or replace function public.stamp_pipeline_card_move()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.moved_by_user_id := public.current_profile_id();
  new.moved_at := now();
  return new;
end;
$$;

comment on function public.stamp_pipeline_card_move() is
  'Stamps ks_pipeline_cards.moved_by_user_id and moved_at on insert and on every move.';

revoke all on function public.set_outreach_message_author() from public;
revoke all on function public.stamp_pipeline_card_move() from public;
grant execute on function public.set_outreach_message_author() to authenticated, service_role;
grant execute on function public.stamp_pipeline_card_move() to authenticated, service_role;

drop trigger if exists ks_outreach_messages_attribution on public.ks_outreach_messages;
create trigger ks_outreach_messages_attribution
before insert on public.ks_outreach_messages
for each row execute function public.set_outreach_message_author();

drop trigger if exists ks_pipeline_cards_attribution on public.ks_pipeline_cards;
create trigger ks_pipeline_cards_attribution
before insert or update on public.ks_pipeline_cards
for each row execute function public.stamp_pipeline_card_move();

comment on table public.ks_outreach_messages is
  'Outreach log. RLS: a member reads the tenant, a caller inserts; author is trigger-owned.';
comment on table public.ks_pipeline_cards is
  'Recruitment board cards. RLS: a member reads the tenant, staff move; mover and time are trigger-owned.';
