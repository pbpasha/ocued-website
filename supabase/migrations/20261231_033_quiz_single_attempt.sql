-- Daily quiz (migration 033): one attempt per student per question.
-- The first submitted answer is recorded and is final: asking again (another tab, another device, a reload) returns
-- the recorded answer and result, never a new check. Answering needs a signed-in account, so attempts belong to a
-- person. The answer key is still revealed only together with that person's recorded answer (migration 002, F1).
begin;

create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.quiz_questions(id) on delete cascade,
  student_id uuid not null,
  answer text not null check (answer in ('A', 'B', 'C', 'D')),
  correct boolean not null,
  answered_at timestamptz not null default now(),
  unique (question_id, student_id)
);
create index if not exists quiz_attempts_student_idx on public.quiz_attempts(student_id, answered_at desc);

alter table public.quiz_attempts enable row level security;
drop policy if exists "quiz attempts: own" on public.quiz_attempts;
create policy "quiz attempts: own" on public.quiz_attempts for select to authenticated
  using (student_id = auth.uid() or public.is_ocued_admin());
-- No client writes: attempts are created only by ocued_check_quiz_answer() and are never changed.
revoke all on public.quiz_attempts from public, anon, authenticated, service_role;
grant select on public.quiz_attempts to authenticated;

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
   where q.id = p_question_id and q.published and q.publish_date <= public.ocued_today();
  if not found then
    raise exception 'This question is not available' using errcode = 'P0002';
  end if;
  insert into public.quiz_attempts(question_id, student_id, answer, correct)
  values (p_question_id, v_uid, v_answer, v_answer = v_key)
  on conflict (question_id, student_id) do nothing;
  -- Whatever was submitted now, the first recorded answer stands.
  select * into v_prev from public.quiz_attempts a where a.question_id = p_question_id and a.student_id = v_uid;
  return query select v_prev.answer = v_key, v_key, v_expl;
end $$;
revoke all on function public.ocued_check_quiz_answer(uuid, text) from public, anon, service_role;
grant execute on function public.ocued_check_quiz_answer(uuid, text) to authenticated;

-- The signed-in student's own attempts on released questions, with the key and explanation for those only.
create or replace function public.ocued_my_quiz_attempts()
returns table (question_id uuid, answer text, correct boolean, correct_option text, explanation text, answered_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.question_id, a.answer, a.correct, q.correct_option, q.explanation, a.answered_at
    from public.quiz_attempts a join public.quiz_questions q on q.id = a.question_id
   where a.student_id = auth.uid() and q.published and q.publish_date <= public.ocued_today();
$$;
revoke all on function public.ocued_my_quiz_attempts() from public, anon, service_role;
grant execute on function public.ocued_my_quiz_attempts() to authenticated;

commit;
