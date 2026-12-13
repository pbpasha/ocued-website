# OcuEd — Database deployment from a browser (migration 005 and everything before it)

Everything here is done in a web browser (it works on an Android phone): the **Supabase Dashboard** and
**GitHub**. No Termux, no terminal, no command line. Supabase project: `lnmkirecnigsybzbcqeg`.
What migration 005 adds, object by object, and how it was tested: `docs/MIGRATION_005.md`.

## Where things stand

- **The website is already live.** `main` deploys automatically to the Cloudflare Worker `ocued-site`.
  It works on the database as it is today: tested in a real browser against the database before the change
  (sign-up, login, profile, thesis request, quotation, demo quiz). The Knowledge Base and Publication Studio
  pages show "needs migration 005" and cannot save until the database step below is done.
- **Only the database step remains.** You run **one** file that changes anything:
  `deploy/02_ocued_deploy.sql`. It contains migrations 001–005 in a single transaction, and is safe to run
  whatever the database already has:
  - **If 001–004 are already applied**, it leaves them and their data exactly as they are and adds 005.
  - **If they are not**, it adds all five.

  Step 2 tells you which case you are in.
  - Tested on a disposable database for both cases.
  - Nothing has been run on your Supabase project by me.

| Step | File (in `deploy/` on `main`) | Changes anything? |
|---|---|---|
| 1 Backup | Dashboard backups, and `00_backup_snapshot.sql` | the snapshot adds a private `ocued_backup` schema only |
| 2 Preflight | `01_preflight_check.sql` | no, read-only |
| 3 Deploy | `02_ocued_deploy.sql` | **yes**: needs your approval |
| 4 Verify | `03_verify_deploy.sql` | no, read-only |
| 5 Check the site | your browser | test entries only |

## How to copy a file from GitHub into the SQL Editor

1. Open `https://github.com/pbpasha/ocued-website/tree/main/deploy` and tap the file.
2. Tap the **Copy raw file** button (two-squares icon above the code; on a phone, switch the browser to
   *Desktop site* if you do not see it). Or tap **Raw**, then long-press → **Select all** → **Copy**.
3. Supabase Dashboard → **SQL Editor** → **New query** (the **+** button) → paste → **Run**.

Run each file **whole**. The editor shows the result of the last statement only; each file is written so that
this is the result you need. To check that a paste is complete, look at its first and last lines:

| File | Lines | First line starts | Last line |
|---|---|---|---|
| `00_backup_snapshot.sql` | 130 | `-- OcuEd deployment step 0: IN-DATABASE SNAPSHOT` | `select 'SNAPSHOT TAKEN' …` |
| `01_preflight_check.sql` | 100 | `-- OcuEd deployment step 1: PREFLIGHT CHECK` | `select status, check_name, …` |
| `02_ocued_deploy.sql` | 1,529 (81 KB) | `-- OcuEd deployment step 2: APPLY MIGRATIONS 001-005` | `commit;` |
| `03_verify_deploy.sql` | 71 | `-- OcuEd deployment step 3: VERIFY` | `select case when ok then 'PASS' …` |

## Step 1 — Backup

- **A. Supabase backups (paid plans).** Dashboard → **Database** → **Backups**: note the date of the latest
  daily backup. The Free plan has none; use C.
- **B. In-database snapshot.** Run `00_backup_snapshot.sql`. Expected result: `SNAPSHOT TAKEN` with the row counts.
  If it instead says **"OcuEd is already deployed"** or **"ocued_backup already exists"**, that is fine: nothing
  was changed (001–004 are already there, or a snapshot was taken earlier). Continue.
- **C. Optional copy outside Supabase.** **Table Editor** → `profiles` → menu → **Export → Export as CSV**; same
  for `thesis_requests`. Keep these files private: they contain students' personal data.

## Step 2 — Preflight (read-only)

Run `01_preflight_check.sql`. Each row says **PASS**, **INFO**, **WARN** or **STOP**.
- Any **STOP**: do not continue; send me the table (it contains no personal data).
- **WARN**: send it to me first. A WARN on "existing request statuses" only means an old request has a status
  the admin page does not list.
- Read the row **"what the deploy step will do"**:
  - *adds migration 005 only …*: 001–004 are already applied.
  - *first OcuEd install: adds migrations 001-005 together*: none of them are applied yet.
  - *001-005 already applied*: there is nothing to do; skip to step 4.

## Step 3 — Deploy  ⚠ needs your approval

Run `02_ocued_deploy.sql` (copy all 1,529 lines; the last line must be `commit;`).
- The Dashboard will warn that the query contains **destructive operations**. That is expected: the file
  contains `drop policy if exists` / `drop function if exists` / `drop trigger if exists` lines that replace
  OcuEd's own objects. It deletes no row and drops no existing table. Confirm to run.
- It is **one transaction**: either everything is applied, or nothing.
  - Success shows "Success. No rows returned".
  - An error means nothing was changed. Send me the error text.

## Step 4 — Verify (read-only)

Run `03_verify_deploy.sql`. All **23** rows must say **PASS** (rows 21–23 check migration 005: administrators
only, no deletes, verification and approval only through their functions). If any row says FAIL, send me the table.

## Step 5 — Check the live site

As the **admin**, on the live site:
1. **Thesis Production → Knowledge Base → Add entry**: save a test entry. It appears as *Unverified* in the
   **Verification queue**. Verify it with a method and a note; it now shows in **Search**.
2. **Thesis Production → Publication Studio**: the "needs migration 005" notice is gone. Choose a project.
   **Build from approved thesis content**, then **Save package**.

As a **test student** (not a real student):
1. Type `#admin-knowledge` at the end of the site address: the student is sent back to Home.
2. Do the same with `#admin-publication`.

Test entries cannot be deleted from the website, by design. Leave them, or tell me and I will give you a short
statement to remove them.

---

## Optional: AI drafting (paid service)

### Step 6 — Anthropic API key with a spending limit  ⚠ paid, needs your approval

1. Sign in at `console.anthropic.com` (add billing if asked).
2. **Settings → Limits**: set a monthly spend limit (for example US$10).
3. **API keys → Create key**. Copy it once; paste it only in step 8.

Cost: typically US$0.10–0.50 per draft, at most about US$1.50 (64,000-token output cap). Nothing is spent until
an admin clicks **Generate AI draft** and confirms.

### Step 7 — Create the Edge Function (dashboard editor)

1. On GitHub open `deploy/edge-function/thesis-ai-draft/index.ts` on `main` and copy the raw file (as in "How to copy").
2. Supabase Dashboard → **Edge Functions** → **Deploy a new function** → **Via Editor**.
3. Name it exactly `thesis-ai-draft`, replace the example code with what you copied, **Deploy function**.
4. Leave **Verify JWT** switched **on** (Supabase's default). It accepts both the old and the new signing keys.

### Step 8 — Function secrets

Dashboard → **Edge Functions** → **Secrets** (`/dashboard/project/_/functions/secrets`). Add:

| Name | Value |
|---|---|
| `ANTHROPIC_API_KEY` | the key from step 6 |
| `OCUED_ALLOWED_ORIGINS` | your site's address as shown in the address bar, no trailing slash, e.g. `https://ocued-site.eyeboizz.workers.dev` |

Optional: `OCUED_AI_EFFORT` = `low`, `medium` (default) or `high`. Do not set a timeout above the default:
Supabase ends any request that sends nothing for 150 seconds, on every plan, so the function stops at 145 s.
Never add the service-role key: the function does not use it.

### Step 9 — Test one AI draft

Admin → Thesis Production → project → a stage → short brief → **Generate AI draft**. It is saved as an
unapproved *AI-assisted* version with its checks. Messages you may see:
- *not deployed yet*: the function name must be exactly `thesis-ai-draft`.
- *Supabase rejected your login*: log out, log in again, retry. Keep Verify JWT on.
- *API key not configured / rejected*: check step 8.
- *took too long*: shorten the brief or set `OCUED_AI_EFFORT=low`.

---

## Rollback (only if something must be undone; send me the error first if you can)

**Remove migration 005 only:** `deploy/98_rollback_005.sql`.
- Paste it, change `NO` to `YES` on its confirmation line, then **Run**.
- It copies any Knowledge Base entries and publication packages into the private schema `ocued_backup`, then
  removes the two tables and their five functions.
- Everything else stays: profiles, requests, 001–004 and their data.
- The site keeps working; those two pages show "needs migration 005" again.
- It refuses, changing nothing, while the line still says `NO`, or when 005 is not applied.
- Result: `MIGRATION 005 REMOVED` and what was saved.

**Remove everything OcuEd added:** `deploy/99_rollback.sql`.
- Only after a *first install* (step 2 said "adds migrations 001-005 together"), and only while the new OcuEd
  tables are still empty. It refuses otherwise.
- It needs the step 1 B snapshot. It puts back the earlier permissions, policies and triggers exactly.

Both were tested on disposable databases: after rollback, the structure, permissions and every row are identical
to before the deploy (details in `docs/MIGRATION_005.md`, section 4).
