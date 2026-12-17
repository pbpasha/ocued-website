-- Daily quiz (migration 034): each question is live for exactly 24 hours.
-- It goes live at its publish date + go-live time (India Standard Time, default 9:00 am) and closes 24 hours later
-- (8:59:59 am the next day). Administrators schedule questions ahead; nothing needs to be done on the day.
-- Students see only questions that are live now, and answers are accepted only while the question is live.
begin;

alter table public.quiz_questions add column if not exists live_time time not null default '09:00';

-- When a question goes live (a moment in time), from its date and time in India.
create or replace function public.ocued_quiz_live_from(p_date date, p_time time)
returns timestamptz language sql immutable set search_path = '' as $$
  select (p_date + coalesce(p_time, time '09:00')) at time zone 'Asia/Kolkata';
$$;
revoke all on function public.ocued_quiz_live_from(date, time) from public;
grant execute on function public.ocued_quiz_live_from(date, time) to anon, authenticated;

drop function if exists public.ocued_released_quiz(int);
create function public.ocued_released_quiz(p_limit int default 5)
returns table (id uuid, question text, option_a text, option_b text, option_c text, option_d text,
               subspecialty text, publish_date date, live_from timestamptz, live_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select q.id, q.question, q.option_a, q.option_b, q.option_c, q.option_d, q.subspecialty, q.publish_date,
         public.ocued_quiz_live_from(q.publish_date, q.live_time),
         public.ocued_quiz_live_from(q.publish_date, q.live_time) + interval '24 hours'
    from public.quiz_questions q
   where q.published
     and now() >= public.ocued_quiz_live_from(q.publish_date, q.live_time)
     and now() <  public.ocued_quiz_live_from(q.publish_date, q.live_time) + interval '24 hours'
   order by 9 desc, q.created_at desc
   limit least(greatest(coalesce(p_limit, 5), 1), 20);
$$;
revoke all on function public.ocued_released_quiz(int) from public;
grant execute on function public.ocued_released_quiz(int) to anon, authenticated;

-- When the next scheduled question goes live (time only, no content), for the "next quiz at" message.
create or replace function public.ocued_next_quiz_at()
returns timestamptz language sql stable security definer set search_path = '' as $$
  select min(public.ocued_quiz_live_from(q.publish_date, q.live_time))
    from public.quiz_questions q
   where q.published and public.ocued_quiz_live_from(q.publish_date, q.live_time) > now();
$$;
revoke all on function public.ocued_next_quiz_at() from public;
grant execute on function public.ocued_next_quiz_at() to anon, authenticated;

-- One attempt per student (migration 033), now only while the question is live.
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
     and now() <  public.ocued_quiz_live_from(q.publish_date, q.live_time) + interval '24 hours';
  if not found then
    raise exception 'This question is not live (it has not opened yet or has closed)' using errcode = 'P0002';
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
