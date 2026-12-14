# ORIE Conference Intelligence — Phase 2 plan and migration-sequence resolution

**Status:** proposal for review. No migration, deploy-kit or application change has been made for Phase 2.
**Date:** 2026-12-13 · **Branch:** `feature/orie-conference-intelligence`

## 1. Migration numbering conflict — findings

Branches on `origin` (fetched 2026-12-13):

| Branch | Relation to `main` (`c5ddce8`) | Migrations |
|---|---|---|
| `main` | — | 001–004 |
| `feature/thesis-ai-generator` (`a8ba057`) | 1 commit ahead, 0 behind | 001–004 + **`20261215_005_thesis_ai_foundation.sql`** (1036 lines; `tai_*` tables) + `tests/rls/rls_tests_005_thesis_ai.sql` |
| `feature/orie-conference-intelligence` (`6829ff3`) | 1 commit ahead, 0 behind | 001–004 (ORIE schema is a draft in `docs/orie/`) |
| `feature/admin-command-centre`, `claude/*`, `feature/supabase-integration`, `cloudflare-deploy` | older, merged or behind | 001–004 or none |

Facts established by running the suites on a detached copy of `feature/thesis-ai-generator`:

1. **Number 005 is taken.** The Thesis AI Generator branch already uses `005` (date prefix `20261215`).
2. **No object-name collision.** Thesis AI creates only `tai_*` objects and reuses `is_ocued_admin()`,
   `ocued_is_api_call()`, `ocued_touch_updated_at()`, `ocued_audit_write()` and `prod_*` unchanged. It does not
   touch `public.conferences`. ORIE creates only `orie_*` objects, reuses the same helpers unchanged, and touches
   `public.conferences` (additive columns + one trigger). The two modules are independent.
3. **The real conflict is the deploy kit, not the number.**
   - `deploy/build_deploy.sh` globs `supabase/migrations/*.sql` into `deploy/02_ocued_deploy.sql`, whose header
     still says "MIGRATIONS 001-004". On the Thesis AI branch the bundle was not rebuilt, so
     `run_rls_tests.sh --deploy-file` fails: `deploy/02_ocued_deploy.sql is out of date` (the plain RLS suite
     passes: 260/260).
   - Rebuilding the bundle with 005 inside makes the **emergency rollback fail**:
     `cannot drop table production_versions because other objects depend on it — constraint
     tai_section_versions_source_stage_version_id_fkey` (reproduced locally; the bundle was restored afterwards).
     `deploy/99_rollback.sql` and `00_backup_snapshot.sql` only know the 001–004 objects.
   - ORIE would hit the same failure: `orie_conferences.conference_id` references `public.conferences`, which
     the rollback drops.
   - Both branches would edit the same generated files (`deploy/02`, `99`, `03`) → a guaranteed merge conflict.

## 2. Proposed resolution (needs your approval)

**A. Sequence.** Numbers are assigned in the order they are claimed, not merged:

| No. | File | Module | Prerequisites checked by the migration |
|---|---|---|---|
| 001–004 | unchanged | Core (Command Centre, hardening, Thesis Production, live privileges) | — |
| 005 | `20261215_005_thesis_ai_foundation.sql` | Thesis AI Generator (other branch, unchanged by ORIE) | 001–004 |
| **006** | `20261216_006_orie_conference_intelligence.sql` | **ORIE Conference Intelligence** | 001–004 only (not 005) |

ORIE does not depend on 005, so it is correct whether 005 is applied before it, after it, or not at all.
Tests will prove all three orders.

**B. Deploy kit: one bundle per module (deploy-builder change).** The 001–004 deploy file, snapshot and
rollback stay **byte-for-byte unchanged**, so the reviewed and tested core deploy keeps its evidence. Each later
module gets its own deploy, verify and rollback files:

```
deploy/manifest.txt                       # explicit registry: bundle -> migration files (replaces the glob)
  core     02_ocued_deploy.sql            001 002 003 004
  tai      05_thesis_ai_deploy.sql        005        (Thesis AI branch adds this line and its files)
  orie     06_orie_deploy.sql             006
deploy/06_orie_preflight.sql   read-only: core present, ORIE absent or same version, no name clashes
deploy/06_orie_deploy.sql      GENERATED from 006, one transaction
deploy/06_orie_verify.sql      read-only PASS/FAIL checks (RLS, grants, no anon access, triggers)
deploy/96_orie_rollback.sql    removes ONLY ORIE objects and the 7 added conferences columns; refuses if any
                               orie_* table holds data or a published calendar row is linked; needs YES
```

`build_deploy.sh` changes: reads the manifest; builds each bundle; **fails** if a file in
`supabase/migrations/` is not in the manifest, if a number is used twice, or if a migration lacks exactly one
`begin;`/`commit;`. Default output for `core` is identical to today's `02_ocued_deploy.sql` (test: `cmp`).

`99_rollback.sql` gets one guard: it refuses while any module (`tai_*`, `orie_*`) is installed ("roll back
modules first: 96, then 95"). That is the only change to the core kit; it is needed whichever module lands first,
because today it fails half-way instead of refusing.

**C. Order of landing (to avoid both branches editing the builder).**
1. The manifest/builder change and the `99` guard land first as a small, separate commit, based on `main`
   (I propose branch `feature/deploy-module-bundles`; or as the first commit on the ORIE branch if you prefer).
2. Thesis AI and ORIE each rebase on it and add only their own manifest line and `05_*`/`95_*` or `06_*`/`96_*`
   files. No shared generated file is edited by both.
3. I do not change the Thesis AI branch. Its stale deploy file and the rollback failure above are reported
   here for whoever owns that branch.

## 3. Phase 2 implementation plan

Each step is one reviewable commit with its tests. Nothing is applied to Supabase or deployed.

| Step | Work | Tests added (your item 10 in bold) |
|---|---|---|
| 1 | Deploy-kit change (§2 B/C). | Core bundle identical to today; builder refuses unlisted / duplicate migrations; 99 refuses with a module installed. |
| 2 | **Migration 006** from the approved draft, plus: source `terms_reviewed_at`/`terms_notes` and `robots_allowed` (enabling a source needs official attestation **and** terms reviewed); admin-only `orie_start_scan`, `orie_ingest_discovery`, `orie_finish_scan`; server-side check that every discovery URL's host is in the source's `allowed_hosts`; every stored field needs an evidence snippet (else refused); exact-key matching creates a `discovered` record or `pending` field changes, **never** a calendar row. No database extension (fuzzy matching is done in the scanner library) so the rollback stays simple. | **Unauthorized access** (anon/student on every table and RPC); **duplicate discovery** (same fingerprint ignored, same dedupe key matched, change → pending log, no auto-apply); **source validation** (unattested / terms-unreviewed source cannot be enabled or scanned; off-list host refused; field without evidence refused); **approval** (transition matrix, gates, re-approval after edits); **publication** (only approved; only via RPC; manual page guard; unpublish/delete sync). Existing RLS suites re-run on top; orders 006-only, 005→006, 006→005. |
| 3 | `06` preflight / deploy / verify, `96` rollback. | Deploy-file style round trip for ORIE: preflight, deploy twice, verify all PASS, rollback restores the catalogue exactly, refusals (unconfirmed, data present, linked calendar row), existing `conferences` rows unchanged. |
| 4 | Extraction library `supabase/functions/_shared/orie/` (pure TypeScript): fetch policy, `robots.txt` parser, JSON-LD / iCal / RSS / Atom / per-source HTML rules, date parser (Indian and international formats; ambiguous → blank + issue), normalisers, fingerprint, confidence, fuzzy duplicate score. | Node unit tests on fixtures written by us (no copied pages): missing fields stay blank, ambiguous dates not guessed, evidence attached to every field, duplicates scored. |
| 5 | Edge Function `orie-conference-scan`: **admin-triggered only**, one source per call, admin JWT forwarded (RLS applies), **no service-role key**, origin allowlist. Fetching: HTTPS on port 443 only, host must be in `allowed_hosts`, IP-literal and non-public hosts refused, `redirect: 'manual'` with every hop re-checked, `robots.txt` honoured (disallowed → skipped and logged), ≥ 2 s between requests per host, ≤ 20 URLs, 15 s timeout, 2 MB cap, content-type allowlist, generic User-Agent. AI: not called (registry hook only, off). | Deno e2e against a local mock source server: SSRF cases (off-list host, redirect to off-list host, IP literal, `http://`, other port), robots disallow, size/time limits, unchanged content hash, non-admin refused before any fetch. |
| 6 | Admin workspace in the existing `#admin-conferences` page (`data-conf-tab`, the *Conferences* sidebar item becomes a group); Manual Entry = today's form, default tab; ORIE tabs hidden when 006 is not installed. Student page unchanged except optional extra fields when present. | jsdom: tabs, feature detection, Manual Entry unchanged, students cannot reach admin tabs; existing 242 + 136 tests unchanged. Browser (Chromium + PostgREST): admin scan → verify → approve → publish; student sees only the published row; forged student requests refused. |
| 7 | Source onboarding records (drafts only, all disabled): you confirm each official domain and its terms; per-source rules written and tested on saved fixtures. | Fixture tests per source. |
| 8 | Review package: migration 006, rollback 96, builder diff, all test results, security review. **Submitted for independent review before any migration is applied.** | `tests/run_all.sh` all green. |

Scheduled scanning (pg_cron + pg_net, scoped ingest token), PDF notices and optional AI assist stay in Phase 3.
Budget: Supabase Free features only; no paid API; AI provider stays pluggable and off.

## 4. Decisions needed before step 1

1. Approve ORIE as **006** (`20261216_006_…`), with 005 reserved for Thesis AI.
2. Approve per-module bundles + manifest builder + the `99` refusal guard (§2 B).
3. Where the builder change lives: separate branch `feature/deploy-module-bundles` (recommended) or first commit
   on the ORIE branch.
