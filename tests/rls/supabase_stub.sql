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
create schema if not exists storage;
create or replace function storage.foldername(object_name text) returns text[]
language sql immutable strict as $foldername$
  select case when $1 = '' then array[]::text[] else string_to_array($1, '/') end
$foldername$;
grant execute on function storage.foldername(text) to anon, authenticated, service_role;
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
-- Same result as Supabase's storage.foldername(): the folder parts of an object path, without the file name.
create or replace function storage.foldername(name text) returns text[]
language sql immutable as $$
  select (string_to_array(name,'/'))[1:greatest(coalesce(array_length(string_to_array(name,'/'),1),0)-1,0)]
$$;
grant execute on function storage.foldername(text) to anon,authenticated,service_role;

-- ---------- baseline application schema (live-like): the same file a new project would use ----------
\ir deploy/fresh_project/00_base_schema.sql
