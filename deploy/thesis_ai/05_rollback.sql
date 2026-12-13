-- OcuEd Thesis AI ROLLBACK of migration 005 (only if migration 005 must be undone)
--
-- Removes ONLY what deploy/thesis_ai/05_deploy.sql added: the six tai_* tables (with their
-- policies, triggers, indexes and constraints) and the tai_* functions. Migration 005 changed
-- nothing else, so afterwards the database is exactly as it was before 005: migrations 001-004,
-- Thesis Production and every existing row stay untouched. Audit-log entries about Thesis AI
-- (if any) are kept as history.
--
-- It REFUSES to run, and changes nothing, when:
--   * the confirmation below is not changed to YES;
--   * ANY Thesis AI table holds ANY row (templates, theses, chapters, sections, versions or
--     reviews). That data would be lost, and versions and reviews are immutable by design:
--     export what you need; this script will never delete Thesis AI data;
--   * an object outside migration 005 depends on a Thesis AI table or function (nothing is
--     dropped with CASCADE, so PostgreSQL itself refuses);
--   * any object of migration 005 is still present afterwards (self-check).
-- Only the 6 tables and the 27 functions migration 005 defines are dropped, by name.
-- When migration 005 is not present it only reports that there is nothing to roll back.
--
-- Where: Supabase Dashboard -> SQL Editor -> New query -> paste this whole file.
-- Then change NO to YES on the line below and Run. One transaction: all or nothing.
-- The Dashboard may warn that the query contains destructive operations: that is
-- expected for this file only. Run deploy/thesis_ai/05_preflight.sql afterwards
-- (row 14 should say "not applied yet") and deploy/03_verify_deploy.sql (every row PASS).

begin;
select set_config('ocued.tai_rollback_confirm', 'NO', true) as confirmation;   -- <- change NO to YES to run

do $$
declare
  t text;
  r record;
  v_rows bigint;
  v_tables text[] := array['tai_reviews', 'tai_section_versions', 'tai_sections', 'tai_chapters', 'tai_theses', 'tai_templates'];
  -- The 27 functions migration 005 defines. Nothing else is ever dropped.
  v_functions text[] := array['tai_activate_template', 'tai_add_chapter', 'tai_add_section', 'tai_assert_editable', 'tai_audit',
    'tai_clean_text', 'tai_create_template', 'tai_create_thesis', 'tai_guard_api_write', 'tai_import_stage_version',
    'tai_move_item', 'tai_prepare_version', 'tai_protect_structure', 'tai_protect_template', 'tai_protect_thesis',
    'tai_require_admin', 'tai_retire_template', 'tai_review_version', 'tai_save_section_version', 'tai_set_item_archived',
    'tai_structure_problem', 'tai_submit_section', 'tai_update_chapter', 'tai_update_section', 'tai_update_template',
    'tai_update_thesis', 'tai_valid_key'];
begin
  if current_setting('ocued.tai_rollback_confirm', true) is distinct from 'YES' then
    raise exception 'OcuEd Thesis AI rollback: not confirmed. Change NO to YES on the set_config line and run again. Nothing was changed.';
  end if;

  if not exists (select 1 from unnest(v_tables) x where to_regclass('public.' || x) is not null)
     and not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (v_functions)) then
    raise notice 'OcuEd Thesis AI rollback: migration 005 is not present. Nothing to roll back; nothing was changed.';
    return;
  end if;

  -- 1. Refuse if any Thesis AI table holds data.
  foreach t in array v_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('select count(*) from public.%I', t) into v_rows;
      if v_rows > 0 then
        raise exception 'OcuEd Thesis AI rollback: public.% holds % row(s). Thesis AI data exists, so nothing is removed. Nothing was changed.', t, v_rows;
      end if;
    end if;
  end loop;

  -- 2. The tables (empty, checked above). tai_sections and tai_section_versions reference each other.
  if to_regclass('public.tai_sections') is not null then
    alter table public.tai_sections drop constraint if exists tai_sections_approved_version_fkey;
  end if;
  foreach t in array v_tables loop
    execute format('drop table if exists public.%I', t);              -- no CASCADE: dependants make it fail
  end loop;

  -- 3. The functions added by migration 005 (the 27 names above, every signature).
  for r in select p.oid::regprocedure::text as sig from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname = any (v_functions) loop
    execute format('drop function %s', r.sig);                        -- no CASCADE
  end loop;

  -- 4. Self-check: no table, index, constraint, policy, trigger or function of migration 005 may remain.
  if exists (select 1 from unnest(v_tables) x where to_regclass('public.' || x) is not null)
     or exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname like 'tai\_%' and c.relkind in ('i', 'S'))
     or exists (select 1 from pg_constraint c where c.connamespace = 'public'::regnamespace and c.conname like 'tai\_%')
     or exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename like 'tai\_%')
     or exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid where p.proname = any (v_functions))
     or exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (v_functions)) then
    raise exception 'OcuEd Thesis AI rollback: tai_* objects remain after rollback. Nothing was changed.';
  end if;
end $$;

commit;

select case when to_regclass('public.tai_theses') is null then 'THESIS AI NOT PRESENT' else 'THESIS AI STILL PRESENT' end as result,
       (select count(*) from public.production_projects) as production_projects_rows,
       (select count(*) from public.thesis_requests) as thesis_requests_rows;
