# ORIE implementation report (for independent review)

Date: 2026-12-13, corrections after independent review 2026-12-14 (section 16). Status: **implemented and tested
locally; uncommitted; not deployed.** Nothing was applied to the
live Supabase project, no Edge Function was deployed, the website was not published, no production data was touched,
and nothing was committed or pushed.

## 1. Branch and base

- Local branch `feature/orie-engine`, created from `origin/main` at `79e9c45` (Merge pull request #7). No commits yet.
- The work of `feature/orie-conference-intelligence` (`6829ff3`, `f210039`) was brought in without its commits
  (cherry-pick without commit) and is preserved. Reconciliation of the other branches: `ARCHITECTURE.md` section 7.

## 2. Architecture

See `docs/orie/ARCHITECTURE.md`. Summary: admin-only page (`assets/js/orie.js`) → RLS-protected `orie_*` tables and
security-definer RPCs (migrations 007, 008) and two Edge Functions (`orie-literature`, `orie-conference-scan`) that use
the admin's own JWT, check `is_ocued_admin()` before any external request, and fetch only through an SSRF-safe
client. No AI anywhere; only free public APIs.

## 3. Files

**Created**

| Area | Files |
|---|---|
| Migrations | `supabase/migrations/20261217_007_orie_research_core.sql`, `20261218_008_orie_conference_intelligence.sql` |
| Edge Functions | `supabase/functions/orie-literature/{handler,index}.ts, deno.json`; `supabase/functions/orie-conference-scan/{handler,index}.ts, deno.json`; `supabase/functions/_shared/orie/{net,biblio,providers,rvp,conference,edge}.ts` |
| Website | `assets/js/orie.js`, `assets/css/orie.css` |
| Deploy | `deploy/orie/01_orie_preflight.sql`, `02_orie_deploy.sql` (generated), `03_orie_verify.sql`, `97_orie_rollback.sql`, `build_orie_deploy.sh`, `build_orie_edge_functions.sh`, `edge-functions/*/index.ts` (generated) |
| Tests | `tests/orie/run_orie_tests.sh`, `orie_core_tests.sql`, `orie_conference_tests.sql`, `orie_deploy_test.sh`, `orie_lib.test.mjs`, `orie_ui.test.js`, `run_orie_e2e.sh`, `orie_e2e.mjs`, `fixtures/*` (FICTIONAL data) |
| Docs | `docs/orie/ORIE-RVP-001.md`, `ARCHITECTURE.md`, `DEPLOY_ORIE.md`, this report; from the conference branch: `docs/ORIE_CONFERENCE_INTELLIGENCE.md`, `docs/orie/PHASE2_PLAN.md`, `docs/orie/orie_conference_intelligence.draft.sql` (now marked superseded) |

**Modified**

| File | Change |
|---|---|
| `index.html` | `#admin-orie` page (8 tabs), sidebar link, Command Centre quick action and card, Production tools link, page title, admin page list, loader, session reset, `orie.js` / `orie.css` tags |
| `supabase/functions/thesis-ai-draft/handler.ts`, `deploy/edge-function/thesis-ai-draft/index.ts` | References only from `orie_eligible_project_references`; fails closed (503 `kind: 'orie'`) |
| `deploy/97_rollback_006.sql`, `98_rollback_005.sql`, `99_rollback.sql` | Refuse while ORIE is installed (after the confirmation check) |
| `deploy/build_deploy.sh`, `tests/rls/run_rls_tests.sh` | Skip `*_orie_*` migrations (the core bundle is byte-identical to before) |
| `tests/production/production_core.test.mjs`, `edge_function_e2e.mjs` | ORIE-only reference tests for Thesis AI |
| `tests/admin-sidebar/regression.test.js` | Approved sidebar now includes "Research Intelligence" |
| `tests/browser/browser_compat.mjs` | Serves `.js` / `.css` like the real site |
| `tests/run_all.sh` | Runs the five ORIE suites |
| `README.md`, `OcuEd_PROJECT_LOG.md`, `docs/MIGRATIONS.md`, `docs/TESTING.md`, `docs/AI_ENGINE.md`, `docs/RESEARCH_ENGINE.md`, `docs/ORIE_CONFERENCE_INTELLIGENCE.md` | ORIE notes |

## 4. Migration sequence

001–006 unchanged (core, `deploy/02_ocued_deploy.sql`) → **007** ORIE research core → **008** ORIE conference
intelligence (`deploy/orie/02_orie_deploy.sql`). The Thesis AI branch's own 005 must be renumbered after 008.

## 5. Literature search, end to end

Admin → Literature Search → query (topic / title / author / DOI / PMID, years, sources) → `orie-literature` `search`:
admin check → validation → 24 h cache → PubMed, Crossref, Europe PMC through `safeFetch` → each record stored
immutably with URL, time, raw-response SHA-256 / size and metadata SHA-256 → conservative publication matching (DOI → PMID → PMCID → title + first author +
year), conflicts listed → provider status recorded → results with per-source status and inspectable source records.
"Send to verification queue" creates an undecided reference. Tested end to end (`run_orie_e2e.sh`).

## 6. Reference verification, end to end

Queue → add citation → "Run ORIE-RVP-001 checks" (`verify`: proposal only) → reviewer reviews / edits the ten checks,
documents the publisher-record check (required for VERIFIED) → `orie_record_attempt` (database validates and derives the outcome) → decision form →
`orie_decide` (notes; attestation and publisher confirmation for VERIFIED; cannot raise the outcome; latest attempt only) → eligibility shown →
link to a thesis project reference. Later notices via `orie_record_integrity_notice`. Protocol: `ORIE-RVP-001.md`.

## 7. Evidence library

Topics; evidence entries per publication (design, PICO, findings, limitations, conflicting findings, evidence status
with rationale); quality appraisals in the reviewer's words (no scores); authenticity shown separately from ORIE-RVP-001;
statements with supporting / contradicting sources, approved only through `orie_set_statement_status` (every source
eligible; "established" needs two).

## 8. Research workspace

Projects with question type, PICO question builder, design / methodology / statistics / gaps, rule-based guidance,
literature matrix, side-by-side comparison, notes labelled supported / uncertain / unsupported (supported needs a
cited publication), thesis reference library with Thesis AI eligibility, Markdown export with the labels.

## 9. Conference intelligence

Sources created disabled; enabling needs an attestation and a robots.txt / terms review; scans (robots honoured,
allowlists, limits, rate limit, auto-disable after 5 failures) store values only with evidence; matches become pending
changes; duplicates resolved before approval; verify → approve → publish to the existing calendar. The student page and unlinked manual entries are unchanged
(tested in both browser suites); the factual fields of ORIE-linked calendar rows are protected (section 16).

## 10. Thesis AI integration

`thesis-ai-draft` reads `orie_eligible_project_references(project)` only; legacy note-verified references are never
read; any ORIE error or malformed answer → 503 and no AI call. AI is disabled by default and needs an explicit opt-in
(section 16). Tests: production_core 86/0, Edge Function e2e 31/0 (source) and 30/0 (bundle), ORIE e2e (eligibility
via the real RPC).

## 11. Publication Studio integration

Trigger `orie_pub_reference_gate`: approval and recording of submission refused unless every cited reference is
eligible now. Draft editing unaffected; 005 / 006 rules still apply. Tested: legacy-only package refused, ORIE-verified
package approved, retraction after approval blocks submission, staleness blocks, re-verification restores
(`orie_core_tests.sql`, `run_orie_e2e.sh`).

## 12. Security / RLS results

RLS on all 23 `orie_*` tables, admins only, no `anon` grant, column-level write grants, fixed empty `search_path` on
every ORIE function, immutable history, no CASCADE, no service-role key (grep-tested), no AI flag possible. In the
browser: a student sees no ORIE link or page, gets no rows, cannot submit references, and both Edge Functions refuse
before any upstream request; anonymous requests are refused. Page: no HTML injection (tested with hostile metadata),
https-only links, no CSP violations.

## 13. Test commands and results

Re-run after the corrections on 2026-12-13/14, PostgreSQL **17.12** and **16.15**, identical results;
`tests/run_all.sh` exit 0 on both. Full per-suite logs were kept (one file per suite and PostgreSQL version) and can
be supplied with the next review package.

| Suite | Command | Result |
|---|---|---|
| Core RLS (001–006) | `tests/rls/run_rls_tests.sh` | 217 passed, 0 failed |
| Core deploy file | `tests/rls/run_rls_tests.sh --deploy-file` | 217 / 0 |
| Upgrade 005 / 006 | `tests/rls/upgrade_005_test.sh`, `upgrade_006_test.sh` | 25 / 0, 19 / 0 |
| Assets | `node tests/assets/assets.test.mjs` | 53 / 0 |
| Phase 2 (jsdom) | `node tests/phase2/phase2.test.js` | 328 / 0 |
| Navigation (jsdom) | `cd tests/admin-sidebar && node regression.test.js ../../index.html draft` | 165 / 0 |
| Production core | `node tests/production/production_core.test.mjs` | 86 / 0 |
| Edge Function e2e (Deno 2) | `DENO=… node tests/production/edge_function_e2e.mjs` (+ `E2E_TARGET=bundle`) | 31 / 0 and 30 / 0 (one source-only registry check) |
| ORIE database | `tests/orie/run_orie_tests.sh` | 207 / 0 (core before ORIE 217 / 0) |
| ORIE deploy module | `tests/orie/orie_deploy_test.sh` | 31 / 0 |
| ORIE libraries / handlers | `node tests/orie/orie_lib.test.mjs` | 117 / 0 |
| ORIE workspace (jsdom) | `node tests/orie/orie_ui.test.js` | 66 / 0 |
| Browser (before / after core deploy) | `tests/browser/run_browser_tests.sh` | 22 / 0 and 139 / 0 |
| ORIE end to end (browser) | `tests/orie/run_orie_e2e.sh` | 64 / 0 |
| RLS evidence, 001 alone | `tests/rls/run_rls_tests.sh --only-001` | 42 passed, 44 failed (expected, unchanged) |
| Type check | `deno check --no-lock index.ts handler.ts` in each of the 3 functions, and `deno check --no-lock` of each of the 3 single-file bundles (copied outside the repository) | pass (Deno 2.5.6) |
| Bundles match source | rebuilt `02_orie_deploy.sql`, both ORIE bundles, the `thesis-ai-draft` bundle and the core `02_ocued_deploy.sql`; `cmp` against the files in the branch | identical (core bundle also identical to `origin/main`) |
| Build | `npm run build` | pass (`dist/` includes `assets/js/orie.js`, `assets/css/orie.css`) |

## 14. Known limitations

See `ARCHITECTURE.md` section 8. Most important: **the live PubMed / Crossref / Europe PMC APIs were never called**
(this environment cannot reach them); all provider behaviour is tested against FICTIONAL fixtures. The authors check
covers the first author automatically; the rest relies on the reviewer's attestation. Conference extraction needs
structured data. No scheduled scans.

## 15. Remaining work before production

1. Independent review of this branch, then a commit and pull request (not done: awaiting review).
2. Live smoke test of the three providers from a Supabase Edge Function (staging project) and adjustment of parsers if
   the real responses differ from the fixtures.
3. Deploy in the order of `DEPLOY_ORIE.md` (ORIE before the new `thesis-ai-draft`), on a staging copy first.
4. Decide with administrators how existing Publication Studio packages relying on note-only references will be
   re-verified (they will be refused approval after ORIE is deployed).
5. Reconcile `feature/thesis-ai-generator` (renumber its migration after 008) and
   `claude/final-audit-thesis-publication` with this branch.
6. Optional: free scheduled scans (Supabase cron), reminders for verifications approaching 180 days.

## 16. Corrections after independent review (2026-12-14)

All on the same local branch, uncommitted. Migrations 001–006 are unchanged.

### 16.1 Publisher verification enforced in the database (critical)

- New immutable validator `public.orie_publisher_evidence_problem(jsonb)` (007): `checked` must be JSON `true`; `url`
  an https address with a real DNS host (no IP literal, localhost, user info or spaces; ≤ 1000 characters); `notes`
  20–1000 characters and at least three words; no other keys.
- `orie_record_attempt` refuses an incomplete claim, normalises valid evidence (trimmed notes, server-side
  `checked_at`), stores `{checked:false}` otherwise and caps the proposed outcome at PARTIALLY VERIFIED without valid
  evidence. `orie_decide` requires `p_publisher_checked` and valid attempt evidence for VERIFIED.
- Table constraints: a VERIFIED attempt needs valid evidence; a VERIFIED decision needs `attested` and
  `publisher_checked` (so a direct insert by the table owner is refused too).
- Eligibility (`orie_ref_status_internal`) re-checks both and reports "the publisher-record check is missing or
  incomplete". PARTIALLY VERIFIED and UNVERIFIED remain possible without publisher evidence.
- UI: notes required when the box is ticked; VERIFIED decision requires the publisher confirmation; evidence shown.
- Tests: refusals (missing, `"true"` string, http, IP, localhost, short notes, extra key, unchecked address), capping,
  PARTIALLY / UNVERIFIED allowed, positive path to eligibility, constraint refusal of forged rows (23514),
  eligibility refusal of a forged decision; jsdom and browser e2e (direct REST `orie_decide` refused).

### 16.2 ORIE-linked calendar rows protected (critical)

- `orie_guard_calendar` (008) now fires BEFORE UPDATE OR DELETE on every column of `public.conferences`, looks the
  link up by the **old** id (an id change can no longer escape the link) and refuses any id change of a linked row.
- Changes to name, city, state, start / end date, registration deadline, fees and website of a linked row are refused
  (42501) unless the ORIE record is published, dates verified, not flagged for sync, has no pending change, and the
  new values are exactly the ORIE values. `orie_publish_conference` is the only path that meets this; it has no
  bypass flag and no setting or GUC is consulted (tested: `set_config` of a would-be flag changes nothing).
- Unlinked manual entries: no change. Unpublish and delete still work and keep ORIE in sync.
- Tests: name, dates, fees, website, city, state, id, bulk update refused (values verified unchanged), owner refused,
  notes editable, manual entry fully editable, publish still syncs a changed fee; e2e PATCHes through PostgREST.
- Verify check 16 confirms the trigger covers every update and delete.

### 16.3 Date ranges (Europe PMC, Crossref, PubMed)

- `dateBound` / `dateRange` / `daysInMonth` in `providers.ts`: `YYYY` → whole year, `YYYY-MM` → whole month (28/29/30/31
  days, Gregorian leap rule), `YYYY-MM-DD` → that day; impossible dates are refused by `validateQuery`. All three
  providers receive the same day bounds. Tests: leap and non-leap February (2024, 2023, 1900, 2000), April, January,
  December, full dates, open ranges, invalid dates.

### 16.4 Literature provenance fingerprint

- `orie_source_records`: `content_hash` replaced by `response_sha256` (SHA-256 of the raw HTTP body from `safeFetch`)
  and `response_bytes`, plus a separate `metadata_sha256`; the dedupe key uses the metadata hash. No response body is
  stored. `orie_ingest_record` takes and validates the two new parameters. The handler passes them and reports per
  provider the request URLs (API key removed) with their fingerprints. Tests: library, handler, database, and e2e
  (the stored value equals the SHA-256 of the fixture bytes served to the handler).

### 16.5 Thesis AI optional and disabled by default

- No default provider: `OCUED_AI_PROVIDER` unset / empty / `disabled` / `none` / `off` → 503 `kind: 'disabled'` after the
  admin check and before any data read or provider construction; no AI key needed. Every request needs
  `ai_opt_in: true` (sent only by the admin's confirmed button). The page states that AI is optional and off by
  default. ORIE does not use AI. Tests: production_core (each disabled value, non-admin, opt-in variants) and Edge
  Function e2e in Deno (the mock AI server receives no request).

### 16.6 Files changed by the corrections

`supabase/migrations/20261217_007_orie_research_core.sql`, `supabase/migrations/20261218_008_orie_conference_intelligence.sql`,
`supabase/functions/_shared/orie/providers.ts`, `supabase/functions/_shared/orie/biblio.ts`,
`supabase/functions/orie-literature/handler.ts`, `supabase/functions/_shared/providers/index.ts`,
`supabase/functions/_shared/thesis_production.ts`, `supabase/functions/thesis-ai-draft/handler.ts`, `assets/js/orie.js`,
`index.html`; regenerated `deploy/orie/02_orie_deploy.sql`, `deploy/orie/edge-functions/orie-literature/index.ts`,
`deploy/edge-function/thesis-ai-draft/index.ts`; `deploy/orie/03_orie_verify.sql` (checks 15–17); tests
`tests/orie/{orie_core_tests.sql, orie_conference_tests.sql, orie_lib.test.mjs, orie_ui.test.js, orie_e2e.mjs,
orie_deploy_test.sh}`, `tests/production/{production_core.test.mjs, edge_function_e2e.mjs}`, `tests/phase2/phase2.test.js`;
docs `docs/orie/{ORIE-RVP-001, ARCHITECTURE, DEPLOY_ORIE, IMPLEMENTATION_REPORT}.md`, `docs/TESTING.md`, `docs/AI_ENGINE.md`.
`deploy/orie/edge-functions/orie-conference-scan/index.ts` was rebuilt and is byte-identical.

### 16.7 Remaining limitations after the corrections

- The database checks that publisher evidence is complete, not that the reviewer really opened the page.
- The response fingerprint is useful only against the same bytes; bodies are not kept and providers may change them.
- ORIE-linked calendar rows can be corrected only through ORIE (edit the record, publish again) or by deleting them.
- Thesis AI: the Anthropic SDK, adapter and configuration were removed afterwards (2026-12-14); no AI provider is
  installed, so AI drafting stays disabled until an approved provider is added. ORIE never depended on it.
- Live provider APIs are still untested from this environment (FICTIONAL fixtures).
