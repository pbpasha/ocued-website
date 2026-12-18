# Master Agent staging source-to-live audit

**Inspection date:** 2026-12-16  
**Target:** OcuEd-Staging (`wkmzwmhwmbzmztktnuhq`)  
**Method:** read-only Supabase catalog queries and GitHub migration-source inspection. No rows were read from the task queue, and no database writes were performed.

## Confirmed source/live matches

- Migration history contains `20261215_024_master_agent_control_plane`, `20261216_025_master_agent_resumable_worker`, and `20261216_026_master_agent_worker_claim_hardening`.
- The source migrations define the four existing control-plane tables and the existing runtime config table. No replacement tables or duplicate status panel are proposed.
- Live constraints match the source allowlists and bounds inspected: task types are `repository_health`, `student_regression`, `orie_regression`, and `documentation`; task attempts and max attempts are capped at five; leases are 60–900 seconds; concurrency is 1–2; metadata/event payloads are bounded at 16 KiB.
- Live partial unique indexes exist for task, run, event and approval idempotency keys. The run table also has an active-lease index; task claiming has a status/retry/priority index.
- Live RLS policies are scoped to `authenticated` and use `is_ocued_admin()` for task/run/approval CRUD allowed by grants, event SELECT/INSERT, and runtime-config SELECT.
- Live grants match the intended shape: anon has no table privileges; authenticated has no DELETE; events are authenticated SELECT/INSERT only; runtime config is authenticated SELECT only.
- The three existing RPCs are SECURITY DEFINER, owned by postgres, explicitly check `auth.uid() is not null` and `is_ocued_admin()`, have anon EXECUTE false and authenticated EXECUTE true. The live ACL does not grant PUBLIC execute. Runtime config is `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`.
- Public schema CREATE is false for anon, authenticated and PUBLIC.

## Source/live discrepancy requiring review

The migration source in PR #72 declares an empty function `search_path` for the SECURITY DEFINER RPCs. The live catalog currently reports `search_path=public, pg_temp` for all three RPCs. Public schema CREATE is currently revoked from anon, authenticated and PUBLIC, which reduces the immediate object-shadowing exposure, but the source/live configuration is not identical.

Do not silently change staging or production. Reconcile the migration history and deployed function definition in a separate reviewed staging-only change before treating source-to-live parity as complete. Production is out of scope.

## Behavioral coverage status

The existing disposable PostgreSQL behavior suite covers default-off, student denial, successful claim, same-worker idempotent replay, heartbeat, finish, retry backoff, kill switch and stale-lease recovery. The updated suite now explicitly tests anon EXECUTE denial and authenticated non-admin rejection for claim, heartbeat and finish individually. This batch adds cross-worker idempotency-key rejection, the configured single-run concurrency ceiling, terminal-key reuse rejection, mismatched-run finish rejection and heartbeat-after-finish rejection. The suite must pass CI before these cases are considered validated.

A deterministic multi-session race test now runs in the disposable PostgreSQL harness: a lock-barrier session queues two independent authenticated claim callers against the singleton runtime row, then asserts exactly one receives a claim and the other receives `concurrency_limit`. The harness restores the disabled/kill-switch runtime defaults afterward. CI must pass before this coverage is considered validated.

## Not established

- This audit does not prove the independent worker credential path exists.
- It does not prove any worker or scheduler is deployed or active.
- It does not inspect student/manuscript rows or task payload contents.
- It does not authorize enabling the runtime, changing secrets, applying migrations, deploying functions, or changing production.


## PR consolidation evidence

- PR #72 is the current self-contained control-plane + existing Intelligence panel candidate, based on main.
- PRs #89, #91 and #94 incrementally modify the same provider-free executor and its tests; PR #94 safe CI run #81 passed. The chain still requires ancestry/review consolidation and is not merged.
- PR #38 overlaps the older Intelligence proposal and remains open; do not merge it as a duplicate.
- PR #96 carries this audit and edge-case tests on top of PR #72. CI is pending.
