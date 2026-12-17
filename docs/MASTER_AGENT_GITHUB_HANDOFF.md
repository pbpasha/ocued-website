# OcuEd bounded GitHub task execution

## What is implemented

`.github/workflows/ocued-task-execution.yml` provides a bounded GitHub Actions execution handoff with two triggers:

- `workflow_dispatch`: owner manually selects one of four fixed task types.
- `repository_dispatch` event type `ocued_safe_task`: a future trusted orchestrator can request one fixed task type using GitHub's authenticated repository-dispatch API.

Pull requests and pushes to the development branch run the default `repository_health` checks. Manual dispatch selects a task type; authenticated repository dispatch may supply one through `client_payload.task_type`.

The runner executes only source-controlled command vectors from `scripts/master-agent/task-executor.mjs`:

| Task type | Fixed checks |
|---|---|
| `repository_health` | JavaScript syntax checks for the existing Intelligence and verified-publication modules |
| `student_regression` | Existing Phase 2 student/admin regression suite |
| `orie_regression` | Existing ORIE library and UI regression suites |
| `documentation` | `git diff --check HEAD^ HEAD` |

## Security boundary

- Workflow permissions are `contents: read`; no Supabase, Cloudflare, production, deployment or AI credentials are supplied.
- The event payload is untrusted. Only `task_type` is read, and it must match the fixed allowlist.
- Arbitrary commands, file paths, shell fragments and task descriptions are not accepted.
- Child processes use `shell: false`, a 120-second timeout and a minimal environment containing only `PATH` and `CI`.
- Output contains only task type and exit codes; raw task payloads and environment variables are not logged.
- The workflow does not claim or finish Supabase tasks, change task state, write repository files, create PRs or deploy.
- GitHub `repository_dispatch` requires an authenticated GitHub credential with repository-level permission to dispatch events. No credential is created or stored by this change. Do not use a broad personal token if a narrowly scoped GitHub App installation token can be provisioned.
- This is a safe execution handoff, not yet an autonomous queue worker. It must not be described as such until a separately authenticated least-privilege worker identity is integrated with the existing Supabase claim/lease RPCs.

## Run manually

Open Actions → OcuEd bounded task execution → Run workflow, then choose a task type. The student regression installs its isolated jsdom dependency from the committed lockfile before execution.

## n8n integration later

After a zero-cost persistent n8n host and a narrowly scoped GitHub App credential are verified, n8n may send `repository_dispatch` with event type `ocued_safe_task` and a `client_payload.task_type` value from the allowlist. It must not send shell commands or student/manuscript content.

The workflow remains an optional bounded CI action. Existing Supabase task/run/approval/event records remain the only canonical task state.
