# OcuEd Intelligence — Zero-Cost Architecture

- **Status:** Read-only gateway v1 deployed to staging; admin end-to-end validation pending
- **Date:** 2026-12-15
- **Repository:** `pbpasha/ocued-website`
- **Budget invariant:** ₹0 additional recurring or usage-based spend
- **Scope:** Admin-only operational control plane; existing student and ORIE workflows remain authoritative.

## 1. Decision

OcuEd Intelligence will be a secure command layer over existing OcuEd capabilities. It is not a replacement for the website, Supabase, ORIE, or the existing human review workflow.

The control plane must remain useful with every model provider disabled. It must not require an OpenAI API key, Gemini API key, paid MCP hosting, a new database product, or a paid Cloudflare/Supabase tier.

**Important capability boundary:** a ChatGPT subscription does not automatically include API credits or guarantee access to custom remote MCP connectors. The project will prepare a standards-based integration, but will not claim that ChatGPT can connect from the current account until the actual ChatGPT plan/client supports the required connector. No paid fallback is permitted.

## 2. Existing system baseline

The repository is a static single-page application served through Cloudflare Workers Static Assets. Supabase provides Auth, PostgreSQL with RLS, and Deno Edge Functions. There is no conventional application server.

Existing security and workflow invariants to preserve:

- Admin identity is checked server-side with `public.is_ocued_admin()`; a hidden UI element is not authorization.
- Database RLS, grants, column privileges and guarded RPCs remain the source of truth.
- Never expose a Supabase service-role/secret key in browser code or to a model.
- Thesis production, publication, reference verification, and conference workflows remain OcuEd-owned and provider-independent.
- AI drafting remains disabled unless a separately reviewed provider is deliberately enabled.
- Academic drafts and publication material require the existing human review/approval steps.
- Existing student data and production records must not be migrated or rewritten for the command layer.

### Live environment inventory (read-only inspection, 2026-12-15)

Both the OcuEd staging and production Supabase projects are reachable and report healthy status. Each currently has the same four Edge Function slugs: `orie-conference-scan`, `orie-conference-scheduler`, `orie-literature`, and `thesis-ai-draft`. The three interactive functions have JWT verification enabled; the scheduler has gateway JWT verification disabled and uses its own scheduled-tick authentication flow. **Do not reuse the scheduler endpoint as an admin command endpoint.** The existing ORIE Edge Function shared helper `supabase/functions/_shared/orie/edge.ts` provides a tested pattern for origin checks, bearer authentication, caller-JWT forwarding, and an `is_ocued_admin()` check before data access.

The existing `ocued_audit_log` is a database row-change audit table (old/new row snapshots); it is not automatically a suitable general-purpose command audit stream. The command gateway must not write directly to it or treat it as a generic log. A dedicated minimal command-event audit design should be tested before any write-capable tools are released.

The staging Supabase security advisor currently reports several callable `SECURITY DEFINER` functions for anon/authenticated roles. This is not, by itself, proof of an exploitable issue: some functions intentionally perform their own authorization or expose constrained public operations. Review each function's body, grants and intended caller before changing privileges. The new gateway will independently authenticate and authorize every request and will not expose raw database RPC execution.

## 3. Target architecture

```
Admin browser / supported ChatGPT MCP client
                |
                | authenticated command
                v
       OcuEd Intelligence Gateway
       (existing Supabase Edge Functions)
                |
       verify JWT + admin membership
       validate schema + allowlist
       enforce confirmation policy
       write audit event
                |
                v
       OcuEd capability adapters
       |         |          |
    safe RPCs  ORIE APIs  read-only diagnostics
       |         |          |
       +---------+----------+
                |
       Supabase RLS / guarded RPCs
```

The gateway is a thin orchestration layer. It must not become a general-purpose SQL endpoint, arbitrary HTTP proxy, shell, GitHub token proxy, or unrestricted browser automation service.

### Runtime placement

- Reuse the existing Supabase Edge Functions/Deno pattern for authenticated business operations.
- Reuse the current Cloudflare Worker only for static delivery or a thin route if required by the existing deployment configuration.
- Do not add Workers AI, paid model inference, paid storage, queues, or other billable products.
- Check current free-tier quotas and actual account usage before enabling any scheduled or high-volume feature. "Free tier" is not a promise of unlimited capacity.

## 4. Identity and authorization

Every request must:

1. Require a valid Supabase access token.
2. Resolve the user from the verified token; never trust a user ID supplied in the request body.
3. Call the existing server-side admin check (`is_ocued_admin()`) before reading admin data or executing a tool.
4. Reject anonymous users and students with a generic authorization error.
5. Apply the same RLS and guarded RPC rules as the existing application.
6. Validate each tool's arguments with a strict schema and reject unknown fields.
7. Apply request-size, rate and timeout limits.
8. Avoid logging access tokens, secrets, full student messages, thesis content, or other unnecessary personal data.

A model's tool call is never proof of authorization. Authorization is checked again by the gateway on every invocation.

## 5. Tool exposure policy

Tools are added in small, testable groups. Every tool has a stable name, description, JSON schema, permission classification, audit label, and tests.

### Tier A — read-only (first release)

- `ocued_get_dashboard_summary`: aggregate counts and operational status only.
- `ocued_list_pending_requests`: minimum fields needed for admin triage; do not return student contact details by default.
- `ocued_get_project_status`: stage/status metadata, not full thesis text.
- `ocued_list_conference_scan_status`: scan timestamps, source health and run outcomes.
- `ocued_get_publication_pipeline_status`: project/stage counts and blocking checklist status.
- `ocued_get_website_health`: configured service reachability and deployment metadata that is safe to disclose.

### Tier B — reversible or ordinary admin writes

Add only after Tier A security tests pass:

- Create/update a conference candidate through existing validation paths.
- Add an internal project note or draft.
- Update a permitted workflow status through existing guarded RPCs.
- Create a publication workspace through the existing admin-initiated workflow.
- Queue a review task without approving the underlying academic work.

### Tier C — always require explicit, fresh confirmation

- Void or otherwise alter financial records.
- Delete, archive, or bulk-change records.
- Export or disclose personal/student data.
- Publish student-visible content or send communications.
- Approve thesis stages, publication packages, references, or other academic outputs.
- Change authentication, permissions, RLS, secrets, or production configuration.
- Deploy or roll back production code/database changes.

Confirmation must identify the exact action and affected records. A previous general instruction such as "full authority" is not a substitute for confirmation of a high-impact operation.

### Never expose

- Arbitrary SQL execution.
- Supabase service-role or secret keys.
- Arbitrary URL fetch/proxy or unrestricted webhooks.
- Shell/terminal execution on production.
- Bulk download of student records.
- A tool that can bypass existing RLS or human academic approval.

## 6. ChatGPT / MCP compatibility

The gateway may expose a versioned MCP endpoint once the authentication and transport requirements for the target ChatGPT client are confirmed.

Requirements:

- Use a supported MCP transport and protocol version.
- Provide a documented authentication flow (OAuth where the client requires it).
- Bind the authenticated principal to a Supabase user and re-check admin status on every tool call.
- Do not put a long-lived Supabase JWT or secret in a public URL, browser bundle, or static configuration.
- Do not weaken authentication to make a connector test pass.
- Keep the tool schemas provider-neutral so the same capability layer can later serve a supported ChatGPT connector or another authorized MCP client.

The MCP endpoint is not considered released until a real supported ChatGPT client completes authentication, calls a read-only tool, is denied as a non-admin, and produces an audit record. If the user's ChatGPT plan/client does not support the connector, the integration remains prepared but inactive; no API billing is introduced.

## 7. Model and zero-cost policy

- The command layer and tools must work without a model.
- No OpenAI API integration is permitted under the current budget.
- No paid Gemini API usage is permitted. A consumer Gemini subscription must not be treated as API credits.
- An existing provider may be used only if its applicable terms and a genuinely free quota are verified, with explicit admin opt-in and a hard disable path.
- Provider failure must not block manual workflows.
- Do not send identifiable student information or confidential thesis content to an external consumer AI.
- Do not add telemetry or analytics that creates a new paid dependency.

If no compliant free inference route exists, the system operates as authenticated command tools plus manual actions; it does not silently call a paid service.

## 8. Audit events

For each tool call, record only what is necessary:

- authenticated admin user ID;
- stable tool name and version;
- timestamp;
- target record identifiers where applicable;
- action classification (read, write, critical);
- confirmation reference for critical actions;
- success/failure and a safe error code.

Do not store access tokens, API keys, full prompts, full thesis text, student message bodies, or other sensitive payloads in the audit log. Prefer an append-only audit mechanism and ensure the log itself is admin-only.

## 9. Delivery sequence

1. **Inventory and threat model:** map existing RPCs, RLS policies, admin check, Edge Function patterns, Cloudflare routing and free-tier limits. No production changes.
2. **Read-only gateway:** implement authentication, admin verification, strict tool registry, safe errors, audit events and Tier A tools.
3. **Automated security tests:** anonymous denial, student denial, admin success, malformed arguments, replay/confirmation expiry, rate limits, data minimisation, and no-secret leakage.
4. **MCP adapter:** add protocol transport and the client-supported OAuth flow only after verifying the ChatGPT connector requirements.
5. **Admin UI:** add a responsive admin-only command panel; it must remain useful without an LLM and must call the same gateway.
6. **Write tools:** add Tier B one by one, with regression tests.
7. **Critical operations:** add explicit confirmation UI and independent server-side checks; never auto-approve academic work or deploy production from an unconfirmed natural-language instruction.
8. **Release:** staging first, verify logs and RLS, then request approval for production deployment.

## 10. Release acceptance criteria

- Zero new paid services, API usage, subscriptions, licenses, or automatic billing.
- No production database migration required for the initial read-only release unless an audited append-only log cannot safely use existing infrastructure; any proposed migration must be reviewed separately.
- Anonymous and student users cannot invoke admin tools, even by calling endpoints directly.
- Every admin tool re-checks authorization server-side.
- No arbitrary SQL, shell, URL proxy, or secret exposure.
- Read-only responses are minimized and do not expose student contact details by default.
- High-impact operations require explicit, scoped, fresh confirmation.
- Existing website, ORIE, thesis, publication, conference, and manual workflows continue when the model is disabled.
- Tests pass and staging verification is documented before production deployment.
- A ChatGPT connection is described as active only after a real supported client authentication and end-to-end test.

## 11. Read-only gateway v1 — implemented in the feature branch

The first gateway implementation is present at `supabase/functions/ocued-intelligence/` and is deployed as `ocued-intelligence` version 2 to **OcuEd-Staging** (`wkmzwmhwmbzmztktnuhq`) only. Supabase reports the function as `ACTIVE` with `verify_jwt=true`. OcuEd-Production is unchanged.

Endpoint contract: authenticated `POST` with a JSON body containing exactly one field, `action`, and one of:

- `dashboard_summary` — aggregate totals and bounded status breakdowns for thesis requests, production projects/stages, publications, and thesis-selection cases.
- `conference_scan_status` — enabled source counts, discoveries, conferences awaiting approval, recent scan metadata, and recent scheduled scan metadata. It does not query the scheduler tick ledger, whose table privileges are intentionally revoked.
- `publication_pipeline_status` — aggregate project, publication, and stage counts/statuses.

The function uses a function-local copy of the tested `adminGate` helper at `supabase/functions/ocued-intelligence/_shared/orie/edge.ts`, forwards the caller JWT, checks `is_ocued_admin()` before queries, uses existing RLS, caps request bodies at 4 KB, rejects unknown fields/actions, returns generic database errors, and sets `Cache-Control: no-store`. It has no write action, no arbitrary RPC/SQL, no AI provider, and no service-role key.

Tests are in `tests/production/ocued_intelligence_gateway_test.ts` and are wired into `.github/workflows/orie-regression.yml`. They cover anonymous denial, non-admin denial, unknown action/extra field rejection, oversized bodies, an admin aggregate response, and generic flat database-read failure responses. The ORIE regression and PostgreSQL regression workflows passed for the preceding gateway implementation. The latest helper-bundling path adjustment has a fresh CI run pending.

### Admin dashboard connection — implemented in the feature branch

The Admin Command Centre overview now includes an OcuEd Intelligence panel backed by `assets/js/intelligence.js`. It uses the signed-in Supabase browser client, which forwards the current user's JWT to the `ocued-intelligence` Edge Function. The panel requests all three allowlisted actions in parallel and renders aggregate dashboard counts, conference scan metadata, and publication pipeline statuses. It contains no write controls and never renders manuscript text or student contact fields.

The UI is guarded by the existing admin state, while the Edge Function independently rechecks the caller JWT and `is_ocued_admin()` for every action. A non-admin cannot gain access by calling the endpoint directly. The browser code follows the existing `SUPABASE_URL` environment selection: the panel can connect only when the page is served from the staging environment that points to OcuEd-Staging. It deliberately does not redirect a production page to the staging project.

The admin sidebar regression now asserts the panel exists and is labelled read-only/admin-only. CI also runs `node --check assets/js/intelligence.js`.

**Deployment boundary:** the Edge Function v2 is already deployed to staging, but this frontend integration is only committed to the feature branch until its CI and staging-browser test pass. No Cloudflare frontend deployment, production change, migration, or data write is included yet.

### Remaining staging verification

1. Invoke the deployed endpoint with no JWT and confirm the Supabase gateway rejects the request.
2. Invoke with a signed-in non-admin user and confirm `is_ocued_admin()` denies access before any data query.
3. Invoke with an admin session and test all three read-only actions; confirm existing RLS permits the intended aggregates and no revoked scheduler ledger is queried.
4. Verify browser-origin/CORS configuration for the deployed staging URL. The Supabase deployment is active with `verify_jwt=true`; a full admin end-to-end test still requires an authenticated staging admin session.

Production deployment remains a separate explicit approval.

No database migration is required for this read-only v1. Do not apply migrations, alter live data, enable a provider, or deploy to production as part of this phase.
