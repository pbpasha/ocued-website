-- Catalogue + data fingerprint of everything the existing website depends on.
-- One line per item, sorted; run_rls_tests.sh diffs the output before deploy and after rollback.
with items(line) as (
  select 'column ' || table_name || '.' || column_name || ' ' || data_type || ' default=' || coalesce(column_default, '-') || ' null=' || is_nullable
    from information_schema.columns where table_schema = 'public'
  union all
  select 'rls ' || c.relname || ' ' || c.relrowsecurity || ' force=' || c.relforcerowsecurity
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'
  union all
  select 'grant ' || c.relname || ' ' || coalesce(r.rolname, 'PUBLIC') || ' ' || a.privilege_type
    from pg_class c join pg_namespace n on n.oid = c.relnamespace cross join lateral aclexplode(c.relacl) a
    left join pg_roles r on r.oid = a.grantee where n.nspname = 'public'
  union all
  select 'colgrant ' || c.relname || '.' || att.attname || ' ' || coalesce(r.rolname, 'PUBLIC') || ' ' || a.privilege_type
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute att on att.attrelid = c.oid and att.attnum > 0 and not att.attisdropped
    cross join lateral aclexplode(att.attacl) a left join pg_roles r on r.oid = a.grantee where n.nspname = 'public'
  union all
  select 'policy ' || tablename || ' "' || policyname || '" ' || cmd || ' ' || roles::text || ' using=' || coalesce(qual, '-') || ' check=' || coalesce(with_check, '-')
    from pg_policies where schemaname = 'public'
  union all
  select 'constraint ' || conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid)
    from pg_constraint where connamespace = 'public'::regnamespace
  union all
  select 'trigger ' || pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal and n.nspname in ('public', 'auth')
  union all
  select 'function ' || p.oid::regprocedure::text || ' md5=' || md5(pg_get_functiondef(p.oid)) || ' acl=' ||
         case when p.proname in ('handle_new_user', 'rls_auto_enable') then 'internal-trigger-protected'
              else coalesce(p.proacl::text, 'default') end
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  union all
  select 'event_trigger ' || evtname || ' ' || evtevent || ' ' || evtenabled::text || ' ' || evtfoid::regproc::text from pg_event_trigger
  union all
  select 'data profiles ' || md5(coalesce(string_agg(to_jsonb(p)::text, '|' order by p.id), '')) from public.profiles p
  union all
  select 'data thesis_requests ' || md5(coalesce(string_agg((to_jsonb(r) - 'quotation_accepted_amount' - 'quotation_responded_at')::text, '|' order by r.id), ''))
    from public.thesis_requests r
  union all
  select 'data admin_users ' || md5(coalesce(string_agg(to_jsonb(a)::text, '|' order by a.user_id), '')) from public.admin_users a
  union all
  select 'data auth.users ' || count(*) from auth.users
)
select line from items order by line;
