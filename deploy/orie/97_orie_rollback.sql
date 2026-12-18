-- OcuEd ORIE ROLLBACK: removes ORIE (migrations 007–009) and nothing else.
--
-- Removes exactly the ORIE objects:
--   triggers   orie_pub_reference_gate on public.production_publications
--              orie_guard_calendar     on public.conferences
--   tables     the 24 public.orie_* tables (dropped one by one, children first; NO CASCADE)
--   functions  every public.orie_* function (dropped one by one; NO CASCADE)
-- It never touches the core tables or their rows: thesis requests, Thesis Production projects and
-- references, Publication Studio packages, the conference calendar (including conferences that ORIE
-- published: they stay on the calendar as ordinary entries), Knowledge Base, profiles, payments.
--
-- It REFUSES to run, and changes nothing, when:
--   * the confirmation below is not changed to YES;
--   * ORIE is not installed;
--   * anything outside ORIE depends on an ORIE object (a view, a foreign key, a function...);
--   * any ORIE table holds data (other than the built-in provider rows and the eight untouched starter
--     sources), UNLESS you also set the archive line to YES: then every ORIE table is copied, row for row, into a new schema
--     orie_archive_<timestamp> (kept; nothing is lost) and only then removed.
--
-- Where: Supabase Dashboard -> SQL Editor -> New query -> paste this whole file, change NO to YES on the
-- confirmation line (and on the archive line only if you want to archive data), then Run.
-- One transaction: all or nothing. Run it BEFORE any core rollback (deploy/97, 98, 99): those refuse while
-- ORIE is installed.

begin;
select set_config('ocued.orie_rollback_confirm', 'NO', true) as confirmation;   -- <- change NO to YES to run
select set_config('ocued.orie_rollback_archive', 'NO', true) as archive_data;   -- <- YES only to archive and remove ORIE data

do $$
declare
  v_tables text[] := array[
    -- 038 (AI Council usage log)
    'orie_ai_usage',
    -- 030 (conference automation) / 029 (journal updates)
    'orie_conference_settings',
    'orie_journal_items', 'orie_journal_scans', 'orie_journal_settings',
    -- 009 / 008 (scheduler ledger and conference children first)
    'orie_scheduler_ticks',
    'orie_conference_change_logs', 'orie_conference_discoveries', 'orie_conferences', 'orie_conference_scan_logs', 'orie_conference_sources',
    -- 007 (children first)
    'orie_research_notes', 'orie_matrix_rows', 'orie_research_projects',
    'orie_statement_sources', 'orie_statements', 'orie_quality_appraisals', 'orie_evidence_entries', 'orie_topics',
    'orie_project_references', 'orie_integrity_notices', 'orie_verification_decisions', 'orie_verification_attempts', 'orie_references',
    'orie_publication_records', 'orie_source_records', 'orie_publications', 'orie_searches', 'orie_providers'];
  t text;
  r record;
  v_rows bigint;
  v_with_data text[] := '{}';
  v_archive text := 'orie_archive_' || to_char(clock_timestamp(), 'YYYYMMDD_HH24MISS');
  v_dep text;
begin
  if current_setting('ocued.orie_rollback_confirm', true) is distinct from 'YES' then
    raise exception 'OcuEd ORIE rollback: not confirmed. Change NO to YES on the confirmation line and run again. Nothing was changed.';
  end if;
  if to_regclass('public.orie_providers') is null and to_regclass('public.orie_conference_sources') is null
     and not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'orie\_%') then
    raise exception 'OcuEd ORIE rollback: ORIE is not installed. Nothing was changed.';
  end if;

  -- 0. Stop the optional Cron job first. This is part of the same transaction and rolls back if a later guard fails.
  if to_regclass('cron.job') is not null then
    execute 'select cron.unschedule(jobid) from cron.job where jobname = ''orie-conference-scheduler''';
  end if;

  -- 1. Nothing outside ORIE may depend on an ORIE table or function.
  select string_agg(distinct coalesce(dc.relname, dp.proname, d.classid::regclass::text || ' ' || d.objid), ', ') into v_dep
    from pg_depend d
    left join pg_rewrite rw on d.classid = 'pg_rewrite'::regclass and rw.oid = d.objid
    left join pg_class dc on dc.oid = coalesce(rw.ev_class, case when d.classid = 'pg_class'::regclass then d.objid end)
    left join pg_constraint con on d.classid = 'pg_constraint'::regclass and con.oid = d.objid
    left join pg_proc dp on d.classid = 'pg_proc'::regclass and dp.oid = d.objid
   where d.deptype = 'n'
     and ((d.refclassid = 'pg_class'::regclass and d.refobjid in (select c.oid from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname like 'orie\_%'))
       or (d.refclassid = 'pg_proc'::regclass and d.refobjid in (select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'orie\_%')))
     and coalesce(dc.relname, (select c2.relname from pg_class c2 where c2.oid = con.conrelid), dp.proname, 'orie_') not like 'orie\_%'
     and not (d.classid = 'pg_trigger'::regclass);
  if v_dep is not null then
    raise exception 'OcuEd ORIE rollback: objects outside ORIE depend on ORIE (%). Remove them first. Nothing was changed.', v_dep;
  end if;

  -- 2. Data: refuse, or archive when asked.
  foreach t in array v_tables loop
    if to_regclass('public.' || t) is not null then
      if t in ('orie_journal_settings', 'orie_conference_settings') then
        -- The single settings row is created by migrations 029 / 030; only an administrator's change counts as data.
        execute format('select count(*) from public.%I where updated_by is not null', t) into v_rows;
      elsif t = 'orie_providers' then
        execute 'select count(*) from public.orie_providers where code not in (''pubmed'',''crossref'',''europepmc'',''pmc'',''publisher'')
                   or last_success_at is not null or last_failure_at is not null' into v_rows;
      elsif t = 'orie_conference_sources' then
        -- The eight migration-seeded candidates are as much part of a fresh install as the
        -- built-in provider rows. Ignore them only while every curated field and safety
        -- default is untouched. Any added or configured source is user data and blocks
        -- a non-archive rollback.
        execute $sources$
          with seed(short_code, name, organisation, scope, country, state, base_url, allowed_hosts, access_method, notes) as (
            values
              ('AIOS', 'AIOS Meetings Calendar', 'All India Ophthalmological Society', 'national', 'India', null::text,
               'https://aios.org/aios-events1.php', array['aios.org']::text[], 'html',
               'Candidate official AIOS meetings calendar. Confirm canonical host, robots.txt, terms and extraction suitability before enabling.'),
              ('KOS', 'KOS Conferences', 'Karnataka Ophthalmic Society', 'state', 'India', 'Karnataka',
               'https://kosonline.org/conferences/', array['kosonline.org']::text[], 'html',
               'Candidate official KOS conferences page. Confirm canonical host, robots.txt, terms and extraction suitability before enabling.'),
              ('TNOA', 'TNOA Upcoming Events', 'Tamil Nadu Ophthalmic Association', 'state', 'India', 'Tamil Nadu',
               'https://tnoa.info/upcoming-events/', array['tnoa.info']::text[], 'html',
               'Candidate official TNOA upcoming-events page. Its terms page states personal-use conditions; review whether automated retrieval is permitted before enabling.'),
              ('VRSI', 'VRSI Conferences', 'Vitreo Retina Society - India', 'subspecialty', 'India', null::text,
               'https://vrsi.in/', array['vrsi.in']::text[], 'html',
               'Candidate official VRSI website; conference information is published by the society. Identify a stable public events URL and review robots.txt and terms before enabling.'),
              ('YOSI', 'YOSI Events Calendar', 'Young Ophthalmologists Society of India', 'national', 'India', null::text,
               'https://yosi.in/events.html', array['yosi.in']::text[], 'html',
               'Candidate official YOSI events calendar. It also lists partner-society events; verify each event against its organiser before approval. Review robots.txt and terms before enabling.'),
              ('AAO', 'AAO Meetings', 'American Academy of Ophthalmology', 'international', 'United States', null::text,
               'https://www.aao.org/meetings', array['www.aao.org']::text[], 'html',
               'Candidate official AAO meetings page. Confirm robots.txt, terms and extraction suitability before enabling.'),
              ('APAO', 'APAO Meeting Calendar', 'Asia-Pacific Academy of Ophthalmology', 'international', null::text, null::text,
               'https://apaophth.org/congress/calendar/', array['apaophth.org']::text[], 'html',
               'Candidate official APAO meeting calendar. Confirm robots.txt, terms and extraction suitability before enabling.'),
              ('PAAO', 'PAAO Events Calendar', 'Pan-American Association of Ophthalmology', 'international', null::text, null::text,
               'https://paao.org/events-calendar/', array['paao.org']::text[], 'html',
               'Candidate official PAAO events calendar. Confirm robots.txt, terms and extraction suitability before enabling.')
          )
          select count(*) from public.orie_conference_sources s
           where not exists (
             select 1 from seed x
              where (s.short_code, s.name, s.organisation, s.scope, s.country, s.state, s.base_url,
                     s.allowed_hosts, s.access_method, s.notes)
                    is not distinct from
                    (x.short_code, x.name, x.organisation, x.scope, x.country, x.state, x.base_url,
                     x.allowed_hosts, x.access_method, x.notes)
                and s.feed_url is null and s.scan_urls = '{}'::text[] and s.scan_interval = interval '7 days'
                and not s.enabled and not s.is_official and s.official_evidence is null
                and s.official_verified_by is null and s.official_verified_at is null
                and s.robots_allows is null and s.robots_notes is null
                and s.terms_allow is null and s.terms_notes is null
                and s.policy_reviewed_by is null and s.policy_reviewed_at is null
                and s.last_scan_at is null and s.last_success_at is null
                and s.consecutive_failures = 0 and s.last_content_hash is null
           )
        $sources$ into v_rows;
      else
        execute format('select count(*) from public.%I', t) into v_rows;
      end if;
      if v_rows > 0 then v_with_data := v_with_data || (t || ' (' || v_rows || ')'); end if;
    end if;
  end loop;
  if cardinality(v_with_data) > 0 then
    if current_setting('ocued.orie_rollback_archive', true) is distinct from 'YES' then
      raise exception 'OcuEd ORIE rollback: ORIE holds data: %. Export it, or set the archive line to YES to copy it into a schema orie_archive_<timestamp> before removal. Nothing was changed.',
        array_to_string(v_with_data, ', ');
    end if;
    execute format('create schema %I', v_archive);
    execute format('revoke all on schema %I from public', v_archive);
    foreach t in array v_tables loop
      if to_regclass('public.' || t) is not null then
        execute format('create table %I.%I as table public.%I', v_archive, t, t);
      end if;
    end loop;
  end if;

  -- 3. Triggers ORIE placed on core tables.
  if to_regclass('public.production_publications') is not null then
    drop trigger if exists orie_pub_reference_gate on public.production_publications;
  end if;
  if to_regclass('public.conferences') is not null then
    drop trigger if exists orie_guard_calendar on public.conferences;
  end if;

  -- 4. Tables, children first. No CASCADE: an unexpected dependency stops the whole rollback.
  foreach t in array v_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('drop table public.%I', t);
    end if;
  end loop;

  -- 5. Functions (all ORIE-owned, prefix orie_). No CASCADE.
  for r in select p.oid::regprocedure::text as sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname like 'orie\_%' and p.prokind = 'f' loop
    execute 'drop function ' || r.sig;
  end loop;

  perform set_config('ocued.orie_rollback_archived_to', case when cardinality(v_with_data) > 0 then v_archive else '' end, true);
end $$;

select 'ORIE REMOVED' as result,
       nullif(current_setting('ocued.orie_rollback_archived_to', true), '') as data_archived_in_schema,
       (select count(*) from public.production_publications) as publication_packages_kept,
       (select count(*) from public.production_references) as project_references_kept,
       (select count(*) from public.conferences) as calendar_conferences_kept;

commit;
