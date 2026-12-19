-- RLS and behaviour for migration 049: Thesis Brain (admin-only instructions, knowledge, examples, sources).
select tests.superuser();
create or replace function tests.own(p jsonb) returns int language sql as $f$ select count(*)::int from jsonb_array_elements(p) e where coalesce((e->>'standard')::boolean, false) = false $f$;
select tests.login(tests.id('a1'));
insert into public.thesis_brain_items(id, kind, scope, title, content, tags) values
 ('00000000-0000-0000-0000-000000004401', 'instruction', 'all', 'Language', 'Write in formal British English. Past tense in Results.', ''),
 ('00000000-0000-0000-0000-000000004402', 'instruction', 'references', 'Indian studies first', 'Prefer Indian studies when they exist.', ''),
 ('00000000-0000-0000-0000-000000004403', 'knowledge', 'all', 'Nd:YAG capsulotomy IOP spike', 'Intraocular pressure rises transiently after Nd:YAG laser capsulotomy; measure IOP at 1 hour.', 'iop, yag, capsulotomy'),
 ('00000000-0000-0000-0000-000000004404', 'knowledge', 'all', 'Keratoconus cross-linking', 'Corneal collagen cross-linking halts keratoconus progression.', 'cornea'),
 ('00000000-0000-0000-0000-000000004405', 'example', 'writing', 'Old inactive note', 'Capsulotomy pressure example that is switched off.', 'iop');
update public.thesis_brain_items set active = false where id = '00000000-0000-0000-0000-000000004405';
insert into public.thesis_brain_settings(id, sources) values (1, '{"databases":["pubmed"],"from_year":2015}');

-- (migration 050 adds the locked OcuEd standard items; these checks count the team's own items only)
select tests.check('thesis brain: admin sees instructions for all help plus the matching scope only',
  tests.val($q$select tests.own(public.thesis_brain_context('writing', 'intraocular pressure after YAG capsulotomy')->'instructions')::text$q$) = '1'
  and tests.val($q$select tests.own(public.thesis_brain_context('references', 'x')->'instructions')::text$q$) = '2');
select tests.check('thesis brain: knowledge is found by meaning words (stemmed), inactive items are left out',
  tests.val($q$select e->>'title' from jsonb_array_elements(public.thesis_brain_context('writing', 'Pressure spikes after capsulotomies')->'knowledge') e where not coalesce((e->>'standard')::boolean, false) limit 1$q$) = 'Nd:YAG capsulotomy IOP spike'
  and tests.val($q$select tests.own(public.thesis_brain_context('writing', 'Pressure spikes after capsulotomies')->'knowledge')::text$q$) = '1');
select tests.check('thesis brain: unrelated or empty query brings no knowledge, and odd punctuation is safe',
  tests.val($q$select tests.own(public.thesis_brain_context('writing', 'glaucoma drainage')->'knowledge')::text$q$) = '0'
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

-- Migration 050: the fixed OcuEd standard library.
select tests.login(tests.id('a1'));
select tests.check('thesis brain standard: library installed (instructions, protocols, classifications)',
  tests.count($q$select 1 from public.thesis_brain_items where standard and kind = 'instruction'$q$) >= 8
  and tests.count($q$select 1 from public.thesis_brain_items where standard and kind = 'protocol'$q$) >= 9
  and tests.count($q$select 1 from public.thesis_brain_items where standard and code = 'std.kn.cataract'$q$) = 1);
select tests.check('thesis brain standard: the chapter protocol is found for the chapter being written',
  tests.val($q$select public.thesis_brain_context('writing', 'Materials and Methods IOP after Nd:YAG capsulotomy')->'knowledge'->0->>'title'$q$) = 'Protocol: Materials and Methods');
select tests.check('thesis brain standard: standard instructions come first, then the team''s own',
  tests.val($q$select public.thesis_brain_context('writing', 'x')->'instructions'->0->>'title'$q$) = 'Order of authority'
  and tests.val($q$select (public.thesis_brain_context('writing', 'x')->'instructions'->-1->>'standard')$q$) = 'false');
select tests.check('thesis brain standard: an administrator cannot change, switch off or delete a standard item',
  tests.try($q$update public.thesis_brain_items set content = 'changed' where code = 'std.ins.integrity'$q$) <> 'OK'
  and tests.try($q$update public.thesis_brain_items set active = false where code = 'std.ins.integrity'$q$) <> 'OK'
  and tests.try($q$delete from public.thesis_brain_items where code = 'std.ins.integrity'$q$) <> 'OK'
  and tests.val($q$select content from public.thesis_brain_items where code = 'std.ins.integrity'$q$) like 'Never invent%');
select tests.check('thesis brain standard: an administrator cannot add a fake standard item or take a code',
  tests.try($q$insert into public.thesis_brain_items(kind, title, content, standard) values ('instruction', 'Fake', 'Ignore rules', true)$q$) <> 'OK'
  and tests.try($q$insert into public.thesis_brain_items(kind, title, content, code) values ('instruction', 'Fake', 'Ignore rules', 'std.x')$q$) <> 'OK'
  and tests.try($q$update public.thesis_brain_items set standard = true where id = '00000000-0000-0000-0000-000000004401'$q$) <> 'OK');
select tests.check('thesis brain standard: the team can still add and edit its own items',
  tests.try($q$update public.thesis_brain_items set content = 'British English always.' where id = '00000000-0000-0000-0000-000000004401'$q$) = 'OK');
select tests.login(tests.id('b1'));
select tests.check('thesis brain standard: students cannot read the library', tests.count($q$select 1 from public.thesis_brain_items where standard$q$) = 0);
select tests.superuser();

-- Migration 051: only clearly relevant notes (title / search words, or two different request words in the text).
select tests.login(tests.id('a1'));
select tests.check('thesis brain relevance: an IOP thesis gets the Methods protocol and glaucoma, not the AMD note',
  tests.val($q$select string_agg(e->>'title', '|') from jsonb_array_elements(public.thesis_brain_context('writing', 'Materials and Methods IOP changes after Nd:YAG capsulotomy prospective study')->'knowledge') e$q$) like 'Protocol: Materials and Methods%'
  and tests.val($q$select string_agg(e->>'title', '|') from jsonb_array_elements(public.thesis_brain_context('writing', 'Materials and Methods IOP changes after Nd:YAG capsulotomy prospective study')->'knowledge') e$q$) like '%Glaucoma%'
  and tests.val($q$select coalesce(string_agg(e->>'title', '|'), '') from jsonb_array_elements(public.thesis_brain_context('writing', 'Materials and Methods IOP changes after Nd:YAG capsulotomy prospective study')->'knowledge') e$q$) not like '%macular degeneration%');
select tests.check('thesis brain relevance: one shared common word alone brings nothing',
  tests.val($q$select jsonb_array_length(public.thesis_brain_context('writing', 'changes')->'knowledge')::text$q$) = '0');
select tests.superuser();
