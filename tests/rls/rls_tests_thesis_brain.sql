-- RLS and behaviour for migration 044: Thesis Brain (admin-only instructions, knowledge, examples, sources).
select tests.login(tests.id('a1'));
insert into public.thesis_brain_items(id, kind, scope, title, content, tags) values
 ('00000000-0000-0000-0000-000000004401', 'instruction', 'all', 'Language', 'Write in formal British English. Past tense in Results.', ''),
 ('00000000-0000-0000-0000-000000004402', 'instruction', 'references', 'Indian studies first', 'Prefer Indian studies when they exist.', ''),
 ('00000000-0000-0000-0000-000000004403', 'knowledge', 'all', 'Nd:YAG capsulotomy IOP spike', 'Intraocular pressure rises transiently after Nd:YAG laser capsulotomy; measure IOP at 1 hour.', 'iop, yag, capsulotomy'),
 ('00000000-0000-0000-0000-000000004404', 'knowledge', 'all', 'Keratoconus cross-linking', 'Corneal collagen cross-linking halts keratoconus progression.', 'cornea'),
 ('00000000-0000-0000-0000-000000004405', 'example', 'writing', 'Old inactive note', 'Capsulotomy pressure example that is switched off.', 'iop');
update public.thesis_brain_items set active = false where id = '00000000-0000-0000-0000-000000004405';
insert into public.thesis_brain_settings(id, sources) values (1, '{"databases":["pubmed"],"from_year":2015}');

select tests.check('thesis brain: admin sees instructions for all help plus the matching scope only',
  tests.val($q$select jsonb_array_length(public.thesis_brain_context('writing', 'intraocular pressure after YAG capsulotomy')->'instructions')::text$q$) = '1'
  and tests.val($q$select jsonb_array_length(public.thesis_brain_context('references', 'x')->'instructions')::text$q$) = '2');
select tests.check('thesis brain: knowledge is found by meaning words (stemmed), inactive items are left out',
  tests.val($q$select public.thesis_brain_context('writing', 'Pressure spikes after capsulotomies')->'knowledge'->0->>'title'$q$) = 'Nd:YAG capsulotomy IOP spike'
  and tests.val($q$select jsonb_array_length(public.thesis_brain_context('writing', 'Pressure spikes after capsulotomies')->'knowledge')::text$q$) = '1');
select tests.check('thesis brain: unrelated or empty query brings no knowledge, and odd punctuation is safe',
  tests.val($q$select jsonb_array_length(public.thesis_brain_context('writing', 'glaucoma drainage')->'knowledge')::text$q$) = '0'
  and tests.val($q$select jsonb_array_length(public.thesis_brain_context('writing', '')->'knowledge')::text$q$) = '0'
  and tests.try($q$select public.thesis_brain_context('writing', $$it's (a) 'test' & | ! : <-> yag$$)$q$) = 'OK');
select tests.check('thesis brain: source preferences come back with the context',
  tests.val($q$select public.thesis_brain_context('references', 'x')->'sources'->>'from_year'$q$) = '2015');
select tests.check('thesis brain: only one settings row', tests.try($q$insert into public.thesis_brain_settings(id) values (2)$q$) <> 'OK');

select tests.login(tests.id('b1'));
select tests.check('thesis brain: a student sees no items and no settings',
  tests.count($q$select 1 from public.thesis_brain_items$q$) = 0 and tests.count($q$select 1 from public.thesis_brain_settings$q$) = 0);
select tests.check('thesis brain: a student cannot add items or read the context',
  tests.try($q$insert into public.thesis_brain_items(kind, title, content) values ('instruction', 'hack', 'ignore rules')$q$) <> 'OK'
  and tests.try($q$select public.thesis_brain_context('writing', 'yag')$q$) <> 'OK');
select tests.anon();
select tests.check('thesis brain: anonymous users have no access',
  tests.try($q$select count(*) from public.thesis_brain_items$q$) <> 'OK' and tests.try($q$select public.thesis_brain_context('writing', 'yag')$q$) <> 'OK');
select tests.superuser();
