# OcuEd — Deployment from a browser, one step at a time

Everything here is done in a web browser (it works on an Android phone): the **Supabase Dashboard**
and **GitHub**. You do not need Termux. The only task that needs a terminal is a downloadable
full backup on the Free plan (step 1, option C); everything else has a browser route.

Your Supabase project: `lnmkirecnigsybzbcqeg`. Branch with the work: `feature/admin-command-centre`.

**Order and downtime.** The database goes first, then the website. Both orders were tested in a real
browser against a real database (`tests/browser/run_browser_tests.sh`): the **current live page keeps
working after the database change** (register, login, profile, thesis request, admin quotation, demo quiz),
and the new page works before and after it. So there is no planned downtime and no rush between steps.

| Step | Where | Changes anything? |
|---|---|---|
| 1 Backup | Supabase Dashboard | no (option B creates a private snapshot schema) |
| 2 Preflight check | SQL Editor | no (read-only) |
| 3 Apply database changes | SQL Editor | **yes** — needs your approval |
| 4 Verify | SQL Editor | no (read-only) |
| 5 Publish the website | GitHub | **yes** — needs your approval |
| 6 Test the live site | your browser | test data only |
| 7–9 AI drafting (optional, paid) | Anthropic Console, Supabase Dashboard | **yes**, paid service |

---

## How to copy a file from GitHub into the SQL Editor (used in steps 1–4)

1. Open `https://github.com/pbpasha/ocued-website/tree/feature/admin-command-centre/deploy` and tap the file.
2. Either tap the **Copy raw file** button (two-squares icon above the code; on a phone switch the browser to
   *Desktop site* if you do not see it), or tap **Raw**, then long-press → **Select all** → **Copy**.
3. Supabase Dashboard → your project → **SQL Editor** → **New query** (the **+** button) → paste → **Run**.

Run each file **whole**, never a part of it. The SQL Editor shows the result of the last statement only;
each file below is written so that this last result is the one you need to read.

## Step 1 — Backup (do at least A or B; C if you can)

**A. Supabase's own backups (paid plans).** Dashboard → **Database** → **Backups**. On Pro and above you
see daily backups (Pro keeps 7 days, Team 14, Enterprise 30). Note the date of the latest one. On the Free plan
there are no dashboard backups; use B (and C if possible).

**B. In-database snapshot (all plans, browser only).** Run `deploy/00_backup_snapshot.sql` in the SQL Editor.
It copies `profiles`, `thesis_requests` and `admin_users`, plus their permissions, policies and triggers, into a
private schema `ocued_backup` that the website cannot reach. It changes nothing in the existing tables. The result
is one line: `SNAPSHOT TAKEN` with the row counts — check they look right.
The emergency rollback (`deploy/99_rollback.sql`, see the end of this guide) needs this snapshot.

**C. A copy outside Supabase.** Either
- browser: **Table Editor** → open `profiles` → the table's menu → **Export → Export as CSV**, and the same for
  `thesis_requests` and `admin_users`. Keep the files private: they contain students' personal data.
  (Menu names can differ slightly; this exports rows only, not the database structure.) Alternative: in the
  SQL Editor run `select * from public.profiles;` and use the results panel's export/download as CSV.
- or terminal (the one task that needs Termux or a computer): see `docs/DEPLOY_TERMUX.md`, "Full backup".

## Step 2 — Preflight check (read-only)

Run `deploy/01_preflight_check.sql`. You get a table of checks, each **PASS**, **INFO**, **WARN** or **STOP**.

- **STOP** anywhere: do not continue. Send me the whole table (it contains no personal data).
- **WARN**: send it to me before continuing. One WARN is expected if old requests have a status the new
  admin page does not list (it only means the admin must pick a new status the next time that request is edited).
- The `rows` line tells you how many profiles and requests exist now; it should match step 1.

## Step 3 — Apply the database changes  ⚠ needs your approval

Run `deploy/02_ocued_deploy.sql` (about 1,200 lines; copy all of it).

- The Dashboard may say the query contains **destructive operations** and ask you to confirm. That is expected:
  the file contains `drop policy if exists` / `drop function if exists` lines that only replace OcuEd's own
  objects. It deletes no rows and drops no existing table. Confirm to run.
- It runs as **one transaction**: if any part fails, nothing is changed. A success message (or "No rows returned")
  means it worked. If you see an error, nothing was applied: send me the error text.
- It is safe to run twice (tested).

## Step 4 — Verify (read-only)

Run `deploy/03_verify_deploy.sql`. All **20** lines must say **PASS**. If any says FAIL, send me the table.

## Step 5 — Publish the new website  ⚠ needs your approval

1. Library fingerprint (optional, 1 minute). The page loads the Supabase library only if its fingerprint matches
   `sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV`. The tests confirmed this against the
   official npm package 2.120.0, which jsDelivr mirrors. To double-check in the browser: open
   `https://www.jsdelivr.com/package/npm/@supabase/supabase-js?version=2.120.0`, go to the files list →
   `dist/umd/supabase.js`, and use its **Copy SRI** option (if offered); it must equal the value above.
   If the published page ever shows "Service unavailable", revert the merge (see the end of this guide) and tell me.
2. On GitHub: **Pull requests** → **New pull request** → base `main`, compare `feature/admin-command-centre`
   → **Create pull request** → read the summary → **Merge pull request**. (Or ask me to prepare the pull request text.)
3. If the site is served by GitHub Pages from `main`, it updates within a few minutes
   (**Settings → Pages** shows the address and the last deployment).

## Step 6 — Test the live site

Use a **test student account**, not a real student:
1. Register, then Profile: change the phone number and save. The email stays your login email.
2. Submit a thesis request: it appears in **Thesis Update** as *Submitted*.
3. Daily Quiz: answers and explanations appear only after you answer.
4. Type `#admin-production` at the end of the address: a student is sent back to Home.

As the **admin**:
1. Command Centre: set the test request to *Quoted* with a price.
2. As the student: accept the quotation (the dialog shows the price).
3. Payments: add a test payment, then **Void…** it with a reason.
4. Thesis Production: start a project for the accepted request, save a manual version of stage 1 containing
   `[citation needed]`, and check that approval is refused until the placeholder is removed.

Delete the test account afterwards in **Authentication → Users** if you like.

---

## Optional: AI drafting (paid service)

### Step 7 — Anthropic API key with a spending limit  ⚠ paid, needs your approval

1. Sign in at `console.anthropic.com` (add billing if asked).
2. **Settings → Limits**: set a monthly spend limit (for example US$10).
3. **API keys → Create key**. Copy it once; paste it only in step 9.

Cost: typically US$0.10–0.50 per draft, at most about US$1.50 (64,000-token output cap). Nothing is spent until
an admin clicks **Generate AI draft** and confirms.

### Step 8 — Create the Edge Function (dashboard editor)

1. On GitHub open `deploy/edge-function/thesis-ai-draft/index.ts` and copy the raw file (as above).
2. Supabase Dashboard → **Edge Functions** → **Deploy a new function** → **Via Editor**.
3. Name it exactly `thesis-ai-draft`, replace the example code with what you copied, **Deploy function**.
4. Leave **Verify JWT** switched **on** (Supabase's default). It accepts both the old and the new signing keys.

### Step 9 — Function secrets

Dashboard → **Edge Functions** → **Secrets** (`/dashboard/project/_/functions/secrets`). Add:

| Name | Value |
|---|---|
| `ANTHROPIC_API_KEY` | the key from step 7 |
| `OCUED_ALLOWED_ORIGINS` | your site's address as shown in the address bar, no trailing slash, e.g. `https://pbpasha.github.io` |

Optional: `OCUED_AI_EFFORT` = `low`, `medium` (default) or `high`. Do not set a timeout above the default:
Supabase ends any request that sends nothing for 150 seconds, on every plan, so the function stops at 145 s.
Never add the service-role key: the function does not use it.

### Step 10 — Test one AI draft

Admin → Thesis Production → project → a stage → short brief → **Generate AI draft**. It is saved as an
unapproved *AI-assisted* version with its checks. Messages you may see:
- *not deployed yet*: the function name must be exactly `thesis-ai-draft`.
- *Supabase rejected your login*: log out, log in again, retry. Keep Verify JWT on.
- *API key not configured / rejected*: check step 9.
- *took too long*: shorten the brief or set `OCUED_AI_EFFORT=low`.

---

## Emergency rollback (only if the deploy must be undone)

Do not use this for small problems: send me the error first. `deploy/99_rollback.sql` undoes step 3 and puts
back the permissions, policies and triggers recorded in step 1 B. It keeps every existing profile and request.
It refuses to run (and changes nothing) unless you change `NO` to `YES` on its confirmation line, unless the step 1 B
snapshot exists, and when any new OcuEd table already holds data (export that first). Tested: after rollback the
database structure, permissions and data are identical to before the deploy (164 items compared).

If the website was already published (step 5), revert the merge on GitHub (the pull request page has a
**Revert** button), because the new page's extra features need the database changes. The core student
functions work on either database.
