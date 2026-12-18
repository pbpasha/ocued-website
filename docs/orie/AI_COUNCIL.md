# ORIE AI Council and Presentation Studio

## Current owner-approved AI policy — 2026-12-18

OcuEd uses exactly two free AI services, separated by data classification:

| Material | Permitted service | Boundary |
|---|---|---|
| Public: administrator-typed research topics, published records returned by ORIE literature search, and research ideas that contain no private/student/patient information | Google Gemini free tier | Public material only. Assume Google may use or review free-tier submissions. |
| Private: thesis text and chapters, polishing, statistics, reference lists, similarity checks, final thesis review, Thesis AI stage drafts, uploaded PDFs, thesis-defence presentations, case presentations and narration | Cloudflare Workers AI free allocation | Private material is routed only to Cloudflare Workers AI. No fallback to Gemini. |

Groq and OpenRouter are prohibited and must be rejected by server code before any network request, even if credentials are configured. No paid services, billing, payment card, subscription or paid upgrade is permitted. If a free allocation is exhausted or unavailable, the operation must stop with a clear error; never fall back across the privacy boundary.

**Patient details must never be included in any AI prompt.** AI output is advisory. Humans verify, edit, approve and publish. Statistics are calculated by deterministic code, never by AI. References are verified only through ORIE-RVP-001; AI must not invent references, DOI values, findings or numbers. All AI workflows remain admin-only.

This owner decision supersedes the earlier blanket external-AI block and option-B/provider-neutral notes in this document and older project checkpoints. The policy authorizes the specified provider/data categories; it does not itself prove that credentials are configured or that a deployment is active.

## Server-enforced routing requirements

- Public material may use Gemini only.
- Private material may use Cloudflare Workers AI only.
- Private material may use Cloudflare Workers AI only.
- Thesis AI provider `orie` must call Cloudflare Workers AI only.
- Private presentation inputs (including attached PDFs, thesis-defence and case presentations) must be rejected if a caller explicitly selects Gemini. The server must not silently reroute or fall back to Gemini.
- Groq and OpenRouter must be refused before provider access.
- Provider readiness and daily usage limits must be checked server-side. Do not expose provider credentials to the browser.
- An unavailable or exhausted permitted provider must return a clear error and must not trigger a provider outside the permitted category.
- The UI must describe the actual data routing accurately and must warn users never to include patient details.

## Configuration

The implementation uses these server-side settings when the owner chooses to configure them:

- `ORIE_GEMINI_API_KEY`
- `ORIE_CLOUDFLARE_AI_TOKEN`
- `ORIE_CLOUDFLARE_ACCOUNT_ID`
- `ORIE_AI_ENABLED=on`
- `OCUED_AI_PROVIDER=orie` for the Thesis AI provider

Never paste keys into the website, chat, GitHub or client-side code. Do not add billing. Configuration or deployment status must be verified independently; documentation alone is not evidence that AI is active.

## Available browser functionality

The Presentation Studio continues to support blank presentation creation, slide editing, charts from administrator-entered numbers, editable PowerPoint export, browser-local drafts and browser video recording with captions. AI-assisted drafting, synthesis, review, PDF-assisted creation and narration are subject to the routing rules above.

PDF text extraction happens in the browser. An uploaded PDF and its extracted text are private material and may be sent only to Cloudflare Workers AI when an administrator explicitly starts the relevant AI action. Scanned PDFs without selectable text may be unsupported.

## Integrity and approval safeguards

- AI drafts; administrators review and edit.
- No automatic thesis approval, student communication, publication or deployment.
- No invented references, DOI, statistics, sample sizes, p-values or academic findings.
- Statistical calculations and outputs must come from deterministic code and traceable source data.
- Reference verification must use ORIE-RVP-001 and its actual source records.
- Distinguish source-supported facts, AI suggestions and unverified assumptions in reports.
- Keep original student submissions and administrator-edited versions intact; AI reports/drafts are separate, versioned records.
- Never include patient-identifiable information.

## Current implementation references

Core routing: `supabase/functions/_shared/orie/ai.ts`, `supabase/functions/orie-ai/`, `supabase/functions/_shared/providers/orie.ts`, `supabase/functions/_shared/orie/assist.ts`, `assets/js/orie-assist.js`, and `assets/js/orie-studio.js`.

Relevant tests: `tests/orie/orie_ai.test.mjs`, `tests/orie/orie_pptx.test.mjs`, `tests/orie/orie_ai_usage_tests.sql`, `tests/browser/orie_studio.py`, and `tests/browser/orie_assist.py`.

## Deployment status

A pull-request preview may be deployed automatically by Cloudflare. That is not the same as deploying the staging environment or production. Before enabling live workflows, verify the exact deployed function versions, server-side secrets presence (without revealing secret values), provider readiness, routing tests and zero-cost limits. Production deployment requires separate explicit owner approval.
