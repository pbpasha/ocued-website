-- TEST FIXTURE module fxd: ONLY a view on a core table (no function, no table), to prove the
-- core rollback guard also detects modules through dependencies.
begin;
create or replace view public.fxd_upcoming as
  select id, name, start_date from public.conferences where published;
revoke all on public.fxd_upcoming from public, anon, authenticated;
commit;
