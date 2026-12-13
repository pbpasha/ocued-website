# OcuEd — Project handover

**Date:** 2026-12-12 · **Repository:** `pbpasha/ocued-website` · **Work branch:** `feature/admin-command-centre`
(`main` untouched) · **Supabase project:** `lnmkirecnigsybzbcqeg`

**State:** everything is prepared and tested; **nothing has been applied to Supabase and nothing is published**.
The next step is yours: `docs/DEPLOY_BROWSER.md`, step 1 (browser only, no Termux).

## 1. What was built

| Area | Result |
|---|---|
| Admin Command Centre | Requests, quotations, progress updates, messages, payments (void instead of delete), conferences, quiz, digest. |
| Security hardening (migration 002) | Students cannot set their own status or price; quotation acceptance only through a checked function; quiz answers never sent before answering; audit log; payment history immutable. |
| Thesis Production Engine (migration 003) | Admin-only, 8 stages, immutable versions, human review and approval, placeholder and reference checks. Students have no access (tested). |
| Live-schema privileges (migration 004) | Least privilege on `profiles`, `thesis_requests`, `admin_users`; profile email locked to the login email; no FORCE RLS. |
| Knowledge Base and Publication Studio (migration 005) | Admin-only. Searchable ophthalmology knowledge entries, verified separately from adding; publication packages built from approved thesis content only, with journal matching, reference checks, formatting checks, cover letter and a server-enforced human approval. OcuEd never submits to a journal: a person submits and records it. **Applied to production** by the administrator (verify 23/23). |
| Publication approval rules (migration 006) | The server, not only the page, now requires: every stage the article type is built from approved; a reference list whose entries all match verified project references; the 12-item checklist saved; journal requirements confirmed by an admin from the journal's author instructions (OcuEd holds no journal limits). Re-checked on submission. Project-reference verification needs a note. **Applied to production** by the administrator (verify 25/25; `docs/MIGRATION_006.md`). |
| AI drafting (optional) | Edge Function `thesis-ai-draft` (Claude, admin-only, drafts saved unapproved, invented references flagged). Off until configured. |
| Deployment kit (`deploy/`) | 00 snapshot · 01 preflight (read-only) · 02 deploy (one transaction, 001–006) · 03 verify (read-only, 25 checks) · 97 rollback of 006 only · 98 rollback of 005 only · 99 emergency rollback · single-file Edge Function · base schema for a new project. |

## 2. Safety of the deployment (tested, not assumed)

| Requirement | Evidence |
|---|---|
| Existing `profiles` / `thesis_requests` data preserved | Row fingerprints identical before and after deploy, and after rollback (`run_rls_tests.sh --deploy-file`). Requests made before the deploy unchanged (browser test). |
| `handle_new_user()` / `on_auth_user_created` keep working | Real sign-ups through PostgREST after the deploy create the profile (browser test); verify check 16. |
| `is_ocued_admin()` keeps working | Not modified by any migration; admin dashboard works on old and new page after deploy; false for students. |
| `ensure_rls` keeps working | A table created after the deploy gets RLS automatically; verify check 18. |
| Students cannot manipulate status or quotation | Forged HTTP requests with a real student login refused (browser test, 18 forgery checks; RLS suite). **Today's live schema allows it** — the test stores a forged `accepted` request with quotation 1 before the deploy. |
| Thesis Production admin-only | Student cannot start a project, read drafts or call production functions (RLS suite + browser forgery checks). |
| Legitimate app operations still work | Old live page (commit `4b577a3`) and the new page, in Chromium against real PostgREST + PostgreSQL, before and after the deploy: register, login, profile save, thesis request, admin quotation, demo quiz; new page also quotation acceptance and live quiz. |
| No avoidable downtime | Deploy the database first; the current live page keeps working with it (tested), then publish the new page. |
| Reversible | `99_rollback.sql` restores the recorded permissions, policies and triggers exactly (164 catalogue items compared) and refuses when it would lose data. |

What the tests do **not** cover: Supabase's real Auth server (simulated by a stub that issues real JWTs), the
Supabase Dashboard itself, email delivery, and the real Anthropic API (mocked). The live checks in
`docs/DEPLOY_BROWSER.md` step 6 cover those after deployment. The live schema was modelled from the description you
supplied; `deploy/01_preflight_check.sql` checks the parts that were assumed before anything is changed.

## 3. Test results (2026-12-13, `tests/run_all.sh`, branch `claude/final-audit-thesis-publication`)

| Suite | Result |
|---|---|
| RLS, all migrations, real PostgreSQL 16 | 233 passed, 0 failed |
| RLS, deploy file (preflight, snapshot, deploy, data check, rollback round trip, refusals, redeploy ×2, verify) | 233 passed, 0 failed |
| Upgrade 001–004 → deploy (005 + 006), rollbacks 97 then 98 | 25 passed, 0 failed |
| Upgrade 001–005 with data → deploy (006 only), rollback 97 | 19 passed, 0 failed |
| Real browser, before deploy (Chromium + PostgREST 12.2.3 + PostgreSQL) | 22 passed, 0 failed |
| Real browser, after deploy, incl. forged requests, the login gate, logos, intro, the admin review decisions, production workspace, Knowledge Base, Publication Studio (with the 006 rules), project rename, stale-approval detection, fail-closed live checks and messages | 148 passed, 0 failed |
| Brand asset files | 51 passed, 0 failed |
| Phase 2 UI incl. sign-in flows (jsdom, mock backend — UI behaviour only) | 356 passed, 0 failed |
| Sidebar draft (jsdom, mock) | 160 passed, 0 failed |
| Production core | 67 passed, 0 failed |
| Edge Function end to end in Deno (source / single-file build) | 23 / 23 passed, 0 failed |
| Migration 001 alone (evidence of the original flaws) | 42 passed, 44 failed — expected |

## 4. Your steps (all in a browser)

1. Backup + snapshot — `docs/DEPLOY_BROWSER.md` step 1.
2. Preflight (read-only) — step 2. Send me any STOP/WARN.
3. Apply `02_ocued_deploy.sql` — step 3 (**your approval**).
4. Verify — step 4.
5. Merge the pull request to `main` — step 5 (**your approval**).
6. Live checks — step 6.
7. Optional, paid: AI drafting — steps 7–10.

Only a downloadable full backup needs a terminal (`docs/DEPLOY_TERMUX.md`); a browser CSV export is the alternative.

## 5. GitHub access for Claude (to push without bundles)

Pushing works as of 2026-12-12 (the round-2 and round-3 commits were pushed directly). If access is ever lost
(HTTP 403), these are the settings that allow pushes to **this repository only**:

1. Connect GitHub to Claude: `https://claude.ai/connect-github` (or Claude → Settings → Connectors → GitHub).
2. Install the **Claude** GitHub App: `https://github.com/apps/claude/installations/select_target` → your account
   `pbpasha` → **Only select repositories** → `pbpasha/ocued-website` → Install.
3. Permissions the push needs: **Contents: Read and write** (push commits to a branch) and **Metadata: Read**
   (always included). **Pull requests: Read and write** only if you want Claude to open the pull request.
   Not needed: Workflows, Administration, Secrets. Claude works only on `feature/admin-command-centre` /
   `claude/*` branches and never pushes to `main`.

Without access, commits can still be delivered as a git bundle.

## 6. Where things are

| You want to… | Read |
|---|---|
| Deploy now | `docs/DEPLOY_BROWSER.md` |
| Run, rebuild, back up, recover, costs, maintenance | `docs/INDEPENDENT_SETUP.md` |
| Know what each migration does | `docs/MIGRATIONS.md` |
| Security findings and fixes | `docs/SECURITY.md` |
| AI drafting design, limits, cost | `docs/AI_ENGINE.md` |
| What the tests prove | `docs/TESTING.md` |
| Full history | `OcuEd_PROJECT_LOG.md` |

## 7. Open items

- **Homepage and login gate (2026-12-13 pull request):** before publishing, check the Supabase Auth settings in
  `docs/AUTHENTICATION.md` (Site URL, Redirect URLs, Confirm email, SMTP), then do its 7-step live check.

- Deployment steps above (yours).
- After deployment: decide the Supabase plan (Free has no backups and may pause; see `docs/INDEPENDENT_SETUP.md` §8–9).
- Optional: enable the GitHub Actions test workflow (`docs/ci/tests.yml`; not yet run on GitHub).
- Optional: AI drafting (paid; needs your approval and a spend limit).
- File uploads for synopses are not built (the form says so).
