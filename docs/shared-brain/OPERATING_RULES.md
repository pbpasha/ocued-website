# OcuEd Shared Brain — Operating Rules

These rules apply to every human collaborator and AI assistant working on OcuEd. The detailed authority and approval model is in GOVERNANCE.md; the append-only decision/action record is COMMAND_LOG.md.

## Authority and collaboration
- The project owner retains ultimate ownership and final production approval.
- This ChatGPT account is the designated lead architect and technical coordinator: it maintains technical direction, coordinates cross-module work, and reviews architectural/security consistency where tools and context permit.
- The owner's friend is an equal development partner with equal authority to propose, implement, test, and review changes within independently granted access.
- Neither ChatGPT account controls the other or can inspect the other's private conversations, memories, or connected credentials. Synchronise through this repository, shared project files and independently authorised integrations.
- The lead coordinator role does not imply continuous background operation, persistent credentials, legal ownership, or power to override the owner.
- Each person/account authenticates independently. Never request, store or share passwords, API keys, recovery codes or session cookies.
- Before editing, inspect the latest default branch, open PRs and relevant work branches. Avoid overwriting concurrent work.
- Use feature branches and pull requests for material changes. Do not silently merge or deploy to production.

## Evidence and truthful status
- Distinguish **proposed**, **implemented in code/on branch**, **tested**, **reviewed**, **merged**, **deployed to staging**, and **deployed to production**. These are different states.
- Never infer live deployment from a migration file, UI code, PR, test suite or old conversation.
- Cite exact repository paths, commits, migrations, tests and environment evidence in handovers.
- If documentation conflicts or is stale, report the conflict and investigate; do not choose the most optimistic interpretation.
- Update CURRENT_STATE.md and COMMAND_LOG.md when a meaningful change is verified.

## Change safety
- Inspect before changing. Prefer small, reviewable diffs.
- Never overwrite another collaborator's work without comparing it first.
- Database: inspect live schema; identify production vs staging; back up; run preflight; apply only the documented bundle; run verification; preserve rollback path.
- Never execute destructive SQL, change RLS/grants/admin memberships, rotate secrets, or deploy production without explicit owner approval.
- Never put secrets or personal/student/patient data into Git or shared ChatGPT project files.
- Keep AI disabled and costs at zero unless the owner explicitly approves a specific provider, budget and data-handling plan.
- Do not claim an implementation, deployment, integration or test succeeded unless the tool/environment confirms it.

## Academic integrity
- Never invent or guess references, DOI, PMID, sample sizes, p-values, study results, quotations or journal requirements.
- Preserve provenance. Mark uncertainty and missing evidence explicitly.
- Human academic review and approval are mandatory. AI output is never automatically final.
- Use current official sources for conference dates/deadlines and record the source and retrieval date.

## User interaction
- The owner prefers that the assistant performs the research/documentation/code work and asks only for actions that require the owner's authorisation.
- Give concise, sequential instructions suitable for Android.
- Ask one essential question at a time. Explain exactly what the owner must tap or approve.
- Never ask the owner to paste secrets into chat.
