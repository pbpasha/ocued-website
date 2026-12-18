# Master Agent safe execution adapter

The repository now has a provider-free task-type dispatcher at
`scripts/master-agent/task-executor.mjs`. It is intentionally separate from
the Supabase queue/lease RPCs.

## Contract

- Input may contain the documented claim fields (`task_id`, `run_id`, `claim_token`, `task_type`, `title`, `attempt`, `lease_expires_at`); unexpected fields are rejected. Only `task_type` selects a command. Claim identifiers and title are validated but never interpolated into a command.
- Supported types are exactly `repository_health`, `student_regression`,
  `orie_regression`, and `documentation`.
- Every type maps to a source-controlled, fixed argument vector. No shell,
  command string, task title, description, metadata, or environment payload is
  interpreted as executable input.
- Child processes receive only `PATH` and `CI=1`; stdout/stderr are streamed
  to the runner and the result contains exit codes only.
- Execution stops at the first non-zero exit. There are no network calls,
  credentials, AI providers, deployments, database writes, or publication steps.

## Validation

Run the contract tests with:

```sh
node --test tests/master-agent/task-executor.test.mjs
```

The student regression command uses the existing Phase 2 jsdom suite and
therefore requires its isolated dependency installation in
`tests/admin-sidebar`. The adapter is not yet connected to a Supabase queue
poller. A separate worker still needs an approved staging-only credential
path and an independently reviewed runtime/deployment process; the runtime
must remain disabled until those approvals are complete.
