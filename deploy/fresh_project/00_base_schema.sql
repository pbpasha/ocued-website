-- OcuEd BASE SCHEMA for a NEW, EMPTY Supabase project (staging copy, or rebuilding without a backup).
-- NEVER run this on the live project: the live project already has these objects.
--
-- It recreates the live schema as described by the administrator on 2026-12-12: tables profiles,
-- thesis_requests, admin_users (RLS on), functions is_ocued_admin(), handle_new_user() (trigger
-- on_auth_user_created), rls_auto_enable() (event trigger ensure_rls) and the seven live policies.
-- Function bodies and column lists are a reconstruction (they were not supplied); on the live project
-- deploy/01_preflight_check.sql checks the parts OcuEd relies on.
-- The automated tests use exactly this file as their "live" baseline (tests/rls/supabase_stub.sql).
--
-- Where: SQL Editor of the NEW project -> paste this whole file -> Run. Then run
-- deploy/00, 01, 02, 03 as for the live project, and add yourself as admin (docs/INDEPENDENT_SETUP.md).

do $$
begin
  if to_regclass('public.profiles') is not null or to_regclass('public.thesis_requests') is not null then
    raise exception 'OcuEd base schema: profiles or thesis_requests already exists. This file is only for a new, empty project. Nothing was changed.';
  end if;
end $$;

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
do $$
begin
  if not exists (select 1 from pg_event_trigger where evtname = 'ensure_rls') then
    create event trigger ensure_rls on ddl_command_end when tag in ('CREATE TABLE')
      execute function public.rls_auto_enable();
  end if;
exception when insufficient_privilege then
  raise notice 'ensure_rls not created (no permission). Every OcuEd table enables RLS itself, so this is not required.';
end $$;
