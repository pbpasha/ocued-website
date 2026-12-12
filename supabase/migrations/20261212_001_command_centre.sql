-- OcuEd migration 001: Admin Command Centre + student communication
-- ------------------------------------------------------------------
-- Run once in the Supabase dashboard → SQL Editor. Safe to re-run (idempotent).
--
-- What it does
--   * Adds new tables: thesis_updates, thesis_messages, payments,
--     conferences, quiz_questions, digest_posts — all with RLS enabled.
--   * Adds ONE extra select policy on the existing thesis_requests table so a
--     student can read their own requests (needed for the Thesis Update page).
--     It does not drop, replace or loosen any existing policy.
--   * Adds RPC respond_to_quotation() so a student can accept or decline a
--     quotation without being given general UPDATE rights on thesis_requests.
--
-- It does NOT modify the profiles table, the existing thesis_requests columns
-- or policies, authentication settings, or the is_ocued_admin() function.
--
-- Depends on: public.is_ocued_admin() (already exists), public.thesis_requests.

begin;

-- ---------- helper: updated_at ----------
create or replace function public.ocued_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- helper: does the current user own this thesis request?
create or replace function public.ocued_owns_request(p_request_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.thesis_requests r
    where r.id = p_request_id and r.student_id = auth.uid()
  );
$$;
revoke all on function public.ocued_owns_request(uuid) from public;
grant execute on function public.ocued_owns_request(uuid) to authenticated;

-- ---------- existing table: students read their own requests ----------
alter table public.thesis_requests enable row level security;
drop policy if exists "ocued students read own requests" on public.thesis_requests;
create policy "ocued students read own requests" on public.thesis_requests
  for select to authenticated
  using (student_id = auth.uid());

-- ---------- thesis_updates: progress tracking ----------
create table if not exists public.thesis_updates (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.thesis_requests(id) on delete cascade,
  stage text not null default 'intake'
    check (stage in ('intake','synopsis','data_collection','analysis','writing','review','final','delivered')),
  progress int not null default 0 check (progress between 0 and 100),
  title text not null check (char_length(title) between 1 and 200),
  body text check (body is null or char_length(body) <= 10000),
  visible_to_student boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists thesis_updates_request_idx on public.thesis_updates(request_id, created_at desc);
drop trigger if exists thesis_updates_touch on public.thesis_updates;
create trigger thesis_updates_touch before update on public.thesis_updates
  for each row execute function public.ocued_touch_updated_at();

alter table public.thesis_updates enable row level security;
drop policy if exists "ocued admin all thesis_updates" on public.thesis_updates;
create policy "ocued admin all thesis_updates" on public.thesis_updates
  for all to authenticated
  using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "ocued student reads published updates" on public.thesis_updates;
create policy "ocued student reads published updates" on public.thesis_updates
  for select to authenticated
  using (visible_to_student and public.ocued_owns_request(request_id));

-- ---------- thesis_messages: student ↔ admin messaging / change requests ----------
create table if not exists public.thesis_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.thesis_requests(id) on delete cascade,
  sender_role text not null check (sender_role in ('student','admin')),
  sender_id uuid not null default auth.uid(),
  kind text not null default 'message' check (kind in ('message','change_request')),
  body text not null check (char_length(body) between 1 and 5000),
  admin_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists thesis_messages_request_idx on public.thesis_messages(request_id, created_at);

alter table public.thesis_messages enable row level security;
drop policy if exists "ocued admin all thesis_messages" on public.thesis_messages;
create policy "ocued admin all thesis_messages" on public.thesis_messages
  for all to authenticated
  using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "ocued student reads own messages" on public.thesis_messages;
create policy "ocued student reads own messages" on public.thesis_messages
  for select to authenticated
  using (public.ocued_owns_request(request_id));
drop policy if exists "ocued student sends own messages" on public.thesis_messages;
create policy "ocued student sends own messages" on public.thesis_messages
  for insert to authenticated
  with check (
    sender_role = 'student'
    and sender_id = auth.uid()
    and admin_read = false
    and public.ocued_owns_request(request_id)
  );

-- ---------- payments ----------
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.thesis_requests(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  status text not null default 'received' check (status in ('pending','received','refunded')),
  paid_on date,
  method text check (method is null or char_length(method) <= 50),
  reference text check (reference is null or char_length(reference) <= 120),
  note text check (note is null or char_length(note) <= 1000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists payments_request_idx on public.payments(request_id);

alter table public.payments enable row level security;
drop policy if exists "ocued admin all payments" on public.payments;
create policy "ocued admin all payments" on public.payments
  for all to authenticated
  using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "ocued student reads own payments" on public.payments;
create policy "ocued student reads own payments" on public.payments
  for select to authenticated
  using (public.ocued_owns_request(request_id));

-- ---------- conferences ----------
create table if not exists public.conferences (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  city text, state text,
  start_date date not null,
  end_date date,
  registration_deadline date,
  fees text check (fees is null or char_length(fees) <= 300),
  website text check (website is null or website ~* '^https?://'),
  notes text check (notes is null or char_length(notes) <= 2000),
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
drop trigger if exists conferences_touch on public.conferences;
create trigger conferences_touch before update on public.conferences
  for each row execute function public.ocued_touch_updated_at();

alter table public.conferences enable row level security;
drop policy if exists "ocued admin all conferences" on public.conferences;
create policy "ocued admin all conferences" on public.conferences
  for all to authenticated
  using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "ocued public reads published conferences" on public.conferences;
create policy "ocued public reads published conferences" on public.conferences
  for select to anon, authenticated
  using (published);

-- ---------- quiz_questions ----------
create table if not exists public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  question text not null check (char_length(question) between 1 and 2000),
  option_a text not null, option_b text not null,
  option_c text not null, option_d text not null,
  correct_option text not null check (correct_option in ('A','B','C','D')),
  explanation text,
  subspecialty text,
  publish_date date not null default current_date,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists quiz_questions_touch on public.quiz_questions;
create trigger quiz_questions_touch before update on public.quiz_questions
  for each row execute function public.ocued_touch_updated_at();

alter table public.quiz_questions enable row level security;
drop policy if exists "ocued admin all quiz_questions" on public.quiz_questions;
create policy "ocued admin all quiz_questions" on public.quiz_questions
  for all to authenticated
  using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "ocued public reads released quiz" on public.quiz_questions;
create policy "ocued public reads released quiz" on public.quiz_questions
  for select to anon, authenticated
  using (published and publish_date <= current_date);

-- ---------- digest_posts ----------
create table if not exists public.digest_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  category text not null default 'Clinical Pearls',
  body text not null check (char_length(body) between 1 and 20000),
  source text,
  publish_date date not null default current_date,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists digest_posts_touch on public.digest_posts;
create trigger digest_posts_touch before update on public.digest_posts
  for each row execute function public.ocued_touch_updated_at();

alter table public.digest_posts enable row level security;
drop policy if exists "ocued admin all digest_posts" on public.digest_posts;
create policy "ocued admin all digest_posts" on public.digest_posts
  for all to authenticated
  using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "ocued public reads released digest" on public.digest_posts;
create policy "ocued public reads released digest" on public.digest_posts
  for select to anon, authenticated
  using (published and publish_date <= current_date);

-- ---------- RPC: student responds to a quotation ----------
-- Accept → status 'accepted'. Decline → status back to 'reviewing' and the
-- reason is recorded as a change request, so the admin can revise the quote.
create or replace function public.respond_to_quotation(p_request_id uuid, p_accept boolean, p_note text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select status into v_status from public.thesis_requests
    where id = p_request_id and student_id = auth.uid()
    for update;
  if not found then
    raise exception 'Request not found' using errcode = '42501';
  end if;
  if v_status <> 'quoted' then
    raise exception 'This request has no open quotation' using errcode = '22023';
  end if;
  if p_accept then
    update public.thesis_requests set status = 'accepted' where id = p_request_id;
    insert into public.thesis_messages(request_id, sender_role, sender_id, kind, body)
      values (p_request_id, 'student', auth.uid(), 'message',
              'Quotation accepted.' || coalesce(' ' || nullif(trim(p_note), ''), ''));
    return 'accepted';
  else
    update public.thesis_requests set status = 'reviewing' where id = p_request_id;
    insert into public.thesis_messages(request_id, sender_role, sender_id, kind, body)
      values (p_request_id, 'student', auth.uid(), 'change_request',
              'Quotation declined.' || coalesce(' Reason: ' || nullif(trim(p_note), ''), ''));
    return 'reviewing';
  end if;
end $$;
revoke all on function public.respond_to_quotation(uuid, boolean, text) from public;
grant execute on function public.respond_to_quotation(uuid, boolean, text) to authenticated;

-- ---------- grants (RLS still decides which rows) ----------
grant select, insert, update, delete on public.thesis_updates, public.thesis_messages,
  public.payments, public.conferences, public.quiz_questions, public.digest_posts to authenticated;
grant select on public.conferences, public.quiz_questions, public.digest_posts to anon;

commit;
