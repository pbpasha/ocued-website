-- Journal Updates by subspecialty (migration 055).
select tests.check('journal sub: keywords in the title choose the subspecialty',
  public.ocued_journal_subspecialty('Excimer laser corneal cross-linking for keratoconus', 'American journal of ophthalmology') = 'Cornea & External Eye'
  and public.ocued_journal_subspecialty('Selective laser trabeculoplasty versus latanoprost', null) = 'Glaucoma'
  and public.ocued_journal_subspecialty('Intravitreal aflibercept in retinopathy of prematurity', null) = 'Paediatric Ophthalmology'
  and public.ocued_journal_subspecialty('Fluid fluctuation in neovascular age-related macular degeneration', null) = 'Retina & Vitreous');
select tests.check('journal sub: the journal name is used when the title has no clue, otherwise General / Other',
  public.ocued_journal_subspecialty('Long-term outcomes of a new device', 'Journal of glaucoma') = 'Glaucoma'
  and public.ocued_journal_subspecialty('Organ-on-a-chip systems for laboratory research', 'Indian journal of ophthalmology') is null);
select tests.anon();
select tests.check('journal sub: visitors cannot call the sorter directly',
  tests.try($q$select public.ocued_journal_subspecialty('x', 'y')$q$) <> 'OK');
select tests.superuser();
insert into public.digest_posts(id, title, category, body, publish_date, published) values
  ('00000000-0000-0000-0000-00000000f551', 'Endoscopic dacryocystorhinostomy outcomes', 'Journal Highlights', 'International ophthalmology · 01 Dec 2026', current_date, false),
  ('00000000-0000-0000-0000-00000000f552', 'New results', 'Journal Highlights', 'Cornea · 01 Dec 2026 · Review', current_date, false),
  ('00000000-0000-0000-0000-00000000f553', 'Retina pearl about glaucoma', 'Clinical Pearls', 'x', current_date, false);
insert into public.digest_posts(id, title, category, body, subspecialty, publish_date, published) values
  ('00000000-0000-0000-0000-00000000f554', 'Glaucoma trial chosen by admin', 'Journal Highlights', 'x', 'Uvea', current_date, false);
select tests.check('journal sub: a new journal highlight is filed automatically; pearls and admin choices are left alone',
  (select subspecialty from public.digest_posts where id = '00000000-0000-0000-0000-00000000f551') = 'Lacrimal'
  and (select subspecialty from public.digest_posts where id = '00000000-0000-0000-0000-00000000f552') = 'Cornea & External Eye'
  and (select subspecialty from public.digest_posts where id = '00000000-0000-0000-0000-00000000f553') is null
  and (select subspecialty from public.digest_posts where id = '00000000-0000-0000-0000-00000000f554') = 'Uvea');
delete from public.digest_posts where id in ('00000000-0000-0000-0000-00000000f551','00000000-0000-0000-0000-00000000f552','00000000-0000-0000-0000-00000000f553','00000000-0000-0000-0000-00000000f554');
