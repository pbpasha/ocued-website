-- OcuEd production/staging schema drift audit (READ ONLY).
-- Run this file separately in OcuEd-Staging and OcuEd-Production.
-- Compare the JSON results by section. It reads catalog metadata only:
-- no student rows, emails, topics, messages, secrets or payment values are read.
-- It performs no DDL, DML, privilege changes, migrations or function calls.

select
  'environment' as section,
  jsonb_build_object(
    'database', current_database(),
    'server_version', current_setting('server_version'),
    'server_version_num', current_setting('server_version_num')
  ) as report

union all

select
  'core_columns' as section,
  coalesce(
    jsonb_agg(
      jsonb_build_object(
        'table', c.table_name,
        'column', c.column_name,
        'ordinal', c.ordinal_position,
        'type', c.data_type,
        'udt', c.udt_name,
        'nullable', c.is_nullable,
        'default', c.column_default
      )
      order by c.table_name, c.ordinal_position
    ),
    '[]'::jsonb
  ) as report
from information_schema.columns c
where c.table_schema = 'public'
  and c.table_name in (
    'profiles', 'thesis_requests', 'thesis_updates', 'thesis_messages',
    'payments', 'conferences', 'digest_posts', 'quiz_questions'
  )

union all

select
  'table_security' as section,
  coalesce(
    jsonb_agg(
      jsonb_build_object(
        'table', c.relname,
        'rls_enabled', c.relrowsecurity,
        'rls_forced', c.relforcerowsecurity
      )
      order by c.relname
    ),
    '[]'::jsonb
  ) as report
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind in ('r', 'p')

union all

select
  'policies' as section,
  coalesce(
    jsonb_agg(
      jsonb_build_object(
        'table', tablename,
        'policy', policyname,
        'command', cmd,
        'roles', roles,
        'using', qual,
        'with_check', with_check
      )
      order by tablename, policyname
    ),
    '[]'::jsonb
  ) as report
from pg_policies
where schemaname = 'public'

union all

select
  'constraints' as section,
  coalesce(
    jsonb_agg(
      jsonb_build_object(
        'table', rel.relname,
        'constraint', con.conname,
        'type', con.contype,
        'definition', pg_get_constraintdef(con.oid, true),
        'validated', con.convalidated
      )
      order by rel.relname, con.conname
    ),
    '[]'::jsonb
  ) as report
from pg_constraint con
join pg_class rel on rel.oid = con.conrelid
join pg_namespace n on n.oid = rel.relnamespace
where n.nspname = 'public'
  and rel.relname in (
    'profiles', 'thesis_requests', 'thesis_updates', 'thesis_messages',
    'payments', 'conferences', 'digest_posts', 'quiz_questions'
  )

union all

select
  'critical_routines' as section,
  coalesce(
    jsonb_agg(
      jsonb_build_object(
        'signature', p.oid::regprocedure::text,
        'security_definer', p.prosecdef,
        'volatility', p.provolatile,
        'configuration', p.proconfig,
        'owner', pg_get_userbyid(p.proowner)
      )
      order by p.proname, p.oid::regprocedure::text
    ),
    '[]'::jsonb
  ) as report
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'is_ocued_admin', 'ocued_owns_request', 'respond_to_quotation',
    'ocued_released_quiz', 'ocued_check_quiz_answer',
    'ocued_submit_thesis_request', 'manual_thesis_save_chapter',
    'manual_thesis_reorder_chapter', 'orie_require_admin'
  )

order by section;
