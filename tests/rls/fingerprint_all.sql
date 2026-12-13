-- Full fingerprint for the Thesis AI (migration 005) deploy tests: the catalogue fingerprint of
-- fingerprint.sql plus a checksum of the rows of EVERY table in public. One line per item, sorted.
-- run_rls_tests.sh --thesis-ai-deploy diffs it before 005, after 005 (ignoring tai_* lines) and
-- after the 005 rollback (exactly).
\ir fingerprint.sql
select 'data ' || c.relname || ' ' ||
       (xpath('/row/c/text()', query_to_xml(format(
          'select count(*) || '':'' || md5(coalesce(string_agg(to_jsonb(t)::text, ''|'' order by to_jsonb(t)::text), '''')) as c from public.%I t',
          c.relname), false, true, '')))[1]::text
  from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1;
