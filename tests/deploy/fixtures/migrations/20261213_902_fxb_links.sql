-- TEST FIXTURE module fxb: requires module fxa (foreign key) and has a view on a core table.
begin;
do $$ begin
  if to_regclass('public.fxa_items') is null then raise exception 'fxb: deploy module fxa first'; end if;
end $$;
create table if not exists public.fxb_links (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.fxa_items(id),
  url text
);
create or replace view public.fxb_payment_totals as
  select request_id, sum(amount) as total from public.payments group by request_id;
revoke all on public.fxb_links, public.fxb_payment_totals from public, anon, authenticated;
create or replace function public.fxb_ok() returns boolean language sql stable set search_path = '' as $$ select true $$;
commit;
