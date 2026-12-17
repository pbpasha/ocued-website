# OcuEd Master Agent — GitHub OIDC worker gateway

## Purpose and scope

This is a provider-free, deterministic task runner. GitHub Actions is the execution host; Supabase remains the source of truth for tasks, leases, runs, events and approvals. This does not create a second task queue or dashboard. The worker never receives task descriptions, student records, thesis text, credentials or arbitrary shell commands.

## Trust boundary

1. GitHub Actions obtains a short-lived OIDC JWT from `token.actions.githubusercontent.com` for audience `ocued-agent-worker`.
2. `ocued-agent-worker` verifies the JWT signature against GitHub's published JWKS and checks issuer, audience, expiry, not-before/issued-at, repository, exact workflow ref, exact branch ref, event type and run identifiers.
3. Only after those checks does the Edge Function use its server-side Supabase service-role key to call the three narrowly scoped worker RPCs.
4. The service-role key is never exposed to GitHub Actions, returned in a response, logged, or stored in repository variables/secrets.
5. RPCs still enforce the default-off runtime flag, kill switch, concurrency cap, lease token and idempotency key. The OIDC gateway is not a bypass for these controls.

The service-role authorization predicate is internal and has no execute grant for `anon` or `authenticated`. Existing admin JWT access remains supported.

## Required deployment configuration

- Deploy the migration `20261216_027_master_agent_oidc_worker_gateway.sql` only after reviewing and approving the SQL change.
- Deploy the Edge Function with the Supabase CLI using `supabase functions deploy ocued-agent-worker --no-verify-jwt`. The function verifies GitHub OIDC itself; `supabase/config.toml` disables Supabase JWT verification for this function only.
- Configure server-side Edge Function secrets:
  - `SUPABASE_URL`
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `OCUED_AGENT_GITHUB_REPOSITORY=pbpasha/ocued-website`
  - `OCUED_AGENT_GITHUB_REPOSITORY_ID=1492699147`
  - `OCUED_AGENT_GITHUB_OWNER_ID=266500118`
  - `OCUED_AGENT_GITHUB_WORKFLOW_REF=pbpasha/ocued-website/.github/workflows/ocued-agent-worker.yml@refs/heads/main`
  - `OCUED_AGENT_GITHUB_REF=refs/heads/main`
  - `OCUED_AGENT_GITHUB_EVENTS=workflow_dispatch,repository_dispatch`
- Add the repository Actions variable `OCUED_AGENT_WORKER_URL` containing the deployed function URL. It is a URL, not a secret.
- Enable GitHub Actions OIDC only for this workflow. Do not add a service-role key or admin JWT to GitHub secrets.

## Workflow behavior

`.github/workflows/ocued-agent-worker.yml` is manual/dispatch only, serialized to one worker, and has no schedule. It claims at most one task and accepts only the four fixed task types: `repository_health`, `student_regression`, `orie_regression`, and `documentation`. Each type maps to fixed repository tests; no task-provided command, prompt, branch, URL, file path or shell fragment is executed. No AI provider is called and no code is generated or committed.

The workflow finishes the lease with a bounded outcome. The runtime must remain disabled with the kill switch engaged until the migration, function, secrets, OIDC claims, staging-only execution and lease/retry tests have all been reviewed and approved.

## Test and deploy gates

- `deno test --no-check supabase/functions/ocued-agent-worker/handler_test.ts` exercises OIDC signature/claim validation and the HTTP gateway using a generated test key and fake RPC client.
- The disposable PostgreSQL suite exercises the new service-role predicate, grants and default-off kill switch.
- A real multi-session concurrency race test is still required.
- Do not apply migration 027 to staging or production automatically. No staging or production deployment is performed by this PR.
- No automation schedule is activated. Production deployment, security-policy changes, migration application and runtime enablement remain human approval gates.

## Cost and data policy

This uses GitHub Actions' available repository minutes and Supabase's existing project. It introduces no paid AI API, subscription, third-party licence or separate database. Actual free-tier quotas and hosting limits still apply. Task results are operational metadata only; do not include student/manuscript content in task titles, summaries or event payloads.


## Lease renewal during execution

The worker workflow must not rely on a single pre-execution heartbeat: the configured staging lease is 300 seconds and the GitHub job timeout is longer. `scripts/master-agent/run-task-with-heartbeat.mjs` renews the lease every 60 seconds using a fresh short-lived GitHub OIDC token for each request. Heartbeats are serialized; a rejected renewal terminates the child process and makes the step fail. `lease-heartbeat.test.mjs` covers repeated non-overlapping renewals, failure propagation and interval validation. These checks remain pending until GitHub Actions runs on the updated branch.


## Fixed task dispatcher

`scripts/master-agent/run-task.mjs` is the worker entrypoint. It accepts only `repository_health`, `student_regression`, `orie_regression`, or `documentation`; each maps to fixed repository-owned commands. Commands are launched as argument arrays with `shell: false`. No task title, description, payload, branch, URL, file path or command text is interpreted as executable input. Unknown task types fail closed. `tests/master-agent/task-executor.test.mjs` covers these boundaries.


## Immutable OIDC subject enforcement

The gateway requires the default immutable GitHub subject format for this repository: `repo:pbpasha@266500118/ocued-website@1492699147:ref:refs/heads/main`. It also independently matches the signed `repository`, `repository_id`, `repository_owner_id`, `workflow_ref` and `ref` claims against server-side configuration. This prevents a token with a mismatched numeric owner/repository identity or a legacy name-only subject from reaching any RPC. Tests cover wrong repository ID, wrong owner ID, wrong immutable subject and legacy subject rejection. No GitHub OIDC customization setting is changed by this code.


## OIDC token destination pinning

Before the workflow requests any GitHub OIDC token, it requires `OCUED_AGENT_WORKER_URL` to equal the exact OcuEd-Staging function endpoint `https://wkmzwmhwmbzmztktnuhq.supabase.co/functions/v1/ocued-agent-worker`. A missing, altered, redirected-to-by-configuration or production URL fails before token acquisition. The endpoint is not accepted as an arbitrary repository variable. The provider-free safe-check suite asserts that destination validation appears before the OIDC token request and checks the exact staging URL. Do not replace this with a configurable host without a separate trust review.
