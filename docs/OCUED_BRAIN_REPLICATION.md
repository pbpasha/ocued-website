# OcuEd Brain Replication & Account Handover

Version: 1.0  
Repository: https://github.com/pbpasha/ocued-website  
Status: operational handover documentation; does not itself grant account access or deploy anything.

## Purpose

Make OcuEd portable across ChatGPT accounts and independent of any single chat, Gmail identity, AI provider or device. The repository is the source of truth. ChatGPT is an assisted operator, not the database, not the scheduler and not a permanent autonomous process.

## First-read sequence for a new ChatGPT account

1. Connect the account to the GitHub repository `pbpasha/ocued-website` using its own authorised GitHub identity.
2. Read, in this order:
   - `PROJECT_STATE.md` — current verified checkpoint and safety boundaries.
   - `TASK_QUEUE.md` — next work, blocked items and approval gates.
   - `README.md` — project map and test commands.
   - `docs/ARCHITECTURE.md` and `docs/AUTHENTICATION.md` — application and identity model.
   - `docs/MASTER_AGENT_OPERATIONS.md` — agent/runtime boundaries (if present; otherwise use the current Master Agent section in PROJECT_STATE and TASK_QUEUE).
   - Relevant feature documents and active PRs before editing.
3. Inspect live GitHub state: default branch, open PRs, branch heads, CI status and changed files. Do not treat old documentation as proof of current live state.
4. Inspect the relevant Supabase project and schema before proposing or applying database changes. Staging only for routine development.
5. Start from the highest-priority unblocked item in `TASK_QUEUE.md`. Use a feature branch, focused tests, a PR, and update `PROJECT_STATE.md`, `TASK_QUEUE.md`, and `CHANGELOG.md` with every meaningful batch.

## Copy/paste startup instruction for the new ChatGPT account

> You are assisting with the existing OcuEd project, not creating a new project. Repository: pbpasha/ocued-website. First read PROJECT_STATE.md, TASK_QUEUE.md and README.md, then inspect current open pull requests and CI. Treat the repository and verified live infrastructure as the source of truth; do not rely on chat memory. Continue the highest-priority unblocked task without asking me to repeat project context. Work on a development branch and use staging for routine database work. Do not merge, deploy to production, apply production migrations, change production Auth/RLS/grants/secrets, delete or export student data, enable AI providers, publish academic work, or incur costs without my explicit approval. AI drafting remains disabled and provider-independent by default. Never invent references, data, tests, deployments or completion status. Preserve the existing OcuEd Intelligence panel and ocued_agent_* control plane; do not create duplicates. At the end of each batch update PROJECT_STATE.md, TASK_QUEUE.md and CHANGELOG.md and open or update a PR.

## What transfers and what does not

| Item | Transfer method | Important limit |
|---|---|---|
| OcuEd architecture, decisions, tasks and current state | Git repository documentation | Keep it updated; old chat transcripts are not authoritative for live state. |
| Website code and migrations | Git repository | Review PRs and migration history before use. |
| Student/admin records and application state | Existing Supabase project | A ChatGPT account change does not move or copy database data. |
| Hosting and DNS | Existing Cloudflare account | Grant a separate named user access through Cloudflare's own access controls. |
| GitHub access | Invite the new GitHub identity to the repository/organisation | Gmail address alone is not GitHub access. Use least privilege compatible with duties. |
| ChatGPT account memory and chats | Optional ChatGPT data export/import for reference | Importing a conversation archive does not clone memories, custom instructions, subscriptions, connected apps, or tool permissions. |
| ChatGPT connectors | Reconnect/authorise independently in the new account | Never copy OAuth tokens or API keys between accounts. |
| Secrets | Recreate/authorise through each provider's secret manager | Never commit secrets or paste service-role keys into chats or docs. |

## Data export is supplementary, not the brain

A ChatGPT data export may preserve a historical conversation archive for reference. It is not a supported account-cloning mechanism. Do not rely on an imported `conversations.json` as the source of project state. The canonical OcuEd state is the Git repository plus the live Supabase, GitHub and Cloudflare resources.

## Account separation and continuity

- Use separate named user identities; never share one password, browser session, refresh token or API key.
- Keep the original owner account as recovery/owner. Give the second account its own role and access.
- Enable MFA/passkeys on GitHub, Supabase, Cloudflare and both ChatGPT accounts where supported.
- Maintain at least two trusted project owners/recovery administrators, but avoid distributing service-role credentials.
- Review access periodically and revoke the named user's access when their role ends.
- Record who made operational changes in Git commits, PRs and the existing OcuEd audit trail.

## Recovery after a chat stalls or account changes

1. Open a fresh ChatGPT conversation in an authorised account.
2. Paste the startup instruction above.
3. Ask it to read the three canonical project files and inspect live open PRs/CI.
4. Continue from the highest-priority unblocked task; do not rerun already verified steps without a reason.
5. If repository documentation conflicts with live state, record the discrepancy and reconcile it before proceeding.

## Known boundary

This handover does not make ChatGPT itself a persistent autonomous agent. The currently documented provider-free GitHub Actions runner validates code on its configured triggers; it is not yet the Supabase task processor or an autonomous coding agent. See PROJECT_STATE.md and TASK_QUEUE.md for the actual runtime status.
