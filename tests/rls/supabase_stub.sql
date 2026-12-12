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
-- ASSUMED baseline (the real definitions were not available in the repository;
-- verify them with docs/sql/inspect_live_schema.sql):
--   * public.profiles and public.thesis_requests with the columns the app uses
--   * public.is_ocued_admin() backed by a separate table public.ocued_admins
--   * baseline policies: students insert/read their own rows, admins read/update all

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

-- ---------- ASSUMED baseline application schema ----------
create table if not exists public.ocued_admins (
  user_id uuid primary key references auth.users(id)
);
revoke all on public.ocued_admins from anon, authenticated;

create or replace function public.is_ocued_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ocued_admins a where a.user_id = auth.uid())
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text, email text, mobile text, course text, college text, university text,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "baseline own profile select" on public.profiles for select to authenticated using (id = auth.uid());
create policy "baseline own profile update" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "baseline own profile insert" on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "baseline admin profiles select" on public.profiles for select to authenticated using (public.is_ocued_admin());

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
create policy "baseline student insert own request" on public.thesis_requests for insert to authenticated with check (student_id = auth.uid());
create policy "baseline admin select requests" on public.thesis_requests for select to authenticated using (public.is_ocued_admin());
create policy "baseline admin update requests" on public.thesis_requests for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());
