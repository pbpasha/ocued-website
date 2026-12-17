# OcuEd — New ChatGPT Account Quickstart

Use this when opening OcuEd work from a different Gmail/ChatGPT account.

## 1. Prepare the new identities

- Create/use the new ChatGPT account.
- Ensure the person has their own GitHub identity and invite it to `pbpasha/ocued-website` with appropriate repository access.
- If they need dashboard access, separately invite their own Supabase and Cloudflare identities with appropriate roles.
- If they need OcuEd application administrator access, follow `OCUED_ADMIN_ACCOUNT_HANDOVER.md`; repository access alone is not application admin access.

## 2. Start a new ChatGPT conversation

Paste:

```text
Continue the existing OcuEd project in pbpasha/ocued-website.
Read PROJECT_STATE.md, TASK_QUEUE.md, README.md, docs/OCUED_BRAIN_REPLICATION.md
and docs/OCUED_ADMIN_ACCOUNT_HANDOVER.md first. Inspect current open PRs, CI,
and live state before changing anything. Treat repository docs plus verified live
systems as the source of truth, not imported chat history. Continue the highest
priority unblocked task, work on a development branch, test, and update the
durable project checkpoint and queue. Preserve all production approval gates,
the zero-cost/provider-independent default, student privacy, and the existing
OcuEd Intelligence/ocued_agent_* control plane. Never expose secrets or fabricate
test, deployment, research or reference claims.
```

## 3. Reconnect tools separately

Authorise GitHub, Supabase and Cloudflare connectors in the new ChatGPT account only if required and available. Review the permissions displayed during each connection. Never copy access tokens, OAuth credentials, database passwords, Supabase service-role keys or Cloudflare API tokens from the old account.

## 4. Verify continuity

The new assistant should be able to state, from current repository/live evidence:

- the current main commit and open PRs;
- the next unblocked item in TASK_QUEUE.md;
- whether the provider-free CI runner is active;
- whether the independent task worker and AI coding agent are actually active (do not conflate them);
- which environment is staging and which is production;
- what approval is required before any production mutation.

If it cannot verify these facts, it must say what access is missing rather than guessing.
