-- OcuEd ROLLBACK OF MIGRATION 005 ONLY (Knowledge Base + Publication Studio)
--
-- Removes exactly what supabase/migrations/20261215_005_knowledge_publication.sql added:
--   tables     public.production_knowledge, public.production_publications
--              (with their indexes, triggers, policies and grants)
--   functions  public.prod_kb_verify, public.prod_pub_set_status, public.prod_pub_validate,
--              public.prod_guard_knowledge, public.prod_guard_publication
-- Everything else stays as it is: profiles, thesis requests, admin users, migrations 001-004,
-- their data, policies and permissions. The website keeps working; the Knowledge Base and
-- Publication Studio pages then show "needs migration 005" and cannot save.
--
-- No data is lost: if either table holds rows, they are first copied into the private schema
-- ocued_backup (not reachable from the website) as rollback005_knowledge_<time> and
-- rollback005_publications_<time>.
--
-- It REFUSES to run (and changes nothing) unless you change NO to YES below, when
-- migration 005 is not applied, and while migration 006 is applied (run 97_rollback_006.sql first).
--
-- Where: Supabase Dashboard -> SQL Editor -> New query -> paste this whole file.
-- Then change NO to YES on the line below and Run. One transaction: all or nothing.
-- The Dashboard will warn that the query contains destructive operations: that is expected
-- for this file only.

begin;
select set_config('ocued.rollback005_confirm', 'NO', true) as confirmation;   -- <- change NO to YES to run

do $$
declare
  v_stamp text := to_char(clock_timestamp(), 'YYYYMMDD_HH24MISS');
  v_k bigint := 0;
  v_p bigint := 0;
begin
  if current_setting('ocued.rollback005_confirm', true) is distinct from 'YES' then
    raise exception 'OcuEd 005 rollback: not confirmed. Change NO to YES on the set_config line and run again. Nothing was changed.';
  end if;
  if to_regclass('public.orie_providers') is not null or to_regclass('public.orie_conference_sources') is not null then
    raise exception 'OcuEd 005 rollback: ORIE is installed and depends on this. Run deploy/orie/97_orie_rollback.sql first. Nothing was changed.';
  end if;
  if to_regclass('public.production_knowledge') is null and to_regclass('public.production_publications') is null
     and to_regprocedure('public.prod_pub_set_status(uuid,text,text,boolean)') is null then
    raise exception 'OcuEd 005 rollback: migration 005 is not applied. Nothing was changed.';
  end if;
  if to_regprocedure('public.prod_pub_rules(uuid,text,text,jsonb,jsonb)') is not null
     or to_regprocedure('public.prod_pub_approval_rules()') is not null
     or to_regprocedure('public.prod_reference_note_rule()') is not null then
    raise exception 'OcuEd 005 rollback: migration 006 is applied and depends on 005. Run deploy/97_rollback_006.sql first. Nothing was changed.';
  end if;

  if to_regclass('public.production_knowledge') is not null then
    execute 'select count(*) from public.production_knowledge' into v_k;
  end if;
  if to_regclass('public.production_publications') is not null then
    execute 'select count(*) from public.production_publications' into v_p;
  end if;

  -- Keep private copies of any rows before removing the tables.
  if v_k > 0 or v_p > 0 then
    create schema if not exists ocued_backup;
    revoke all on schema ocued_backup from public;
    if v_k > 0 then
      execute format('create table ocued_backup.%I as select * from public.production_knowledge', 'rollback005_knowledge_' || v_stamp);
    end if;
    if v_p > 0 then
      execute format('create table ocued_backup.%I as select * from public.production_publications', 'rollback005_publications_' || v_stamp);
    end if;
    execute 'revoke all on all tables in schema ocued_backup from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute 'revoke all on schema ocued_backup from anon';
      execute 'revoke all on all tables in schema ocued_backup from anon';
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute 'revoke all on schema ocued_backup from authenticated';
      execute 'revoke all on all tables in schema ocued_backup from authenticated';
    end if;
  end if;

  -- Tables (their triggers, indexes, policies and grants go with them).
  drop table if exists public.production_publications;
  drop table if exists public.production_knowledge;

  -- Functions added by 005 (no other object uses them once the tables are gone).
  drop function if exists public.prod_pub_set_status(uuid, text, text, boolean);
  drop function if exists public.prod_guard_publication();
  drop function if exists public.prod_pub_validate(uuid, text);
  drop function if exists public.prod_kb_verify(uuid, text, text, text);
  drop function if exists public.prod_guard_knowledge();

  perform set_config('ocued.rollback005_saved', v_k::text || ' knowledge entr' || case when v_k = 1 then 'y' else 'ies' end
                     || ', ' || v_p::text || ' publication package(s) copied to ocued_backup', false);
end $$;

commit;

select 'MIGRATION 005 REMOVED' as result,
       current_setting('ocued.rollback005_saved', true) as saved,
       (select count(*) from public.profiles) as profiles_rows,
       (select count(*) from public.thesis_requests) as thesis_requests_rows;
