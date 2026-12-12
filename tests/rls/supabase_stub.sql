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

-- ---------- baseline application schema (live-like) ----------
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
-- Excessive Supabase default privileges are left in place on purpose (as on live).

create or replace function public.is_ocued_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admin_users a where a.user_id = auth.uid())
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text, email text, mobile text, course text, college text, university text,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "Students view own profile" on public.profiles for select to authenticated using (id = auth.uid());
create policy "Students update own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "Admins view all profiles" on public.profiles for select to authenticated using (public.is_ocued_admin());

-- Registration trigger (Supabase template style).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, new.raw_user_meta_data ->> 'full_name')
  on conflict (id) do nothing;
  return new;
end $$;
alter table auth.users add column if not exists raw_user_meta_data jsonb default '{}'::jsonb;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create table if not exists public.thesis_requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null default auth.uid() references auth.users(id),
  service_type text,
  thesis_topic text,
  requirements text,
  deadline date,
  status text not null default 'submitted',
  quotation numeric(12,2),
  created_at timestamptz not null default now()
);
alter table public.thesis_requests enable row level security;
create policy "Students submit own requests" on public.thesis_requests for insert to authenticated with check (student_id = auth.uid());
create policy "Students view own requests" on public.thesis_requests for select to authenticated using (student_id = auth.uid());
create policy "Admins view all requests" on public.thesis_requests for select to authenticated using (public.is_ocued_admin());
create policy "Admins update all requests" on public.thesis_requests for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());

-- Event trigger ensure_rls: enables RLS on every new table in public (live behaviour).
create or replace function public.rls_auto_enable() returns event_trigger
language plpgsql as $$
declare r record;
begin
  for r in select * from pg_event_trigger_ddl_commands() where command_tag = 'CREATE TABLE' and schema_name = 'public' loop
    execute format('alter table %s enable row level security', r.object_identity);
  end loop;
end $$;
drop event trigger if exists ensure_rls;
create event trigger ensure_rls on ddl_command_end when tag in ('CREATE TABLE')
  execute function public.rls_auto_enable();
