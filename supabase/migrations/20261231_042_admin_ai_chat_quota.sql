-- Admin "Ask AI" chat (migration 042): a shared daily question limit for the AI chat.
-- The chat runs on Google Gemini's free tier, with Cloudflare Workers AI's free daily allocation as backup. The site's
-- Worker asks this function before every question, with the administrator's own sign-in token: it refuses anyone
-- who is not an OcuEd administrator, and refuses once the team has asked the day's limit, so the free allocation
-- is not exceeded. Only counts are stored here: no questions, no answers.
begin;

create table if not exists public.ocued_ai_chat_usage (
  day date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  questions integer not null default 0 check (questions >= 0),
  primary key (day, user_id)
);
alter table public.ocued_ai_chat_usage enable row level security;
revoke all on public.ocued_ai_chat_usage from anon, authenticated;
grant select on public.ocued_ai_chat_usage to authenticated;
drop policy if exists "admins read AI chat usage" on public.ocued_ai_chat_usage;
create policy "admins read AI chat usage" on public.ocued_ai_chat_usage for select to authenticated using (public.is_ocued_admin());

-- Takes one question from today's shared limit and returns how many are left after it.
create or replace function public.ocued_ai_chat_take_quota()
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare v_day date := (now() at time zone 'UTC')::date; v_used integer; v_limit constant integer := 60;  -- Gemini free tier first; the Workers AI backup uses about 200 neurons a question
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('ocued_ai_chat_usage'));
  select coalesce(sum(questions), 0) into v_used from public.ocued_ai_chat_usage where day = v_day;
  if v_used >= v_limit then
    raise exception 'Today''s AI question limit (%) has been reached. It resets at 5:30 am India time.', v_limit using errcode = 'P0001';
  end if;
  insert into public.ocued_ai_chat_usage(day, user_id, questions) values (v_day, auth.uid(), 1)
  on conflict (day, user_id) do update set questions = public.ocued_ai_chat_usage.questions + 1;
  return v_limit - v_used - 1;
end $$;
revoke all on function public.ocued_ai_chat_take_quota() from public, anon, service_role;
grant execute on function public.ocued_ai_chat_take_quota() to authenticated;

commit;
