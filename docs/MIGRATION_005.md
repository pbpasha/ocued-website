# Migration 005 — Knowledge Base and Publication Studio (reference)

How to apply it from the browser: `docs/DEPLOY_BROWSER.md`. This page explains exactly what it adds, what it
leaves alone, and how it was tested.

## 1. The exact file

| | |
|---|---|
| Migration | `supabase/migrations/20261215_005_knowledge_publication.sql` (323 lines) |
| On `main` since | `3053c90` (pull request #5); unchanged since |
| Git blob | `e8b2d1956612bec8734f85aa01b2206b4c69f1f1` |
| SHA-256 | `1c6e7bdd29bdcb6b5df30c343bc072072b02577a9134dce7280561958767386b` |
| What you actually run | `deploy/02_ocued_deploy.sql`. It is generated from all five migrations by `deploy/build_deploy.sh`; its section `-- 20261215_005_knowledge_publication.sql` (from line 1205) is this file, byte for byte, without its own `begin;`/`commit;`. The test suite fails if the deploy file is ever out of date. |

**Why the deploy file and not the migration alone.** 005 needs objects from 001–004 (below), and starts with a
check that stops it if 003 is missing. Nothing in this repository shows that 001–004 were ever applied to the
live project. The deploy file covers both cases in one run:
- If 001–004 are already applied, it re-applies them unchanged (tested: no row and no catalogue item changes) and adds 005.
- If they are not applied, it adds 001–005 together.

The preflight check tells you which case you are in (row "what the deploy step will do").

**Uses from 001–004:**
- tables `production_projects`, `production_stages`, `production_references` and `thesis_requests`
- functions `is_ocued_admin()` (the live one, unchanged), `ocued_is_api_call()`, `ocued_touch_updated_at()` and `prod_placeholder_count()`

## 2. What it adds

### Table `public.production_knowledge` — Knowledge Base entries (administrators only)
| Column | Type and rule |
|---|---|
| `id` | uuid, primary key, generated |
| `title` | text, 3–300 characters |
| `subspecialty` | text, default `general`; one of general, cornea, cataract, glaucoma, retina, uvea, neuro_ophthalmology, paediatric, oculoplasty, refractive, community, research_methods |
| `entry_type` | text, default `clinical_summary`; one of clinical_summary, guideline, key_study, definition, research_method |
| `body` | text, 1–20,000 characters |
| `tags` | text[], default empty, at most 20 |
| `citation` | text, 5–2,000 characters (required) |
| `doi` / `pmid` / `url` | text, optional; must look like `10.xxxx/…`, digits only, `http(s)://…` |
| `verification_status` | text, default `unverified`; unverified, verified or rejected |
| `verification_method` | text, optional; pubmed, doi, journal_site, guideline_body, textbook, other |
| `verification_notes` | text, at most 2,000 characters |
| `verified_by`, `verified_at` | uuid, timestamptz; set only by `prod_kb_verify` |
| `created_by` | uuid, default the signed-in user |
| `created_at`, `updated_at` | timestamptz, default now; `updated_at` kept current by a trigger |

Index `production_knowledge_sub_idx` (subspecialty, created_at desc). Triggers:
- `production_knowledge_touch` keeps `updated_at` current
- `prod_guard_knowledge`, for requests from the website (anon / authenticated):
  - refuses deletes
  - refuses direct changes to the verification fields or `created_by`
  - returns an entry to *unverified* when its title, text, citation, DOI, PMID or URL changes

### Table `public.production_publications` — publication packages (administrators only)
| Column | Type and rule |
|---|---|
| `id` | uuid, primary key, generated |
| `project_id` | uuid, required, references `production_projects(id)` **on delete restrict** |
| `title` | text, 1–300 characters |
| `journal_name` | text, 2–200 characters |
| `article_type` | text, default `original_article`; original_article, case_report, case_series, review, letter, brief_report |
| `requirements` | jsonb object, at most 20 kB (word / abstract / reference limits typed in by the admin) |
| `manuscript` | text, at most 300,000 characters |
| `cover_letter` | text, at most 20,000 characters |
| `checklist` | jsonb object, at most 20 kB |
| `status` | text, default `draft`; draft, ready_for_approval, approved, submitted |
| `validation` | jsonb, recomputed by the server on every insert and update |
| `approved_by`, `approved_at`, `approval_notes` | set only by `prod_pub_set_status` |
| `submitted_at`, `submission_notes` | set only by `prod_pub_set_status` |
| `created_by`, `created_at`, `updated_at` | as above |

Rule: `approved_at` is set exactly when the status is approved or submitted.

Index `production_publications_project_idx` (project_id, created_at desc). Triggers:
- `production_publications_touch` keeps `updated_at` current
- `prod_guard_publication`, for requests from the website:
  - refuses deletes
  - a submitted package is frozen
  - refuses direct changes to status, approval, submission, `project_id` or `created_by`
  - any content edit returns the package to *draft* and clears the approval
  - a new package always starts as *draft*, with `created_by` set to the signed-in user
  - on every write it stores the server's check result in `validation`

### Functions
| Function | Runs as | Who may call | What it does |
|---|---|---|---|
| `prod_kb_verify(id, status, method, notes)` | definer, `search_path=''` | signed-in users; refuses anyone who is not an OcuEd admin | Sets an entry to verified (needs a method and a note of at least 3 characters), rejected (needs a note) or unverified. Records who and when. |
| `prod_pub_set_status(id, status, notes, attest)` | definer, `search_path=''` | signed-in users; refuses non-admins | The only way to move a package (see the rules below). |
| `prod_pub_validate(project_id, text)` | caller (RLS applies), `search_path=''` | signed-in users | Counts placeholders and lists DOIs/PMIDs that are not verified references of that project. Called by the trigger and by `prod_pub_set_status`. A student calling it sees no references (RLS), so it reveals nothing. |
| `prod_guard_knowledge()`, `prod_guard_publication()` | trigger functions, `search_path=''` | nobody directly (execute revoked) | The guard triggers above. |

`prod_pub_set_status` allows these moves:
- **draft → ready_for_approval:** needs both a manuscript and a cover letter.
- **ready_for_approval → approved:** needs all of the following:
  - the request is accepted, in progress or completed
  - the "a qualified person reviewed the whole package" confirmation
  - a note of what was checked
  - no placeholders, and no unverified DOI or PMID
  - at least one approved thesis stage
- **approved → submitted:** records that a person submitted it outside OcuEd, with a note such as the manuscript ID.
- **ready_for_approval or approved → draft:** returns the package to draft.

OcuEd never contacts a journal.

### Row level security (enabled on both tables; not forced, like the other OcuEd tables)
| Policy | Table | For | Rule |
|---|---|---|---|
| `ocued admin reads production_knowledge` | knowledge | select, authenticated | `is_ocued_admin()` |
| `ocued admin edits production_knowledge` | knowledge | update, authenticated | `is_ocued_admin()` (using and check) |
| `ocued admin adds production_knowledge` | knowledge | insert, authenticated | `is_ocued_admin()` and the entry is unverified |
| `ocued admin reads production_publications` | publications | select, authenticated | `is_ocued_admin()` |
| `ocued admin edits production_publications` | publications | update, authenticated | `is_ocued_admin()` (using and check) |
| `ocued admin adds production_publications` | publications | insert, authenticated | `is_ocued_admin()` |

There is no delete policy, and there are no policies for `anon`.

### Permissions
- `anon` (visitors): **nothing** on either table or function.
- `authenticated` (any signed-in user; the policies above then limit rows to admins):
  - `select` on both tables
  - knowledge, insert and update on these columns only: title, subspecialty, entry_type, body, tags, citation, doi, pmid, url
  - publications, insert on project_id, title, journal_name, article_type, requirements, manuscript, cover_letter, checklist; update on the same columns except project_id
  - no delete or truncate
  - no column grant on any verification, status, approval or submission column
  - execute on `prod_kb_verify`, `prod_pub_set_status`, `prod_pub_validate`
- `postgres` and `service_role`: full table rights, from Supabase's standard default privileges (the same as every
  other table). The service-role key is server-only; the website never uses it.

## 3. What it does not touch
005 has no `update`, `insert`, `delete`, `drop table`, `drop column` or `alter` of any existing object at the top level.
No existing row is read and changed, and no existing table, column, policy, function, trigger or permission is
altered. `is_ocued_admin()`, the sign-up trigger, `ensure_rls`, `profiles`, `thesis_requests` and `admin_users`
are untouched. The only link to existing data is the foreign key above: a production project that has
packages cannot be deleted. The website has no delete permission on projects anyway (003).

## 4. Evidence (throwaway PostgreSQL 16 clusters only, never the live project)
| Test | What it shows | Result |
|---|---|---|
| `tests/rls/upgrade_005_test.sh` | See the steps below. | 24 passed, 0 failed |
| `tests/rls/run_rls_tests.sh --deploy-file` | Fresh install (no OcuEd yet) on the live-like schema: snapshot, preflight, deploy 001–005, existing rows unchanged, full rollback round trip exact (164 items), refusals, deploy twice, verify 23/23, then all security tests | 187 passed, 0 failed |
| `tests/rls/run_rls_tests.sh` | All migrations, security tests as the real `anon`/`authenticated` roles, 005 included (students and visitors refused, verification and approval rules, no deletes, frozen submissions) | 187 passed, 0 failed |
| `tests/browser/run_browser_tests.sh` | The live page in Chromium against PostgREST + PostgreSQL, before and after the deploy file, Knowledge Base and Publication Studio included | 22 + 135 passed, 0 failed |

Steps in `tests/rls/upgrade_005_test.sh`:
1. Starts from a live-like database with 001–004 applied and data in every table (701 catalogue items and row checksums).
2. The snapshot refuses harmlessly, and the preflight changes nothing.
3. The deploy file changes **no** existing row in any table and **no** existing catalogue item; it only adds the 005 objects.
4. Verify gives 23/23 PASS, and a second run changes nothing.
5. The 005 rollback refuses when it is unconfirmed or when 005 is not applied, then restores the exact pre-deploy state.
6. After a re-deploy, the 005 security tests pass on the upgraded database.
7. The rollback with data copies the rows to `ocued_backup` (checksum identical) and leaves everything else unchanged.

A control run with one harmful line added to the deploy file was caught three ways.

These tests run on a local stand-in for Supabase (`tests/rls/supabase_stub.sql`: the `anon`, `authenticated` and
`service_role` roles, `auth.uid()`, `auth.users`, the `ensure_rls` event trigger and the live base schema).
They are not a test of the live project. The preflight and verify files exist for checking the live project itself.

## 5. Rollback
- **Remove 005 only:** `deploy/98_rollback_005.sql`.
  - Change `NO` to `YES` and run.
  - It copies any Knowledge Base and Publication rows into the private schema `ocued_backup`, then drops the two tables and five functions.
  - 001–004 and all other data stay.
  - The website keeps working; those two pages show "needs migration 005".
- **Remove everything OcuEd added (001–005):** `deploy/99_rollback.sql`.
  - Only for a first install, and only while the new OcuEd tables are still empty.
  - It needs the snapshot from `deploy/00_backup_snapshot.sql`.
- Either way, the Supabase daily backup (paid plans) or a CSV export remains the last resort.
