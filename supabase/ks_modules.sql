-- Keystone CRM dashboard: the five modules behind the Gentelella data pages.
-- Idempotent. Every seeded row is marked is_placeholder = true and can be
-- removed with the DELETE block at the bottom without touching real records.
--
-- Tables are prefixed ks_ so they cannot collide with the caller app's b2b_*.

create table if not exists public.ks_services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  corridor text not null default '',
  description text not null default '',
  stage1_fee numeric(12,2) not null default 0,
  stage2_fee numeric(12,2) not null default 0,
  currency text not null default 'BDT',
  active boolean not null default true,
  is_placeholder boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.ks_candidate_files (
  id uuid primary key default gen_random_uuid(),
  file_no text unique not null,
  candidate_name text not null,
  phone text not null default '',
  service_id uuid references public.ks_services(id) on delete set null,
  corridor text not null default '',
  stage text not null default 'lead' check (stage in ('lead','application','offer','visa','enrolled','cancelled')),
  stage1_fee numeric(12,2) not null default 0,
  stage2_fee numeric(12,2) not null default 0,
  currency text not null default 'BDT',
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','partial','paid')),
  owner text not null default '',
  notes text not null default '',
  is_placeholder boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ks_outreach_messages (
  id uuid primary key default gen_random_uuid(),
  thread_key text not null,
  center_id text,
  center_name text not null default '',
  channel text not null default 'whatsapp' check (channel in ('whatsapp','sms','call','email')),
  direction text not null default 'out' check (direction in ('in','out')),
  body text not null,
  status text not null default 'queued' check (status in ('queued','sent','delivered','read','failed')),
  sent_at timestamptz not null default now(),
  is_placeholder boolean not null default false
);

create table if not exists public.ks_pipelines (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  employer text not null default '',
  country text not null default '',
  quota integer not null default 0,
  status text not null default 'open' check (status in ('open','paused','closed')),
  is_placeholder boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.ks_pipeline_cards (
  id uuid primary key default gen_random_uuid(),
  pipeline_id uuid references public.ks_pipelines(id) on delete cascade,
  title text not null,
  stage text not null default 'sourced' check (stage in ('sourced','screened','interview','offer','visa','deployed')),
  position integer not null default 0,
  candidate_name text not null default '',
  center_id text,
  notes text not null default '',
  is_placeholder boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.ks_documents (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  folder text not null default 'General',
  kind text not null default 'file',
  size_bytes bigint not null default 0,
  candidate_id uuid references public.ks_candidate_files(id) on delete set null,
  center_id text,
  url text not null default '',
  is_placeholder boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists ks_candidate_files_stage_idx on public.ks_candidate_files (stage);
create index if not exists ks_outreach_messages_thread_idx on public.ks_outreach_messages (thread_key, sent_at desc);
create index if not exists ks_pipeline_cards_pipeline_idx on public.ks_pipeline_cards (pipeline_id, stage, position);
create index if not exists ks_documents_folder_idx on public.ks_documents (folder);

alter table public.ks_services enable row level security;
alter table public.ks_candidate_files enable row level security;
alter table public.ks_outreach_messages enable row level security;
alter table public.ks_pipelines enable row level security;
alter table public.ks_pipeline_cards enable row level security;
alter table public.ks_documents enable row level security;

do $$
declare t text;
begin
  foreach t in array array['ks_services','ks_candidate_files','ks_outreach_messages','ks_pipelines','ks_pipeline_cards','ks_documents']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to anon, authenticated using (true)', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (true) with check (true)', t || '_write', t);
  end loop;
end $$;

-- ── Placeholder seed ─────────────────────────────────────────────────────────
insert into public.ks_services (name, corridor, description, stage1_fee, stage2_fee, is_placeholder)
select * from (values
  ('South Cyprus — Degree', 'South Cyprus', 'Private university degree, MOI accepted, entry permit issued in Nicosia.', 20000::numeric, 250000::numeric, true),
  ('Hungary — Degree', 'Hungary', 'Schengen degree, D-visa lodged at VFS Dhaka.', 20000::numeric, 300000::numeric, true),
  ('Croatia — Work permit', 'Croatia', 'Employer-sponsored work permit, VFS Dhaka.', 20000::numeric, 200000::numeric, true),
  ('Romania — Work permit', 'Romania', 'Construction and hospitality quota, employer contract first.', 20000::numeric, 180000::numeric, true),
  ('South Korea — Language', 'South Korea', 'D-4 language and D-2 degree at Kyungdong Global.', 20000::numeric, 220000::numeric, true),
  ('Malaysia — Diploma', 'Malaysia', 'Diploma and degree pathways.', 15000::numeric, 120000::numeric, true)
) v(name, corridor, description, stage1_fee, stage2_fee, is_placeholder)
where not exists (select 1 from public.ks_services where is_placeholder);

insert into public.ks_candidate_files (file_no, candidate_name, phone, corridor, stage, stage1_fee, stage2_fee, payment_status, owner, notes, is_placeholder)
select * from (values
  ('KS-2026-0001','Rafiul Islam','+8801711000001','South Cyprus','visa',20000::numeric,250000::numeric,'partial','Hasibul Munim','Entry permit received; waiting for OK to board.',true),
  ('KS-2026-0002','Nusrat Jahan','+8801711000002','Hungary','offer',20000::numeric,300000::numeric,'paid','Hasibul Munim','Offer letter issued; D-visa slot next week.',true),
  ('KS-2026-0003','Sabbir Ahmed','+8801711000003','Croatia','application',20000::numeric,200000::numeric,'partial','Hasibul Munim','Employer contract signed.',true),
  ('KS-2026-0004','Tania Akter','+8801711000004','Romania','lead',0::numeric,180000::numeric,'unpaid','Caller 1 (Eastern Hub)','Interested; documents pending.',true),
  ('KS-2026-0005','Mehedi Hasan','+8801711000005','South Korea','visa',20000::numeric,220000::numeric,'paid','Hasibul Munim','KVAC appointment booked.',true),
  ('KS-2026-0006','Farhana Yeasmin','+8801711000006','Malaysia','enrolled',15000::numeric,120000::numeric,'paid','Hasibul Munim','Enrolled; balance cleared.',true),
  ('KS-2026-0007','Imran Kabir','+8801711000007','South Cyprus','application',20000::numeric,250000::numeric,'partial','Caller 2 (Northern Hub)','Bank statement under review.',true),
  ('KS-2026-0008','Sadia Islam','+8801711000008','Hungary','lead',0::numeric,300000::numeric,'unpaid','Caller 3 (Southern Hub)','First call done; callback scheduled.',true),
  ('KS-2026-0009','Arif Chowdhury','+8801711000009','Croatia','offer',20000::numeric,200000::numeric,'paid','Hasibul Munim','Job offer accepted.',true),
  ('KS-2026-0010','Mim Akter','+8801711000010','Romania','cancelled',0::numeric,180000::numeric,'unpaid','Caller 1 (Eastern Hub)','Withdrew for family reasons.',true)
) v(file_no, candidate_name, phone, corridor, stage, stage1_fee, stage2_fee, payment_status, owner, notes, is_placeholder)
where not exists (select 1 from public.ks_candidate_files where is_placeholder);

insert into public.ks_outreach_messages (thread_key, center_name, channel, direction, body, status, sent_at, is_placeholder)
select * from (values
  ('center-0011','Esperto Learning','whatsapp','out','Assalamu alaikum. Sending the partnership proposal and brochure for the Cyprus and Hungary corridors.', 'read','2026-11-18 10:12+00'::timestamptz::timestamptz,true),
  ('center-0011','Esperto Learning','whatsapp','in','Received. Please call after 4pm.', 'read','2026-11-18 10:40+00'::timestamptz,true),
  ('center-0011','Esperto Learning','call','out','Call outcome: eager. Wants the Romania quota details.', 'delivered','2026-11-18 11:05+00'::timestamptz,true),
  ('center-0034','Zen English Institute','whatsapp','out','Sharing the Stage 1 and Stage 2 fee structure for the South Korea pathway.', 'delivered','2026-11-17 15:20+00'::timestamptz,true),
  ('center-0034','Zen English Institute','whatsapp','in','Can we start with five students?', 'read','2026-11-17 16:02+00'::timestamptz,true),
  ('center-0034','Zen English Institute','whatsapp','out','Yes. I will reserve five seats and send the file checklist.', 'read','2026-11-17 16:10+00'::timestamptz,true),
  ('center-0087','Private Tutor','sms','out','Reminder: your callback is scheduled for tomorrow at 11am.', 'sent','2026-11-19 09:00+00'::timestamptz,true),
  ('center-0087','Private Tutor','call','out','No answer. Number rings but is not picked up.', 'failed','2026-11-19 11:05+00'::timestamptz,true),
  ('center-0120','British Language Club','whatsapp','out','Proposal sent for the Croatia hospitality corridor.', 'read','2026-11-16 12:30+00'::timestamptz,true),
  ('center-0120','British Language Club','whatsapp','in','We have 20 students ready for the next intake.', 'read','2026-11-16 13:10+00'::timestamptz,true),
  ('center-0120','British Language Club','whatsapp','out','Noted. I will send the employer contract template today.', 'delivered','2026-11-16 13:25+00'::timestamptz,true),
  ('center-0144','Impul Overseas Education','email','out','Partnership deck and commission schedule attached.', 'delivered','2026-11-15 10:00+00'::timestamptz,true),
  ('center-0144','Impul Overseas Education','email','in','Thanks. Reviewing with the director.', 'read','2026-11-15 18:22+00'::timestamptz,true),
  ('center-0201','English Leaders','whatsapp','out','Following up on the Hungary degree seats for the January intake.', 'sent','2026-11-20 08:15+00'::timestamptz,true),
  ('center-0201','English Leaders','whatsapp','in','Please share the latest tuition breakdown.', 'read','2026-11-20 08:40+00'::timestamptz,true),
  ('center-0201','English Leaders','whatsapp','out','Sending it now. Stage 1 is BDT 20,000 and Stage 2 is BDT 300,000 on visa.', 'queued','2026-11-20 08:45+00'::timestamptz,true)
) v(thread_key, center_name, channel, direction, body, status, sent_at, is_placeholder)
where not exists (select 1 from public.ks_outreach_messages where is_placeholder);

insert into public.ks_pipelines (name, employer, country, quota, status, is_placeholder)
select * from (values
  ('KRAZ Poland — Warehouse operators','KRAZ','Poland',40,'open',true),
  ('ANOFM Romania — Construction','ANOFM','Romania',60,'open',true),
  ('Croatia — Hospitality','Adriatic Hotels','Croatia',25,'open',true),
  ('South Korea — D-2 intake','Kyungdong Global','South Korea',30,'paused',true)
) v(name, employer, country, quota, status, is_placeholder)
where not exists (select 1 from public.ks_pipelines where is_placeholder);

insert into public.ks_pipeline_cards (pipeline_id, title, stage, position, candidate_name, notes, is_placeholder)
select p.id, v.title, v.stage, v.position, v.candidate_name, v.notes, true
from public.ks_pipelines p
join (values
  ('KRAZ Poland — Warehouse operators','Rafiul Islam','sourced',1,'Rafiul Islam','Passport copy received.'),
  ('KRAZ Poland — Warehouse operators','Sabbir Ahmed','screened',2,'Sabbir Ahmed','Experience letter verified.'),
  ('KRAZ Poland — Warehouse operators','Imran Kabir','interview',3,'Imran Kabir','Employer interview on Thursday.'),
  ('ANOFM Romania — Construction','Tania Akter','sourced',1,'Tania Akter','Waiting for NOC.'),
  ('ANOFM Romania — Construction','Arif Chowdhury','offer',2,'Arif Chowdhury','Offer accepted.'),
  ('ANOFM Romania — Construction','Mim Akter','visa',3,'Mim Akter','VFS appointment booked.'),
  ('Croatia — Hospitality','Mehedi Hasan','screened',1,'Mehedi Hasan','CV sent to hotel group.'),
  ('Croatia — Hospitality','Farhana Yeasmin','interview',2,'Farhana Yeasmin','Interview scheduled.'),
  ('Croatia — Hospitality','Sadia Islam','deployed',3,'Sadia Islam','Deployed; follow-up in 30 days.'),
  ('South Korea — D-2 intake','Nusrat Jahan','sourced',1,'Nusrat Jahan','MOI submitted.'),
  ('South Korea — D-2 intake','Rafiul Islam','visa',2,'Rafiul Islam','KVAC slot pending.'),
  ('South Korea — D-2 intake','Mehedi Hasan','deployed',3,'Mehedi Hasan','Arrived; enrolled.')
) v(pipeline, title, stage, position, candidate_name, notes)
on p.name = v.pipeline
where not exists (select 1 from public.ks_pipeline_cards where is_placeholder);

insert into public.ks_documents (name, folder, kind, size_bytes, url, is_placeholder)
select * from (values
  ('Rafiul Islam — Passport.pdf','Candidates','pdf',482000::bigint,'',true),
  ('Rafiul Islam — Transcript.pdf','Candidates','pdf',318000::bigint,'',true),
  ('Nusrat Jahan — Offer letter.pdf','Offers','pdf',221000::bigint,'',true),
  ('Sabbir Ahmed — Employer contract.pdf','Contracts','pdf',540000::bigint,'',true),
  ('KRAZ Poland — Quota approval.pdf','Employers','pdf',730000::bigint,'',true),
  ('ANOFM Romania — NOC.pdf','Employers','pdf',690000::bigint,'',true),
  ('Partnership proposal — Keystone.pdf','Marketing','pdf',1200000::bigint,'',true),
  ('Croatia onboarding photo.jpg','Marketing','image',840000::bigint,'',true)
) v(name, folder, kind, size_bytes, url, is_placeholder)
where not exists (select 1 from public.ks_documents where is_placeholder);

-- To remove every placeholder row later:
-- delete from public.ks_documents where is_placeholder;
-- delete from public.ks_pipeline_cards where is_placeholder;
-- delete from public.ks_pipelines where is_placeholder;
-- delete from public.ks_outreach_messages where is_placeholder;
-- delete from public.ks_candidate_files where is_placeholder;
-- delete from public.ks_services where is_placeholder;
