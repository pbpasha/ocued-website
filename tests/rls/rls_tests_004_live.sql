-- Migration 004: privileges on the pre-existing live tables (profiles, thesis_requests, admin_users).
select tests.superuser();

-- anon and table-level privileges
select tests.check('004: anon has no privileges on profiles',
  not has_table_privilege('anon', 'public.profiles', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'));
select tests.check('004: anon has no privileges on thesis_requests',
  not has_table_privilege('anon', 'public.thesis_requests', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'));
select tests.check('004: authenticated cannot DELETE or TRUNCATE profiles / thesis_requests',
  not has_table_privilege('authenticated', 'public.profiles', 'DELETE,TRUNCATE')
  and not has_table_privilege('authenticated', 'public.thesis_requests', 'DELETE,TRUNCATE'));
select tests.check('004: API roles cannot write admin_users',
  not has_table_privilege('authenticated', 'public.admin_users', 'INSERT,UPDATE,DELETE,TRUNCATE')
  and not has_table_privilege('anon', 'public.admin_users', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'));
select tests.check('004: OcuEd tables do not FORCE row level security',
  not exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
              and relname in ('payments', 'ocued_audit_log', 'production_stages', 'production_versions') and relforcerowsecurity));

-- profiles as a student
select tests.login(tests.id('b1'));
select tests.check('004: student updates own profile fields used by the app',
  tests.affected($q$update public.profiles set full_name = 'Student One', mobile = '900', course = 'MS', college = 'GMC', university = 'U', email = 's1@example.test' where id = tests.id('b1')$q$) = 1);
select tests.try($q$update public.profiles set email = 'attacker@evil.test' where id = tests.id('b1')$q$);
select tests.check('004: profile email always stays the login email',
  tests.val($q$select email from public.profiles where id = tests.id('b1')$q$) = 's1@example.test');
select tests.check('004: student cannot change a profile id',
  tests.try($q$update public.profiles set id = tests.id('b2') where id = tests.id('b1')$q$) <> 'OK');
select tests.check('004: student cannot write columns the app does not use (created_at)',
  tests.try($q$update public.profiles set created_at = now() - interval '9 years' where id = tests.id('b1')$q$) = '42501');
select tests.check('004: student cannot update another student''s profile',
  tests.affected($q$update public.profiles set full_name = 'hacked' where id = tests.id('b2')$q$) <= 0);
select tests.check('004: student cannot read another student''s profile',
  tests.count($q$select 1 from public.profiles where id = tests.id('b2')$q$) = 0);
select tests.check('004: student cannot make themselves admin',
  tests.try($q$insert into public.admin_users(user_id) values (tests.id('b1'))$q$) <> 'OK');
select tests.check('004: student cannot read admin_users',
  tests.count($q$select 1 from public.admin_users$q$) <= 0);
select tests.check('004: is_ocued_admin() still false for a student',
  tests.val($q$select public.is_ocued_admin()::text$q$) = 'false');

-- thesis_requests as a student
select tests.check('004: student submits a request with the app''s columns',
  tests.try($q$insert into public.thesis_requests(student_id, service_type, thesis_topic, requirements, deadline) values (tests.id('b1'), 'Synopsis Preparation', '004 app insert', 'r', current_date + 30)$q$) = 'OK');
select tests.check('004: student cannot set created_at on a request',
  tests.try($q$insert into public.thesis_requests(student_id, service_type, thesis_topic, created_at) values (tests.id('b1'), 'x', '004 forged date', now() - interval '1 year')$q$) = '42501');
select tests.check('004: student still sees own requests',
  tests.count($q$select 1 from public.thesis_requests where student_id = tests.id('b1')$q$) >= 2);
select tests.check('004: student cannot see other students'' requests',
  tests.count($q$select 1 from public.thesis_requests where student_id = tests.id('b2')$q$) = 0);

-- admin
select tests.login(tests.id('a1'));
select tests.check('004: is_ocued_admin() still true for the admin',
  tests.val($q$select public.is_ocued_admin()::text$q$) = 'true');
select tests.check('004: admin still reads all profiles',
  tests.count($q$select 1 from public.profiles$q$) >= 3);
select tests.check('004: admin still updates status and quotation',
  tests.affected($q$update public.thesis_requests set status = 'quoted', quotation = 4500 where thesis_topic = '004 app insert'$q$) = 1);
select tests.check('004: admin cannot rewrite created_at or student_id',
  tests.try($q$update public.thesis_requests set created_at = now() where thesis_topic = '004 app insert'$q$) = '42501'
  and tests.try($q$update public.thesis_requests set student_id = tests.id('b2') where thesis_topic = '004 app insert'$q$) = '42501');
select tests.try($q$update public.profiles set email = 'x@y.test' where id = tests.id('b1')$q$);
select tests.superuser();
select tests.check('004: admin cannot change a student''s profile email',
  (select email from public.profiles where id = '00000000-0000-0000-0000-0000000000b1') = 's1@example.test');

-- registration trigger still works after 004
select tests.superuser();
insert into auth.users(id, email, raw_user_meta_data)
  values ('00000000-0000-0000-0000-0000000000b9', 'new@example.test', '{"full_name":"New Student"}');
select tests.check('004: on_auth_user_created still creates the profile on sign-up',
  exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-0000000000b9'
          and email = 'new@example.test' and full_name = 'New Student'));

-- quotation flow still works with the reduced privileges
select tests.login(tests.id('b2'));
select tests.check('004: student can still accept a quotation through the RPC',
  tests.val($q$select public.respond_to_quotation(tests.id('c2'), true, null, 5000)::text$q$) not like 'ERROR:%');

-- FORCE row level security added by an event trigger is switched off again by re-running 004
select tests.superuser();
alter table public.production_stages force row level security;
\ir migrations/20261214_004_live_core_privileges.sql
select tests.check('004: re-running 004 removes FORCE RLS from OcuEd tables',
  not (select relforcerowsecurity from pg_class where oid = 'public.production_stages'::regclass));
