-- OcuEd migration 002: security hardening for migration 001
-- ------------------------------------------------------------------
-- Apply AFTER 20261212_001_command_centre.sql, in the Supabase SQL Editor,
-- first on a staging/branch project. Runs in one transaction; safe to re-run.
-- See docs/SECURITY.md (findings F1–F14) for the reasoning behind every change.
--
-- Summary
--   F1  Quiz answer keys: the public select policy is removed. Students and
--       visitors read released questions through ocued_released_quiz(), which
--       never returns correct_option/explanation, and check an answer through
--       ocued_check_quiz_answer(), which reveals the key only for that question
--       after an answer is submitted.
--   F2  Supabase grants EXECUTE on every new function to anon by default
--       privileges; "revoke ... from public" does not remove that. Revoked here.
--   F3  SECURITY DEFINER functions now use search_path = '' with fully
--       qualified names.
--   F4  thesis_requests guard trigger: students (direct API calls) can never
--       change status, quotation, student_id or created_at, whatever other
--       policies exist on the live table.
--   F5  respond_to_quotation(): the student confirms the amount they saw
--       (p_expected_quotation); the accepted amount and response time are
--       recorded; the note is length-limited.
--   F6  thesis_messages: the admin policy no longer allows admins to post as a
--       student, under another sender_id, or to edit/delete messages. Only
--       admin_read can be updated. created_at cannot be supplied by clients.
--   F7  Payments are append-only: no client UPDATE/DELETE; mistakes are voided
--       through ocued_void_payment() with a reason. Deletion of a thesis request
--       no longer cascades into payment records (ON DELETE RESTRICT).
--   F8  Audit log (ocued_audit_log) for payments and for quotation/status
--       changes on thesis_requests. Admin read-only; nobody can write to it
--       through the API.
--   F9  Table privileges reduced to what the app needs (anon: read published
--       content only; TRUNCATE/REFERENCES/TRIGGER removed).
--   F10 "Today" for quiz/digest release is computed in Asia/Kolkata, matching
--       what students see, instead of the database's UTC current_date.
--   F11 created_by columns can no longer be spoofed by clients.
--
-- Not changed: profiles, is_ocued_admin(), authentication settings and the
-- existing baseline policies on profiles / thesis_requests (unknown from the
-- repository; inspect them with docs/sql/inspect_live_schema.sql).

begin;

-- ---------- 0. preflight ----------
do $$
begin
  if to_regclass('public.thesis_messages') is null or to_regclass('public.payments') is null then
    raise exception 'OcuEd 002: apply 20261212_001_command_centre.sql first';
  end if;
  if to_regprocedure('public.is_ocued_admin()') is null then
    raise exception 'OcuEd 002: public.is_ocued_admin() is missing';
  end if;
end $$;

-- ---------- 1. helpers (F3, F10) ----------
create or replace function public.ocued_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace function public.ocued_owns_request(p_request_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.thesis_requests r
    where r.id = p_request_id and r.student_id = auth.uid()
  );
$$;

-- India is the launch market; release dates are calendar dates in IST.
create or replace function public.ocued_today()
returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

-- True only for direct PostgREST calls (anon / authenticated). Inside a
-- SECURITY DEFINER function current_user is the function owner instead.
create or replace function public.ocued_is_api_call()
returns boolean language sql stable set search_path = '' as $$
  select current_user in ('anon', 'authenticated')
$$;

-- ---------- 2. audit log (F8) ----------
create table if not exists public.ocued_audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  row_id uuid,
  action text not null,
  actor uuid default auth.uid(),
  actor_role text default current_user,
  old_row jsonb,
  new_row jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ocued_audit_log_row_idx on public.ocued_audit_log(table_name, row_id, created_at);
alter table public.ocued_audit_log enable row level security;
revoke all on public.ocued_audit_log from public, anon, authenticated;
grant select on public.ocued_audit_log to authenticated;
drop policy if exists "ocued admin reads audit log" on public.ocued_audit_log;
create policy "ocued admin reads audit log" on public.ocued_audit_log
  for select to authenticated using (public.is_ocued_admin());

create or replace function public.ocued_audit_write(p_table text, p_row_id uuid, p_action text, p_old jsonb, p_new jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.ocued_audit_log(table_name, row_id, action, actor, actor_role, old_row, new_row)
  values (p_table, p_row_id, p_action, auth.uid(), session_user || '/' || current_user, p_old, p_new);
$$;
revoke all on function public.ocued_audit_write(text, uuid, text, jsonb, jsonb) from public, anon, authenticated;

-- ---------- 3. thesis_requests: guard, quotation tracking, audit (F4, F5, F8) ----------
alter table public.thesis_requests add column if not exists quotation_accepted_amount numeric(12,2);
alter table public.thesis_requests add column if not exists quotation_responded_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ocued_thesis_requests_status_chk') then
    -- NOT VALID: enforced for new/changed rows without failing on legacy data.
    alter table public.thesis_requests add constraint ocued_thesis_requests_status_chk
      check (status in ('submitted','reviewing','quoted','accepted','in_progress','completed','rejected')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ocued_thesis_requests_quotation_chk') then
    alter table public.thesis_requests add constraint ocued_thesis_requests_quotation_chk
      check (quotation is null or quotation >= 0) not valid;
  end if;
end $$;

-- SECURITY INVOKER on purpose: current_user must be the caller (see ocued_is_api_call).
create or replace function public.ocued_guard_thesis_request()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.ocued_is_api_call() or public.is_ocued_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.student_id is distinct from auth.uid() then
      raise exception 'A request must belong to the signed-in student' using errcode = '42501';
    end if;
    -- Overwrite rather than reject: column defaults (whatever the live table uses)
    -- are already applied here, so a student's new request always starts as
    -- 'submitted' with no quotation, and nothing a client sends can change that.
    new.status := 'submitted';
    new.quotation := null;
    new.quotation_accepted_amount := null;
    new.quotation_responded_at := null;
    new.created_at := now();
  else
    if new.status is distinct from old.status
       or new.quotation is distinct from old.quotation
       or new.student_id is distinct from old.student_id
       or new.created_at is distinct from old.created_at
       or new.quotation_accepted_amount is distinct from old.quotation_accepted_amount
       or new.quotation_responded_at is distinct from old.quotation_responded_at then
      raise exception 'Only the OcuEd team can change status or quotation' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.ocued_guard_thesis_request() from public, anon, authenticated;

drop trigger if exists ocued_guard_thesis_request on public.thesis_requests;
create trigger ocued_guard_thesis_request before insert or update on public.thesis_requests
  for each row execute function public.ocued_guard_thesis_request();

create or replace function public.ocued_audit_thesis_request()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status
     and new.quotation is not distinct from old.quotation then
    return new;
  end if;
  perform public.ocued_audit_write('thesis_requests', coalesce(new.id, old.id), lower(tg_op),
    case when tg_op = 'INSERT' then null else jsonb_build_object('status', old.status, 'quotation', old.quotation) end,
    case when tg_op = 'DELETE' then null else jsonb_build_object('status', new.status, 'quotation', new.quotation,
      'quotation_accepted_amount', new.quotation_accepted_amount) end);
  return coalesce(new, old);
end $$;
revoke all on function public.ocued_audit_thesis_request() from public, anon, authenticated;

drop trigger if exists ocued_audit_thesis_request on public.thesis_requests;
create trigger ocued_audit_thesis_request after insert or update or delete on public.thesis_requests
  for each row execute function public.ocued_audit_thesis_request();

-- ---------- 4. respond_to_quotation v2 (F2, F3, F5) ----------
drop function if exists public.respond_to_quotation(uuid, boolean, text);
create or replace function public.respond_to_quotation(
  p_request_id uuid, p_accept boolean, p_note text default null, p_expected_quotation numeric default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_quotation numeric;
  v_note text := nullif(left(trim(coalesce(p_note, '')), 2000), '');
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_accept is null then
    raise exception 'Choose accept or decline' using errcode = '22023';
  end if;
  select r.status, r.quotation into v_status, v_quotation
    from public.thesis_requests r
    where r.id = p_request_id and r.student_id = auth.uid()
    for update;
  if not found then
    raise exception 'Request not found' using errcode = '42501';
  end if;
  if v_status <> 'quoted' or v_quotation is null then
    raise exception 'This request has no open quotation' using errcode = '22023';
  end if;
  if p_expected_quotation is not null and p_expected_quotation <> v_quotation then
    raise exception 'The quotation has changed. Please reload the page and review the new amount.' using errcode = '22023';
  end if;
  if p_accept then
    update public.thesis_requests
       set status = 'accepted', quotation_accepted_amount = v_quotation, quotation_responded_at = now()
     where id = p_request_id;
    insert into public.thesis_messages(request_id, sender_role, sender_id, kind, body)
      values (p_request_id, 'student', auth.uid(), 'message',
              'Quotation of INR ' || v_quotation::text || ' accepted.' || coalesce(' ' || v_note, ''));
    return 'accepted';
  else
    update public.thesis_requests
       set status = 'reviewing', quotation_responded_at = now()
     where id = p_request_id;
    insert into public.thesis_messages(request_id, sender_role, sender_id, kind, body)
      values (p_request_id, 'student', auth.uid(), 'change_request',
              'Quotation of INR ' || v_quotation::text || ' declined.' || coalesce(' Reason: ' || v_note, ''));
    return 'reviewing';
  end if;
end $$;
revoke all on function public.respond_to_quotation(uuid, boolean, text, numeric) from public, anon;
grant execute on function public.respond_to_quotation(uuid, boolean, text, numeric) to authenticated;

-- ---------- 5. quiz answer protection (F1, F10) ----------
drop policy if exists "ocued public reads released quiz" on public.quiz_questions;
-- Only the admin policy remains on quiz_questions: students and visitors get no rows.

-- Dropped first so this file can be re-applied after migration 034 widened the result (live_from, live_until).
drop function if exists public.ocued_released_quiz(int);
create or replace function public.ocued_released_quiz(p_limit int default 5)
returns table (id uuid, question text, option_a text, option_b text, option_c text, option_d text,
               subspecialty text, publish_date date)
language sql stable security definer set search_path = '' as $$
  select q.id, q.question, q.option_a, q.option_b, q.option_c, q.option_d, q.subspecialty, q.publish_date
    from public.quiz_questions q
   where q.published and q.publish_date <= public.ocued_today()
   order by q.publish_date desc, q.created_at desc
   limit least(greatest(coalesce(p_limit, 5), 1), 20);
$$;

-- Reveals the key for ONE released question, only together with a submitted answer.
create or replace function public.ocued_check_quiz_answer(p_question_id uuid, p_answer text)
returns table (correct boolean, correct_option text, explanation text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_key text;
  v_expl text;
  v_answer text := upper(trim(coalesce(p_answer, '')));
begin
  if v_answer not in ('A', 'B', 'C', 'D') then
    raise exception 'Choose A, B, C or D' using errcode = '22023';
  end if;
  select q.correct_option, q.explanation into v_key, v_expl
    from public.quiz_questions q
   where q.id = p_question_id and q.published and q.publish_date <= public.ocued_today();
  if not found then
    raise exception 'This question is not available' using errcode = 'P0002';
  end if;
  return query select v_answer = v_key, v_key, v_expl;
end $$;

revoke all on function public.ocued_released_quiz(int) from public;
revoke all on function public.ocued_check_quiz_answer(uuid, text) from public;
grant execute on function public.ocued_released_quiz(int) to anon, authenticated;
grant execute on function public.ocued_check_quiz_answer(uuid, text) to anon, authenticated;

drop policy if exists "ocued public reads released digest" on public.digest_posts;
create policy "ocued public reads released digest" on public.digest_posts
  for select to anon, authenticated
  using (published and publish_date <= public.ocued_today());

-- ---------- 6. thesis_messages (F6) ----------
drop policy if exists "ocued admin all thesis_messages" on public.thesis_messages;
drop policy if exists "ocued admin reads thesis_messages" on public.thesis_messages;
create policy "ocued admin reads thesis_messages" on public.thesis_messages
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admin sends thesis_messages" on public.thesis_messages;
create policy "ocued admin sends thesis_messages" on public.thesis_messages
  for insert to authenticated
  with check (public.is_ocued_admin() and sender_role = 'admin' and sender_id = auth.uid() and admin_read = false);
drop policy if exists "ocued admin marks thesis_messages read" on public.thesis_messages;
create policy "ocued admin marks thesis_messages read" on public.thesis_messages
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());
-- Student select/insert policies from 001 are kept unchanged.

-- ---------- 7. payments: append-only ledger with voiding (F7, F8) ----------
alter table public.payments add column if not exists voided_at timestamptz;
alter table public.payments add column if not exists voided_by uuid;
alter table public.payments add column if not exists void_reason text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ocued_payments_void_chk') then
    alter table public.payments add constraint ocued_payments_void_chk check (
      (voided_at is null and voided_by is null and void_reason is null)
      or (voided_at is not null and char_length(trim(void_reason)) between 3 and 500));
  end if;
end $$;

alter table public.payments drop constraint if exists payments_request_id_fkey;
alter table public.payments add constraint payments_request_id_fkey
  foreign key (request_id) references public.thesis_requests(id) on delete restrict;

drop policy if exists "ocued admin all payments" on public.payments;
drop policy if exists "ocued admin reads payments" on public.payments;
create policy "ocued admin reads payments" on public.payments
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admin records payments" on public.payments;
create policy "ocued admin records payments" on public.payments
  for insert to authenticated with check (public.is_ocued_admin() and voided_at is null);
-- Student policy "ocued student reads own payments" from 001 is kept.

create or replace function public.ocued_protect_payment()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(current_setting('ocued.allow_payment_delete', true), '') = 'on' and not public.ocued_is_api_call() then
      return old;  -- documented emergency hatch for the database owner only
    end if;
    raise exception 'Payment records cannot be deleted. Void the payment instead.' using errcode = '42501';
  end if;
  if old.voided_at is not null then
    raise exception 'A voided payment cannot be changed' using errcode = '42501';
  end if;
  if (to_jsonb(new) - array['voided_at','voided_by','void_reason'])
     is distinct from (to_jsonb(old) - array['voided_at','voided_by','void_reason']) then
    raise exception 'Payment records are append-only. Void it and record a corrected payment.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.ocued_protect_payment() from public, anon, authenticated;
drop trigger if exists ocued_protect_payment on public.payments;
create trigger ocued_protect_payment before update or delete on public.payments
  for each row execute function public.ocued_protect_payment();

create or replace function public.ocued_audit_payment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.ocued_audit_write('payments', coalesce(new.id, old.id),
    case when tg_op = 'UPDATE' and new.voided_at is not null and old.voided_at is null then 'void' else lower(tg_op) end,
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end);
  return coalesce(new, old);
end $$;
revoke all on function public.ocued_audit_payment() from public, anon, authenticated;
drop trigger if exists ocued_audit_payment on public.payments;
create trigger ocued_audit_payment after insert or update or delete on public.payments
  for each row execute function public.ocued_audit_payment();

create or replace function public.ocued_void_payment(p_payment_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Give a reason for voiding this payment' using errcode = '22023';
  end if;
  update public.payments
     set voided_at = now(), voided_by = auth.uid(), void_reason = left(trim(p_reason), 500)
   where id = p_payment_id and voided_at is null;
  if not found then
    raise exception 'Payment not found or already voided' using errcode = 'P0002';
  end if;
end $$;
revoke all on function public.ocued_void_payment(uuid, text) from public, anon;
grant execute on function public.ocued_void_payment(uuid, text) to authenticated;

-- ---------- 8. least-privilege grants (F2, F9, F11) ----------
revoke all on public.thesis_updates, public.thesis_messages, public.payments,
  public.conferences, public.quiz_questions, public.digest_posts from anon, authenticated;

grant select on public.conferences, public.digest_posts to anon;

grant select, delete on public.thesis_updates to authenticated;
grant insert (request_id, stage, progress, title, body, visible_to_student) on public.thesis_updates to authenticated;
grant update (stage, progress, title, body, visible_to_student) on public.thesis_updates to authenticated;

grant select on public.thesis_messages to authenticated;
grant insert (request_id, sender_role, sender_id, kind, body) on public.thesis_messages to authenticated;
grant update (admin_read) on public.thesis_messages to authenticated;

grant select on public.payments to authenticated;
grant insert (request_id, amount, status, paid_on, method, reference, note) on public.payments to authenticated;

grant select, insert, update, delete on public.conferences, public.quiz_questions, public.digest_posts to authenticated;

-- Functions: remove Supabase's default anon EXECUTE where it is not intended.
revoke all on function public.ocued_owns_request(uuid) from public, anon;
grant execute on function public.ocued_owns_request(uuid) to authenticated;
revoke all on function public.ocued_touch_updated_at() from public, anon, authenticated;
revoke all on function public.ocued_is_api_call() from public, anon;
grant execute on function public.ocued_is_api_call() to authenticated;
grant execute on function public.ocued_today() to anon, authenticated;

commit;
