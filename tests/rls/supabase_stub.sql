-- Minimal Supabase-like environment for REAL PostgreSQL RLS tests.
-- ------------------------------------------------------------------
-- THIS IS A STUB, NOT THE PRODUCTION SCHEMA. It recreates only what OcuEd's
-- migrations depend on, so that the migrations can be applied and their RLS
-- policies exercised by real PostgreSQL with real roles.
--
-- Emulated Supabase behaviour:
--   * roles anon, authenticated, service_role (NOLOGIN; tests use SET ROLE)
--   * auth.uid() reads the JWT "sub" claim from request.jwt.claims, as Supabase does
--   * Supabase's default privileges: every new table / function / sequence in
--     public is granted to anon, authenticated and service_role. This matters:
--     "revoke ... from public" does NOT remove those grants.
--
-- Baseline modelled on the LIVE schema as reported by the administrator (2026-12-12):
--   tables profiles, thesis_requests, admin_users (RLS enabled on all three);
--   functions handle_new_user() (trigger on_auth_user_created on auth.users),
--   is_ocued_admin(), rls_auto_enable() (event trigger ensure_rls);
--   policies: students view/update own profile, admins view all profiles,
--   students submit/view own requests, admins view/update all requests;
--   excessive (Supabase default) table privileges on profiles and thesis_requests.
-- STILL ASSUMED (function bodies and column lists were not supplied; check with
-- deploy/01_preflight_check.sql): admin_users(user_id), is_ocued_admin() as a
-- SECURITY DEFINER lookup in admin_users, handle_new_user() inserting id/email/full_name,
-- rls_auto_enable() only enabling RLS on new public tables.

create extension if not exists pgcrypto;
create schema if not exists extensions;
create or replace function extensions.hmac(data bytea, key bytea, type text)
returns bytea language sql immutable strict as $test_hmac$
  select public.hmac(data, key, type)
$test_hmac$;
create schema if not exists vault;
create table if not exists vault.decrypted_secrets(name text primary key, decrypted_secret text not null);
insert into vault.decrypted_secrets(name, decrypted_secret)
values ('orie_scheduler_hmac_secret', 'a-long-test-hmac-secret-value-with-more-than-32-bytes')
on conflict (name) do update set decrypted_secret = excluded.decrypted_secret;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
end $$;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

create table if not exists auth.users (
  id uuid primary key,
  email text unique
);

create or replace function auth.uid() returns uuid
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Supabase default privileges (applied to objects the migration owner creates).
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

alter table auth.users add column if not exists raw_user_meta_data jsonb default '{}'::jsonb;

-- ---------- minimal Supabase Storage model (exercises private-bucket RLS) ----------
create schema if not exists storage;
grant usage on schema storage to anon, authenticated, service_role;
create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null references storage.buckets(id),
  name text not null,
  unique(bucket_id,name)
);
alter table storage.objects enable row level security;
grant select on storage.buckets to authenticated,service_role;
grant select,insert on storage.objects to anon,authenticated,service_role;

-- ---------- baseline application schema (live-like): the same file a new project would use ----------
\ir deploy/fresh_project/00_base_schema.sql
-- Supabase Storage helper used by production storage-object RLS policies.
-- Keep this in the isolated test stub; production provides it via Supabase Storage.
create or replace function storage.foldername(name text)
returns text[]
language sql
immutable
strict
as $storage_foldername$
  select case
    when position('/' in name) = 0 then array[]::text[]
    else string_to_array(regexp_replace(name, '/[^/]*$', ''), '/')
  end
$storage_foldername$;
grant execute on function storage.foldername(text) to anon, authenticated, service_role;
