# OcuEd — Database migrations

Migrations live in `supabase/migrations/` and must be applied **in filename order**.
None of them has been applied to the live project from this branch.

| File | Purpose | Requires |
|---|---|---|
| `20261212_001_command_centre.sql` | Messages, progress updates, payments, conferences, quiz, digest, `respond_to_quotation`. **Unchanged** (may already be live). Has the weaknesses in `docs/SECURITY.md`. | `profiles`, `thesis_requests`, `is_ocued_admin()` |
| `20261213_002_security_hardening.sql` | Fixes F1–F11: quiz key protection, guard trigger, quotation v2, append-only payments with voiding, audit log, least-privilege grants. | 001 |
| `20261213_003_thesis_production.sql` | Thesis Production Engine tables, triggers and RPCs (admin-only). | 002 |

Each of 002 and 003 runs in **one transaction** (all or nothing), checks its prerequisites first, and is safe to re-run.

## The app needs 002

After this branch is deployed, `index.html` calls `ocued_released_quiz`, `ocued_check_quiz_answer`,
`ocued_void_payment` and reads `payments.voided_at`, and sends `p_expected_quotation`.
**Apply 002 before (or together with) deploying this `index.html`.** Until then the quiz and payment
pages show the setup notice. The Thesis Production page needs 003.

## Procedure

1. **Back up.** Supabase dashboard → Database → Backups (or `pg_dump` of the `public` schema).
2. **Inspect.** Run `docs/sql/inspect_live_schema.sql` in the SQL Editor (read-only). Save the output. Stop if
   `is_ocued_admin()` reads anything a student can write (see SECURITY.md), or if `thesis_requests.id` is not `uuid`.
3. **Staging first.** Apply to a Supabase branch or a copy project, not production:
   - 001 only if query 2 shows it is not present;
   - then 002;
   - then 003.
4. **Check on staging.** Run inspection queries 4, 6 and 8 again: anon must have no write grants, and no policy
   on `quiz_questions` may be readable by anon. Then test in the app as a student and as an admin
   (quiz, accept a quotation, void a payment, start a production project).
5. **Production.** Repeat steps 3–4 on the live project in a quiet period.
6. **Existing data.** 002 adds the status/quotation checks as `NOT VALID`, so existing rows are not rejected.
   After cleaning any invalid rows (inspection query 11), you may run
   `alter table public.thesis_requests validate constraint ocued_thesis_requests_status_chk;` (and `_quotation_chk`).

## Rollback

There is no automatic down-migration. Restore from the backup taken in step 1. Do **not** re-run 001 after 002
except as part of a full re-apply (001 → 002 → 003), because 001 re-creates its weak policies.

## Emergency payment deletion

Payments cannot be deleted from the app. A database owner can, from the SQL Editor only:

```sql
begin;
set local ocued.allow_payment_delete = 'on';
delete from public.payments where id = '<uuid>';
commit;
```

Voiding (`ocued_void_payment`) is the normal way to cancel a payment entry.

## Testing migrations locally

`tests/rls/run_rls_tests.sh` applies all migrations twice (idempotency) to a throwaway PostgreSQL and runs the
RLS tests. See `docs/TESTING.md`.
