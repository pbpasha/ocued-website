# OcuEd Telegram development notifications

This optional GitHub Actions bridge sends low-sensitivity development notifications to a Telegram chat.

## Events

- A pull request is opened, reopened, or marked ready for review.
- The existing `OcuEd autonomous safe checks` workflow completes. The message reports its conclusion and links to the run.

The bridge does not send source code, task descriptions, student identifiers, thesis/manuscript content, database rows, secrets, or test logs. It does not claim that the independent Supabase task worker is running; it reports GitHub PR and CI events only.

## One-time setup

In the GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret** and add:

- `OCUED_TELEGRAM_BOT_TOKEN`: the Telegram bot token for the notification bot.
- `OCUED_TELEGRAM_CHAT_ID`: the destination chat ID.

Add values directly in GitHub's secret form. Never commit them, paste them into issues/PRs, or put them in workflow files. The workflow does not print either value.

If either secret is absent, the workflow exits successfully and records a GitHub Actions notice; it does not fail CI. No notification can be delivered until both secrets are configured.

## Cost and safety

- Uses the existing GitHub Actions runner and Telegram Bot API.
- No paid AI provider, VPS, database credential, Supabase project, or new licence is introduced.
- The workflow has read-only repository permissions.
- The workflow only sends fixed-format status messages and links.
- This is not yet connected to Supabase task lifecycle events. When the independent worker is implemented, it can add similarly redacted `completed` and `blocked` notifications through a separately reviewed integration.
