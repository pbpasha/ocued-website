-- Test helpers: switch between real database roles and record results.
-- Statements under test run as the REAL anon / authenticated roles, so
-- PostgreSQL itself evaluates the grants and RLS policies.
create schema if not exists tests;
grant usage on schema tests to anon, authenticated;

create table if not exists tests.results (
  id serial primary key, suite text, name text, ok boolean, detail text
);
create table if not exists tests.state (k text primary key, v text);
insert into tests.state values ('suite', 'default') on conflict (k) do nothing;

-- Records a result. SECURITY DEFINER so it works whichever role is active.
create or replace function tests.check(p_name text, p_ok boolean, p_detail text default null)
returns void language sql security definer set search_path = '' as $$
  insert into tests.results(suite, name, ok, detail)
  values ((select v from tests.state where k = 'suite'), p_name, coalesce(p_ok, false), p_detail);
$$;

-- Become a signed-in user (authenticated role + JWT sub claim) or a visitor (anon).
create or replace function tests.login(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'none', false);
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, false);
  perform set_config('role', 'authenticated', false);
end $$;
create or replace function tests.anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'none', false);
  perform set_config('request.jwt.claims', '{"role":"anon"}', false);
  perform set_config('role', 'anon', false);
end $$;
create or replace function tests.superuser() returns void language plpgsql as $$
begin
  perform set_config('role', 'none', false);
  perform set_config('request.jwt.claims', '', false);
end $$;

-- Run SQL as the current role. Returns 'OK' or the SQLSTATE of the error.
create or replace function tests.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'OK';
exception when others then
  return sqlstate;
end $$;

-- Rows affected by a DML statement as the current role; -1 on error.
create or replace function tests.affected(p_sql text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
exception when others then
  return -1;
end $$;

-- Row count of a query as the current role; -1 on error.
create or replace function tests.count(p_sql text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute 'select count(*) from (' || p_sql || ') q' into n;
  return n;
exception when others then
  return -1;
end $$;

-- First column of the first row as text; 'ERROR:<sqlstate>' on error.
create or replace function tests.val(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  return v;
exception when others then
  return 'ERROR:' || sqlstate;
end $$;

grant execute on all functions in schema tests to anon, authenticated;
