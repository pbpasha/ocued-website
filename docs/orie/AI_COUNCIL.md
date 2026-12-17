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

- **Off by default.** Both `ORIE_AI_ENABLED=on` and the separate `ORIE_AI_PUBLIC_DATA_ONLY=on` must be set on the `orie-ai` function. Enabling the engine alone never authorizes external data transfer. Each run/narration request must also send `public_data_only: true`; otherwise the server refuses it before a provider request.
- **Document boundary.** PDF-extracted `source_text` is rejected server-side and is never included in provider prompts. Use a general topic and published literature metadata instead. This guard does not prove arbitrary user-entered topic/instructions/deck text is public; the administrator must confirm the per-request public-only declaration and must never submit student, patient or unpublished manuscript content.
- **Order:** origin → login → `is_ocued_admin()` → enabled → explicit opt-in → input checks → daily ceiling
  → provider. Nothing leaves OcuEd before all pass. The page asks for a consent tick on every run.
- **Zero cost:** OpenRouter models must end in `:free` (refused otherwise); HTTP 402 is refused, never
  retried; output tokens capped (4,096); per-AI daily ceiling `ORIE_AI_DAILY_LIMIT` (default 40, max 500)
  counted in the database, on top of each provider's own free limit. Without billing, a used-up limit just
  pauses that AI until the next day.
- **Network:** https only, one exact host per provider, no redirects, size and time limits, private
  addresses refused. Keys travel in headers only and never appear in responses, logs or the page.
- **Data:** e-mail addresses and phone numbers are removed from text before sending. Send topics and
  published material only — never unpublished student manuscripts or patient details (free tiers may use
  prompts to improve their models). `orie_ai_usage` (migration 038) stores **no** text: provider, model,
  task, stage, outcome and character counts only; admin-only; append-only.
- **Integrity:** every prompt carries the council rules (cite only supplied sources, no invented numbers,
  `[citation needed]` otherwise). The server strips citations to sources that do not exist and flags
  unsourced numbers. AI output is rendered as text only.

## Switch it on (staging first)

The `orie-ai` function and migration 038 are on **staging** (`wkmzwmhwmbzmztktnuhq`), switched off.

1. Create free keys — **do not add a payment method anywhere**:
   - Gemini: Google AI Studio → *Get API key* (a project with no billing account).
   - Groq: console.groq.com → API keys.
   - OpenRouter: openrouter.ai → Keys; pick a model whose ID ends in `:free`.
   - Cloudflare Workers AI: dash.cloudflare.com → API tokens → template *Workers AI* (Read + Edit); note the
     account ID (32 hexadecimal characters). Stay on the Workers **Free** plan.
2. Supabase dashboard → staging project → Edge Functions → Secrets. Keep the AI off. The separate `ORIE_AI_PUBLIC_DATA_ONLY=on` policy setting must be reviewed and explicitly adopted before any provider can be enabled. Add provider keys only after that review:

   | Secret | Value |
   |---|---|
   | `ORIE_AI_PUBLIC_DATA_ONLY` | `on` (separate public-material-only policy gate) |
   | `ORIE_AI_ENABLED` | `on` (only after policy review) |
   | `ORIE_GEMINI_API_KEY` | Gemini key |
   | `ORIE_GROQ_API_KEY` | Groq key |
   | `ORIE_OPENROUTER_API_KEY` and `ORIE_OPENROUTER_MODEL` | OpenRouter key; e.g. a `…:free` model ID |
   | `ORIE_CLOUDFLARE_AI_TOKEN` and `ORIE_CLOUDFLARE_ACCOUNT_ID` | Workers AI token and account ID |
   | optional `ORIE_GEMINI_MODEL`, `ORIE_GROQ_MODEL`, `ORIE_WORKERS_AI_MODEL`, `ORIE_TTS_MODEL`, `ORIE_AI_DAILY_LIMIT` | overrides |

3. Open ORIE → **AI Council**: each AI should show *Ready*. Never paste a key into the website, a chat or GitHub.

Production needs the owner's approval: apply migration 038 (`deploy/orie/02_orie_deploy.sql` already includes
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

## Next modules on the same engine

1. Thesis production: chapter drafts that cite only ORIE-verified references (`thesis-ai-draft` can call
   the council instead of its single disabled provider).
2. Statistics: test recommendation and plain-language interpretation; numbers stay computed by
   `assets/js/thesis-statistics.js`.
3. Conference scheduler: AI reads source pages and proposes dates; the existing rule checks and an
   administrator still confirm them.

## Files

`supabase/functions/_shared/orie/ai.ts` (providers, prompts, normalisation) · `supabase/functions/orie-ai/` ·
`supabase/migrations/20261231_038_orie_ai_usage.sql` · `assets/js/orie-studio.js` · `assets/js/orie-pptx.js` ·
tests: `tests/orie/orie_ai.test.mjs`, `tests/orie/orie_pptx.test.mjs`, `tests/orie/orie_ai_usage_tests.sql`,
`tests/browser/orie_studio.py`.


## Thesis-assistance provider boundary

The existing staging `orie-ai` v5 includes an `assist` route for thesis selection, chapter drafting, text polishing, statistics, reference parsing, originality review and final thesis review. Those inputs can contain student/manuscript material. This Presentation Studio release deliberately returns a fail-closed `503 data_policy` for `task: assist` before prompt construction or provider fetch. The route must not be re-enabled for external providers until a server-verifiable public-only boundary exists for every input category. This is a temporary external-AI block; it does not authorize removing or deploying over the existing staging function without a reviewed parity plan.
