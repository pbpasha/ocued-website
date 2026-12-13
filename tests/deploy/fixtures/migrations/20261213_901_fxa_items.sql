-- TEST FIXTURE module fxa (not a real migration): depends on the core through a foreign key,
-- a core trigger function, a core policy function and an audit call. Like Thesis AI (005).
begin;
do $$ begin
  if to_regclass('public.production_projects') is null then
    raise exception 'fxa: apply the core deploy first';
  end if;
end $$;
create table if not exists public.fxa_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.production_projects(id),
  title text not null,
  updated_at timestamptz not null default now()
);
create index if not exists fxa_items_project_idx on public.fxa_items(project_id);
drop trigger if exists fxa_items_touch on public.fxa_items;
create trigger fxa_items_touch before update on public.fxa_items
  for each row execute function public.ocued_touch_updated_at();
alter table public.fxa_items enable row level security;
revoke all on public.fxa_items from public, anon, authenticated;
grant select on public.fxa_items to authenticated;
drop policy if exists "fxa admin reads" on public.fxa_items;
create policy "fxa admin reads" on public.fxa_items for select to authenticated using (public.is_ocued_admin());
create or replace function public.fxa_count() returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.fxa_items
$$;
revoke all on function public.fxa_count() from public, anon;
commit;
