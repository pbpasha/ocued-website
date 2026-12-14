-- OcuEd ROLLBACK OF MIGRATION 006 ONLY (publication approval rules, reference-note rule)
--
-- Removes exactly what supabase/migrations/20261216_006_publication_approval_rules.sql added:
--   triggers   prod_pub_approval_rules  on public.production_publications
--              prod_reference_note_rule on public.production_references
--   functions  public.prod_pub_approval_rules, public.prod_reference_note_rule,
--              public.prod_pub_rules, public.prod_pub_rules_message,
--              public.prod_pub_reference_check, public.prod_pub_required_stages,
--              public.prod_pub_checklist_keys
-- 006 created no table and no column, so no row is deleted or changed. Packages keep their
-- status, checklist and requirements. Migrations 001-005, their data, policies and permissions
-- stay as they are. Afterwards the server checks only what 005 checks (placeholders and
-- unverified DOIs / PMIDs), and the Publication Studio shows "migration 006 not applied".
--
-- It REFUSES to run (and changes nothing) unless you change NO to YES below, and when
-- migration 006 is not applied.
--
-- Where: Supabase Dashboard -> SQL Editor -> New query -> paste this whole file.
-- Then change NO to YES on the line below and Run. One transaction: all or nothing.
-- The Dashboard will warn that the query contains destructive operations: that is expected
-- for this file only.

begin;
select set_config('ocued.rollback006_confirm', 'NO', true) as confirmation;   -- <- change NO to YES to run

do $$
begin
  if current_setting('ocued.rollback006_confirm', true) is distinct from 'YES' then
    raise exception 'OcuEd 006 rollback: not confirmed. Change NO to YES on the set_config line and run again. Nothing was changed.';
  end if;
  if to_regclass('public.orie_providers') is not null or to_regclass('public.orie_conference_sources') is not null then
    raise exception 'OcuEd 006 rollback: ORIE is installed and depends on this. Run deploy/orie/97_orie_rollback.sql first. Nothing was changed.';
  end if;
  if to_regprocedure('public.prod_pub_rules(uuid,text,text,jsonb,jsonb)') is null
     and to_regprocedure('public.prod_pub_approval_rules()') is null
     and to_regprocedure('public.prod_reference_note_rule()') is null then
    raise exception 'OcuEd 006 rollback: migration 006 is not applied. Nothing was changed.';
  end if;

  if to_regclass('public.production_publications') is not null then
    drop trigger if exists prod_pub_approval_rules on public.production_publications;
  end if;
  if to_regclass('public.production_references') is not null then
    drop trigger if exists prod_reference_note_rule on public.production_references;
  end if;
  drop function if exists public.prod_pub_approval_rules();
  drop function if exists public.prod_reference_note_rule();
  drop function if exists public.prod_pub_rules(uuid, text, text, jsonb, jsonb);
  drop function if exists public.prod_pub_rules_message(jsonb);
  drop function if exists public.prod_pub_reference_check(uuid, text);
  drop function if exists public.prod_pub_required_stages(text);
  drop function if exists public.prod_pub_checklist_keys();
end $$;

commit;

select 'MIGRATION 006 REMOVED' as result,
       (select count(*) from public.production_publications) as publication_packages_kept,
       (select count(*) from public.production_references) as project_references_kept,
       (select count(*) from public.thesis_requests) as thesis_requests_rows;
