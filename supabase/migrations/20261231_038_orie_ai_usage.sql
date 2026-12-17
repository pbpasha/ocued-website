-- ORIE AI Council usage log (migration 038). Additive only; changes no existing table.
-- One row per call the orie-ai Edge Function makes to a free-tier AI provider. It powers the per-provider
-- daily ceiling (a zero-cost guard on top of each provider's own free quota) and the usage shown in ORIE.
-- Stores NO prompt, answer, topic, document text, student data or key: only provider, model, task, stage,
-- outcome and character counts. Admin-only; append-only (no update or delete for any client role).
begin;

create table if not exists public.orie_ai_usage (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  provider text not null check (provider in ('gemini', 'groq', 'workers_ai', 'openrouter')),
  model text not null default '' check (char_length(model) <= 120),
  task text not null check (task in ('presentation', 'ideas', 'narration')),
  stage text not null check (stage in ('draft', 'synthesize', 'review', 'speak')),
  status text not null check (status in ('ok', 'error')),
  input_chars integer not null default 0 check (input_chars between 0 and 1000000),
  output_chars integer not null default 0 check (output_chars between 0 and 5000000),
  error_kind text check (error_kind is null or error_kind in ('disabled', 'config', 'quota', 'refused', 'upstream', 'timeout', 'bad_output', 'limit'))
);
revoke all on sequence public.orie_ai_usage_id_seq from public, anon, authenticated, service_role;
create index if not exists orie_ai_usage_day_idx on public.orie_ai_usage (provider, created_at desc);

alter table public.orie_ai_usage enable row level security;
drop policy if exists "orie ai usage: admins read" on public.orie_ai_usage;
create policy "orie ai usage: admins read" on public.orie_ai_usage for select to authenticated using (public.is_ocued_admin());
revoke all on public.orie_ai_usage from public, anon, authenticated, service_role;
grant select on public.orie_ai_usage to authenticated;          -- rows are written only through orie_ai_record_usage()

-- Records one call. Admins only; the caller is taken from the JWT, never from the arguments.
create or replace function public.orie_ai_record_usage(
  p_provider text, p_model text, p_task text, p_stage text, p_status text,
  p_input_chars integer, p_output_chars integer, p_error_kind text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  insert into public.orie_ai_usage(created_by, provider, model, task, stage, status, input_chars, output_chars, error_kind)
  values (auth.uid(), p_provider, coalesce(left(p_model, 120), ''), p_task, p_stage, p_status,
          greatest(0, least(coalesce(p_input_chars, 0), 1000000)), greatest(0, least(coalesce(p_output_chars, 0), 5000000)), p_error_kind);
end $$;

-- Calls per provider since 00:00 UTC today (all administrators together), as {"gemini": 3, ...}.
create or replace function public.orie_ai_usage_today()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if auth.uid() is null or not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  select coalesce(jsonb_object_agg(provider, n), '{}'::jsonb) into v
  from (select provider, count(*) as n from public.orie_ai_usage
        where created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc' group by provider) s;
  return v;
end $$;

revoke all on function public.orie_ai_record_usage(text, text, text, text, text, integer, integer, text) from public, anon, authenticated, service_role;
revoke all on function public.orie_ai_usage_today() from public, anon, authenticated, service_role;
grant execute on function public.orie_ai_record_usage(text, text, text, text, text, integer, integer, text) to authenticated;
grant execute on function public.orie_ai_usage_today() to authenticated;

commit;
