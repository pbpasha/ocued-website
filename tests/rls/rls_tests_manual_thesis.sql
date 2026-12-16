-- RLS and workflow regression for Manual Thesis Production: migrations 021, 022 and 027.
-- Admin a1 may do everything the app needs; students b1/b2 and visitors may do nothing.
-- ---------- projects and private documents (021) ----------
select tests.login(tests.id('a1'));
insert into public.manual_thesis_projects(id,title,reference_profile)
values ('00000000-0000-0000-0000-000000000901','Manual thesis RLS project','THESIS AC -1.docx');
select tests.check('manual thesis: administrator can create projects',
  tests.try($q$insert into public.manual_thesis_projects(id,title) values ('00000000-0000-0000-0000-000000000902','Admin created project')$q$)='OK');
select tests.check('manual thesis: administrator can read projects',
  tests.count($q$select 1 from public.manual_thesis_projects where id in ('00000000-0000-0000-0000-000000000901','00000000-0000-0000-0000-000000000902')$q$)=2);
select tests.check('manual thesis: administrator can record a private source document',
  tests.try($q$insert into public.manual_thesis_documents(id,project_id,document_type,original_name,storage_path,mime_type,size_bytes,version_no,rights_confirmed)
    values ('00000000-0000-0000-0000-000000000911','00000000-0000-0000-0000-000000000901','figure','disc.png',
    '00000000-0000-0000-0000-000000000901/disc.png','image/png',1000,1,true)$q$)='OK');

-- ---------- chapters and immutable revisions (022) ----------
select tests.check('manual thesis: save function creates a chapter',
  tests.try($q$select public.manual_thesis_save_chapter('00000000-0000-0000-0000-000000000901',null,'introduction','Introduction',0,'<p>First text</p>','first')$q$)='OK');
select tests.check('manual thesis: the new chapter has its first revision',
  tests.count($q$select 1 from public.manual_thesis_chapter_versions v join public.manual_thesis_chapters c on c.id=v.chapter_id where c.chapter_key='introduction' and c.project_id='00000000-0000-0000-0000-000000000901'$q$)=1);
-- Statements with side effects run on their own: PostgreSQL does not evaluate AND operands in order.
select tests.check('manual thesis: a second save succeeds',
  tests.try($q$select public.manual_thesis_save_chapter('00000000-0000-0000-0000-000000000901',
     (select id from public.manual_thesis_chapters where chapter_key='introduction' and project_id='00000000-0000-0000-0000-000000000901'),'introduction','Introduction',0,'<p>Second text</p>','second')$q$)='OK');
select tests.check('manual thesis: saving again adds revision 2 and keeps revision 1 unchanged',
  tests.val($q$select string_agg(v.version_no::text||'='||v.content_html,',' order by v.version_no) from public.manual_thesis_chapter_versions v
     join public.manual_thesis_chapters c on c.id=v.chapter_id where c.chapter_key='introduction' and c.project_id='00000000-0000-0000-0000-000000000901'$q$)='1=<p>First text</p>,2=<p>Second text</p>',
  tests.val($q$select string_agg(v.version_no::text||'='||v.content_html,',' order by v.version_no) from public.manual_thesis_chapter_versions v
     join public.manual_thesis_chapters c on c.id=v.chapter_id where c.chapter_key='introduction' and c.project_id='00000000-0000-0000-0000-000000000901'$q$));
select tests.check('manual thesis: revisions cannot be edited, even by an administrator',
  tests.try($q$update public.manual_thesis_chapter_versions set content_html='x'$q$)<>'OK');
select tests.check('manual thesis: revisions cannot be deleted, even by an administrator',
  tests.try($q$delete from public.manual_thesis_chapter_versions$q$)<>'OK');
select tests.check('manual thesis: both revisions remain',
  tests.count($q$select 1 from public.manual_thesis_chapter_versions v join public.manual_thesis_chapters c on c.id=v.chapter_id where c.project_id='00000000-0000-0000-0000-000000000901'$q$)=2);
select tests.check('manual thesis: chapters cannot be deleted from the app',
  tests.try($q$delete from public.manual_thesis_chapters$q$)<>'OK');
select tests.check('manual thesis: the chapter is still there',
  tests.count($q$select 1 from public.manual_thesis_chapters where project_id='00000000-0000-0000-0000-000000000901'$q$)=1);
select public.manual_thesis_save_chapter('00000000-0000-0000-0000-000000000901',null,'results','Results',10,'<p>Results text</p>',null);
select tests.check('manual thesis: reorder moves a chapter up',
  tests.val($q$select public.manual_thesis_reorder_chapter('00000000-0000-0000-0000-000000000901',(select id from public.manual_thesis_chapters where chapter_key='results' and project_id='00000000-0000-0000-0000-000000000901'),'up')::text$q$)='true');
select tests.check('manual thesis: reorder swaps two chapters without new revisions',
  tests.val($q$select string_agg(chapter_key,',' order by sort_order) from public.manual_thesis_chapters where project_id='00000000-0000-0000-0000-000000000901'$q$)='results,introduction'
  and tests.count($q$select 1 from public.manual_thesis_chapter_versions v join public.manual_thesis_chapters c on c.id=v.chapter_id where c.project_id='00000000-0000-0000-0000-000000000901'$q$)=3);

-- ---------- chapter archiving (027) ----------
select tests.check('manual thesis: administrator can archive a chapter',
  tests.affected($q$update public.manual_thesis_chapters set archived_at=now() where chapter_key='results' and project_id='00000000-0000-0000-0000-000000000901'$q$)=1);
select tests.check('manual thesis: administrator can restore an archived chapter',
  tests.affected($q$update public.manual_thesis_chapters set archived_at=null where chapter_key='results' and project_id='00000000-0000-0000-0000-000000000901'$q$)=1);
select tests.check('manual thesis: archiving keeps the chapter revisions',
  tests.count($q$select 1 from public.manual_thesis_chapter_versions v join public.manual_thesis_chapters c on c.id=v.chapter_id where c.chapter_key='results' and c.project_id='00000000-0000-0000-0000-000000000901'$q$)=1);

-- ---------- references and verification (027) ----------
select tests.check('manual thesis: administrator can add an unverified reference',
  tests.try($q$insert into public.manual_thesis_references(id,project_id,title,doi,vancouver_text)
    values ('00000000-0000-0000-0000-000000000921','00000000-0000-0000-0000-000000000901','Central corneal thickness study','10.1000/xyz123',
    'Author A. Central corneal thickness study. J Test. 2020;1(1):1-5.')$q$)='OK');
select tests.check('manual thesis: a new reference starts unverified',
  tests.val($q$select verification_status from public.manual_thesis_references where id='00000000-0000-0000-0000-000000000921'$q$)='unverified');
select tests.check('manual thesis: verifying a reference requires a note on how it was checked',
  tests.try($q$update public.manual_thesis_references set verification_status='verified' where id='00000000-0000-0000-0000-000000000921'$q$)='22023');
select tests.check('manual thesis: a reference can be verified with a note',
  tests.affected($q$update public.manual_thesis_references set verification_status='verified', verification_note='Checked against DOI landing page' where id='00000000-0000-0000-0000-000000000921'$q$)=1);
select tests.check('manual thesis: verification records who verified it and when',
  tests.val($q$select verified_by::text from public.manual_thesis_references where id='00000000-0000-0000-0000-000000000921'$q$)=tests.id('a1')::text
  and tests.val($q$select (verified_at is not null)::text from public.manual_thesis_references where id='00000000-0000-0000-0000-000000000921'$q$)='true');
select tests.check('manual thesis: a verified reference can be edited',
  tests.affected($q$update public.manual_thesis_references set vancouver_text='Author A. Changed citation text. J Test. 2020;1(1):1-5.' where id='00000000-0000-0000-0000-000000000921'$q$)=1);
select tests.check('manual thesis: editing a verified reference returns it to unverified',
  tests.val($q$select verification_status||':'||coalesce(verified_by::text,'none') from public.manual_thesis_references where id='00000000-0000-0000-0000-000000000921'$q$)='unverified:none');
select tests.check('manual thesis: invalid DOI and duplicate DOI in one project are refused',
  tests.try($q$insert into public.manual_thesis_references(project_id,title,doi,vancouver_text) values ('00000000-0000-0000-0000-000000000901','Bad DOI','not-a-doi','Author B. Bad DOI. J Test. 2021.')$q$)='23514'
  and tests.try($q$insert into public.manual_thesis_references(project_id,title,doi,vancouver_text) values ('00000000-0000-0000-0000-000000000901','Duplicate','10.1000/XYZ123','Author C. Duplicate. J Test. 2021.')$q$)='23505');
select tests.check('manual thesis: references cannot be deleted from the app',
  tests.try($q$delete from public.manual_thesis_references$q$)<>'OK');
select tests.check('manual thesis: the reference is still there',
  tests.count($q$select 1 from public.manual_thesis_references$q$)=1);

-- ---------- quality-control reviews (027) ----------
select tests.check('manual thesis: approval is refused while the report has blocking issues',
  tests.try($q$insert into public.manual_thesis_qc_reviews(project_id,decision,report,blocking_issues) values ('00000000-0000-0000-0000-000000000901','approved','{"checks":[]}',2)$q$)='23514');
select tests.check('manual thesis: administrator can record a clean approval',
  tests.try($q$insert into public.manual_thesis_qc_reviews(project_id,decision,report,blocking_issues,chapter_versions) values ('00000000-0000-0000-0000-000000000901','approved','{"checks":[]}',0,'{"introduction":2}')$q$)='OK');
select tests.check('manual thesis: administrator can record a change request',
  tests.try($q$insert into public.manual_thesis_qc_reviews(project_id,decision,report,blocking_issues,notes) values ('00000000-0000-0000-0000-000000000901','changes_requested','{"checks":[]}',3,'Fix citations')$q$)='OK');
select tests.check('manual thesis: a review cannot be recorded in another administrator''s name',
  tests.try($q$insert into public.manual_thesis_qc_reviews(project_id,decision,report,reviewed_by) values ('00000000-0000-0000-0000-000000000901','changes_requested','{}',$q$||quote_literal(tests.id('b1'))||$q$)$q$)='42501');
select tests.check('manual thesis: quality reviews cannot be edited',
  tests.try($q$update public.manual_thesis_qc_reviews set decision='approved'$q$)<>'OK');
select tests.check('manual thesis: quality reviews cannot be deleted',
  tests.try($q$delete from public.manual_thesis_qc_reviews$q$)<>'OK');
select tests.check('manual thesis: both reviews remain',
  tests.count($q$select 1 from public.manual_thesis_qc_reviews$q$)=2);

-- ---------- students and visitors get nothing ----------
select tests.login(tests.id('b1'));
select tests.check('manual thesis: students cannot read projects, documents, chapters, revisions, references or reviews',
  tests.count($q$select 1 from public.manual_thesis_projects$q$)=0
  and tests.count($q$select 1 from public.manual_thesis_documents$q$)=0
  and tests.count($q$select 1 from public.manual_thesis_chapters$q$)=0
  and tests.count($q$select 1 from public.manual_thesis_chapter_versions$q$)=0
  and tests.count($q$select 1 from public.manual_thesis_references$q$)=0
  and tests.count($q$select 1 from public.manual_thesis_qc_reviews$q$)=0);
select tests.check('manual thesis: students cannot create projects, references or reviews',
  tests.try($q$insert into public.manual_thesis_projects(title) values ('Student project')$q$)='42501'
  and tests.try($q$insert into public.manual_thesis_references(project_id,title,vancouver_text) values ('00000000-0000-0000-0000-000000000901','Student ref','Student A. Ref. J. 2020.')$q$)='42501'
  and tests.try($q$insert into public.manual_thesis_qc_reviews(project_id,decision,report) values ('00000000-0000-0000-0000-000000000901','approved','{}')$q$)='42501');
select tests.check('manual thesis: students cannot call the chapter save or reorder functions',
  tests.try($q$select public.manual_thesis_save_chapter('00000000-0000-0000-0000-000000000901',null,'x','X',0,'<p>x</p>',null)$q$)='42501'
  and tests.try($q$select public.manual_thesis_reorder_chapter('00000000-0000-0000-0000-000000000901',(select null::uuid),'up')$q$)='42501');
select tests.check('manual thesis: students cannot update or archive chapters or edit references',
  tests.affected($q$update public.manual_thesis_chapters set archived_at=now()$q$)<=0
  and tests.affected($q$update public.manual_thesis_references set title='hacked'$q$)<=0);
select tests.check('manual thesis: students cannot read or upload private manual thesis files',
  tests.count($q$select 1 from storage.objects where bucket_id='ocued-manual-thesis'$q$)=0
  and tests.try($q$insert into storage.objects(bucket_id,name) values ('ocued-manual-thesis','00000000-0000-0000-0000-000000000901/x.png')$q$)='42501');

select tests.anon();
select tests.check('manual thesis: visitors cannot read any manual thesis table',
  tests.try($q$select 1 from public.manual_thesis_projects$q$)='42501'
  and tests.try($q$select 1 from public.manual_thesis_chapters$q$)='42501'
  and tests.try($q$select 1 from public.manual_thesis_references$q$)='42501'
  and tests.try($q$select 1 from public.manual_thesis_qc_reviews$q$)='42501');
select tests.check('manual thesis: visitors cannot call the chapter functions',
  tests.try($q$select public.manual_thesis_save_chapter('00000000-0000-0000-0000-000000000901',null,'x','X',0,'<p>x</p>',null)$q$)='42501');

select tests.superuser();
select tests.check('manual thesis: RLS is enabled on every manual thesis table',
  (select bool_and(relrowsecurity) from pg_class where relnamespace='public'::regnamespace and relname like 'manual\_thesis\_%' and relkind='r')
  and (select count(*) from pg_class where relnamespace='public'::regnamespace and relname like 'manual\_thesis\_%' and relkind='r')=6);
select tests.check('manual thesis: no delete or truncate privilege for app roles on manual thesis tables',
  not exists (select 1 from information_schema.role_table_grants where table_schema='public' and table_name like 'manual\_thesis\_%'
    and grantee in ('anon','authenticated') and privilege_type in ('DELETE','TRUNCATE'))
  and not exists (select 1 from information_schema.role_table_grants where table_schema='public' and table_name like 'manual\_thesis\_%' and grantee='anon'));
