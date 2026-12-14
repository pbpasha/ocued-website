-- RLS and workflow regression for migration 015: admin-initiated Publication Studio projects.
select tests.superuser();
select tests.login(tests.id('a1'));

select tests.check('publication studio: migration 015 installs one project-origin constraint',
  tests.count($q$select 1 from pg_constraint where conname='production_projects_project_origin_check' and conrelid='public.production_projects'::regclass$q$)=1);
select tests.check('publication studio: administrator can create a project without a student request',
  tests.try($q$select public.prod_create_research_project('Admin initiated cornea research','Cornea','Does intervention X improve corneal outcomes?')$q$)='OK');
select tests.check('publication studio: independent project is labelled admin_research and has no request',
  tests.val($q$select project_origin from public.production_projects where title='Admin initiated cornea research' order by created_at desc limit 1$q$)='admin_research'
  and tests.val($q$select request_id::text from public.production_projects where title='Admin initiated cornea research' order by created_at desc limit 1$q$) is null);
select tests.check('publication studio: independent project stores specialty and research question',
  tests.val($q$select specialty from public.production_projects where title='Admin initiated cornea research' order by created_at desc limit 1$q$)='Cornea'
  and tests.val($q$select research_question from public.production_projects where title='Admin initiated cornea research' order by created_at desc limit 1$q$)='Does intervention X improve corneal outcomes?');
select tests.check('publication studio: independent project starts with all eight production stages',
  tests.count($q$select s.id from public.production_stages s join public.production_projects p on p.id=s.project_id where p.title='Admin initiated cornea research'$q$)=8);
select tests.check('publication studio: existing student projects retain student_thesis origin',
  tests.val($q$select project_origin from public.production_projects where request_id=tests.id('c1') limit 1$q$)='student_thesis');

select tests.anon();
select tests.check('publication studio: anonymous users cannot list production projects',
  tests.count($q$select 1 from public.production_projects$q$)<=0);
select tests.check('publication studio: anonymous users cannot create independent projects',
  tests.try($q$select public.prod_create_research_project('Anonymous attempt','Ophthalmology',null)$q$)='42501');

select tests.login(tests.id('b1'));
select tests.check('publication studio: students cannot list independent projects',
  tests.count($q$select 1 from public.production_projects where project_origin='admin_research'$q$)=0);
select tests.check('publication studio: students cannot create independent projects',
  tests.try($q$select public.prod_create_research_project('Student attempt','Ophthalmology',null)$q$)='42501');

select tests.superuser();
