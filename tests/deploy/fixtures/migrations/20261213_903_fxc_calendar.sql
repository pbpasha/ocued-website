-- TEST FIXTURE module fxc: like ORIE. Adds a column and a trigger to the core table
-- public.conferences and a table referencing it. Independent of fxa/fxb.
begin;
do $$ begin
  if to_regclass('public.conferences') is null then raise exception 'fxc: apply the core deploy first'; end if;
end $$;
alter table public.conferences add column if not exists fxc_note text;
create table if not exists public.fxc_records (
  id uuid primary key default gen_random_uuid(),
  conference_id uuid unique references public.conferences(id) on delete set null,
  status text not null default 'discovered'
);
alter table public.fxc_records enable row level security;
revoke all on public.fxc_records from public, anon, authenticated;
create or replace function public.fxc_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.published and exists (select 1 from public.fxc_records r where r.conference_id = new.id and r.status <> 'approved') then
    raise exception 'fxc: not approved' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.fxc_guard() from public, anon, authenticated;
drop trigger if exists fxc_guard on public.conferences;
create trigger fxc_guard before update of published on public.conferences
  for each row execute function public.fxc_guard();
commit;
