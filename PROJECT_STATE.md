## Latest OADE run — 2026-12-18 15:08 IST

- Re-inspected live GitHub main: `8dbb699dbce39af2da40ef4b89c73a1ab9f34522` (PR #151 merged after the previous checkpoint) and the complete open-PR inventory. PR #114 remains the active draft worker gateway; PR #146 remains the staging-evidence checkpoint and its previously recorded exact-head four-workflow pass is tied to `bf74e7343ef73901c18841b398abb6c27a409d14`.
- Diagnosed PR #114 exact-head failures from job logs: the Deno test correctly reads `.github/workflows/ocued-agent-worker.yml`, but both workflow invocations omitted Deno's explicit read permission. The test failed with `NotCapable: Requires read access`, not an OIDC or application assertion failure.
- Updated the existing safe-check and ORIE regression workflow commands to grant read access to that one exact workflow file only. No broad `--allow-read` permission was added.
- The same PR #114 head's ORIE PostgreSQL workflow passed; safe checks and ORIE regression failed only at this permission-denied test. Exact-head validation of the correction is pending.
- Fresh read-only staging checks targeted only `wkmzwmhwmbzmztktnuhq`: migration history contains Master Agent 024–026, not 027; Edge Function inventory contains no `ocued-agent-worker`; the three lifecycle RPCs require authenticated administrator context; five control-plane tables have RLS and twelve policies; task/run/event/approval counts are all zero. Runtime remains enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300.
- PR #114 remains blocked from deployment: its gateway retains a server-side service-role credential with broad privilege, so database-level least privilege is not proven. No migration/function deployment, secret configuration or worker activation.
- No production queries, database writes, provider calls, student/manuscript access or paid resources.

# OcuEd — durable project state


## Latest OADE run — 2026-12-18 14:05 IST

- Current public repository main is `8ab877e10120a2d9afdef74fd6c90ef34b414d0b`; PR #150 is merged. The older checkpoint below is historical and must not be treated as current GitHub state.
- Open PR inventory was fetched directly from GitHub. Relevant Master Agent chain remains #72 (foundation), #89 (executor), #91 (envelope validation), #94 (bounded execution), #96 (lifecycle parity tests), and #114 (GitHub OIDC worker gateway). PR #38 remains open and overlaps #72; do not create a second control plane or Intelligence panel.
- PR #146 exact head `bf74e7343ef73901c18841b398abb6c27a409d14` now has four successful pull_request workflows: safe checks #389, Student Launch #402, ORIE PostgreSQL #1500, ORIE regression #1471. Its branch is 31 commits ahead and 4 behind current main; it needs a reviewed refresh against main. A status comment was added to PR #146.
- Read-only Supabase project listing confirmed staging `wkmzwmhwmbzmztktnuhq` in ap-south-1 ACTIVE_HEALTHY and production `lnmkirecnigsybzbcqeg` in ap-northeast-1 ACTIVE_HEALTHY. All SQL in this run targeted staging only.
- Staging migration history contains Master Agent migrations 024, 025 and 026, but not proposed migration 027. Staging Edge Function inventory does not contain `ocued-agent-worker`; the OIDC worker and its migration are source-only in PR #114.
- Live claim/heartbeat/finish RPCs remain SECURITY DEFINER with `search_path=public, pg_temp`; each requires `auth.uid()` and `public.is_ocued_admin()`. anon EXECUTE=false; authenticated EXECUTE=true. Runtime row remains enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300.
- PR #114 review found its OIDC test fixture named the wrong workflow path (`ocued-task-execution.yml`) while the checked-in workflow is `ocued-agent-worker.yml`. This could let the fixture pass without matching the actual workflow path. Corrected the fixture and added a regression assertion against the checked-in workflow; exact-head CI is pending.
- PR #114 keeps the service-role key inside the Supabase Edge Function and does not send it to GitHub Actions. This is not a direct Supabase Auth GitHub OIDC integration: Supabase's current third-party-auth overview lists Clerk, Firebase Auth, Auth0, AWS Cognito and WorkOS; PR #114 instead manually verifies GitHub OIDC in its Edge Function before using the server-side service key. The internal service-role RPC path and migration 027 still require security review and staging-only approval before deployment.
- No worker function or migration was deployed; runtime remains disabled. No secrets, database rows, schema, grants or policies were changed. No external model was called; student/manuscript data was not accessed.

**Checkpoint:** 2026-12-16  
**Repository:** https://github.com/pbpasha/ocued-website  
**Default branch:** `main`  
**Current documentation branch:** `ops/master-agent-live-checkpoint`  
**Production Supabase project:** `lnmkirecnigsybzbcqeg`  
**Staging Supabase project:** `wkmzwmhwmbzmztktnuhq`

This file is the first stop for every new development session. Update it at the end of each meaningful batch. Never infer live state from an old handover document when a current API or deployment check is available.

## Operating rules

- Owner's standing instruction: proceed with routine implementation without repeatedly asking for permission or sending progress chatter.
- Use a development branch and staging for changes. Do not commit routine work directly to `main`.
- Never deploy to production, apply production migrations, alter production security policies, rotate/change secrets, delete data, publish sensitive student/manuscript material, or incur paid costs without explicit owner approval.
- No paid AI API, subscription, third-party licence or new Supabase project by default. Keep AI optional and provider-independent.
- Never claim tests, live access, deployments, references or data verification that did not actually happen.
- Do not expose student identifiers, contact information, manuscript text, credentials or secret values in logs, tasks, Git or chat.
- Preserve the existing OcuEd Intelligence panel and `ocued_agent_*` control plane. Do not build a duplicate Command Centre or duplicate tables.

## Verified current state

### GitHub

- Repository exists and is public: `pbpasha/ocued-website`.
- Default branch is `main`; latest inspected main commit before this checkpoint update: `4f0cdb83372cd6e4de6247e84845bd56376d648a`.
- PR #68 merged successfully as `4f0cdb83372cd6e4de6247e84845bd56376d648a`; it adds durable project checkpoints and the first safe CI runner.
- Main branch protection was reported disabled by the existing Shared Brain PR; re-check before relying on required reviews.
- Existing open work must be reviewed before starting overlapping work. In particular:
  - PR #38: extends existing OcuEd Intelligence toward Master Agent; staging control-plane foundation and read-only status panel are described in its deployment notes. It remains open/unmerged.
  - PR #43: admin-only, read-only OcuEd Intelligence gateway.
  - PR #44: Shared Brain documentation/monitoring proposal; merged.
  - PR #64: Bland–Altman persistence fix; open at last inspection.
  - PR #66: master-chart participant/eye-level integrity audit; open at last inspection.
  - PR #67: guarded DOCX export for approved thesis; open at last inspection.
- There are many historical feature/fix branches. Do not assume a branch is current merely because its name sounds relevant. Compare commit ancestry and PR state before reusing it.

### Supabase

**Staging** (`wkmzwmhwmbzmztktnuhq`):
- 30 migration-history entries were reported by the prior live inspection.
- RLS was enabled on the inspected public tables.
- Four existing Master Agent control-plane tables exist: `ocued_agent_tasks`, `ocued_agent_runs`, `ocued_agent_events`, `ocued_agent_approvals`.
- Their inspected schemas include bounded metadata, status/action allowlists, idempotency fields and approval records.
- All four tables were empty at the last count.
- `ocued-intelligence` Edge Function is ACTIVE v4 with JWT verification enabled.
- `thesis-ai-draft` is ACTIVE v2 with JWT verification enabled.
- Master Agent runtime is explicitly disabled. The status endpoint reports no external model calls and no execution runtime.
- Staging is the only permitted database target for future non-destructive development work.

**Production** (`lnmkirecnigsybzbcqeg`):
- 19 migration-history entries were reported by the earlier live inspection.
- RLS was enabled on the inspected public tables.
- The four `ocued_agent_*` control-plane tables were absent at the last inspection.
- Four existing Edge Functions were reported active.
- Do not apply staging control-plane migrations or deploy staging functions to production without explicit approval and a separately reviewed release plan.

### Cloudflare

- Existing Workers include `ocued`, `ocued-site`, `ocued-staging` and supporting site workers.
- Inspected workers were asset-based fetch handlers; this does not establish a durable code-execution runtime.
- No Cloudflare worker or deployment was changed in this checkpoint.
- Cloudflare product documentation lookup did not return usable results in the current inspection. Do not claim Sandbox/Containers/Workflows are available at zero cost until verified against current product documentation and account billing.

### Latest staging security inspection (read-only, 2026-12-16)

- All four `ocued_agent_*` tables have RLS policies scoped to the `authenticated` role and guarded by `is_ocued_admin()` for the inspected SELECT/INSERT/UPDATE operations.
- No `anon` policy or table grant appeared in the inspected policy/grant catalog results.
- `ocued_agent_events` grants authenticated users INSERT and SELECT only; no authenticated UPDATE or DELETE grant appeared, consistent with append-only intent.
- Tasks, runs and approvals grant authenticated INSERT/SELECT/UPDATE, with RLS admin predicates. Approval UPDATE is therefore an admin-controlled database capability and must not be confused with an independent execution permission.
- Service-role grants are broad, as expected for Supabase's service role; any future worker using privileged credentials must be server-side, narrowly scoped by application logic, and never exposed to the browser.
- No public-schema function with a name matching `%agent%` or `%task%` was found in the catalog query. In particular, no atomic task-claim/lease RPC currently exists.
- This was a preliminary catalog inspection only. Constraints, function definitions, migration parity and negative authorization tests still need a full source-to-live audit. No writes were performed.

## Architecture decision

Separate the system into three responsibilities:

1. **ChatGPT:** human-facing planning, implementation support, code review and approval interface. A chat is not a persistent background process.
2. **OcuEd durable control plane:** Supabase task/run/event/approval records, visible in the existing admin Intelligence panel. It records work and approvals; it does not itself execute code.
3. **Independent worker:** a separately deployed, bounded runner that claims approved tasks, performs permitted work, records results and can resume after a chat closes. This is not yet implemented or enabled.

**First stage is now active:** GitHub Actions workflow `.github/workflows/ocued-safe-checks.yml` runs provider-free application regression tests on pull requests, manual dispatch, pushes to `main`, and daily at 02:17 UTC. Its successful PR run #4 completed on 2026-12-16 (run ID `49700127446`). It has read-only repository permissions, no Supabase credentials, no production access and no AI provider. Dedicated Student Launch and ORIE PostgreSQL workflows also passed on the same PR head.

This is a real scheduled CI runner, not yet the Supabase task-queue worker or an autonomous coding agent. It validates the repository but does not claim/complete `ocued_agent_tasks`, edit source code by itself, or generate code. A true task worker still needs a secure staging-only credential path and atomic claim/lease RPC; model-driven coding additionally needs an authorised model endpoint. Do not imply that a ChatGPT subscription is a website API credential.

A provider-neutral AI adapter may be added later, but the default registry must remain empty and disabled. Do not add a paid provider or require an API key.

## Known limitations / truthfulness

- The scheduled provider-free CI runner is active. The independent Supabase task processor and model-driven coding agent are not yet running.
- GitHub Actions can provide durable deterministic automation; model-driven coding needs a separately authorised model endpoint or a human/ChatGPT-assisted patch workflow.
- The chat may still stall. Durable repository checkpoints and task records reduce context loss but cannot prevent the ChatGPT app itself from hanging.
- No production migration or Cloudflare Worker change was performed as part of this checkpoint. PR #68 did not change website assets or deployment configuration.
- A full legacy `tests/run_all.sh` attempt was not green: it exposed stale RLS/upgrade assertions, an asset image-dimension assertion, and a browser-test history dependency. These were not hidden; the new scheduled runner deliberately uses stable application suites while dedicated PostgreSQL workflows cover the current security/deployment regression.

## Session start protocol

1. Read this file and `TASK_QUEUE.md`.
2. Check current open PRs and branch heads; never rely solely on this checkpoint for mutable GitHub state.
3. Inspect only the files and live schema relevant to the next task.
4. Work in a development branch, batch related changes, run the narrowest meaningful tests, then the broader relevant suite.
5. Update `PROJECT_STATE.md`, `TASK_QUEUE.md` and `CHANGELOG.md` in the same development batch.
6. Open/update a PR; do not merge or deploy to production without approval.


## Master Agent worker foundation — 2026-12-16

- PR #72 opened: https://github.com/pbpasha/ocued-website/pull/72 (based directly on current main).
- Adds the Phase 1 control-plane migration 024 plus worker migrations 025–026, catalog/RLS regression SQL and `docs/MASTER_AGENT_WORKER.md`.
- Staging migrations 024, 025 and 026 are applied on OcuEd-Staging only. The worker catalog/grant/RLS test passed.
- An authenticated-admin smoke test called `ocued_agent_claim_next`; it returned `runtime_disabled` as expected. No task was claimed or inserted.
- Runtime config is initialized `enabled=false`, `kill_switch=true`; authenticated clients cannot change it. Claim/heartbeat/finish RPCs require `is_ocued_admin()`.
- Task claiming is atomic, idempotent for an active lease, uses bounded leases and heartbeat renewal, recovers expired leases, caps retries and enforces a concurrency ceiling.
- No worker process, scheduler, AI provider, external API, GitHub executor or Telegram integration is connected. The secure staging-only worker credential/deployment path and negative concurrency/replay tests remain pending.
- OcuEd-Production was not changed. No production migration, merge, deployment or secret change occurred.
- The earlier PR #38 branch is stale relative to main and remains separate; PR #72 carries the self-contained schema foundation on a current main-based branch. Do not merge PR #38 or #72 until the active CI and review state are confirmed.


## 2026-12-16 — Master Agent Intelligence panel integration

- PR #72 now includes the existing admin overview's read-only OcuEd Intelligence panel and a JWT-forwarding `ocued-intelligence` Edge Function.
- Master Agent status reads runtime configuration, task/run counts, active leases, last heartbeat, last successful run, pending approvals, and safe event metadata under existing admin RLS.
- No task descriptions, event payloads, student/manuscript data, credentials, or prompts are returned. The UI has no runtime enable/disable or task mutation control.
- Function is source-only; it has not been deployed. Runtime remains disabled with kill switch engaged in staging; production remains untouched.
- Worker RPC search paths were tightened to the empty path after the first CI run exposed a strict security regression; validation for the amended head is pending.


## Master Agent lifecycle regression coverage — 2026-12-16

- Added `tests/rls/rls_tests_master_agent_worker_behavior.sql` to the existing disposable PostgreSQL RLS test harness.
- The synthetic-only test covers default-disabled behavior, student denial, one successful claim, idempotent replay without duplicate runs, heartbeat event recording, successful finish, delayed retry after failure, kill-switch enforcement and expired-lease recovery.
- Tests are wired automatically by the existing `run_rls_tests.sh` wildcard for `rls_tests_*.sql`; no production or staging database is used by this test.
- Commit: `9a3927488b1d73a51636d2dc50526dcb2ddcb0dd` on `feature/ocued-master-agent-worker-foundation`. GitHub Actions result has not yet appeared; do not treat this test as passing until CI confirms it.


## PostgreSQL harness compatibility repair — 2026-12-16

- CI on PR #72 confirmed the student/admin browser regression passed 22/22 before deploy, but the disposable PostgreSQL RLS suite stopped while applying the already-existing thesis-intake storage migration: the local Supabase stub lacked `storage.foldername(text)`, which Supabase Storage supplies in hosted projects.
- Added a test-only `storage.foldername(text)` implementation and execute grants to `tests/rls/supabase_stub.sql`; this does not alter production SQL or hosted databases.
- Commit: `462d1d071fcf7e3cf23257bfc10a9421629df8d4`.
- CI has not yet rerun on this commit. Keep the behavior suite pending until the full PostgreSQL job passes. The separate generated deployment-bundle delimiter defect is tracked in PR #85 and also awaits CI validation.


## GitHub OIDC worker gateway — source-only implementation

- Added migration 027 with an internal service-role authorization predicate for the existing claim/heartbeat/finish RPCs. The existing admin JWT path remains supported; anon/authenticated cannot execute the predicate. The RPC runtime flag and kill switch still gate every claim.
- Added `ocued-agent-worker` Edge Function. It verifies GitHub's RS256 OIDC JWT against the published JWKS, checks issuer/audience/time claims and exact repository/workflow/ref/event claims, then calls only the three existing RPCs. The service-role key remains server-side.
- Added a manual/dispatch-only GitHub Actions workflow with `id-token: write`, serialized execution and fixed allowlisted test commands for the four task types. No task-supplied shell command or AI provider is executed.
- Added function-specific `verify_jwt = false` configuration because the endpoint performs its own GitHub OIDC verification; no other function's JWT setting is changed.
- Added Deno tests for OIDC signature and claim validation, request-envelope validation, task idempotency derivation and RPC routing. Added the service-role/default-off PostgreSQL behavior check.
- Deploy bundle reconciled with the delimiter correction from PR #85 and includes migration 027. CI and the full PostgreSQL deploy-file regression must pass before this can be considered validated.
- This is source-only. No migration or Edge Function has been deployed to staging or production; no secrets or repository variables were created; no workflow schedule or runtime was enabled. The staging worker credential path is not yet live.
- Branch: `automation/oidc-worker-identity-phase1`.


## Worker lease renewal hardening — source-only

- PR #114 worker review found the workflow renewed its 300-second lease only once before execution, while the job timeout is 10 minutes. That was insufficient for longer allowlisted tasks.
- Added a non-overlapping 60-second heartbeat scheduler and a task supervisor that obtains a fresh GitHub OIDC token for each heartbeat. A rejected/failed heartbeat terminates the child task; task completion still flows through the existing finish action.
- Added Node tests for repeated non-overlapping renewal, failure handling and interval validation. CI is required; no test pass is claimed yet.
- This is a source-only change on `automation/oidc-worker-identity-phase1`. It does not enable the runtime or deploy the Edge Function/migration. The branch remains stacked on `feature/ocued-master-agent-worker-foundation`.

- Follow-up review also found the worker workflow referenced a missing `scripts/master-agent/run-task.mjs` and missing `tests/master-agent/task-executor.test.mjs`. Added both: a four-type source-controlled command map using `spawn(..., shell:false)` and tests for unknown-type rejection, command immutability, shell-free execution and failed-command propagation. No task-provided command or task payload is executed.


## 2026-12-17 — OIDC worker rollback regression follow-up

- Inspected failed PR #114 ORIE regression run #1323 and its job log. The failure was the disposable core deploy/rollback test: migration 026 seeds the default disabled `ocued_agent_runtime_config` singleton, and the generic rollback correctly refuses to drop any non-empty control-plane table.
- Updated `tests/rls/run_rls_tests.sh` on this PR branch to assert that refusal explicitly, then remove only the exact disabled default singleton from the isolated throwaway PostgreSQL database before the empty-schema rollback round-trip. The live/staging database is never targeted by this script.
- Latest test-harness commit: `8e86115cb721bc21c6aad3acf8814e110c77a692`. CI for this exact commit has not yet been returned; no pass is claimed.
- Existing PR #114 remains stacked on `feature/ocued-master-agent-worker-foundation`; runtime remains disabled and no migration/function deployment or secret setup was performed.


## 2026-12-17 — OIDC immutable-subject hardening (PR #114)

- Added exact validation of GitHub's default immutable subject for `pbpasha/ocued-website` using owner ID `266500118`, repository ID `1492699147`, and the configured `refs/heads/main` ref.
- The gateway still independently checks signed repository name/IDs, workflow ref, branch ref, event and run identifiers.
- Added negative tests for wrong repository ID, wrong owner ID, mismatched immutable subject and legacy name-only subject. They must fail before any privileged RPC.
- This is source-only hardening on the existing draft worker PR. No OIDC customization, secrets, migration, deployment or worker activation occurred. Current-head CI is required before validation is complete.


## 2026-12-17 — OIDC token destination pinning (PR #114)

- The GitHub Actions worker workflow now validates `OCUED_AGENT_WORKER_URL` against the exact staging Edge Function URL before it requests any OIDC token. Wrong, missing or production destinations fail closed before token acquisition.
- Added a static workflow-order regression test and wired the existing OIDC handler/worker contract tests into provider-free safe CI.
- No worker URL variable, secret, OIDC customization, database migration, function deployment or runtime activation was changed. Current-head CI is pending.
