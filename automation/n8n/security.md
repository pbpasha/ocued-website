# n8n security and zero-cost controls

## Initial configuration

- Keep OAE-01 inactive until hosting, credentials and manual testing are complete.
- Keep OAE-02 and all implementation/review/release workflows as design-only until their specific trust and permission gates are satisfied.
- Use n8n's credential manager for any approved integration credential; never embed secrets in workflow JSON, source code, task text, logs or Code nodes.
- Do not configure Supabase credentials in the initial dispatcher.
- The GitHub source for OAE-01 is a public raw Markdown file; no GitHub token is required for this read.
- Restrict n8n editor access to the owner; use a strong unique password and HTTPS on any hosted instance.
- Back up the n8n encryption key and workflow database securely if hosting is later approved.
- Disable a workflow immediately if unexpected requests, writes or messages occur.

## Agent boundary

An n8n "agent" is a bounded workflow stage. n8n does not itself supply a model or guarantee safe code execution.

- Treat task text, repository content, external responses and model output as untrusted input.
- Validate task type, schema version, payload size, allowed actions and approval flags at every trust boundary.
- Never convert task text or model output into arbitrary shell commands, SQL or deployment instructions.
- Implementation must use a fixed, reviewed operation allowlist and a least-privilege identity.
- Do not use an administrator session or Supabase service-role key as an unattended worker identity.
- Bind task ID, run ID and claim token to the existing reviewed claim/lease contract; reject expired, mismatched or malformed envelopes.
- Verify GitHub Actions checks against the exact PR head SHA before accepting QA success.
- Reviewer stage must be independent from the implementation stage; no self-approval.
- Never auto-merge.

## Data minimization

Allowed in Telegram: task title, safe status, public PR/check URL and non-sensitive error category.

Never send: student names/IDs/contact details, thesis/manuscript text, clinical information, private attachments, access tokens, credentials, database rows or raw environment variables.

External AI processing of student/manuscript content is prohibited unless the owner explicitly approves a compliant, reviewed arrangement. No provider is enabled by default.

## Execution boundary

OAE-01 is read-only. It must not write to GitHub or Supabase, execute shell commands, call an AI model, claim/complete/retry a task, merge a pull request or deploy the website.

Future workflows must use the existing Supabase control plane as canonical task/run/approval/event state. Do not create duplicate task tables, run ledgers, approval records or a second admin dashboard.

## Approval gates

Require explicit owner approval for production deployments, migrations, RLS/grant/Auth/security changes, secret creation or rotation, destructive data operations, external publication, paid services and external data processing. The live Master Agent runtime remains disabled with kill switch engaged until a separately reviewed enablement decision.

## Hosting gate

A hosting option is acceptable only if persistent execution, HTTPS/webhook reachability as needed, storage persistence, backup/export and ongoing cost are verified at ₹0. A time-limited free trial or a free tier that sleeps and misses schedules is not an acceptable production automation host.


## GitHub repository-dispatch credential

OAE-02 is inactive and contains no credential. After the GitHub execution workflow is merged and a persistent zero-cost n8n host is verified, use a narrowly scoped GitHub App installation token limited to this repository and the minimum permission required to dispatch the event. Store it only in n8n's credential manager. Do not use a broad personal access token, do not place the token in workflow JSON, and do not send it through Telegram. The GitHub Actions workflow itself remains `contents: read` and executes only its fixed task-type allowlist.
