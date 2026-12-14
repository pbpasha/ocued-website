-- REAL PostgreSQL tests for migration 012 (admin-only thesis image and illustration register).
-- Runs after the core, Thesis Production, and ORIE migrations.

select tests.superuser();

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
select tests.check('visual assets: admin can save an unapproved draft figure',
  tests.try($q$insert into public.production_visual_assets
    (title,asset_type,asset_url,caption,alt_text,source_title,usage_rights,status)
    values ('Anterior chamber anatomy','anatomical_diagram','https://example.test/anterior.svg',
      'Schematic anatomy of the anterior chamber.','Diagram showing cornea, iris and lens.',
      'OcuEd original illustration','created_by_ocued','draft')$q$) = 'OK');
select tests.check('visual assets: an asset with unknown rights cannot be approved',
  tests.try($q$update public.production_visual_assets set status='approved',usage_rights='unknown'
    where title='Anterior chamber anatomy'$q$) = '23514'
  and tests.val($q$select status from public.production_visual_assets where title='Anterior chamber anatomy'$q$) = 'draft');
select tests.check('visual assets: admin can approve a complete original illustration',
  tests.try($q$update public.production_visual_assets set status='approved'
    where title='Anterior chamber anatomy'$q$) = 'OK'
  and tests.val($q$select status from public.production_visual_assets where title='Anterior chamber anatomy'$q$) = 'approved'
  and tests.val($q$select approved_by::text from public.production_visual_assets where title='Anterior chamber anatomy'$q$) = tests.id('a1')::text
  and tests.val($q$select (approved_at is not null)::text from public.production_visual_assets where title='Anterior chamber anatomy'$q$) = 'true');
select tests.check('visual assets: approved content cannot be silently edited',
  tests.try($q$update public.production_visual_assets set title='Changed title' where title='Anterior chamber anatomy'$q$) = '22023'
  and tests.val($q$select title from public.production_visual_assets where title='Anterior chamber anatomy'$q$) = 'Anterior chamber anatomy');
select tests.check('visual assets: an approved asset must be moved to draft before edits',
  tests.try($q$update public.production_visual_assets set status='draft' where title='Anterior chamber anatomy'$q$) = 'OK'
  and tests.try($q$update public.production_visual_assets set title='Anterior chamber anatomy revised' where title='Anterior chamber anatomy'$q$) = 'OK');
select tests.check('visual assets: CC BY approval requires attribution and rights evidence',
  tests.try($q$insert into public.production_visual_assets
    (title,asset_type,asset_url,caption,alt_text,source_title,attribution,usage_rights,rights_evidence_url,status)
    values ('Licensed optic nerve diagram','anatomical_diagram','https://example.test/optic-nerve.svg',
      'Diagram of optic nerve head structures.','Illustration showing optic disc and nerve fibre layers.',
      'Example author','Author, title, CC BY 4.0','cc_by','https://example.test/licence','approved')$q$) = 'OK');
select tests.check('visual assets: approved records remain visible to administrators',
  tests.count($q$select 1 from public.production_visual_assets where status='approved'$q$) = 1);
