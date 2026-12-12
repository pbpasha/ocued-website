# OcuEd — Deployment from Android (Termux), one step at a time

Do the steps in order. Each step says what it changes. **Steps 1–4 change nothing.**
Step 5 changes the database, and step 7 changes the website: do them close together (see the warning in step 5).
Steps 9–12 (AI drafting) are optional and use a **paid** service.

Your Supabase project: `lnmkirecnigsybzbcqeg`.

---

## Step 1 — Install the tools (once)

```
pkg install git postgresql openssl-tool
```

This gives you `psql` (to run SQL files) and `pg_dump` (for backups). It changes nothing in Supabase.

## Step 2 — Get the latest branch

```
cd ~/OcuEd
git fetch origin
git checkout feature/admin-command-centre
git pull --ff-only
```

(Use your own folder name if it is not `~/OcuEd`.) Check that you have the deploy files:

```
ls deploy
```

You should see `01_preflight_check.sql`, `02_ocued_deploy.sql`, `03_verify_deploy.sql` and the `edge-function` folder.

## Step 3 — Save the database address (no password)

1. Open the Supabase dashboard → your project → **Connect** (top of the page).
2. Choose **Session pooler** and copy the URI. It looks like
   `postgresql://postgres.lnmkirecnigsybzbcqeg:[YOUR-PASSWORD]@aws-0-XX.pooler.supabase.com:5432/postgres`
3. In Termux, save it **without the password part** (delete `:[YOUR-PASSWORD]`):

```
export DB='postgresql://postgres.lnmkirecnigsybzbcqeg@aws-0-XX.pooler.supabase.com:5432/postgres'
```

`psql` will ask for the database password each time. Never put the password in a file or in Git.
If you open a new Termux session later, run the `export DB=...` line again.

## Step 4 — Back up, then run the preflight check (both read-only)

```
pg_dump "$DB" --schema=public --no-owner -f ~/ocued_backup_before_deploy.sql
psql "$DB" -f deploy/01_preflight_check.sql
```

- The backup contains students' personal data: keep it on your phone only. Never commit it or share it.
  If `pg_dump` says its version is too old for the server, update Termux packages (`pkg upgrade`) and retry.
- The preflight prints one line per check: **PASS**, **INFO**, **WARN** or **STOP**.
  **If any line says STOP, do not continue** — send me the whole output (it contains no personal data).
  If a line says WARN, send it to me before continuing.

## Step 5 — Apply the database changes  ⚠ needs your approval

This applies migrations 001, 002, 003 and 004 in **one transaction**: if anything fails, nothing is changed.

```
psql "$DB" -v ON_ERROR_STOP=1 -f deploy/02_ocued_deploy.sql
```

The last line should be `COMMIT`. If you see `ERROR`, nothing was applied: send me the error.

⚠ **After this step the old website can no longer show the quiz or accept quotations** (they now go through
secure database functions). Do step 7 straight after this step.

## Step 6 — Verify (read-only)

```
psql "$DB" -f deploy/03_verify_deploy.sql
```

Every line should say **PASS**. If any line says FAIL, send me the output.

## Step 7 — Check the Supabase library, then publish the new website  ⚠ needs your approval

First confirm the security hash in `index.html` matches the real file on the CDN:

```
curl -s https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js | openssl dgst -sha384 -binary | openssl base64 -A; echo
```

The output must be exactly:

```
52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV
```

If it is different, **stop** and tell me (the page would refuse to load the library).

Then publish `index.html` the way you normally publish the site. If the site is served by GitHub Pages from `main`,
that means merging `feature/admin-command-centre` into `main` (open a pull request on GitHub and merge it).
Tell me if you want me to prepare the pull request.

## Step 8 — Test the live site

As a **student** (a test account):
1. Daily Quiz: the answer and explanation appear only after you answer.
2. Submit a thesis request: it appears in Thesis Update as *Submitted*.
3. Profile: change your phone number and save. The email stays your login email.
4. Open `…/#admin-production` in the address bar: you are sent back to Home.

As an **admin**:
1. Command Centre: set the test request to *Quoted* with a price.
2. As the student again: accept the quotation (the dialog shows the price).
3. Payments: add a test payment, then **Void…** it with a reason.
4. Thesis Production: start a project for the accepted request, write a manual version of stage 1 with
   `[citation needed]` in it, and check that approval is refused until the placeholder is gone.

Afterwards, delete the test request and account from the Supabase dashboard if you like (test data only).

---

## Optional: AI drafting (paid)

### Step 9 — Create an Anthropic API key with a spending limit  ⚠ paid service, needs your approval

1. Sign in at console.anthropic.com (create an organisation and add billing if needed).
2. **Settings → Limits**: set a monthly spend limit you are comfortable with (for example US$10).
3. **API keys → Create key**. Copy it once; do not paste it anywhere except step 11.

Cost estimate: roughly US$0.10–0.50 per draft (see `docs/AI_ENGINE.md`). Nothing is spent until an admin
clicks **Generate AI draft** and confirms.

### Step 10 — Create the Edge Function (dashboard, no CLI needed)

1. Copy the single-file function to the clipboard. Either:
   - in Termux (needs the Termux:API app and `pkg install termux-api`):
     `termux-clipboard-set < deploy/edge-function/thesis-ai-draft/index.ts`
   - or open the file on GitHub in your browser (branch `feature/admin-command-centre`,
     `deploy/edge-function/thesis-ai-draft/index.ts`), tap **Raw**, select all and copy.
2. Supabase dashboard → **Edge Functions** → **Deploy a new function** → **Via editor**.
3. Name it exactly `thesis-ai-draft`, replace the example code with what you copied, and deploy.
4. Leave **Verify JWT** switched on.

(The dashboard's menu names can differ slightly from these.)

### Step 11 — Add the function secrets

Supabase dashboard → **Edge Functions** → **Secrets**. Add:

| Name | Value |
|---|---|
| `ANTHROPIC_API_KEY` | the key from step 9 |
| `OCUED_ALLOWED_ORIGINS` | your site's address, exactly as in the browser bar without a trailing slash, e.g. `https://pbpasha.github.io` |

Optional: `OCUED_AI_EFFORT` (`low`, `medium` default, `high`) and `OCUED_AI_TIMEOUT_MS`
(default `140000`; on a paid Supabase plan you can use `380000` for longer drafts).

Do **not** add or copy the service-role key anywhere: the function does not need it.

### Step 12 — Test one AI draft

As an admin: Thesis Production → open the project → a stage → write a short brief → **Generate AI draft**.
It should be saved as an unapproved *AI-assisted* version with checks listed.

If the page says:
- *not deployed yet* → check the function name is exactly `thesis-ai-draft`.
- *Supabase rejected your login … Verify JWT* → log out and in. If it continues, turn **Verify JWT off** for this
  function only. That is safe: the function checks the caller's login and admin rights itself.
- *ANTHROPIC_API_KEY is not configured* or *rejected the configured API key* → check step 11.
- *took too long* → shorten the brief, or set `OCUED_AI_EFFORT=low`.

---

## Alternative to psql: the Supabase SQL Editor

You can instead open each file from `deploy/` on GitHub (Raw), copy all of it, paste into
**SQL Editor → New query** and press **Run**, in the same order: 01 (check), 02 (apply), 03 (verify).

## If something goes wrong after step 5

- Nothing is lost from existing tables: the deploy changes no existing rows.
- Do not run SQL found elsewhere to "undo" it. Send me the error or the verify output first.
- A full return to the previous state means restoring `~/ocued_backup_before_deploy.sql`; do that only with
  help, because it overwrites the schema.
