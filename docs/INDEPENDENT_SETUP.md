# OcuEd — independent setup, operation and recovery

This document lets anyone run, rebuild and maintain OcuEd without the original developer.
Deployment of the current changes to the live project is in `docs/DEPLOY_BROWSER.md`; this file covers
everything around it. All steps work from a browser unless marked **(terminal)**.

## 1. What OcuEd is made of

| Part | Where it lives | Notes |
|---|---|---|
| Website | `index.html` (one file) in GitHub `pbpasha/ocued-website` | Served as a static page (for example GitHub Pages from `main`). |
| Database, logins, API | Supabase project `lnmkirecnigsybzbcqeg` | PostgreSQL with row-level security; Supabase Auth for logins. |
| AI drafting (optional) | Supabase Edge Function `thesis-ai-draft` + Anthropic API | Admin-only. Off until the function and its secrets exist. |
| Database changes | `supabase/migrations/001…004` → combined into `deploy/02_ocued_deploy.sql` | Versioned; never edit a migration after it is applied: add `005_…`. |
| Tests | `tests/` | Real PostgreSQL, real PostgREST, Chromium, Deno. `tests/run_all.sh`. |

Design and security background: `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/MIGRATIONS.md`,
`docs/AI_ENGINE.md`, `docs/TESTING.md`.

## 2. Accounts you need

| Account | Needed for | Cost |
|---|---|---|
| GitHub | the code, publishing the site | free |
| Supabase | database and logins | Free plan available; paid plans add daily backups (see §8) |
| Anthropic Console | AI drafting only | pay per use, with a spend limit you set |

Keep at least two people with Owner access to the GitHub repository and the Supabase organisation, so the
project survives one lost account. Use two-factor authentication on all three.

## 3. Secrets: where they are and where they must never be

| Value | Secret? | Where it is kept |
|---|---|---|
| Supabase project URL, publishable (anon) key | no — public by design | in `index.html` |
| Supabase database password | **yes** | Supabase only; typed when a terminal tool asks. Reset: Dashboard → Database settings. |
| Supabase service-role / secret keys | **yes** | Not used by OcuEd at all. Never put them in the page, Git or the Edge Function secrets. |
| `ANTHROPIC_API_KEY` | **yes** | Supabase → Edge Functions → Secrets only. |
| Student data, backups, CSV exports | **yes (personal data)** | Private storage only. Never in Git, chat or email. |

If a secret leaks: revoke it at its source first (Anthropic Console → API keys; Supabase → database password
reset), then set the new value.

## 4. Set up a complete copy from scratch (staging project or rebuild)

A **staging copy** (a second free Supabase project) is the safest place to rehearse a deployment.

1. Supabase → **New project** (any name, e.g. `ocued-staging`; choose a strong database password and save it in a
   password manager).
2. SQL Editor → run `deploy/fresh_project/00_base_schema.sql` (creates the tables, functions, trigger and policies
   the live project has). It refuses to run on a project that already has them.
3. Run `deploy/00_backup_snapshot.sql`, `01_preflight_check.sql`, `02_ocued_deploy.sql`, `03_verify_deploy.sql`
   exactly as in `docs/DEPLOY_BROWSER.md` steps 1–4. (Preflight shows STOP for "at least one administrator"
   until step 5 below; that is expected on a new project.)
4. Authentication → **URL Configuration**: set **Site URL** to the address where the page will be served.
   Authentication → **Providers → Email**: decide whether new accounts must confirm their email.
5. Make yourself admin: register on the site (or Authentication → Users → **Add user**), then in the SQL Editor:
   ```sql
   insert into public.admin_users(user_id) select id from auth.users where email = 'YOUR-EMAIL';
   ```
6. Point a copy of the page at the new project: in `index.html` change `SUPABASE_URL`,
   `SUPABASE_PUBLISHABLE_KEY` (Dashboard → **Connect** / API keys → publishable key) and the two Supabase addresses
   in the `Content-Security-Policy` line near the top. For staging, publish that copy somewhere separate
   (never on `main`).
7. Optional AI drafting: `docs/DEPLOY_BROWSER.md` steps 7–10 in the new project.

## 5. Publishing the website

GitHub → repository → **Settings → Pages**: source **Deploy from a branch**, branch `main`, folder `/ (root)`.
Changes reach `main` only through a reviewed pull request from a feature branch. GitHub Pages is free for public
repositories; for a private repository it needs a paid GitHub plan.

## 6. Testing

- **On a computer (terminal):** `tests/run_all.sh` runs every suite (see `docs/TESTING.md` for what each proves).
  Needs PostgreSQL 14+ server binaries, Node 22, `cd tests/admin-sidebar && npm ci`; optional Deno 2
  (`DENO=…`) and Playwright with Chromium (browser test; downloads PostgREST once, checksum-pinned).
- **Browser only:** enable the optional GitHub Actions workflow `docs/ci/tests.yml` (instructions at its top),
  then GitHub → **Actions → OcuEd tests → Run workflow**. It needs no secrets and never touches Supabase.
  It has not been run on GitHub yet: read the first run's log.
- **After any deployment:** the manual checks in `docs/DEPLOY_BROWSER.md` step 6.

The automated tests simulate Supabase Auth only; database rules, PostgREST and the browser are real. They do not
replace step 6 on the live site.

## 7. Day-to-day administration

| Task | How |
|---|---|
| Add an administrator | SQL Editor: `insert into public.admin_users(user_id) select id from auth.users where email = '…';` |
| Remove an administrator | `delete from public.admin_users where user_id = (select id from auth.users where email = '…');` |
| See who is admin | `select u.email from public.admin_users a join auth.users u on u.id = a.user_id;` |
| Remove a test account | Authentication → Users → the user → Delete. If Supabase refuses, the account still has thesis requests; delete those first (a request with payments cannot be deleted, by design) or keep the account. |
| AI usage and spend | Anthropic Console → Usage; Supabase → Edge Functions → `thesis-ai-draft` → Logs |
| Audit trail | SQL Editor: `select * from public.ocued_audit_log order by created_at desc limit 50;` |

## 8. Backups and recovery

**What exists automatically**
- Free plan: no downloadable or dashboard backups. Supabase's documentation advises Free projects to export
  regularly with `supabase db dump` or `pg_dump`. Free projects can be **paused** after inactivity; a paused project
  can be restored from the Dashboard (within 1 year) and is not billed.
- Pro: daily backups kept 7 days (Team 14, Enterprise 30), restorable from Dashboard → Database → Backups.
  Point-in-time recovery is a paid add-on. Paid projects are not paused.

**What you should do**
| When | What |
|---|---|
| Before every database change | `deploy/00_backup_snapshot.sql` (in-database snapshot) **and** a copy outside Supabase |
| Weekly (Free plan) / monthly (Pro) | Copy outside Supabase: **(terminal)** `pg_dump` as in `docs/DEPLOY_TERMUX.md`, or browser CSV export of `profiles`, `thesis_requests`, `admin_users`, `payments` (Table Editor → Export) |
| Always | Store copies privately; delete old ones you no longer need (personal data) |

**Recovery**
| Situation | What to do |
|---|---|
| The OcuEd deploy misbehaves, nothing new used yet | `deploy/99_rollback.sql` (needs the step-0 snapshot; refuses if new tables hold data). Revert the website merge on GitHub. |
| One row was changed or deleted by mistake | Copy it back from `ocued_backup.*` (snapshot) or the CSV/dump; ask for help with the SQL. |
| Whole project broken or deleted | Pro: restore a daily backup in the Dashboard. Otherwise: new project, then **(terminal)** `psql "$DB" -f backup.sql`; or `deploy/fresh_project/00_base_schema.sql` + deploy files + re-import CSVs. Then update `index.html` (§4 step 6). |
| Website broken after a merge | GitHub → the merged pull request → **Revert**, merge the revert. |
| Leaked key | §3. |

## 9. Costs (check current prices on each provider's pricing page)

| Item | Cost | Notes |
|---|---|---|
| GitHub repository + Pages (public repo) | free | private repo + Pages needs a paid GitHub plan |
| GitHub Actions tests (optional) | free for public repos; private repos use included minutes | a run takes minutes |
| Supabase Free plan | US$0 | 2 free projects per account; may pause when inactive; no backups |
| Supabase paid plan (Pro or above) | monthly fee — see supabase.com/pricing | daily backups, no pausing; Edge Function invocations include a quota, overage billed per million |
| Anthropic API (AI drafting) | per use: model `claude-opus-5-5`, US$4 per million input tokens, US$20 per million output tokens | typically US$0.10–0.50 per draft, at most ≈ US$1.50 (64,000-token output cap); set a spend limit |

No paid service is switched on by this project: Supabase stays on whatever plan you choose, and AI drafting costs
nothing until an admin clicks **Generate AI draft**.

## 10. Maintenance

- **Database changes:** new file `supabase/migrations/2027MMDD_005_….sql` in one transaction, idempotent, with tests
  in `tests/rls/`; rebuild `deploy/02_ocued_deploy.sql` with `deploy/build_deploy.sh`; never edit 001–004.
- **Supabase library upgrade:** change the version and the `integrity="sha384-…"` value in `index.html` together.
  Compute the hash from the official file (browser: an SRI hash generator such as srihash.org; terminal:
  `curl -s URL | openssl dgst -sha384 -binary | openssl base64 -A`). A wrong hash makes the page refuse the library.
- **Edge Function changes:** edit `supabase/functions/…`, run `deploy/build_edge_function.sh` (terminal) to rebuild the
  single file, run the tests, then paste the new single file in the Dashboard editor (it keeps no history: Git does).
- **AI model:** set in `supabase/functions/_shared/providers/anthropic.ts`; review `docs/AI_ENGINE.md` before changing.
  Every AI draft stays unapproved until an admin reviews it; references must be verified by a person.
- **Every few months:** check the admin list, Anthropic spend limit and key, backups, and that the Free project is
  not paused; read Supabase's changelog for breaking changes to Auth or Edge Functions.
