# Thesis Studio (admin only)

Thesis Studio adds to **Manual Thesis Production**, so one thesis can go from topic to Word or PDF on the website.
Students see none of it. The site design is unchanged: only existing classes are used, and nothing that worked before was removed.

## What it adds

| Where | What |
|---|---|
| Thesis Projects → open a project → **Thesis Studio** | Thesis details (candidate, guide, HOD, principal, institution, year, acknowledgement, abbreviations) and the **university rules** checklist (paper size, margins, font, line spacing, reference style, similarity limit, required front pages and chapter order). Use a preset (RGUHS, or the general layout), fill it in by hand, or paste the university's rules and choose **Read rules with AI**. |
| Same panel | **Statistics for this thesis** creates a linked Statistics project the first time it is used, then opens Statistics with that project selected. **Master chart template** builds a CSV from the Case Sheet Proforma chapter: names, addresses and hospital numbers become one `study_code`. |
| Chapter editor | **Chapter tabs** above the editor. **Set up all chapters** adds every missing chapter in the university's order. **Find references**: the AI marks sentences that need a source, ORIE finds real PubMed / Europe PMC papers, you choose one, and OcuEd saves it in Vancouver style and puts the citation after the sentence. |
| FOT | Generated **title page, declaration, guide (and co-guide) certificate, HOD and principal endorsements, copyright declaration, acknowledgement and list of abbreviations**, in the order the rules give. Signatures, seals and dates are left blank. **Print / Save PDF** and **Export editable DOCX** use the paper size, margins, font and line spacing from the rules. With no rules saved, the existing layout is unchanged. |
| Final check (FOT) | New checks: patient or eye counts that differ between chapters, study periods that differ, design words such as "randomised" that Methods does not support, percentages that do not match the counts, duplicate references, empty citation brackets, the chapters and order the university requires, and the rules to confirm by hand (including the similarity limit). |
| Statistics | New tests: **one-way ANOVA** (with Bonferroni-adjusted pairwise comparisons), **Kruskal–Wallis**, and **repeated measures over time** (Friedman, with each time point compared with the baseline). All three match SciPy. Sample size now gives a ready **Materials and Methods paragraph with the workings** and a textbook source for the formula. Bland–Altman results can now be saved; the database used to refuse them. Results inserted into the thesis become proper tables (mean ± SD, pairwise comparisons, p < 0.001). |

## Rules that do not change

- **AI routing:** thesis text, rules text and chapters go **only to Cloudflare Workers AI**. Only short search words go to PubMed / Europe PMC. Gemini is never used for thesis material (owner decision, 18 Dec 2026).
- **References:** the AI never writes a reference, author, year, DOI or PMID. Every paper comes from a real PubMed / Europe PMC record. A paper is saved as **verified** only when the administrator ticks that they checked it, and a note is recorded, as migration 027 requires.
- **Saving:** nothing is saved to a chapter until **Save revision** is tapped, and every save is a new revision.
- **Plagiarism:** OcuEd cannot give the official similarity percentage. Universities use DrillBit (UGC ShodhShuddhi), Turnitin or Ouriginal. The final check lists the limit, and OcuEd's own checks only compare the thesis with itself and with published abstracts.

## Database

Migration **048** (`20261231_048_thesis_studio.sql`) is additive only:

- adds `manual_thesis_projects.thesis_settings` (jsonb, admin-only through the existing RLS policy);
- widens `production_statistics_runs.run_type` with `bland_altman`, `one_way_anova`, `kruskal_wallis` and `friedman`;
- (the AI usage stage list for the Thesis Studio AI kinds is in ORIE migration 047, so the core deploy holds no ORIE object).

The ORIE AI migrations from this work are now **046** and **047**, because main already has its own 039, 040 and 041 (renumbered again on 18 Dec when main added 041_admin_delete_request).

## Tests

- `tests/production/thesis_studio.test.mjs`: helpers.
- `tests/browser/thesis_studio.py`: real Chrome, desktop and mobile, 56 checks.
- `tests/production/thesis_statistics_ui.test.mjs`: new tests compared with SciPy.
- `tests/production/manual_thesis_quality.test.mjs`: new final checks.
- `tests/orie/orie_ai.test.mjs`: new AI help kinds.

## Thesis Brain (migration 049)

Thesis Studio → **Thesis Brain** teaches the AI how OcuEd writes theses, at zero cost (no fine-tuning, no new AI):

- **Instructions** — standing orders (language, tense, references per sentence…), each for all AI help or one area
  (writing, references, statistics, final check, topic selection). "Add suggested starter instructions" gives six to edit.
- **Knowledge** — the team's own notes (teaching notes, guideline summaries in our words, how we like each chapter).
- **Where to get things from** — databases, papers from a year, preferred and avoided journals, Indian studies first,
  where topics should come from. The reference finder and sample-size helper follow these.
- **Memory** — approved examples; "Save to Thesis Brain" on a chapter stores it as plain text (e-mails and phone numbers removed).

How it works: before every AI help call, `orie-ai` calls `thesis_brain_context(scope, words)` as the admin (RLS).
Instructions go into the system message *below* the integrity rules (they cannot switch them off); the best-matching
notes (PostgreSQL full-text search, up to 4) and up to 2 verified Knowledge Base entries go into the request as
non-citable reference material (about 9,000 characters at most). The answer's note says what was used. Still
Cloudflare only for private text. `use_brain: false` skips it for one request. Admin-only tables; students see nothing.
Tests: `tests/rls/rls_tests_thesis_brain.sql`, `tests/production/thesis_brain.test.mjs`, `tests/browser/thesis_brain.py`, orie_ai.

### OcuEd standard library (migration 050)

A fixed, locked library shipped by OcuEd (only a new migration can change it; admins can read it, students cannot):
8 standing instructions (order of authority, integrity and privacy, language and units, patients vs eyes, Vancouver,
statistics reporting, final-check consistency, feasible topics), 9 chapter protocols (Title/Abstract to Annexures),
and standard knowledge with original references: ICMR 2017 and Declaration of Helsinki 2024, CTRI, reporting
guidelines (CONSORT, STROBE, STARD, PRISMA, CARE), UGC 2018 plagiarism levels, Vancouver examples, sample size,
two-eye statistics, visual acuity/logMAR, WHO/NPCB&VI visual impairment, LOCS III, ISGEO glaucoma, ICDR diabetic
retinopathy, Beckman AMD, ICROP3, SUN uveitis, TFOS DEWS II, keratoconus consensus.
Layers for every AI call: OcuEd standard → the team's own additions → this thesis's university rules (sent by the page
as `context`; they win where they differ) → the topic (best-matching notes and the literature search).
The reference thesis was used only to learn the usual structure and common errors; none of its text is stored.

Migration 051 (relevance): a note or protocol reaches the AI only when one of the request's words is in its title or
search words, or at least two different request words are in its text, so one shared common word no longer brings in
an unrelated note (seen live on 19 Dec: an AMD note for an IOP thesis).
