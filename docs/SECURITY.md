# OcuEd — Security and RLS

This document records the security review of `supabase/migrations/20261212_001_command_centre.sql` and how
migrations 002 and 003 address it. Line numbers refer to migration 001 as committed in `37281f7`.

## How the findings were confirmed

| Kind of evidence | What it means |
|---|---|
| **Confirmed (real PostgreSQL)** | Reproduced by `tests/rls/run_rls_tests.sh --only-001` on a throwaway PostgreSQL 16 cluster, as the real `anon` and `authenticated` roles, with Supabase's default privileges emulated and a baseline modelled on the live schema (admin_users, handle_new_user trigger, ensure_rls event trigger, live policy set). Result with 001 alone: **42 passed, 44 failed**. With 001–004 (and with the deploy file): **155 passed, 0 failed**. |
| **Needs live testing** | Depends on details not supplied (the bodies of `is_ocued_admin()`, `handle_new_user()`, `rls_auto_enable()`, exact column lists). `deploy/01_preflight_check.sql` checks what the migrations depend on; `docs/sql/inspect_live_schema.sql` shows everything. |

The PostgreSQL tests are real database tests, but against a **stub** of Supabase (`tests/rls/supabase_stub.sql`),
not against the live project. They prove the migrations' logic; they do not prove what is deployed.

## Findings

| ID | Severity | Finding (001) | Evidence | Fix |
|---|---|---|---|---|
| F1 | **Critical** | `"ocued public reads released quiz"` (l. 188) lets anon and students select `correct_option` and `explanation`: the answer key is public. | Confirmed | 002 drops the policy. `ocued_released_quiz()` returns questions without keys; `ocued_check_quiz_answer()` reveals the key for one released question only after an answer. The app uses the RPCs. |
| F2 | High | Supabase grants EXECUTE on new functions to `anon` by default; `grant ... to authenticated` (l. 39, 254) does not remove it, so anon can call `respond_to_quotation`. | Confirmed | 002 revokes EXECUTE from `anon`/`public` and grants only what is needed. |
| F3 | Medium | SECURITY DEFINER functions use `search_path = public` (l. 32, 223), so they can be hijacked through objects in `public`. | Confirmed | All definer functions in 002/003 use `search_path = ''` with qualified names. |
| F4 | High (needs live testing) | Nothing in 001 stops a student from changing `status`, `quotation` or `student_id` on their own request if any live UPDATE/INSERT policy allows it (self-accept, lower quotation, insert as `accepted`). | Confirmed against a permissive test policy; live policies unknown | 002 trigger `ocued_guard_thesis_request`: direct API calls by students can never set these columns, whatever the policies say. |
| F5 | Medium | `respond_to_quotation` (l. 221) accepts whatever quotation is current, even if the admin changed it after the student loaded the page. No record of the accepted amount. | Confirmed | 002: `p_expected_quotation` must match (row locked), `quotation_accepted_amount` and `quotation_responded_at` recorded. |
| F6 | High | `"ocued admin all thesis_messages"` (l. 92, `for all`) lets an admin post as a student or another sender, back-date `created_at`, and rewrite or delete messages. Students can also back-date `created_at`. | Confirmed | 002: separate admin select/insert/update policies; admin inserts must be `sender_role='admin'` and `sender_id=auth.uid()`; insert limited to body columns; update limited to `admin_read`. |
| F7 | High | `"ocued admin all payments"` (l. 126) allows UPDATE/DELETE of payment records; `on delete cascade` (l. 112) deletes payments with their request. No audit trail. | Confirmed | 002: payments append-only (trigger), voiding with reason via `ocued_void_payment()`, FK `ON DELETE RESTRICT`. |
| F8 | Medium | No audit log for money or quotation changes. | Confirmed (absence) | 002: `ocued_audit_log` (admin read-only), written by definer triggers. |
| F9 | Medium | Broad table grants (l. 257–259); anon holds write privileges and TRUNCATE on several tables (TRUNCATE bypasses RLS). | Confirmed | 002 revokes all and re-grants least privilege per role and column. |
| F10 | Low | Release dates use `current_date` (UTC), so quiz/digest items release 5½ hours late or early relative to IST. | Confirmed | 002 `ocued_today()` uses Asia/Kolkata. |
| F11 | Medium | `created_by` / `created_at` can be forged by clients. | Confirmed | Column-level insert grants; definer triggers set these server-side. |
| F12 | Medium | supabase-js loaded from a CDN without version pin or Subresource Integrity: a compromised CDN copy would run with the user's session. | Code review | `index.html` pins 2.120.0 with SRI `sha384-…`. The hash was computed from the official npm package (jsDelivr mirrors it; jsDelivr itself was not reachable from the development sandbox). The real-browser test loads that exact file with the SRI check on. Optional browser check: `docs/DEPLOY_BROWSER.md` step 5. |
| F13 | Low | No Content-Security-Policy. | Code review | CSP meta tag limits scripts to self + jsDelivr and connections to the project's Supabase URL. `'unsafe-inline'` is still needed for the inline app script. |
| F14 | Medium | On a shared computer, logging out (or a session ending in another tab) left the previous user's data in the page; profile save reported success when no row existed. | jsdom tests | `resetSessionData()`/`showSignedOut()` clear every form, list and admin workspace; `saveOwnProfile()` creates the row when missing. |

### Live-schema findings (migration 004)

| ID | Severity | Finding | Fix |
|---|---|---|---|
| L1 | High | `profiles` and `thesis_requests` carry Supabase's default privileges: anon and authenticated hold ALL, including TRUNCATE (which ignores RLS). | 004: revoke all; grant only the columns the app uses; nothing for anon. |
| L2 | Medium | Students can write any column of their own profile, including the email the team uses to contact them. | 004: column grants + trigger keeping the email equal to the login email; id cannot change. |
| L3 | **High (likely live today)** | If the live "submit own requests" policy checks only `student_id` (typical), a student can insert a request already `accepted` with any quotation. Confirmed against that policy shape, also through real PostgREST with a real student JWT (browser test: stored as `accepted`, quotation 1, before the deploy; refused after). | 002 guard forces `submitted` / no quotation; 004 column grants. |
| L4 | High | `admin_users` must never be writable by API roles. | 004 revokes writes (and reads, when `is_ocued_admin()` is SECURITY DEFINER). |
| L5 | Medium | If `ensure_rls` FORCEs RLS, OcuEd's SECURITY DEFINER functions would stop working. | 004: NO FORCE on OcuEd tables; preflight warns if live tables are forced. |

### Open items that need the live database

1. **`is_ocued_admin()` definition.** It should read `admin_users`. The preflight STOPs if it mentions `profiles` (students can edit their own profile) and warns if it does not mention `admin_users`.
2. **Live `profiles` and `thesis_requests` policies.** The repository does not contain them.
3. **Column types.** Migrations assume `thesis_requests.id` and `student_id` are `uuid`.
4. **Whether 001 is already applied.** 001 was left unchanged for that reason. Re-running 001 *after* 002 re-creates its weak policies until 002 is run again — always run the migrations in order, and re-run 002/003 if 001 is ever re-run.

## Thesis Production (migration 003)

- All five production tables are **admin-only** under RLS; students and anon have no grants.
- Versions and reviews are immutable (trigger); references change only through `prod_verify_reference()`.
- Stage status and approval change only through `prod_review_version()` (definer, checks `is_ocued_admin()`).
- Approval requires attestation, **no server-detected placeholders**, no client-reported blocking issues, and review notes for AI versions.
- A thesis request with a production project cannot be deleted (`ON DELETE RESTRICT`).
- The Edge Function calls `is_ocued_admin()` **before** any AI call and uses the caller's JWT, never a service-role key.

## Rules for future changes

- Never re-add a `for all` admin policy on messages, payments or production tables.
- New SECURITY DEFINER functions: `set search_path = ''`, check `is_ocued_admin()` or ownership first, and `revoke execute ... from public, anon`.
- Add a test in `tests/rls/` for every policy change; never describe the jsdom mock tests as security tests.
