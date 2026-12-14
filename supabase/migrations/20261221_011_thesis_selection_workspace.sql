-- OcuEd migration 011: administrator-only thesis selection workspace
-- Stores structured human-reviewed topic feasibility and protocol recommendations.
begin;

do $$
begin
  if to_regclass('public.thesis_requests') is null
     or to_regprocedure('public.is_ocued_admin()') is null then
    raise exception 'OcuEd 011: apply the core Command Centre migrations first';
  end if;
end $$;

create table if not exists public.thesis_selection_cases (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.thesis_requests(id) on delete restrict,
  research_question text not null default '' check (char_length(research_question) <= 5000),
  pico jsonb not null default '{"population":"","intervention":"","comparison":"","outcome":""}'::jsonb
    check (jsonb_typeof(pico) = 'object' and pg_column_size(pico) <= 12000),
  objectives jsonb not null default '[]'::jsonb
    check (jsonb_typeof(objectives) = 'array' and pg_column_size(objectives) <= 12000),
  suggested_design text not null default '' check (char_length(suggested_design) <= 2000),
  study_population text not null default '' check (char_length(study_population) <= 3000),
  feasibility jsonb not null default '{"clinical":"","sample_access":"","time":"","resources":"","ethics":""}'::jsonb
    check (jsonb_typeof(feasibility) = 'object' and pg_column_size(feasibility) <= 16000),
  sample_size_notes text not null default '' check (char_length(sample_size_notes) <= 5000),
  recommendation text not null default '' check (char_length(recommendation) <= 10000),
  decision text not null default 'draft'
    check (decision in ('draft','needs_revision','recommended','deferred')),
  created_by uuid default auth.uid(),
  updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists thesis_selection_cases_updated_idx
  on public.thesis_selection_cases(updated_at desc);

alter table public.thesis_selection_cases enable row level security;
alter table public.thesis_selection_cases no force row level security;
drop policy if exists "thesis selection admin access" on public.thesis_selection_cases;
create policy "thesis selection admin access" on public.thesis_selection_cases
  for all to authenticated
  using (public.is_ocued_admin())
  with check (public.is_ocued_admin());

revoke all on public.thesis_selection_cases from anon, authenticated;
grant select, insert, update on public.thesis_selection_cases to authenticated;

create or replace function public.ocued_selection_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.ocued_selection_touch() from public, anon, authenticated;
drop trigger if exists thesis_selection_touch on public.thesis_selection_cases;
create trigger thesis_selection_touch before insert or update
  on public.thesis_selection_cases for each row
  execute function public.ocued_selection_touch();

commit;
