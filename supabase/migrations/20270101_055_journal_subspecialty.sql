-- Journal Updates by subspecialty (migration 055): each journal highlight is filed under one of the same 12
-- subspecialties used by Clinical Pearls, so students can open Journal Updates -> Cornea & External Eye.
-- New highlights are filed automatically from words in the title (and the journal's name) when they are published;
-- an administrator can change the subspecialty afterwards. No match leaves it empty ("General / Other").
begin;

create or replace function public.ocued_journal_subspecialty(p_title text, p_journal text)
returns text language sql immutable set search_path = '' as $$
  with x as (select lower(coalesce(p_title, '')) as t, lower(coalesce(p_journal, '')) as j)
  select case
    -- Title words, most specific first (a little overlap between neighbouring areas is expected).
    when t ~ '(retinoblastoma|uveal melanoma|choroidal melanoma|conjunctival melanoma|ocular surface squamous|\mossn\M|ocular (tumou?r|oncolog|lymphoma)|intraocular (tumou?r|lymphoma)|orbital (tumou?r|lymphoma))' then 'Ocular Oncology'
    when t ~ '(retinopathy of prematurity|\mrop\M|infant|child|paediatric|pediatric|amblyop|congenital|preterm|neonat|myopia control|schoolchild|\maapos\M)' then 'Paediatric Ophthalmology'
    when t ~ '(strabism|exotropia|esotropia|hypertropia|squint|nystagmus|ocular motility|heterophoria|convergence insufficiency)' then 'Squint & Strabismus'
    when t ~ '(glaucom|trabecul|intraocular pressure|\miop\M|\mmigs\M|tube shunt|\mxen|ahmed valve|angle.closure|ocular hypertension|cyclophotocoag)' then 'Glaucoma'
    when t ~ '(optic neur|optic nerve|optic disc (oedema|edema)|papill?o?edema|idiopathic intracranial|neuro.?ophthalm|optic atrophy|\mnaion\M|ischa?emic optic|optic canal|cranial nerve|myasthenia|visual pathway)' then 'Neuro-ophthalmology'
    when t ~ '(lacrimal|dacryo|nasolacrimal|epiphora|punct(al|um))' then 'Lacrimal'
    when t ~ '(uveit|scleritis|vogt|\mvkh\M|beh[cç]et|sarcoid|toxoplasm|choroiditis|\miritis|iridocyclitis)' then 'Uvea'
    when t ~ '(\mlasik|\msmile\M|photorefractive|\mprk\M|lenticule|keratorefractive|refractive surgery|phakic|\micl\M|orthokeratology)' then 'Refractive Surgery'
    when t ~ '(cataract|phaco|intraocular lens|\miols?\M|capsul|aphak|pseudophak|toric|zonul|edof|multifocal lens|presbyopia.correcting)' then 'Cataract & Anterior Segment'
    when t ~ '(cornea|kerat|dry eye|ocular surface|meibomian|pterygium|conjunctiv|cross.?link|\mdmek|\mdsaek|endothelial dystrophy|fuchs|limbal|tear film|sj[oö]gren|blepharitis)' then 'Cornea & External Eye'
    when t ~ '(eyelid|ptosis|orbit|thyroid eye|graves|blepharoplasty|entropion|ectropion|enucleation|evisceration|anophthalmic|socket)' then 'Oculoplasty'
    when t ~ '(retin|macul|vitre|diabetic|\mamd\M|choroid|anti.?vegf|vascular endothelial growth factor|intravitreal|\mcnv\M|\mrvo\M|vascular occlusion|endophthalmitis|fundus)' then 'Retina & Vitreous'
    -- Otherwise the journal's own field.
    when j ~ 'glaucoma' then 'Glaucoma'
    when j ~ '(\mcornea|ocular surface)' then 'Cornea & External Eye'
    when j ~ '(retina|vitreo)' then 'Retina & Vitreous'
    when j ~ 'refractive' then 'Refractive Surgery'
    when j ~ '(aapos|pediatric ophthal|paediatric ophthal|strabismus)' then 'Paediatric Ophthalmology'
    when j ~ 'neuro.?ophthal' then 'Neuro-ophthalmology'
    when j ~ '(oculoplast|orbit)' then 'Oculoplasty'
    when j ~ 'cataract' then 'Cataract & Anterior Segment'
    when j ~ '(uveitis|ocular immunology)' then 'Uvea'
    else null
  end from x
$$;
revoke all on function public.ocued_journal_subspecialty(text, text) from public, anon, authenticated, service_role;

-- File a new journal highlight when it arrives without a subspecialty. The journal name is the first part of the
-- first line of the post ("Journal · date · article type").
create or replace function public.ocued_digest_journal_subspecialty() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.category = 'Journal Highlights' and new.subspecialty is null then
    new.subspecialty := public.ocued_journal_subspecialty(new.title, split_part(split_part(coalesce(new.body, ''), E'\n', 1), ' · ', 1));
  end if;
  return new;
end $$;
revoke all on function public.ocued_digest_journal_subspecialty() from public, anon, authenticated, service_role;

drop trigger if exists ocued_digest_journal_subspecialty on public.digest_posts;
create trigger ocued_digest_journal_subspecialty before insert on public.digest_posts
  for each row execute function public.ocued_digest_journal_subspecialty();

commit;
