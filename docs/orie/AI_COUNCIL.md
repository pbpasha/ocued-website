# ORIE AI Council and Presentation Studio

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
- **Data:** e-mail addresses and phone numbers are removed from text before sending. **Owner decision 2026-12-18
  (option B):** the AI help may send thesis and student text to any configured free AI, including Gemini's free
  tier, whose terms let Google use the content to improve its products and let human reviewers read it. Patient
  details must still never be included. `orie_ai_usage` (migration 039) stores **no** text: provider, model,
  task, stage, outcome and character counts only; admin-only; append-only.
- **Integrity:** every prompt carries the council rules (cite only supplied sources, no invented numbers,
  `[citation needed]` otherwise). The server strips citations to sources that do not exist and flags
  unsourced numbers. AI output is rendered as text only.

## Switch it on (staging first)

The `orie-ai` function and migration 039 are on **staging** (`wkmzwmhwmbzmztktnuhq`), switched off.

1. Create free keys — **do not add a payment method anywhere**:
   - Gemini: Google AI Studio → *Get API key* (a project with no billing account).
   - Groq: console.groq.com → API keys.
   - OpenRouter: openrouter.ai → Keys; pick a model whose ID ends in `:free`.
   - Cloudflare Workers AI: dash.cloudflare.com → API tokens → template *Workers AI* (Read + Edit); note the
     account ID (32 hexadecimal characters). Stay on the Workers **Free** plan.
2. Supabase dashboard → staging project → Edge Functions → Secrets. Add any subset:

   | Secret | Value |
   |---|---|
   | `ORIE_AI_ENABLED` | `on` |
   | `ORIE_GEMINI_API_KEY` | Gemini key |
   | `ORIE_GROQ_API_KEY` | Groq key |
   | `ORIE_OPENROUTER_API_KEY` and `ORIE_OPENROUTER_MODEL` | OpenRouter key; e.g. a `…:free` model ID |
   | `ORIE_CLOUDFLARE_AI_TOKEN` and `ORIE_CLOUDFLARE_ACCOUNT_ID` | Workers AI token and account ID |
   | optional `ORIE_GEMINI_MODEL`, `ORIE_GROQ_MODEL`, `ORIE_WORKERS_AI_MODEL`, `ORIE_TTS_MODEL`, `ORIE_AI_DAILY_LIMIT` | overrides |

3. Open ORIE → **AI Council**: each AI should show *Ready*. Never paste a key into the website, a chat or GitHub.

Production needs the owner's approval: apply migration 039 (`deploy/orie/02_orie_deploy.sql` already includes
it), deploy `deploy/orie/edge-functions/orie-ai/index.ts`, add the same secrets, then publish the website.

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
