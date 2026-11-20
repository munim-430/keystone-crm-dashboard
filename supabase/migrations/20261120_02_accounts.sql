-- 02 — Accounts for existing users.
--
-- Links a profile row to a Supabase Auth account. The five existing profiles
-- keep their ids; their auth_user_id and email are filled when their accounts
-- are created. New invitees are inserted with pin = null because the PIN is no
-- longer an authentication factor.

alter table public.users add column if not exists auth_user_id uuid;
alter table public.users add column if not exists email text;
alter table public.users add column if not exists invited_at timestamptz;

-- A profile without an account is valid during the transition; a profile with
-- one must not share it with another profile.
create unique index if not exists users_auth_user_id_key
  on public.users (auth_user_id) where auth_user_id is not null;

create unique index if not exists users_email_lower_key
  on public.users (lower(email)) where email is not null;

-- New accounts have no PIN. Existing PINs stay readable until ticket 05 removes
-- them; ticket 03 moves callers to a JWT session.
alter table public.users alter column pin drop not null;

comment on column public.users.auth_user_id is 'Supabase Auth account id; null until the invited person accepts.';
comment on column public.users.email is 'Invite address; the Auth account is authoritative.';
comment on column public.users.invited_at is 'When the invite link was generated.';
