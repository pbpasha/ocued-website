-- OcuEd Staging follow-up: remove inherited API bypass privileges and retire a superseded dataset policy.
-- Existing authenticated row-level policies remain unchanged.
begin;

-- Migration 013 has installed the replacement administrator-only SELECT/INSERT/UPDATE
-- policies. Remove the earlier FOR ALL policy so policy inventory and grants agree.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public'
    and tablename='production_datasets' and policyname='ocued admins read production datasets')
     or not exists (select 1 from pg_policies where schemaname='public'
    and tablename='production_datasets' and policyname='ocued admins add production datasets')
     or not exists (select 1 from pg_policies where schemaname='public'
    and tablename='production_datasets' and policyname='ocued admins update production datasets') then
    raise exception 'Cannot retire legacy dataset policy: replacement admin policies are incomplete';
  end if;
end $$;
drop policy if exists "admins manage production datasets" on public.production_datasets;

-- The university-guidelines table has an administrator-only policy; anon had
-- table-level privileges that were unnecessary and bypassed the intended API boundary.
revoke all privileges on table public.university_guidelines from anon;

-- TRUNCATE bypasses RLS. Keep all existing SELECT/INSERT/UPDATE policies and
-- column privileges, but remove TRUNCATE from API roles on the two affected tables.
revoke truncate on table public.thesis_request_details, public.university_guidelines
  from anon, authenticated;

commit;
