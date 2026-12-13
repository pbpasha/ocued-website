# OcuEd — Deployment checklist, environment, limitations and roadmap

## Environment variables and configuration

| Where | Name | Value |
|---|---|---|
| `index.html` | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Already in the page. The publishable (anon) key is public by design; security comes from RLS. |
| `index.html` CSP | `connect-src` | Must list the project's `https://<ref>.supabase.co` and `wss://<ref>.supabase.co`. Update it if the project changes. |
| Edge Function secrets | `ANTHROPIC_API_KEY`, `OCUED_ALLOWED_ORIGINS`, optional `OCUED_AI_PROVIDER`, `OCUED_AI_MODEL`, `OCUED_AI_EFFORT`, `OCUED_AI_TIMEOUT_MS`, `OCUED_SUPABASE_PUBLISHABLE_KEY` | See `docs/AI_ENGINE.md`. Set in the dashboard (Edge Functions → Secrets) or with `supabase secrets set NAME=value`. |

No secret is stored in the repository. Never put the service-role key in `index.html` or in a function that
browsers call.

## Checklist

**Step-by-step, browser only: `docs/DEPLOY_BROWSER.md`** (terminal-only tasks: `docs/DEPLOY_TERMUX.md`). Summary:

1. [ ] Back up: Dashboard backups (paid plans) and/or a CSV export or `pg_dump`; run `deploy/00_backup_snapshot.sql`.
2. [ ] Run `deploy/01_preflight_check.sql`: no STOP.
3. [ ] Apply `deploy/02_ocued_deploy.sql` (001–004, one transaction). Optional: on a staging project first
       (`deploy/fresh_project/00_base_schema.sql`).
4. [ ] Run `deploy/03_verify_deploy.sql`: all 23 PASS.
5. [ ] Optional: check the supabase-js SRI hash on jsDelivr's package page.
6. [ ] Publish the new `index.html` (merge to `main`). No hurry: the current live page keeps working after step 3
       (tested in a real browser).
7. [ ] **Optional, paid — needs approval:** create an Anthropic API key with a monthly spend limit, paste
       `deploy/edge-function/thesis-ai-draft/index.ts` into the dashboard editor (or `supabase functions deploy
       thesis-ai-draft`), and add `ANTHROPIC_API_KEY` and `OCUED_ALLOWED_ORIGINS` as Edge Function secrets.
       Keep Verify JWT on.
8. [ ] Smoke test as admin: start a production project on a test request, generate one AI draft, confirm it is
       saved as an unapproved version with checks, request changes, add a manual version, approve.
9. [ ] Smoke test as a student: quiz works and shows no answer before answering; accept a test quotation; the
       Thesis Production page is not reachable.
10. [ ] Remove test data.

## Known limitations

- The bodies of `is_ocued_admin()`, `handle_new_user()` and `rls_auto_enable()` were not supplied; the preflight checks what the migrations rely on.
- The AI adapter has not made a live call; drafts longer than `OCUED_AI_TIMEOUT_MS` (default 140 s, capped at 145 s because of Supabase's 150 s request idle limit) are stopped.
- Only one AI provider (Claude) is implemented.
- Approved production work is not shared with students automatically (by design; there is no "deliver" step yet).
- No file uploads (student data files, analysis output) — admins paste the material into the stage brief.
- No automated reference lookup (PubMed/Crossref); verification is manual.
- Manual versions do not get DOI/PMID checks.
- Inline script requires CSP `'unsafe-inline'`; moving the script to a file would allow a stricter CSP.
- No email notifications.

## Roadmap (suggested order)

1. Apply 002/003 after live inspection; deploy.
2. Delivery step: share an approved stage with the student as a progress update, with an audit entry.
3. File attachments in Supabase Storage (private bucket, admin-only RLS) for data and analysis output.
4. Reference lookup via PubMed E-utilities / Crossref to pre-fill and help verify citations.
5. DOI/PMID checks for manual versions (database function or shared module).
6. Background generation (queue) for long drafts.
7. Shared ophthalmology knowledge base; Publication Studio.
8. Move the inline script to a file and tighten CSP.
