# OcuEd Master Agent — resumable worker foundation

Status: database primitives committed and applied to OcuEd-Staging; runtime remains disabled.

## Scope

Migration `20261216_025_master_agent_resumable_worker.sql` extends the Phase 1 control plane with:
- a four-value technical task allowlist (`repository_health`, `student_regression`, `orie_regression`, `documentation`);
- atomic task claiming using row locks and `SKIP LOCKED`;
- worker/run claim tokens and bounded leases;
- idempotent replay of an active claim;
- heartbeat and finish RPCs;
- stale-lease recovery and capped exponential retry delays;
- a concurrency limit of one by default (maximum two);
- a singleton runtime gate initialized `enabled=false`, `kill_switch=true`.

The runtime configuration is readable by authenticated administrators but cannot be changed by authenticated clients. No enable/disable RPC is included in this phase. This intentionally prevents the database migration from starting a worker.

## RPC contract

- `ocued_agent_claim_next(worker_id, idempotency_key)`: admin-only, returns a minimal task envelope (no task description or arbitrary metadata). Repeating the same key from the same worker while its lease is active returns the same claim. Reusing a terminal/expired key is rejected.
- `ocued_agent_heartbeat(task_id, run_id, claim_token)`: extends only a still-valid claim.
- `ocued_agent_finish(task_id, run_id, claim_token, outcome, summary, error_code)`: accepts succeeded/failed/blocked/cancelled; failures retry only up to the task's configured attempt cap.

All RPCs are SECURITY DEFINER with a fixed search path and explicit administrator checks. Direct public/anonymous execution is revoked. Event history remains append-only for authenticated users.

## Not yet implemented

- No Edge Function, scheduler, queue poller, GitHub executor, AI provider, or Telegram notification is connected.
- No runtime configuration mutation is exposed.
- No student or manuscript data is part of the task envelope.
- PR #72 migration history entries 024–026 are present on staging. This repository branch records the migration sources; production was not modified.
- Production deployment, production migrations, security-policy changes and external model/API spend remain approval-gated.

## Validation

Run `tests/rls/rls_tests_master_agent_worker.sql` after applying the migration to an isolated staging database. It checks RLS, least-privilege grants, append-only event permissions, default-off safety settings, RPC SECURITY DEFINER/grants, and the task allowlist without inserting or changing task rows.

## Staging verification (2026-12-16)

- Applied migrations `20261216_025` and `20261216_026` to OcuEd-Staging only.
- Executed `tests/rls/rls_tests_master_agent_worker.sql`: passed (catalog, grants, RLS, default-off gate and RPC checks).
- Executed an authenticated-admin smoke test of `ocued_agent_claim_next`: it returned `runtime_disabled` as required; no task was claimed or inserted.
- OcuEd-Production was not changed. No worker, scheduler, model provider, API key or external action was enabled.


## Admin Intelligence status panel

The existing admin overview includes the read-only OcuEd Intelligence panel. Its `ocued-intelligence` Edge Function uses the signed-in administrator JWT and the existing `adminGate`; database reads remain subject to RLS. The Master Agent section reports runtime enabled/kill-switch state, concurrency and lease configuration, task/run status counts, active leases, latest heartbeat, last successful run, pending approvals, and recent event type/time only. It deliberately omits task descriptions, event payloads, student/manuscript data, credentials, and prompts. The panel has no enable/disable or task mutation controls. The gateway is source-only in this PR and has not been deployed to either Supabase project.


## Source/live audit note (2026-12-16)

See [MASTER_AGENT_STAGING_AUDIT.md](MASTER_AGENT_STAGING_AUDIT.md) for the read-only source-to-live findings. One discrepancy remains: migration source declares an empty SECURITY DEFINER search_path while live catalog reports `public, pg_temp`; no corrective DDL was run. The runtime remains disabled.
