# OcuEd — Production and staging schema drift

**Audit date:** 2026-12-16  
**Purpose:** Release safety review before production schema changes  
**Method:** Read-only Supabase catalog queries and migration-history listing  
**No production or staging rows, schema objects, privileges, or settings were changed.**

## Verified environment snapshot

| Check | Staging | Production |
|---|---:|---:|
| Supabase project | `OcuEd-Staging` | `OcuEd-Production` |
| Project status | ACTIVE_HEALTHY | ACTIVE_HEALTHY |
| Recorded migration entries | 30 | 20 |
| Public tables | 58 | 49 |
| Public tables without RLS | 0 | 0 |

The migration histories are not a safe instruction to replay one environment into the other. They contain different migration names/order and represent different deployment paths. Use the live catalog state and reviewed migration SQL, not migration-count arithmetic, to plan reconciliation.

## Tables present in staging but absent in production

These nine objects were confirmed with `to_regclass` and public-table catalog queries:

- `manual_thesis_chapter_versions`
- `manual_thesis_chapters`
- `manual_thesis_documents`
- `manual_thesis_projects`
- `ocued_agent_approvals`
- `ocued_agent_events`
- `ocued_agent_runs`
- `ocued_agent_tasks`
- `thesis_request_details`

Impact:
- The admin Manual Thesis Production workspace is not schema-ready in production.
- The OcuEd agent control-plane tables are not present in production.
- `thesis_request_details` is staging-only; the current student intake path uses `thesis_requests` directly and does not depend on this table.
- These gaps are not proof that the student dashboard's core tables are absent. The eight core student tables are present in both environments.

## Confirmed core-column differences

The following definitions differ between staging and production:

| Table.column | Staging | Production |
|---|---|---|
| `profiles.course` default | none | `'MS Ophthalmology'` |
| `profiles.created_at` nullable | NO | YES |
| `thesis_requests.student_id` default | `auth.uid()` | none |
| `thesis_requests.service_type` nullable | YES | NO |
| `thesis_requests.created_at` nullable | NO | YES |

Do not normalize these definitions by guessing. First inspect the original table definitions, triggers, constraints, existing production values, and the exact insert/update paths. Any selected canonical definition must preserve existing production records and remain compatible with registration and thesis intake.

## Security observations

- All public tables in both environments had RLS enabled at audit time (58/58 staging; 49/49 production).
- RLS enabled does not establish policy equivalence. Compare the `policies`, `constraints`, and `critical_routines` sections from the read-only audit before applying any changes.
- Production contains real student profiles and thesis requests. Never run dummy student journeys or cleanup tests against production.
- The read-only audit deliberately excludes row contents and personal information.

## Safe reconciliation sequence

1. Run `deploy/04_environment_drift_audit.sql` separately in staging and production; retain both outputs as release artifacts.
2. Review the complete migration SQL and compare definitions of the nine missing tables, their indexes, constraints, RLS policies, grants, triggers, and dependent functions.
3. Decide which staging-only objects are intended for production. Keep internal automation/control-plane tables out of production unless separately approved and threat-modelled.
4. Produce narrowly scoped, forward-only migrations for the approved objects and column corrections. Do not replay the entire staging history or use a broad generated deploy bundle as a substitute for review.
5. Test those migrations on a fresh isolated database and a production-like staging clone. Verify row preservation and RLS with real PostgreSQL regression tests.
6. Obtain explicit owner approval before production backup, migration, deployment, or any data/privilege change.
7. After an approved production change, rerun the audit and the student/admin smoke tests.

## Reusable report

Run `deploy/04_environment_drift_audit.sql` separately against each project. It reports environment metadata, core columns, RLS state for public tables, policies, constraints, and selected security-sensitive routine metadata. It is SELECT-only and does not read student rows.
