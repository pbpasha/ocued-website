-- RLS and workflow regression for migration 012: Images & Illustrations.
select tests.superuser();
insert into public.production_projects(id,request_id,title)
values ('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-0000000000c2','Illustration test project')
on conflict (id) do nothing;

select tests.login(tests.id('a1'));
insert into public.production_illustrations(id,project_id,item_type,asset_kind,title,caption,alt_text,
  source_type,rights_status,rights_notes)
values ('00000000-0000-0000-0000-000000000201','00000000-0000-0000-0000-000000000101',
  'figure','diagram','Optic nerve pathway','Figure showing the optic nerve pathway.','Diagram of the optic nerve pathway.',
  'original','original_work','Created in-house for this thesis project.')
;
insert into public.production_illustration_versions(illustration_id,storage_path,mime_type,file_size,change_note)
values ('00000000-0000-0000-0000-000000000201',
  '00000000-0000-0000-0000-000000000101/00000000-0000-0000-0000-000000000201/00000000-0000-0000-0000-000000000301.png',
  'image/png',100,'Initial approved artwork candidate');

select tests.check('illustrations: figure numbering is assigned by the database',
  tests.val($q$select item_type || ':' || sequence_no from public.production_illustrations where id='00000000-0000-0000-0000-000000000201'$q$)='figure:1');
select tests.check('illustrations: uploaded file creates immutable version 1',
  tests.val($q$select current_version_no::text from public.production_illustrations where id='00000000-0000-0000-0000-000000000201'$q$)='1'
  and tests.count($q$select 1 from public.production_illustration_versions where illustration_id='00000000-0000-0000-0000-000000000201' and version_no=1$q$)=1);
select tests.check('illustrations: human review submission succeeds after required metadata',
  tests.try($q$select public.prod_illustration_set_status('00000000-0000-0000-0000-000000000201','pending_review',null,false)$q$)='OK');
select tests.check('illustrations: approval requires and records human attestation',
  tests.try($q$select public.prod_illustration_set_status('00000000-0000-0000-0000-000000000201','approved','Reviewed source, caption, rights and privacy.',true)$q$)='OK'
  and tests.val($q$select status from public.production_illustrations where id='00000000-0000-0000-0000-000000000201'$q$)='approved');
select tests.check('illustrations: metadata edits reset approval',
  tests.affected($q$update public.production_illustrations set title='Updated optic nerve pathway' where id='00000000-0000-0000-0000-000000000201'$q$)=1
  and tests.val($q$select status from public.production_illustrations where id='00000000-0000-0000-0000-000000000201'$q$)='draft'
  and tests.val($q$select reviewed_at::text from public.production_illustrations where id='00000000-0000-0000-0000-000000000201'$q$) is null);
select tests.check('illustrations: metadata edits create audit snapshots',
  tests.count($q$select 1 from public.ocued_audit_log where table_name='production_illustrations' and row_id='00000000-0000-0000-0000-000000000201' and action='illustration_metadata_updated'$q$)>=1);

insert into public.production_illustrations(id,project_id,item_type,asset_kind,title,caption,alt_text,
  source_type,rights_status,rights_notes,deidentified,consent_status,consent_notes)
values ('00000000-0000-0000-0000-000000000202','00000000-0000-0000-0000-000000000101',
  'figure','clinical_image','Patient fundus image','Clinical image caption.','De-identified retinal image.',
  'patient_image','original_work','Original clinical image; consent review required.',false,'pending','Consent documentation is not yet available.');
insert into public.production_illustration_versions(illustration_id,storage_path,mime_type,file_size,change_note)
values ('00000000-0000-0000-0000-000000000202',
  '00000000-0000-0000-0000-000000000101/00000000-0000-0000-0000-000000000202/00000000-0000-0000-0000-000000000302.png',
  'image/png',100,'Clinical image awaiting privacy review');
select tests.check('illustrations: clinical images cannot enter review without de-identification and consent evidence',
  tests.try($q$select public.prod_illustration_set_status('00000000-0000-0000-0000-000000000202','pending_review',null,false)$q$)='22023');
select tests.check('illustrations: asset versions cannot be updated or deleted',
  tests.affected($q$update public.production_illustration_versions set change_note='tampered' where illustration_id='00000000-0000-0000-0000-000000000201'$q$)=-1
  and tests.affected($q$delete from public.production_illustration_versions where illustration_id='00000000-0000-0000-0000-000000000201'$q$)=-1);

select tests.anon();
select tests.check('illustrations: anonymous users cannot read assets',
  tests.count($q$select 1 from public.production_illustrations$q$)<=0);
select tests.check('illustrations: anonymous users cannot read file versions',
  tests.count($q$select 1 from public.production_illustration_versions$q$)<=0);

select tests.login(tests.id('b1'));
select tests.check('illustrations: students cannot read project assets',
  tests.count($q$select 1 from public.production_illustrations$q$)=0);
select tests.check('illustrations: students cannot read private file version metadata',
  tests.count($q$select 1 from public.production_illustration_versions$q$)=0);
select tests.check('illustrations: students cannot add project assets',
  tests.try($q$insert into public.production_illustrations(project_id,item_type,asset_kind,title,caption,alt_text,rights_status,rights_notes)
    values ('00000000-0000-0000-0000-000000000101','figure','diagram','Student attempt','Caption here','Alt description','original_work','No permission')$q$)<>'OK');
select tests.check('illustrations: students cannot approve assets',
  tests.try($q$select public.prod_illustration_set_status('00000000-0000-0000-0000-000000000201','approved','Forged approval attempt',true)$q$)<>'OK');

select tests.superuser();
select tests.check('illustrations: RLS enabled on metadata and version tables',
  (select relrowsecurity from pg_class where oid='public.production_illustrations'::regclass)
  and (select relrowsecurity from pg_class where oid='public.production_illustration_versions'::regclass));
select tests.check('illustrations: no anonymous table privileges and no student update/delete',
  not has_table_privilege('anon','public.production_illustrations','SELECT')
  and not has_table_privilege('authenticated','public.production_illustration_versions','UPDATE')
  and not has_table_privilege('authenticated','public.production_illustration_versions','DELETE')
  and not has_column_privilege('authenticated','public.production_illustrations','status','UPDATE')
  and not has_column_privilege('authenticated','public.production_illustrations','current_version_no','UPDATE'));
