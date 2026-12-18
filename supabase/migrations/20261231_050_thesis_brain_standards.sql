-- Thesis Brain standards (migration 050). Additive; changes only the Thesis Brain tables of migration 049.
-- The fixed OcuEd standard library for ophthalmology theses: standing instructions, chapter-by-chapter protocols,
-- ethics and reporting rules, and the standard ophthalmic classifications with their original references.
-- Standard items are LOCKED: administrators can read them (and they are used by every AI button), but only a new
-- migration can change them. University rules (per thesis) and the topic (search) change on top of this.
-- Written from published standards. No student's thesis text is copied here.
begin;

alter table public.thesis_brain_items add column if not exists standard boolean not null default false;
alter table public.thesis_brain_items add column if not exists code text;
create unique index if not exists thesis_brain_items_code_key on public.thesis_brain_items (code) where code is not null;
alter table public.thesis_brain_items drop constraint if exists thesis_brain_items_kind_check;
alter table public.thesis_brain_items add constraint thesis_brain_items_kind_check check (kind in ('instruction', 'knowledge', 'example', 'protocol'));

-- Standard items cannot be added, changed or deleted through the website (only by a migration).
create or replace function public.thesis_brain_lock() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' and (new.standard or new.code is not null) then
      raise exception 'OcuEd standard items are added by OcuEd only' using errcode = '42501';
    elsif tg_op in ('UPDATE', 'DELETE') and old.standard then
      raise exception 'OcuEd standard items are fixed and cannot be changed' using errcode = '42501';
    elsif tg_op = 'UPDATE' and (new.standard or new.code is distinct from old.code) then
      raise exception 'OcuEd standard items are added by OcuEd only' using errcode = '42501';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists thesis_brain_items_lock on public.thesis_brain_items;
create trigger thesis_brain_items_lock before insert or update or delete on public.thesis_brain_items
  for each row execute function public.thesis_brain_lock();

-- Context for one AI request: standard instructions first, then the team's own; the 2 best-matching protocols
-- (chapter guides); the 4 best-matching notes / examples; 2 verified Knowledge Base entries; source preferences.
create or replace function public.thesis_brain_context(p_scope text, p_query text)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare q tsquery; v_ins jsonb; v_pr jsonb; v_kn jsonb; v_kb jsonb := '[]'::jsonb; v_src jsonb;
begin
  if auth.uid() is null or not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  -- Match ANY meaningful word of the query (each word quoted, so punctuation cannot break the query).
  select to_tsquery('simple', string_agg(quote_literal(w), ' | ')) into q
  from unnest(tsvector_to_array(to_tsvector('english', left(coalesce(p_query, ''), 400)))) w;
  select coalesce(jsonb_agg(jsonb_build_object('title', title, 'content', left(content, 1500), 'standard', standard) order by standard desc, created_at), '[]'::jsonb) into v_ins
  from (select title, content, standard, created_at from public.thesis_brain_items
        where kind = 'instruction' and active and scope in ('all', p_scope) order by standard desc, created_at limit 20) s;
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'title', title, 'content', left(content, 2500), 'standard', standard)), '[]'::jsonb) into v_pr
  from (select kind, title, content, standard from public.thesis_brain_items
        where kind = 'protocol' and active and scope in ('all', p_scope) and q is not null and numnode(q) > 0 and search @@ q
        order by ts_rank(search, q) desc limit 2) s;
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'title', title, 'content', left(content, 2500), 'standard', standard)), '[]'::jsonb) into v_kn
  from (select kind, title, content, standard from public.thesis_brain_items
        where kind in ('knowledge', 'example') and active and scope in ('all', p_scope)
          and q is not null and numnode(q) > 0 and search @@ q
        order by ts_rank(search, q) desc limit 4) s;
  if to_regclass('public.production_knowledge') is not null and q is not null and numnode(q) > 0 then
    execute $k$select coalesce(jsonb_agg(jsonb_build_object('title', title, 'content', left(body, 1200), 'citation', citation)), '[]'::jsonb)
      from (select title, body, citation from public.production_knowledge
            where verification_status = 'verified' and to_tsvector('english', title || ' ' || body) @@ $1
            order by ts_rank(to_tsvector('english', title || ' ' || body), $1) desc limit 2) s$k$ into v_kb using q;
  end if;
  select sources into v_src from public.thesis_brain_settings where id = 1;
  return jsonb_build_object('instructions', v_ins, 'knowledge', v_pr || v_kn, 'verified', coalesce(v_kb, '[]'::jsonb), 'sources', coalesce(v_src, '{}'::jsonb));
end $$;
revoke all on function public.thesis_brain_context(text, text) from public, anon, authenticated, service_role;
grant execute on function public.thesis_brain_context(text, text) to authenticated;

-- ---------------------------------------------------------------- the standard library
insert into public.thesis_brain_items (code, standard, active, kind, scope, title, tags, content) values
-- Standing instructions (always given to the AI for their area)
('std.ins.order', true, true, 'instruction', 'all', 'Order of authority',
 'rules priority university',
 $s$Follow, in this order: (1) the university's own thesis rules for this thesis, (2) this OcuEd standard, (3) general good practice. Where the university rule differs (chapter order, page limits, reference style, front pages), the university rule wins.$s$),
('std.ins.integrity', true, true, 'instruction', 'all', 'Integrity and patient privacy',
 'ethics privacy data',
 $s$Never invent patients, numbers, results, p values, references or quotations. Where thesis data are needed write [data needed: what]. Never include a patient's name, address, phone, hospital/IP/OP number or photograph that shows the face; use study codes (S001…). Write the student's own analysis; do not copy sentences from papers.$s$),
('std.ins.language', true, true, 'instruction', 'writing', 'Language, tense and units',
 'language style tense units abbreviations',
 $s$Formal British English as used in Indian MS/MD/DNB ophthalmology theses. Past tense for Materials and Methods and Results; present tense for established facts. Third person ("the study", not "we") unless the guide prefers otherwise. Expand every abbreviation at first use and list it under Abbreviations. Units: IOP in mmHg, lengths in µm/mm, time as stated in the protocol. Visual acuity: record in Snellen (6/x) and analyse in logMAR. Numbers: one decimal for percentages, two for means and SDs.$s$),
('std.ins.eyes', true, true, 'instruction', 'all', 'Patients or eyes: one unit of analysis',
 'eyes patients unit of analysis both eyes',
 $s$State clearly whether the unit is the patient or the eye, and keep it the same in Methods, Results, tables, figures and Abstract (for example "56 patients (60 eyes)"). If both eyes of some patients are included, say how this was handled (one eye chosen at random or by a rule, or a method that allows for two eyes). Every table and figure caption must give the same n as the text.$s$),
('std.ins.references', true, true, 'instruction', 'references', 'References: Vancouver, real and verified',
 'vancouver references citation icmje',
 $s$Vancouver style (ICMJE / NLM Citing Medicine): numbered in order of first citation, superscript or square-bracket numbers used the same way throughout; list the first six authors then "et al."; journal names abbreviated as in PubMed; year;volume(issue):pages; add doi when available. Cite only real papers verified in PubMed / Europe PMC / the journal; at most three references for one sentence; prefer the last 10 years and landmark trials whatever their age; use Indian studies where they exist. Every reference in the list must be cited in the text, and every citation must be in the list.$s$),
('std.ins.statistics', true, true, 'instruction', 'statistics', 'Statistics: method and reporting',
 'statistics p value mean sd test normality',
 $s$Name the software and every test with the reason for choosing it (normality checked with Shapiro-Wilk or by inspection; paired tests for before/after in the same eyes; non-parametric tests for skewed or ordinal data; chi-square or Fisher's exact test for proportions). Report mean ± SD (or median and IQR) to two decimals, p values to three decimals (p < 0.001 when smaller), with the test named; significance at p < 0.05 unless the protocol says otherwise. Give the sample-size formula, every value put into it and the source of those values. Never describe a result as significant without the test that showed it.$s$),
('std.ins.review', true, true, 'instruction', 'review', 'Final check: what must agree',
 'final check consistency errors',
 $s$Check that: the number of patients and eyes is the same everywhere; the follow-up times in Methods, Results, tables and Abstract are the same; the study design and period are stated the same way; percentages add up and match their counts; every objective in Aims and Objectives is answered in Results and Conclusion; every table and figure is numbered, cited in the text and has a caption with n; the statistical tests are named; ethics committee approval and informed consent are stated; references follow one style and are all cited; abbreviations are expanded at first use; the similarity (plagiarism) report is within the university limit.$s$),
('std.ins.topics', true, true, 'instruction', 'topics', 'Topic selection: feasible and ethical',
 'topic selection feasibility synopsis',
 $s$Suggest topics a postgraduate can finish in about 18 months in an Indian teaching hospital: a clear, answerable question (PICO), a design the department can run (cross-sectional, prospective observational, before-after, or a small randomised trial), a sample size that the OPD can reach, routine equipment (slit lamp, applanation tonometer, gonioscope, fundus lens, OCT, perimeter, biometry), no costly or long follow-up, and ethics committee approval. Each suggestion should rest on recent published work found in PubMed, and say what is still unknown.$s$),

-- Protocols: chapter by chapter (matched by the chapter being written)
('std.pro.title', true, true, 'protocol', 'writing', 'Protocol: Title and Abstract',
 'title abstract keywords',
 $s$Title: says the condition, the intervention or exposure, the outcome and the design, in about 20 words, no abbreviations (for example "A prospective study of …"). Abstract (usually 250-300 words, or the university limit), structured: Background, Aim, Materials and Methods (design, place, period, n, main measurements, tests), Results (main numbers with p values), Conclusion (answers the aim, no new facts); 3-6 keywords from MeSH. The Abstract must use exactly the same numbers as Results.$s$),
('std.pro.intro', true, true, 'protocol', 'writing', 'Protocol: Introduction',
 'introduction background rationale',
 $s$Introduction (about 2 pages): the condition and why it matters (burden, ideally Indian figures with references); what is known about the problem; what is not yet known or is disputed (the gap) shown with references; why this study is needed here; end with one sentence stating what the study set out to do. No results, no long textbook detail (that belongs in Review of Literature).$s$),
('std.pro.aims', true, true, 'protocol', 'writing', 'Protocol: Aims and Objectives',
 'aims objectives primary secondary',
 $s$Aims and Objectives: one aim and 2-4 numbered objectives starting with a measurable verb (to assess, to compare, to estimate, to evaluate). Separate primary and secondary objectives where possible. Every objective must have a matching measurement in Methods, a result, and a line in the Conclusion.$s$),
('std.pro.rol', true, true, 'protocol', 'writing', 'Protocol: Review of Literature',
 'review of literature history anatomy physiology pathology studies',
 $s$Review of Literature: (1) history in brief; (2) relevant anatomy and physiology; (3) the disease or condition: definition, epidemiology, aetiology and risk factors, pathogenesis, classification and grading with the standard system, clinical features, investigations; (4) the intervention or test studied: principle, technique, indications, contraindications, complications; (5) previous studies in date order with design, n and main finding (Indian and international), ending with a short summary of what they agree on and where they differ. Every paragraph cited; figures and diagrams with their source.$s$),
('std.pro.methods', true, true, 'protocol', 'writing', 'Protocol: Materials and Methods',
 'materials and methods methodology study design inclusion exclusion sample size ethics',
 $s$Materials and Methods, with these sub-headings: Source of data; Study design (for example prospective observational, cross-sectional, randomised controlled); Place of study; Study period (month and year to month and year); Sample size (formula, every value, its published source, and the result, plus allowance for loss to follow-up); Sampling method (consecutive, random); Inclusion criteria; Exclusion criteria; Ethics (Institutional Ethics Committee approval number and date; written informed consent in the patient's language; CTRI registration for interventional trials); Methodology step by step (history, examinations with the instrument and technique, the intervention with settings, follow-up visits with exact days); Outcome measures (primary and secondary, with units and how measured); Statistical analysis (software, tests, significance level).$s$),
('std.pro.results', true, true, 'protocol', 'writing', 'Protocol: Results',
 'results tables graphs demographics',
 $s$Results: start with the number screened, included, lost to follow-up and analysed (patients and eyes). Then demographics (age, sex, laterality), then each objective in order. Each table: number, title above, n, units, totals, and the test with p value in a footnote or column. Each figure: number, caption below, n. The text gives the main finding of each table in one or two sentences; no discussion or references in Results.$s$),
('std.pro.discussion', true, true, 'protocol', 'writing', 'Protocol: Discussion',
 'discussion comparison strengths limitations',
 $s$Discussion: the main finding in the first paragraph; then each result compared with earlier studies (same, different, and the likely reason: population, technique, follow-up, sample size), citing them; possible mechanisms; clinical meaning for practice in India; strengths; limitations (sample size, single centre, follow-up, no control group, observer bias); suggestions for future studies. No new results.$s$),
('std.pro.conclusion', true, true, 'protocol', 'writing', 'Protocol: Conclusion and Summary',
 'conclusion summary recommendations',
 $s$Conclusion: short, one statement per objective, only what the results show, no references. Summary (about one page or the university limit): the whole study in brief (background, aim, methods, main results with numbers, conclusion). Recommendations only if the results support them.$s$),
('std.pro.annex', true, true, 'protocol', 'writing', 'Protocol: Bibliography, consent, proforma, master chart',
 'bibliography consent form case sheet proforma master chart annexure',
 $s$Bibliography: Vancouver, numbered in order of citation. Informed consent form: in English and the local language, explaining the purpose, procedure, risks, benefits, voluntariness, confidentiality and contact details, signed by the participant (or guardian) and a witness. Case sheet proforma: one item per line ("Age :", "IOP before :") covering every variable analysed; no item that is never used. Master chart: one row per patient (or eye), study code instead of name, one column per proforma item, coded values explained in a key. Annexures: ethics approval letter, plagiarism certificate, key photographs (with consent, no identifiable faces).$s$),

-- Ethics, regulation and reporting
('std.kn.ethics', true, true, 'knowledge', 'all', 'Ethics and regulation for theses in India',
 'ethics consent icmr helsinki ctri iec',
 $s$Research on people in India follows the ICMR National Ethical Guidelines for Biomedical and Health Research Involving Human Participants (2017) and the World Medical Association Declaration of Helsinki (latest revision, October 2024, which uses the word "participants"). Every thesis needs Institutional Ethics Committee approval before the first patient, and written informed consent in a language the participant understands. Interventional (clinical trial) studies should be registered prospectively in the Clinical Trials Registry - India (ctri.nic.in). Confidentiality: study codes, no identifiers in the thesis or master chart.
Sources: Indian Council of Medical Research. National Ethical Guidelines for Biomedical and Health Research Involving Human Participants. New Delhi: ICMR; 2017. World Medical Association. Declaration of Helsinki: ethical principles for medical research involving human participants. Helsinki: WMA; 2024.$s$),
('std.kn.reporting', true, true, 'knowledge', 'all', 'Reporting guidelines by study design',
 'consort strobe stard prisma care reporting guideline design',
 $s$Use the checklist for the design: randomised trial - CONSORT 2010; observational (cohort, case-control, cross-sectional) - STROBE; diagnostic accuracy - STARD 2015; systematic review - PRISMA 2020; case report - CARE.
Sources: Schulz KF, Altman DG, Moher D. CONSORT 2010 Statement: updated guidelines for reporting parallel group randomised trials. BMJ. 2010;340:c332. von Elm E, Altman DG, Egger M, Pocock SJ, Gøtzsche PC, Vandenbroucke JP. The Strengthening the Reporting of Observational Studies in Epidemiology (STROBE) statement. Lancet. 2007;370(9596):1453-7. Bossuyt PM, Reitsma JB, Bruns DE, et al. STARD 2015: an updated list of essential items for reporting diagnostic accuracy studies. BMJ. 2015;351:h5527. Page MJ, McKenzie JE, Bossuyt PM, et al. The PRISMA 2020 statement. BMJ. 2021;372:n71. Gagnier JJ, Kienle G, Altman DG, et al. The CARE guidelines: consensus-based clinical case reporting guideline development. Glob Adv Health Med. 2013;2(5):38-43.$s$),
('std.kn.plagiarism', true, true, 'knowledge', 'review', 'Plagiarism (similarity) levels - UGC 2018',
 'plagiarism similarity drillbit turnitin ugc',
 $s$UGC (Promotion of Academic Integrity and Prevention of Plagiarism in Higher Educational Institutions) Regulations, 2018: similarity up to 10% is Level 0 (minor, no penalty); above 10% to 40% Level 1; above 40% to 60% Level 2; above 60% Level 3. References, quotations, generic terms and standard symbols may be excluded as the regulations allow. Many universities use DrillBit (through ShodhShuddhi) or Turnitin; follow the university's own limit and certificate format.
Source: University Grants Commission. UGC (Promotion of Academic Integrity and Prevention of Plagiarism in Higher Educational Institutions) Regulations, 2018. Gazette of India; 2018.$s$),
('std.kn.vancouver', true, true, 'knowledge', 'references', 'Vancouver style - examples',
 'vancouver reference format journal book chapter website',
 $s$Journal: Author AA, Author BB. Title of article. Abbreviated Journal. Year;Volume(Issue):pages. doi:… Book: Author AA. Title of book. Edition. Place: Publisher; Year. Chapter: Author AA. Chapter title. In: Editor AA, editor. Book title. Edition. Place: Publisher; Year. p. pages. Website: Organisation. Title [Internet]. Place: Publisher; Year [cited Year Mon Day]. Available from: URL.
Sources: International Committee of Medical Journal Editors. Recommendations for the Conduct, Reporting, Editing, and Publication of Scholarly Work in Medical Journals. ICMJE; updated regularly. Patrias K. Citing Medicine: The NLM Style Guide for Authors, Editors, and Publishers. 2nd ed. Bethesda (MD): National Library of Medicine; 2007.$s$),
('std.kn.samplesize', true, true, 'knowledge', 'statistics', 'Sample size - standard formulas and sources',
 'sample size formula power alpha proportion mean difference',
 $s$One proportion: n = Z²·p(1-p)/d². One mean: n = Z²·σ²/d². Two proportions or two means, paired difference and correlation: standard formulas with Z for confidence (1.96 for 95%) and power (0.84 for 80%). Expected values (p, SD, difference) must come from a cited earlier study or a pilot; for a paired before-after study use the SD of the differences. Add the expected loss to follow-up. The OcuEd Statistics page does the calculation and writes the Methods paragraph.
Sources: Lwanga SK, Lemeshow S. Sample size determination in health studies: a practical manual. Geneva: World Health Organization; 1991. Kirkwood BR, Sterne JAC. Essential Medical Statistics. 2nd ed. Oxford: Blackwell Science; 2003.$s$),
('std.kn.botheyes', true, true, 'knowledge', 'statistics', 'Statistics when both eyes are included',
 'both eyes statistics independence correlation',
 $s$The two eyes of one person are correlated, so treating them as independent overstates the evidence. Options: analyse one eye per person (chosen at random or by a pre-stated rule), average the two eyes, or use methods that allow for the correlation (for example mixed models or generalised estimating equations). State the choice in Methods.
Source: Armstrong RA. Statistical guidelines for the analysis of data obtained from one or both eyes. Ophthalmic Physiol Opt. 2013;33(1):7-14.$s$),

-- Standard ophthalmic measurements and classifications
('std.kn.va', true, true, 'knowledge', 'all', 'Visual acuity: recording and analysis',
 'visual acuity snellen logmar etdrs bcva counting fingers',
 $s$Record distance visual acuity with a Snellen chart at 6 m (uncorrected, with pinhole, best-corrected); research studies preferably use a logMAR (ETDRS) chart. For analysis convert to logMAR: logMAR = -log10(decimal acuity); 6/6 = 0.0, 6/12 = 0.3, 6/60 = 1.0. Lower logMAR means better vision. For counting fingers and hand movements use a published conversion and state which.
Sources: Ferris FL 3rd, Kassoff A, Bresnick GH, Bailey I. New visual acuity charts for clinical research. Am J Ophthalmol. 1982;94(1):91-6. Schulze-Bonsel K, Feltgen N, Burau H, Hansen L, Bach M. Visual acuities "hand motion" and "counting fingers" can be quantified with the Freiburg visual acuity test. Invest Ophthalmol Vis Sci. 2006;47(3):1236-40.$s$),
('std.kn.vi', true, true, 'knowledge', 'all', 'Visual impairment and blindness categories (WHO, India)',
 'blindness visual impairment who npcbvi definition',
 $s$Presenting distance visual acuity in the better eye: mild visual impairment worse than 6/12 to 6/18; moderate worse than 6/18 to 6/60; severe worse than 6/60 to 3/60; blindness worse than 3/60, or visual field less than 10 degrees from fixation. India's NPCB&VI adopted the WHO definition of blindness (worse than 3/60) in 2017; the earlier Indian definition was worse than 6/60.
Sources: World Health Organization. International Classification of Diseases 11th Revision (ICD-11): vision impairment. Geneva: WHO. National Programme for Control of Blindness and Visual Impairment, Ministry of Health and Family Welfare, Government of India. Revision in definition of blindness. 2017.$s$),
('std.kn.cataract', true, true, 'knowledge', 'all', 'Cataract grading - LOCS III',
 'cataract lens opacity grading locs nuclear cortical posterior subcapsular',
 $s$Lens Opacities Classification System III grades nuclear opalescence and nuclear colour (0.1-6.9), cortical cataract (0.1-5.9) and posterior subcapsular cataract (0.1-5.9) against standard slit-lamp and retroillumination photographs. Use it whenever cataract type or density is a variable.
Source: Chylack LT Jr, Wolfe JK, Singer DM, et al. The Lens Opacities Classification System III. Arch Ophthalmol. 1993;111(6):831-6.$s$),
('std.kn.glaucoma', true, true, 'knowledge', 'all', 'Glaucoma: definitions and examinations',
 'glaucoma iop gonioscopy optic disc primary angle closure open angle isgeo',
 $s$Use the ISGEO definitions for primary open-angle and primary angle-closure disease (structural and functional evidence of glaucomatous optic neuropathy; angle closure by gonioscopy). IOP by Goldmann applanation tonometry, at a stated time of day, with central corneal thickness when IOP is an outcome. Gonioscopy graded with a stated system (for example Shaffer). Visual fields with standard automated perimetry (for example 24-2 SITA), reliable tests only.
Source: Foster PJ, Buhrmann R, Quigley HA, Johnson GJ. The definition and classification of glaucoma in prevalence surveys. Br J Ophthalmol. 2002;86(2):238-42.$s$),
('std.kn.dr', true, true, 'knowledge', 'all', 'Diabetic retinopathy and macular oedema grading',
 'diabetic retinopathy macular edema oedema grading npdr pdr',
 $s$International Clinical Diabetic Retinopathy severity scale: no apparent retinopathy; mild NPDR (microaneurysms only); moderate NPDR; severe NPDR (4-2-1 rule); PDR. Diabetic macular oedema graded as absent or present (mild, moderate, severe by distance from the centre); OCT central subfield thickness when measured.
Source: Wilkinson CP, Ferris FL 3rd, Klein RE, et al. Proposed international clinical diabetic retinopathy and diabetic macular edema disease severity scales. Ophthalmology. 2003;110(9):1677-82.$s$),
('std.kn.amd', true, true, 'knowledge', 'all', 'Age-related macular degeneration classification',
 'amd age related macular degeneration drusen beckman',
 $s$Beckman clinical classification: no ageing changes; normal ageing changes (small drusen ≤63 µm); early AMD (medium drusen >63 and ≤125 µm); intermediate AMD (large drusen >125 µm and/or pigmentary abnormalities); late AMD (neovascular AMD and/or geographic atrophy).
Source: Ferris FL 3rd, Wilkinson CP, Bird A, et al. Clinical classification of age-related macular degeneration. Ophthalmology. 2013;120(4):844-51.$s$),
('std.kn.rop', true, true, 'knowledge', 'all', 'Retinopathy of prematurity classification - ICROP3',
 'rop retinopathy of prematurity zone stage plus icrop',
 $s$Describe ROP by zone (I-III, with posterior zone II), stage (1-5, stage 4/5 detachment), extent in clock hours, plus and pre-plus disease, and aggressive ROP (A-ROP), as defined in the third edition of the International Classification.
Source: Chiang MF, Quinn GE, Fielder AR, et al. International Classification of Retinopathy of Prematurity, Third Edition. Ophthalmology. 2021;128(10):e51-e68.$s$),
('std.kn.uveitis', true, true, 'knowledge', 'all', 'Uveitis - SUN standardisation',
 'uveitis anterior chamber cells flare sun',
 $s$Classify uveitis by anatomical site (anterior, intermediate, posterior, panuveitis), onset, duration and course; grade anterior chamber cells and flare with the SUN scales; define activity and improvement as the SUN Working Group states.
Source: Jabs DA, Nussenblatt RB, Rosenbaum JT; Standardization of Uveitis Nomenclature (SUN) Working Group. Standardization of uveitis nomenclature for reporting clinical data. Am J Ophthalmol. 2005;140(3):509-16.$s$),
('std.kn.dryeye', true, true, 'knowledge', 'all', 'Dry eye disease - TFOS DEWS II',
 'dry eye tear film osdi tbut schirmer dews',
 $s$Use the TFOS DEWS II definition and diagnostic approach: symptoms (for example OSDI) plus at least one sign (non-invasive tear break-up time, osmolarity, ocular surface staining); Schirmer test and tear break-up time as commonly done in Indian practice, with the method stated.
Source: Craig JP, Nichols KK, Akpek EK, et al. TFOS DEWS II Definition and Classification Report. Ocul Surf. 2017;15(3):276-83.$s$),
('std.kn.keratoconus', true, true, 'knowledge', 'all', 'Keratoconus - global consensus',
 'keratoconus ectasia corneal topography tomography cross linking',
 $s$Diagnosis and progression by corneal tomography (posterior elevation, thinnest pachymetry, Kmax) as in the Global Consensus on Keratoconus and Ectatic Diseases; state the instrument and the progression criteria used.
Source: Gomes JA, Tan D, Rapuano CJ, et al. Global consensus on keratoconus and ectatic diseases. Cornea. 2015;34(4):359-69.$s$)
on conflict (code) where code is not null do update set
  standard = true, active = true, kind = excluded.kind, scope = excluded.scope, title = excluded.title, tags = excluded.tags, content = excluded.content
  where (thesis_brain_items.standard, thesis_brain_items.active, thesis_brain_items.kind, thesis_brain_items.scope, thesis_brain_items.title, thesis_brain_items.tags, thesis_brain_items.content)
    is distinct from (true, true, excluded.kind, excluded.scope, excluded.title, excluded.tags, excluded.content);

commit;
