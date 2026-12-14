-- REAL PostgreSQL tests for migration 012 (admin-only thesis image and illustration register).
-- Runs after the core, Thesis Production, and ORIE migrations.

select tests.superuser();
create temporary table visual_asset_test_state (name text primary key, result text);
grant all on visual_asset_test_state to anon, authenticated;

select tests.login(tests.id('b1'));
select tests.check('visual assets: student cannot read the admin figure register',
  tests.count($q$select 1 from public.production_visual_assets$q$) = 0);
select tests.check('visual assets: student cannot insert or edit figure records',
  tests.try($q$insert into public.production_visual_assets(title,asset_type,asset_url,usage_rights)
    values ('Student figure','graph','https://example.test/student.svg','created_by_ocued')$q$) = '42501');

select tests.anon();
select tests.check('visual assets: visitor cannot read or create figure records',
  tests.count($q$select 1 from public.production_visual_assets$q$) = -1
  and tests.try($q$insert into public.production_visual_assets(title,asset_type,asset_url,usage_rights)
    values ('Visitor figure','graph','https://example.test/visitor.svg','created_by_ocued')$q$) <> 'OK');

select tests.login(tests.id('a1'));
select tests.check('visual assets: test administrator identity is recognized', public.is_ocued_admin());
insert into visual_asset_test_state values ('draft_insert', tests.try($q$insert into public.production_visual_assets
  (title,asset_type,asset_url,caption,alt_text,source_title,usage_rights,status)
  values ('Anterior chamber anatomy','anatomical_diagram','https://example.test/anterior.svg',
    'Schematic anatomy of the anterior chamber.','Diagram showing cornea, iris and lens.',
    'OcuEd original illustration','created_by_ocued','draft')$q$));
select tests.check('visual assets: admin can save an unapproved draft figure',
  (select result='OK' from visual_asset_test_state where name='draft_insert'),
  (select result from visual_asset_test_state where name='draft_insert'));

insert into visual_asset_test_state values ('unknown_approval', tests.try($q$update public.production_visual_assets set status='approved',usage_rights='unknown'
  where title='Anterior chamber anatomy'$q$));
select tests.check('visual assets: an asset with unknown rights cannot be approved',
  (select result='23514' from visual_asset_test_state where name='unknown_approval'),
  (select result from visual_asset_test_state where name='unknown_approval'));

insert into visual_asset_test_state values ('approve_original', tests.try($q$update public.production_visual_assets set status='approved'
  where title='Anterior chamber anatomy'$q$));
select tests.check('visual assets: admin can approve a complete original illustration',
  (select result='OK' from visual_asset_test_state where name='approve_original')
  and tests.val($q$select status from public.production_visual_assets where title='Anterior chamber anatomy'$q$) = 'approved'
  and tests.val($q$select approved_by::text from public.production_visual_assets where title='Anterior chamber anatomy'$q$) = tests.id('a1')::text
  and tests.val($q$select (approved_at is not null)::text from public.production_visual_assets where title='Anterior chamber anatomy'$q$) = 'true',
  (select result from visual_asset_test_state where name='approve_original'));

insert into visual_asset_test_state values ('edit_approved', tests.try($q$update public.production_visual_assets set title='Changed title' where title='Anterior chamber anatomy'$q$));
select tests.check('visual assets: approved content cannot be silently edited',
  (select result='22023' from visual_asset_test_state where name='edit_approved')
  and tests.val($q$select title from public.production_visual_assets where title='Anterior chamber anatomy'$q$) = 'Anterior chamber anatomy',
  (select result from visual_asset_test_state where name='edit_approved'));

insert into visual_asset_test_state values ('return_to_draft', tests.try($q$update public.production_visual_assets set status='draft' where title='Anterior chamber anatomy'$q$));
insert into visual_asset_test_state values ('edit_draft', tests.try($q$update public.production_visual_assets set title='Anterior chamber anatomy revised' where title='Anterior chamber anatomy'$q$));
select tests.check('visual assets: an approved asset must be moved to draft before edits',
  (select result='OK' from visual_asset_test_state where name='return_to_draft')
  and (select result='OK' from visual_asset_test_state where name='edit_draft'),
  (select result from visual_asset_test_state where name='return_to_draft') || '/' ||
  (select result from visual_asset_test_state where name='edit_draft'));

insert into visual_asset_test_state values ('cc_by_insert', tests.try($q$insert into public.production_visual_assets
  (title,asset_type,asset_url,caption,alt_text,source_title,attribution,usage_rights,rights_evidence_url,status)
  values ('Licensed optic nerve diagram','anatomical_diagram','https://example.test/optic-nerve.svg',
    'Diagram of optic nerve head structures.','Illustration showing optic disc and nerve fibre layers.',
    'Example author','Author, title, CC BY 4.0','cc_by','https://example.test/licence','approved')$q$));
select tests.check('visual assets: CC BY approval requires attribution and rights evidence',
  (select result='OK' from visual_asset_test_state where name='cc_by_insert'),
  (select result from visual_asset_test_state where name='cc_by_insert'));
select tests.check('visual assets: approved records remain visible to administrators',
  tests.count($q$select 1 from public.production_visual_assets where status='approved'$q$) = 1);
