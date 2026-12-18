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

## Current availability

| Section (ORIE tab) | What you do | What happens |
|---|---|---|
| **AI Council** | Type a research area | UI remains available, but all external AI requests are currently blocked by server policy. No provider is contacted. |
| **Presentation Studio** | Create a blank deck or edit slides | Browser-only slide editing, charts from typed data, PowerPoint export and local video recording remain available. External AI drafting, PDF-to-AI, synthesis, review and narration are blocked. |

Also in the Studio: blank presentations without AI; slide editor (layouts, two columns, notes, move, delete);
**charts only from numbers you type** (bar, line, pie); images; browser-local drafts (IndexedDB); a `.vtt`
captions file with each video. External narration is blocked.

## Current server behaviour

The former multi-provider flow is not active. `orie-ai` keeps a read-only `status` action and returns 503
`data_policy_blocked` for every `run` or `speak` action before usage accounting and provider calls. The UI
must not interpret an administrator's generic opt-in as permission to send student or manuscript content.

## Safeguards (all tested)

- **Blocked by policy.** No environment variable or generic opt-in enables external AI requests.
- **Order:** origin → login → `is_ocued_admin()` → server-side data-policy block. No `run` or `speak` request reaches usage accounting or a provider.
- **Zero cost:** no external provider is called. No model keys are required; do not add provider secrets.
- **Network:** the current handler returns before any external network/provider request. No provider key is read.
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
- External narration is blocked by data policy. The browser microphone remains blocked by the site's `Permissions-Policy` (`microphone=()`).
- Element-by-element animations are in the preview and the video; the PPTX has fade transitions between slides.
- PDF text is read in the browser with PDF.js 6.2.108 (legacy build from jsdelivr, already allowed by the CSP);
  scanned PDFs without selectable text are refused.
- Any future external-model integration requires a separately reviewed server-enforced public-data boundary and explicit owner authorization.

## AI help on the admin pages (2026-12-18)

Legacy AI help controls remain in the admin pages, but the server now blocks every external `assist` request with 503 `data_policy_blocked`. No thesis, chapter, reference-list, statistics or originality-review text is sent to an external provider.

| Page | AI help | Guard |
|---|---|---|
| Help in Thesis Selection | **Suggest a thesis plan**: titles, question, PICO, gap, objectives, design, criteria, sample-size method, analysis plan, feasibility (fills empty boxes; you save) | No student name sent; sample size never calculated by AI (numbers flagged) |
| Manual Thesis → chapter editor | **Draft this chapter** (from title, design and the project's *verified* references), **Polish whole chapter**, **Polish selected text**, **Similarity check**, **Undo last AI change** | Polish refused per paragraph if any number or citation changes; citations stay real links; tables/figures untouched |
| Manual Thesis → References | **Paste a reference list** → AI splits it → each is looked up on PubMed/Crossref through ORIE → added in Vancouver style, unverified | AI may not add a DOI/PMID that is not in the pasted text; titles not in the text are dropped |
| Manual Thesis → FOT | **AI final review** before the Word export | Adds to the existing quality check; changes nothing |
| Statistics | **Which test should I use?** and **Write the interpretation** | Only summary results sent; an explanation containing any number not in the results is refused |
| Thesis Projects → AI Thesis Writing | Existing control remains visible but the server has no registered external provider | Manual drafting remains available; no thesis content is sent externally |

**Similarity check** compares each sentence with the abstracts of related papers found through ORIE (5-word
sequences; 30 % overlap or more is shown) and the AI suggests how to fix each one. It is free and honest about its
limits: it is **not** a Turnitin/iThenticate plagiarism report (no free full-text database exists).

The admin menu was also tidied: duplicate links that opened the same page were merged (one entry per page). No page
or tab was removed; the production stage editor keeps its own entry ("Manual Stage Editor").

## Future work

A future local or separately reviewed non-sensitive assistant may be considered only after a server-enforced data-provenance boundary is implemented. Do not enable external model calls for student/manuscript content.

## Files

`supabase/functions/_shared/orie/ai.ts` (providers, prompts, normalisation) · `_shared/orie/assist.ts` (AI help) · `_shared/providers/orie.ts` (Thesis AI) · `assets/js/orie-assist.js` · `supabase/functions/orie-ai/` ·
`supabase/migrations/20261231_039_orie_ai_usage.sql` · `assets/js/orie-studio.js` · `assets/js/orie-pptx.js` ·
tests: `tests/orie/orie_ai.test.mjs`, `tests/orie/orie_pptx.test.mjs`, `tests/orie/orie_ai_usage_tests.sql`,
`tests/browser/orie_studio.py`, `tests/browser/orie_assist.py`, `supabase/migrations/20261231_040_orie_ai_assist.sql`.
