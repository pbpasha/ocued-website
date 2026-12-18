-- Daily quiz (migration 040): previous quizzes, by date.
-- After a day's quiz closes (24 hours after it goes live) it stays available under "Previous quizzes", listed by
-- date. Students can still answer an old question once (same single-attempt rule) and then see the key and the
-- explanation. The answer key is still never sent before the student's own answer is recorded.
-- in_archive = false keeps a question out of the archive (the single-question days before 18 Dec 2026 were set
-- to false on production as a data step, not here, so this migration changes no existing row).
begin;

alter table public.quiz_questions add column if not exists in_archive boolean not null default true;

-- Dates that have a closed quiz in the archive, newest first (dates and counts only).
create or replace function public.ocued_quiz_archive_days()
returns table (quiz_date date, questions integer)
language sql stable security definer set search_path = '' as $$
  select q.publish_date, count(*)::integer
    from public.quiz_questions q
   where q.published and q.in_archive
     and now() >= public.ocued_quiz_live_from(q.publish_date, q.live_time) + interval '24 hours'
   group by q.publish_date
   order by q.publish_date desc
   limit 1000;
$$;
revoke all on function public.ocued_quiz_archive_days() from public;
grant execute on function public.ocued_quiz_archive_days() to anon, authenticated;

-- One previous day's questions: text and options only (no key, no explanation), in the same order as when live.
create or replace function public.ocued_archived_quiz(p_date date)
returns table (id uuid, question text, option_a text, option_b text, option_c text, option_d text,
               subspecialty text, publish_date date, live_from timestamptz, live_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select q.id, q.question, q.option_a, q.option_b, q.option_c, q.option_d, q.subspecialty, q.publish_date,
         public.ocued_quiz_live_from(q.publish_date, q.live_time),
         public.ocued_quiz_live_from(q.publish_date, q.live_time) + interval '24 hours'
    from public.quiz_questions q
   where q.published and q.in_archive and q.publish_date = p_date
     and now() >= public.ocued_quiz_live_from(q.publish_date, q.live_time) + interval '24 hours'
   order by q.created_at desc
   limit 20;
$$;
revoke all on function public.ocued_archived_quiz(date) from public;
grant execute on function public.ocued_archived_quiz(date) to anon, authenticated;

-- Answers are accepted while a question is live, and afterwards for questions in the archive. Never before it opens.
create or replace function public.ocued_check_quiz_answer(p_question_id uuid, p_answer text)
returns table (correct boolean, correct_option text, explanation text)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_key text;
  v_expl text;
  v_answer text := upper(trim(coalesce(p_answer, '')));
  v_prev public.quiz_attempts%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to answer the quiz' using errcode = '42501';
  end if;
  if v_answer not in ('A', 'B', 'C', 'D') then
    raise exception 'Choose A, B, C or D' using errcode = '22023';
  end if;
  select q.correct_option, q.explanation into v_key, v_expl
    from public.quiz_questions q
   where q.id = p_question_id and q.published
     and now() >= public.ocued_quiz_live_from(q.publish_date, q.live_time)
     and (q.in_archive or now() < public.ocued_quiz_live_from(q.publish_date, q.live_time) + interval '24 hours');
  if not found then
    raise exception 'This question is not available (it has not opened yet or has closed)' using errcode = 'P0002';
  end if;
  insert into public.quiz_attempts(question_id, student_id, answer, correct)
  values (p_question_id, v_uid, v_answer, v_answer = v_key)
  on conflict (question_id, student_id) do nothing;
  select * into v_prev from public.quiz_attempts a where a.question_id = p_question_id and a.student_id = v_uid;
  return query select v_prev.answer = v_key, v_key, v_expl;
end $$;
revoke all on function public.ocued_check_quiz_answer(uuid, text) from public, anon, service_role;
grant execute on function public.ocued_check_quiz_answer(uuid, text) to authenticated;

commit;
