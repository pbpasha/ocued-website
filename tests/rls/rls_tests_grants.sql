-- No client role may TRUNCATE (bypasses RLS), REFERENCE or add TRIGGERs to any public table (migration 037),
-- and every public table has row-level security enabled.
select tests.superuser();
select tests.check('grants: anon/authenticated hold no TRUNCATE, REFERENCES or TRIGGER on any public table',
  tests.count($q$select 1 from information_schema.role_table_grants
    where table_schema = 'public' and grantee in ('anon', 'authenticated')
      and privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER')$q$) = 0);
select tests.check('grants: every public table has row-level security enabled',
  tests.count($q$select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity$q$) = 0);
