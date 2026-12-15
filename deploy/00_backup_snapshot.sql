-- OcuEd deployment step 0: IN-DATABASE SNAPSHOT (run before step 2)
--
-- Where:  Supabase Dashboard -> SQL Editor -> New query -> paste this whole file -> Run.
-- What:   copies the three existing tables (profiles, thesis_requests, admin_users) and a
--         record of their permissions, policies, triggers and functions into a new
--         private schema "ocued_backup". It changes nothing in the existing tables.
-- Why:    deploy/99_rollback.sql uses this snapshot to put the permissions back exactly
--         as they were, and the copies let you recover any row by hand.
-- Safety: refuses to run if OcuEd is already deployed or a snapshot already exists.
--         The "ocued_backup" schema is not exposed to the website: the anon and
--         authenticated roles get no access to it.
--
-- This is NOT a replacement for a real backup (a copy outside the database). See
-- docs/INDEPENDENT_SETUP.md, "Backups", for the downloadable copy.
--
-- The whole file runs as one transaction: it either all happens or nothing does.

begin;

do $$
begin
  if to_regprocedure('public.ocued_guard_profile()') is not null
     or to_regclass('public.ocued_audit_log') is not null then
    raise exception 'OcuEd snapshot: OcuEd is already deployed. A snapshot must be taken BEFORE deploy/02_ocued_deploy.sql. Nothing was changed.';
  end if;
  if to_regnamespace('ocued_backup') is not null then
    raise exception 'OcuEd snapshot: schema ocued_backup already exists (a snapshot was taken earlier). Keep it; nothing was changed.';
  end if;
  if to_regclass('public.profiles') is null or to_regclass('public.thesis_requests') is null
     or to_regclass('public.admin_users') is null then
    raise exception 'OcuEd snapshot: public.profiles, public.thesis_requests or public.admin_users is missing. Nothing was changed.';
  end if;
end $$;

create schema ocued_backup;
revoke all on schema ocued_backup from public;
do $$
begin
  -- Supabase roles; skipped where they do not exist.
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on schema ocued_backup from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on schema ocued_backup from authenticated'; end if;
end $$;

-- 1. Row copies.
create table ocued_backup.profiles as select * from public.profiles;
create table ocued_backup.thesis_requests as select * from public.thesis_requests;
create table ocued_backup.admin_users as select * from public.admin_users;

-- 2. When, and how many rows.
create table ocued_backup.meta as
select now() as taken_at,
       current_user as taken_by,
       (select count(*) from public.profiles) as profiles_rows,
       (select count(*) from public.thesis_requests) as thesis_requests_rows,
       (select count(*) from ocued_backup.admin_users) as admin_users_rows;

-- 3. Table settings: RLS on/off and FORCE, for the three tables.
create table ocued_backup.table_settings as
select c.relname::text as table_name, c.relrowsecurity as rls, c.relforcerowsecurity as force_rls
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in ('profiles', 'thesis_requests', 'admin_users');

-- 4. Columns (so a rollback knows which columns existed before).
create table ocued_backup.columns as
select table_name::text, column_name::text, data_type::text, column_default::text, is_nullable::text
from information_schema.columns
where table_schema = 'public' and table_name in ('profiles', 'thesis_requests', 'admin_users');

-- 5. Permissions held by the API roles (table level and column level).
create table ocued_backup.table_grants as
select c.relname::text as table_name, r.rolname::text as grantee, a.privilege_type::text as privilege
from pg_class c join pg_namespace n on n.oid = c.relnamespace
cross join lateral aclexplode(c.relacl) a
join pg_roles r on r.oid = a.grantee
where n.nspname = 'public' and c.relname in ('profiles', 'thesis_requests', 'admin_users')
  and r.rolname in ('anon', 'authenticated');

create table ocued_backup.column_grants as
select c.relname::text as table_name, att.attname::text as column_name, r.rolname::text as grantee,
       a.privilege_type::text as privilege
from pg_class c join pg_namespace n on n.oid = c.relnamespace
join pg_attribute att on att.attrelid = c.oid and att.attnum > 0 and not att.attisdropped
cross join lateral aclexplode(att.attacl) a
join pg_roles r on r.oid = a.grantee
where n.nspname = 'public' and c.relname in ('profiles', 'thesis_requests', 'admin_users')
  and r.rolname in ('anon', 'authenticated');

-- 6. Policies, constraints, triggers and functions as they are now (for comparison).
create table ocued_backup.policies as
select tablename::text as table_name, policyname::text as policy_name, permissive::text, roles::text,
       cmd::text, qual::text, with_check::text
from pg_policies where schemaname = 'public';

create table ocued_backup.constraints as
select c.conrelid::regclass::text as table_name, c.conname::text as constraint_name, pg_get_constraintdef(c.oid) as definition
from pg_constraint c join pg_namespace n on n.oid = c.connamespace
where n.nspname = 'public';

create table ocued_backup.triggers as
select t.tgrelid::regclass::text as table_name, t.tgname::text as trigger_name, pg_get_triggerdef(t.oid) as definition
from pg_trigger t
where not t.tgisinternal
  and t.tgrelid in (select c.oid from pg_class c join pg_namespace n on n.oid = c.relnamespace
                    where n.nspname in ('public', 'auth'));

create table ocued_backup.functions as
select p.oid::regprocedure::text as signature, pg_get_functiondef(p.oid) as definition,
       coalesce(p.proacl, acldefault('f', p.proowner)) as acl
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f';

create table ocued_backup.event_triggers as
select evtname::text as name, evtevent::text as event, evtenabled::text as enabled, evtfoid::regproc::text as function_name
from pg_event_trigger;

-- Nobody but the database owner can read the snapshot.
do $$
begin
  revoke all on all tables in schema ocued_backup from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema ocued_backup from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on all tables in schema ocued_backup from authenticated';
  end if;
end $$;

commit;

-- Result: one row. Check the counts match what you expect.
select 'SNAPSHOT TAKEN' as result, taken_at, profiles_rows, thesis_requests_rows, admin_users_rows from ocued_backup.meta;
