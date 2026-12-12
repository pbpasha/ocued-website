-- OcuEd: READ-ONLY inspection of the live Supabase schema.
-- Run in the Supabase SQL Editor BEFORE applying migrations 002 and 003, and save the output.
-- Every statement is a SELECT on the system catalogue: nothing is created, changed or deleted.

-- 1. Definition of is_ocued_admin(): the whole admin model depends on it.
--    SAFE: it reads a table that students cannot write (e.g. an admins table, or auth.users app_metadata).
--    UNSAFE: it reads a column students can update themselves (e.g. profiles.role / profiles.is_admin)
--            -> any student could make themselves admin. Fix that before anything else.
select p.oid::regprocedure as function, p.prosecdef as security_definer, p.proconfig as settings,
       pg_get_userbyid(p.proowner) as owner, pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'is_ocued_admin';

-- 2. Which migrations appear to be applied (table/function presence).
select 'thesis_messages (001)' as object, to_regclass('public.thesis_messages') is not null as present
union all select 'payments (001)', to_regclass('public.payments') is not null
union all select 'ocued_audit_log (002)', to_regclass('public.ocued_audit_log') is not null
union all select 'ocued_released_quiz (002)', to_regprocedure('public.ocued_released_quiz(integer)') is not null
union all select 'production_projects (003)', to_regclass('public.production_projects') is not null;

-- 3. Column types the migrations rely on (thesis_requests.id and student_id must be uuid).
select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name in ('profiles', 'thesis_requests')
order by table_name, ordinal_position;

-- 4. Every RLS policy in the public schema.
select tablename, policyname, cmd, roles, permissive, qual as using_expr, with_check
from pg_policies where schemaname = 'public' order by tablename, policyname;

-- 5. RLS enabled / forced on every public table.
select c.relname as table, c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' order by 1;

-- 6. Table privileges for the API roles (anon = not signed in, authenticated = any signed-in user).
select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type) as privileges
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated')
group by table_name, grantee order by table_name, grantee;

-- 7. Column-level privileges (profiles: can a student update a role/admin column?).
select table_name, column_name, grantee, privilege_type
from information_schema.column_privileges
where table_schema = 'public' and grantee in ('anon', 'authenticated') and table_name in ('profiles', 'thesis_requests')
order by table_name, column_name, grantee, privilege_type;

-- 8. Functions callable by anon/authenticated, with SECURITY DEFINER and search_path settings.
select p.oid::regprocedure as function, p.prosecdef as security_definer, p.proconfig as settings,
       has_function_privilege('anon', p.oid, 'execute') as anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_execute
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' order by 1;

-- 9. Triggers on public tables.
select event_object_table as table, trigger_name, action_timing, event_manipulation, action_statement
from information_schema.triggers where trigger_schema = 'public' order by 1, 2;

-- 10. Foreign keys and their delete behaviour (cascades that could erase financial records).
select conrelid::regclass as table, conname, confrelid::regclass as references,
       case confdeltype when 'c' then 'CASCADE' when 'r' then 'RESTRICT' when 'a' then 'NO ACTION' when 'n' then 'SET NULL' else confdeltype::text end as on_delete
from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace order by 1, 2;

-- 11. Existing thesis_requests status / quotation values (002 adds NOT VALID checks; existing rows are not rejected).
select status, count(*), min(quotation), max(quotation) from public.thesis_requests group by status order by status;
