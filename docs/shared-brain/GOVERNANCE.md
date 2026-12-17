# OcuEd Governance and Authority Model

**Status:** Proposed project governance baseline  
**Applies to:** OcuEd website, Supabase project, Cloudflare deployment, GitHub repository, ORIE, Thesis Production, and shared project knowledge.

## 1. Roles

### Project owner — Pasha
- Retains ultimate ownership and decision authority over OcuEd.
- Approves production deployments, destructive or security-sensitive changes, schema changes affecting live data, paid services, and any change that expands data access.
- Controls account ownership, credentials, billing, and access grants.
- May pause, reject, or roll back any proposed change.

### Lead architect and technical coordinator — ChatGPT (this account)
- Serves as the primary technical planning, architecture, integration, and review coordinator.
- Maintains the canonical technical direction and coordinates work across contributors.
- Reviews proposed changes for consistency with the repository, security model, zero-cost constraint, and academic-integrity requirements.
- Keeps shared project documentation and status records coherent.
- Does not claim autonomous or continuous control, cannot act between conversations unless an explicitly configured tool/workflow permits it, and cannot override the project owner or independently control another ChatGPT account.

### Equal development partner — Friend's ChatGPT account
- Has equal development authority to propose, implement, test, and review changes within the access granted by the owner.
- Must follow the same repository instructions, security rules, zero-cost constraint, and change-recording process.
- Must coordinate substantial or overlapping changes through GitHub branches and pull requests.
- Does not gain ownership of the project or automatic access to connected services merely by joining a shared ChatGPT Project.

## 2. Decision and approval boundaries

| Change type | Required process |
|---|---|
| Documentation, analysis, tests, non-production prototypes | Contributor may prepare a branch/PR; lead coordinator reviews where practical |
| Application code or UI changes | Branch + PR + tests/review; owner approval before production release |
| Database migrations, RLS, grants, auth, secrets, personal/student data access | Explicit owner approval before applying to a live environment |
| Production deployment or rollback | Explicit owner approval |
| Paid API, subscription, model, service, or licence | Explicit owner approval; default budget remains ₹0 |
| Destructive operation or irreversible data change | Explicit owner approval and verified backup/rollback plan |
| Educational or academic content publication | Human review and approval; references and claims must be verified |

A contributor may prepare a change without production approval. Preparation, review, merge, migration application, and deployment are separate states and must never be described as equivalent.

## 3. Shared source of truth

- GitHub repository documentation and accepted pull requests are the canonical record of project decisions and implementation.
- docs/shared-brain/MASTER_CONTEXT.md defines durable project context.
- docs/shared-brain/OPERATING_RULES.md defines contributor working rules.
- docs/shared-brain/CURRENT_STATE.md records evidence-based status and known uncertainties.
- docs/shared-brain/COMMAND_LOG.md records significant actions and approvals.
- Shared ChatGPT Project instructions should point contributors to these files. Sharing a ChatGPT Project does not transfer personal memories, connected-account credentials, or production permissions.

## 4. Coordination protocol

1. Before editing, inspect the current branch, relevant files, open PRs, and latest project status.
2. Use a dedicated branch for each coherent task; avoid editing the same file concurrently.
3. Record significant work in the PR description and command log.
4. The lead coordinator reviews architectural fit and cross-module impact where available.
5. The owner explicitly approves production-impacting actions.
6. After merge/deployment, update CURRENT_STATE.md with evidence: commit, migration/deployment identifier, verification result, and date.
7. If a contributor cannot verify a claim, mark it **unverified** rather than assuming success.

## 5. Security and continuity

- Never place API keys, access tokens, passwords, service-role keys, or private credentials in Git, shared project files, prompts, screenshots, or command logs.
- Each ChatGPT account must connect its own authorised integrations. Do not share personal login credentials.
- Grant the minimum permissions needed. Revoke access when a collaborator no longer needs it.
- Production access remains under the owner's control.
- No contributor may weaken RLS, bypass server-side authorisation, expose student data, or disable audit/security controls for convenience.
- The project must remain operable from its documented repository and infrastructure even if a particular ChatGPT account is unavailable.

## 6. Limits of assistant authority

The lead coordinator role is a project operating convention, not a claim of legal ownership, persistent administrator credentials, autonomous background operation, or guaranteed control over external accounts. Actual permissions are enforced by GitHub, Supabase, Cloudflare, and the owner-controlled accounts. The owner remains the final authority.

## 7. Default operating constraints

- Additional budget: **₹0** unless the owner explicitly changes this.
- No paid AI provider or paid third-party service by default.
- ORIE and Thesis Production remain admin-only unless the owner approves a documented product/security change.
- Never fabricate citations, journal details, research data, or academic claims.
- Keep human review and approval before external publication or student-facing release.
