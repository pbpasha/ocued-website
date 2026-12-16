# n8n security and zero-cost controls

## Initial configuration

- Keep OAE-01 inactive until hosting, credentials and manual testing are complete.
- Use n8n's credential manager for the existing Telegram bot token.
- Never put tokens or keys in workflow JSON, source code, task text, logs or Telegram messages.
- Do not configure Supabase credentials in the initial dispatcher.
- The GitHub source is a public raw Markdown file; no GitHub token is required for this read.
- Restrict n8n editor access to the owner; use a strong unique password and HTTPS on any hosted instance.
- Back up the n8n encryption key and workflow database securely if hosting is later approved.
- Disable the workflow immediately if unexpected requests or messages occur.

## Data minimization

Allowed in the Telegram message: task title, priority heading and public TASK_QUEUE.md URL.

Never send: student names/IDs/contact details, thesis/manuscript text, private attachments, access tokens, credentials, database rows or raw environment variables.

## Execution boundary

OAE-01 is read-only. It must not:
- write to GitHub or Supabase;
- execute shell commands;
- call an AI model;
- claim, complete or retry a task;
- merge pull requests or deploy the website.

## Hosting gate

A hosting option is acceptable only if persistent execution, public HTTPS/webhook reachability as needed, storage persistence, backup/export and ongoing cost are verified at ₹0. A time-limited free trial or a free tier that sleeps and misses schedules is not acceptable as the production automation host.
