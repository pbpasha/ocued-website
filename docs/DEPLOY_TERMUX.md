# OcuEd — tasks that need a terminal (Termux on Android, or any computer)

The deployment itself is done in the browser: **`docs/DEPLOY_BROWSER.md`**. A terminal is needed only for:

| Task | Why the browser is not enough |
|---|---|
| Full downloadable backup (structure + data) | The Dashboard cannot download a logical backup; Supabase's docs advise Free-plan projects to export regularly with `supabase db dump` or `pg_dump`. Paid plans also keep daily backups inside Supabase, but a copy you hold yourself still needs these tools. |
| Restoring from that backup | `psql` reads the file back. Do this only with help: it overwrites the schema. |
| Running the automated test suites | They start a local PostgreSQL server, Node, Deno and Chromium. Use a computer, or the optional GitHub Actions workflow (browser only) in `docs/INDEPENDENT_SETUP.md`. Termux is not a good fit. |

Everything else — preflight, deploy, verify, snapshot, rollback, Edge Function, secrets, publishing — has a
browser route.

---

## Full backup with Termux

1. Install the tools once:
   ```
   pkg install postgresql
   ```
2. Supabase Dashboard → your project → **Connect** → **Session pooler** → copy the URI. Save it in Termux
   **without the password** (delete `:[YOUR-PASSWORD]`):
   ```
   export DB='postgresql://postgres.lnmkirecnigsybzbcqeg@aws-0-XX.pooler.supabase.com:5432/postgres'
   ```
   `psql`/`pg_dump` ask for the database password. Never put it in a file or in Git.
3. Back up:
   ```
   pg_dump "$DB" --schema=public --no-owner -f ~/ocued_backup_$(date +%Y%m%d).sql
   ```
   If `pg_dump` says it is older than the server, run `pkg upgrade` and retry.
   The file contains students' personal data: keep it private, never commit or share it.

The same `$DB` lets you run the deploy files with `psql "$DB" -v ON_ERROR_STOP=1 -f deploy/02_ocued_deploy.sql`
instead of the SQL Editor; the files and their results are identical either way.
