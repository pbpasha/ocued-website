# OcuEd Automation Orchestrator — v1

## Status
The repository-side deterministic orchestrator is implemented as a zero-provider GitHub Actions workflow. It is a safe execution foundation, not yet the full Supabase-backed Master Agent worker or AI planner.

## Runtime
- Runs on pull requests, pushes to main, and daily at 02:17 UTC.
- Manual dispatch supports only the task IDs shown in the workflow.
- Scheduled runs rotate deterministically through `repository_health`, `student_regression` and `orie_regression` by UTC day-of-year, so every allowlisted suite runs at least once every three daily runs.
- Pull-request and main-push events continue to run the fast `repository_health` task.
- Task IDs resolve through a hard-coded allowlist in `scripts/automation/orchestrator.mjs`.
- Each task consists of fixed executable/argument arrays. Shell interpolation and arbitrary task commands are not accepted.
- A failing step stops the task immediately.
- Runs are visible in GitHub Actions, including a concise job summary.

## Initial task allowlist
- `repository_health`: syntax checks for existing application scripts.
- `student_regression`: student/admin navigation regression.
- `orie_regression`: provider-free ORIE parser, UI and scheduler handler tests.

The rotation is based on UTC calendar dates, not runner-local time, and is covered by unit tests for consecutive dates and cycle wraparound.

## Telegram notifications
The workflow can notify the existing Telegram bot after every run, including failures. It reads only two GitHub Actions repository secrets:
- `TELEGRAM_BOT_TOKEN`: the existing bot token.
- `TELEGRAM_CHAT_ID`: the private owner chat ID.

The notification step safely skips when either secret is absent. The bot token is never committed to the repository or printed in workflow logs. Configure the two secrets in the repository's Settings → Secrets and variables → Actions. This repository change does not copy or expose credentials from the Android/Termux installation.

## Security boundary
- GitHub token permissions are `contents: read`; checkout does not persist credentials.
- No Supabase credentials, student records, production deployment, migrations, SQL writes, or external AI calls.
- The task name is an identifier, never a command.
- Production deployment, schema/security changes, destructive actions and sensitive publication remain outside this runner and require owner approval.

## Next integration
Connect this deterministic runner to the existing OcuEd Intelligence control plane using an atomic claim/lease API, immutable run events, bounded retries and admin approval decisions. Do not duplicate the existing `ocued_agent_*` tables or Intelligence panel. Enable a model planner only as a separately reviewed, optional provider adapter; the orchestrator must remain functional with all providers disabled.
