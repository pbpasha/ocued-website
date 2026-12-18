# ORIE AI Council and Presentation Studio

> **CURRENT POLICY — 2026-12-18:** External AI requests are blocked server-side. Do not send student, thesis,
> chapter, statistical-result, presentation-draft or manuscript content to Gemini, Groq, Cloudflare Workers AI,
> OpenRouter or any other external model. This instruction supersedes the 2026-12-17 free-tier AI decision and
> the earlier 2026-12-18 option-B consent note below. Do not add provider secrets or set `ORIE_AI_ENABLED=on`.
> The `orie-ai` status action reports disabled/no providers; all `run` and `speak` actions return 503
> `data_policy_blocked` before usage accounting or provider calls. The Thesis AI provider registry is also empty.


**Owner decision (2026-12-17).** ORIE is OcuEd's single research brain. AI-assisted thesis production,
statistical analysis, the conference scheduler and presentations all come under ORIE and share **one AI
engine**: several **free-tier** AIs working together. This replaces the earlier rule "ORIE uses no AI"
(`docs/orie/ARCHITECTURE.md`) with:

> **AI does the work; rules guard the truth.** AI drafts. It never verifies a reference (only ORIE-RVP-001
> does), never calculates a statistic (code does), never approves, publishes or deploys (people do).

**Budget: ₹0.** Free tiers only. No billing on any AI account, ever.

## What it does today

| Section (ORIE tab) | What you do | What happens |
|---|---|---|
| **AI Council** | Type a research area | Every available free AI suggests ideas from its own angle; one merges them and notes where they agreed. Real PubMed / Europe PMC records from ORIE literature search are supplied so references are not invented. |
| **Presentation Studio** | Type a topic **or** choose a PDF; pick audience and length | ORIE literature search finds real records → each free AI drafts the deck → one AI merges the drafts → a different AI checks the facts → you edit, preview full screen, download an **editable PowerPoint (.pptx)** or **record a video** (WebM, or MP4 where the browser can) with captions and optional narration. |

Also in the Studio: blank presentations without any AI; slide editor (layouts, two columns, notes, move,
delete); **charts only from numbers you type** (bar, line, pie); images; narration per slide (upload, or the
free Workers AI voice); drafts saved in this browser (IndexedDB); a `.vtt` captions file with each video.

## How the council runs

```
page (assets/js/orie-studio.js)
  1. orie-literature search  ──► real records [S1..Sn] (not verified; ORIE-RVP-001 still applies)
  2. orie-ai run draft  ×N   ──► Gemini · Groq · OpenRouter (:free) · Workers AI, in parallel, each its own angle
  3. orie-ai run synthesize  ──► the first available of Gemini → Groq → OpenRouter → Workers AI merges
  4. orie-ai run review      ──► a DIFFERENT AI lists factual problems per slide
  5. admin edits → PPTX (assets/js/orie-pptx.js) / video (canvas + MediaRecorder), all in the browser
```

An AI that is not set up, out of its free quota or failing is skipped; the rest carry on. The page keeps a
log of who did what with each draft.

## Safeguards (all tested)

- **Off by default.** `ORIE_AI_ENABLED=on` must be set on the `orie-ai` function; otherwise nothing is sent.
- **Order:** origin → login → `is_ocued_admin()` → enabled → opt-in flag (sent by the page) → input checks → daily ceiling
  → provider. Nothing leaves OcuEd before all pass. The page shows a short privacy note instead of tick boxes (owner decision 2026-12-18).
- **Zero cost:** OpenRouter models must end in `:free` (refused otherwise); HTTP 402 is refused, never
  retried; output tokens capped (4,096); per-AI daily ceiling `ORIE_AI_DAILY_LIMIT` (default 40, max 500)
  counted in the database, on top of each provider's own free limit. Without billing, a used-up limit just
  pauses that AI until the next day.
- **Network:** https only, one exact host per provider, no redirects, size and time limits, private
  addresses refused. Keys travel in headers only and never appear in responses, logs or the page.
- **Data:** external AI requests are blocked. E-mail/phone redaction is not sufficient protection for thesis or
  manuscript content. The prior option-B consent text is historical and superseded; no generic opt-in authorizes
  sending student/manuscript data.
- **Integrity:** every prompt carries the council rules (cite only supplied sources, no invented numbers,
  `[citation needed]` otherwise). The server strips citations to sources that do not exist and flags
  unsourced numbers. AI output is rendered as text only.

## External AI activation is blocked

Do not create provider keys, add Supabase provider secrets, set `ORIE_AI_ENABLED=on`, or enable
`OCUED_AI_PROVIDER=orie`. These settings cannot override the server-side block. The current implementation is
intentionally unavailable until a separately reviewed, server-enforced data-classification boundary can guarantee
that no student/manuscript content is sent externally and the owner explicitly authorizes the exact permitted data
categories. No production or staging deployment is authorized by this document.

## Limits to know

- **Video is recorded in real time** in the browser (a 10-minute talk takes about 10 minutes); keep the tab
  visible. Chrome on Android/desktop usually records WebM; MP4 depends on the browser.
- The microphone is blocked by the site's `Permissions-Policy` (`microphone=()`), so narration is uploaded or
  generated, not recorded on the page. Allowing it is a security-header change for the owner to approve.
- Element-by-element animations are in the preview and the video; the PPTX has fade transitions between slides.
- PDF text is read in the browser with PDF.js 6.2.108 (legacy build from jsdelivr, already allowed by the CSP);
  scanned PDFs without selectable text are refused.
- Free models are smaller than paid ones: always review medical content before presenting.

## AI help on the admin pages (2026-12-18)

One **AI help** box is added to each admin page below. Nothing existing was removed; each page works as before
without AI. The first free AI that is set up answers (`orie-ai`, task `assist`, provider `auto`); if it fails or is
at its limit the next one is tried. No tick boxes or pop-ups (owner decision 2026-12-18); a short privacy note sits on each AI box.

| Page | AI help | Guard |
|---|---|---|
| Help in Thesis Selection | **Suggest a thesis plan**: titles, question, PICO, gap, objectives, design, criteria, sample-size method, analysis plan, feasibility (fills empty boxes; you save) | No student name sent; sample size never calculated by AI (numbers flagged) |
| Manual Thesis → chapter editor | **Draft this chapter** (from title, design and the project's *verified* references), **Polish whole chapter**, **Polish selected text**, **Similarity check**, **Undo last AI change** | Polish refused per paragraph if any number or citation changes; citations stay real links; tables/figures untouched |
| Manual Thesis → References | **Paste a reference list** → AI splits it → each is looked up on PubMed/Crossref through ORIE → added in Vancouver style, unverified | AI may not add a DOI/PMID that is not in the pasted text; titles not in the text are dropped |
| Manual Thesis → FOT | **AI final review** before the Word export | Adds to the existing quality check; changes nothing |
| Statistics | **Which test should I use?** and **Write the interpretation** | Only summary results sent; an explanation containing any number not in the results is refused |
| Thesis Projects → AI Thesis Writing | Existing **Generate AI draft** now runs on the free engine when `OCUED_AI_PROVIDER=orie` | Existing rules: ORIE-verified references only, human approval |

**Similarity check** compares each sentence with the abstracts of related papers found through ORIE (5-word
sequences; 30 % overlap or more is shown) and the AI suggests how to fix each one. It is free and honest about its
limits: it is **not** a Turnitin/iThenticate plagiarism report (no free full-text database exists).

The admin menu was also tidied: duplicate links that opened the same page were merged (one entry per page). No page
or tab was removed; the production stage editor keeps its own entry ("Manual Stage Editor").

## Next modules on the same engine

1. Conference scheduler: AI reads source pages and proposes dates; the existing rule checks and an
   administrator still confirm them.

## Files

`supabase/functions/_shared/orie/ai.ts` (providers, prompts, normalisation) · `_shared/orie/assist.ts` (AI help) · `_shared/providers/orie.ts` (Thesis AI) · `assets/js/orie-assist.js` · `supabase/functions/orie-ai/` ·
`supabase/migrations/20261231_039_orie_ai_usage.sql` · `assets/js/orie-studio.js` · `assets/js/orie-pptx.js` ·
tests: `tests/orie/orie_ai.test.mjs`, `tests/orie/orie_pptx.test.mjs`, `tests/orie/orie_ai_usage_tests.sql`,
`tests/browser/orie_studio.py`, `tests/browser/orie_assist.py`, `supabase/migrations/20261231_040_orie_ai_assist.sql`.
