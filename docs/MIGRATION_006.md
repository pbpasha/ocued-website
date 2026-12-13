# Migration 006 — Publication approval rules and reference-verification notes (reference)

How to apply it from the browser: `docs/DEPLOY_BROWSER.md`. This page explains what it adds, why, what it leaves
alone, and how it was tested. **It has not been applied to the live project.** That needs your approval.

## 1. The exact file

| | |
|---|---|
| Migration | `supabase/migrations/20261216_006_publication_approval_rules.sql` (216 lines) |
| SHA-256 | `baed79236d4bf2e80edcf8ef9e597ad3fc04148b76a46d5f738e940b716d3ba1` |
| What you actually run | `deploy/02_ocued_deploy.sql` (001–006, one transaction). Its section `-- 20261216_006_publication_approval_rules.sql` (from line 1530) is this file without its own `begin;`/`commit;`. The test suite fails if the deploy file is out of date. |
| Needs | 005 (it stops with "apply 20261215_005… first" otherwise). Uses `prod_pub_validate`, `prod_placeholder_count`, `is_ocued_admin` unchanged. |

## 2. Why: defects found in the production audit of 005

The page checked these in the browser, but the database did not. Anyone signed in as an administrator could
skip the browser checks with a direct API call.

| # | Defect in 005 | Rule in 006 |
|---|---|---|
| D1 | A package could be approved when only **one** thesis stage was approved. | Every stage the article type is built from must be approved (same map as the page's `PUB_MAP`). |
| D2 | References were checked only by DOI / PMID. A manuscript **without a reference list**, or with entries that are not verified project references, could be approved. | A "References" (or "Reference list" / "Bibliography") heading with entries must exist, and every entry must match a **verified** reference of the project: by DOI, by PMID, or by its full citation text. |
| D3 | The 12-item author submission checklist was checked only in the browser, and the page did not save it before approving. | All 12 items must be saved as confirmed. The page now saves the ticked checklist before asking for approval. |
| D4 | Verifying or rejecting a **project** reference needed no note (the Knowledge Base already required one). | A note of at least 3 characters is required. |
| D5 | Journal requirements were never confirmed by a person. | The administrator must tick "I entered these requirements myself from this journal's current Instructions for Authors" and give that page's address. OcuEd itself holds **no** journal limits and never fills them in. |
| D6 | An approved package could be recorded as submitted after a stage or reference it relies on changed. | All checks are repeated when recording the submission. |
| D7 | Changing the checklist of an approved package kept it approved. | It returns the package to draft. |

## 3. What it adds (nothing else changes)

Functions (none is `SECURITY DEFINER`; visitors cannot call any; the two trigger functions cannot be called from the app):

| Function | Does |
|---|---|
| `prod_pub_required_stages(article_type)` | stage keys each article type is built from |
| `prod_pub_checklist_keys()` | the 12 checklist keys (must equal `PUB_CHECKLIST` in `index.html`; a test checks this) |
| `prod_pub_reference_check(project, manuscript)` | finds the reference list and the entries that match no verified project reference |
| `prod_pub_rules(project, type, manuscript, requirements, checklist)` | all 006 findings as JSON |
| `prod_pub_rules_message(validation)` | the findings as one plain sentence for the refusal message |
| `prod_pub_approval_rules()` | trigger function, below |
| `prod_reference_note_rule()` | trigger function, below |

Triggers:
- `prod_pub_approval_rules` (before insert or update on `production_publications`; runs after 005's guard):
  - stores the findings in `validation`
  - refuses a move into *approved* with "Approval refused: …" while anything blocks
  - refuses *approved → submitted* when something changed
  - returns an approved package to draft when its checklist changes
- `prod_reference_note_rule` (before update on `production_references`): requires the note.

Not changed: every table, column, row, policy, grant and existing function, including all of 001–005. Existing
packages keep their status (tested with a package like your TEST DRAFT: it stays an unapproved draft).

## 4. How it was tested (disposable local PostgreSQL 16 only; never your Supabase project)

- `tests/rls/rls_tests_006_publication_rules.sql` (in `run_rls_tests.sh`):
  - one check per rule above, as the real `authenticated` and `anon` roles
  - students learn nothing from the rule functions and cannot change status; visitors get "permission denied"
  - even the database owner cannot approve a package with no reference list
  - control run with the two triggers removed: 20 checks fail, so the tests do detect the missing rules
- `tests/rls/upgrade_006_test.sh`, starting from 001–005 already applied with data in every table:
  - preflight says "adds migration 006 only"
  - the deploy changes **no** existing row or catalogue item and adds only the 9 objects above
  - verify shows 25 PASS; a second run changes nothing
  - `deploy/97_rollback_006.sql` refuses while unconfirmed or when 006 is absent, and otherwise restores the
    catalogue and every row exactly
- `tests/rls/upgrade_005_test.sh` (001–004 → deploy): removing 005 now refuses until 006 is removed first.
- Real browser (`tests/browser`, Chromium + PostgREST + PostgreSQL), against the same rules:
  - the server refuses approval while stages are unapproved
  - approval goes through once every rule is met
  - project rename

These are tests on a local stand-in for Supabase. They are not a test of your live database. After you apply
006, run `03_verify_deploy.sql`: rows 24–25 confirm it is in force there.

## 5. Rollback

`deploy/97_rollback_006.sql` (typed `YES`) removes the two triggers and seven functions. No data is involved.
To remove 005 as well, run `98_rollback_005.sql` afterwards; it refuses while 006 is still applied.
