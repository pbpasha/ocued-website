-- OcuEd migration 004: least privilege on the pre-existing live tables
-- ------------------------------------------------------------------
-- Apply AFTER 001, 002 and 003 (deploy/ocued_deploy.sql applies all four in one
-- transaction). Safe to re-run. Changes privileges and adds one guard trigger;
-- it does not change any row, policy, or the live functions handle_new_user(),
-- is_ocued_admin() or rls_auto_enable().
--
-- Live findings addressed (administrator's inspection, 2026-12-12):
--   L1 profiles and thesis_requests carried Supabase's default privileges
--      (anon and authenticated: ALL, including TRUNCATE, which ignores RLS).
--   L2 A student could write any column of their own profile, including email
--      (shown to the OcuEd team as the contact address) and any internal column.
--   L3 A student could insert or update any thesis_requests column the policies
--      allowed; 002's guard now fixes status/quotation, and column grants here
--      limit what clients can write at all.
--   L4 admin_users must never be writable by API roles.
--   L5 Supabase's ensure_rls event trigger may FORCE row level security on new
--      tables; OcuEd's SECURITY DEFINER functions rely on the table owner not
--      being subject to RLS, so FORCE is switched off on OcuEd's own tables.
--
-- What the app needs after this migration (index.html):
--   profiles:        select; update (full_name, email, mobile, course, college, university);
--                    insert (id + the same columns) for the fallback when no row exists
--   thesis_requests: select; insert (student_id, service_type, thesis_topic, requirements, deadline);
--                    update (status, quotation) - admin rows only, by the live admin policy

begin;

-- ---------- 0. preflight ----------
do $$
begin
  if to_regclass('public.production_projects') is null or to_regclass('public.ocued_audit_log') is null then
    raise exception 'OcuEd 004: apply migrations 002 and 003 first';
  end if;
  if to_regclass('public.profiles') is null or to_regclass('public.thesis_requests') is null then
    raise exception 'OcuEd 004: profiles / thesis_requests not found';
  end if;
end $$;

-- ---------- 1. profiles (L1, L2) ----------
-- Grants only on columns that exist, so an unexpected live column list cannot break the deploy.
do $$
declare
  v_cols text;
begin
  revoke all on public.profiles from anon, authenticated;
  grant select on public.profiles to authenticated;
  select string_agg(quote_ident(column_name), ', ') into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'profiles'
     and column_name in ('full_name', 'email', 'mobile', 'course', 'college', 'university');
  if v_cols is not null then
    execute format('grant update (%s) on public.profiles to authenticated', v_cols);
    execute format('grant insert (id, %s) on public.profiles to authenticated', v_cols);
  end if;
end $$;

-- The signed-in user's own login email (never anyone else's).
create or replace function public.ocued_my_email()
returns text language sql stable security definer set search_path = '' as $$
  select u.email::text from auth.users u where u.id = auth.uid()
$$;
revoke all on function public.ocued_my_email() from public, anon;
grant execute on function public.ocued_my_email() to authenticated;

-- SECURITY INVOKER on purpose: current_user must be the caller (see ocued_is_api_call).
create or replace function public.ocued_guard_profile()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.ocued_is_api_call() then
    return new;              -- handle_new_user(), SQL Editor, service role: unchanged
  end if;
  if tg_op = 'UPDATE' and new.id is distinct from old.id then
    raise exception 'A profile id cannot be changed' using errcode = '42501';
  end if;
  -- The email on a profile is always the account's login email.
  if new.id = auth.uid() then
    new.email := coalesce(public.ocued_my_email(), case when tg_op = 'UPDATE' then old.email else new.email end);
  elsif tg_op = 'UPDATE' then
    new.email := old.email;
  end if;
  return new;
end $$;
revoke all on function public.ocued_guard_profile() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'profiles' and column_name = 'email') then
    execute 'drop trigger if exists ocued_guard_profile on public.profiles';
    execute 'create trigger ocued_guard_profile before insert or update on public.profiles
               for each row execute function public.ocued_guard_profile()';
  end if;
end $$;

-- ---------- 2. thesis_requests (L1, L3) ----------
do $$
declare
  v_cols text;
begin
  revoke all on public.thesis_requests from anon, authenticated;
  grant select on public.thesis_requests to authenticated;
  select string_agg(quote_ident(column_name), ', ') into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'thesis_requests'
     and column_name in ('student_id', 'service_type', 'thesis_topic', 'requirements', 'deadline');
  execute format('grant insert (%s) on public.thesis_requests to authenticated', v_cols);
  -- Row access is still decided by the live admin update policy and 002's guard trigger.
  grant update (status, quotation) on public.thesis_requests to authenticated;
end $$;

-- ---------- 3. admin_users (L4) ----------
do $$
begin
  if to_regclass('public.admin_users') is not null then
    revoke insert, update, delete, truncate, references, trigger on public.admin_users from anon, authenticated;
    -- Reading admin_users is only removed when is_ocued_admin() does not need it
    -- (a SECURITY DEFINER function reads it with its owner's rights).
    if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname = 'is_ocued_admin' and p.pronargs = 0 and p.prosecdef) then
      revoke select on public.admin_users from anon, authenticated;
    else
      revoke select on public.admin_users from anon;
      raise notice 'OcuEd 004: is_ocued_admin() is SECURITY INVOKER; authenticated keeps SELECT on admin_users';
    end if;
  end if;
end $$;

-- ---------- 4. no FORCE row level security on OcuEd tables (L5) ----------
do $$
declare
  t text;
begin
  foreach t in array array['thesis_updates', 'thesis_messages', 'payments', 'conferences', 'quiz_questions',
    'digest_posts', 'ocued_audit_log', 'production_projects', 'production_stages', 'production_versions',
    'production_reviews', 'production_references'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('alter table public.%I no force row level security', t);
    end if;
  end loop;
  if exists (select 1 from pg_class where oid in ('public.thesis_requests'::regclass, 'public.profiles'::regclass)
              and relforcerowsecurity) then
    raise warning 'OcuEd 004: profiles or thesis_requests has FORCE ROW LEVEL SECURITY; respond_to_quotation and prod_create_project may fail. See docs/MIGRATIONS.md.';
  end if;
end $$;

commit;
