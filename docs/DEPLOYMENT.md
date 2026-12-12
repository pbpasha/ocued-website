# OcuEd — Deployment checklist, environment, limitations and roadmap

## Environment variables and configuration

| Where | Name | Value |
|---|---|---|
| `index.html` | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Already in the page. The publishable (anon) key is public by design; security comes from RLS. |
| `index.html` CSP | `connect-src` | Must list the project's `https://<ref>.supabase.co` and `wss://<ref>.supabase.co`. Update it if the project changes. |
| Edge Function secrets | `ANTHROPIC_API_KEY`, `OCUED_ALLOWED_ORIGINS`, optional `OCUED_AI_PROVIDER`, `OCUED_AI_MODEL`, `OCUED_AI_EFFORT` | See `docs/AI_ENGINE.md`. Set with `supabase secrets set NAME=value`. |

No secret is stored in the repository. Never put the service-role key in `index.html` or in a function that
browsers call.

## Checklist

1. [ ] Run `docs/sql/inspect_live_schema.sql` on the live project; confirm `is_ocued_admin()` is safe (SECURITY.md).
2. [ ] Back up the database.
3. [ ] Apply 002 and 003 on a staging branch/project; run the checks in `docs/MIGRATIONS.md`.
4. [ ] Open the page in a desktop browser with DevTools: no CSP or SRI errors in the console (confirms the
       supabase-js hash against jsDelivr).
5. [ ] Apply 002 and 003 to production.
6. [ ] Deploy the new `index.html` (it requires 002).
7. [ ] **Optional, paid — needs approval:** create an Anthropic API key with a monthly spend limit, then:
       ```
       supabase secrets set ANTHROPIC_API_KEY=... OCUED_ALLOWED_ORIGINS=https://<your-site>
       supabase functions deploy thesis-ai-draft
       ```
       Keep JWT verification enabled (the default) for this function.
8. [ ] Smoke test as admin: start a production project on a test request, generate one AI draft, confirm it is
       saved as an unapproved version with checks, request changes, add a manual version, approve.
9. [ ] Smoke test as a student: quiz works and shows no answer before answering; accept a test quotation; the
       Thesis Production page is not reachable.
10. [ ] Remove test data.

## Known limitations

- `is_ocued_admin()`, `profiles` and `thesis_requests` policies are outside the repository and unverified.
- The AI adapter has not made a live call; Edge Function time limits may cut off long high-effort drafts.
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
