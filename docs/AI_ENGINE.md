# OcuEd — Thesis Production AI engine

> **AI is optional and OFF by default.** Unless an administrator deliberately sets `OCUED_AI_PROVIDER` to a
> configured provider, the function refuses with 503 `disabled` before reading any data or contacting any provider,
> and no API key is needed. Each request must also carry an explicit `ai_opt_in: true` from an admin action. The rest
> of OcuEd — including ORIE literature search, reference verification and conference intelligence — does not use AI
> and works fully with Thesis AI disabled. The engine is provider-independent (`AIProvider` interface) and **no
> provider is installed**: no AI SDK, adapter or API key is part of OcuEd (zero-cost policy). A future provider must
> be approved first (see "Adding a provider").

## Foundational architecture decision

OcuEd is **provider-independent and AI-optional**. The production workflow belongs to OcuEd, not to Gemini, Anthropic, OpenAI or any other model provider. The complete project lifecycle must continue in manual-only mode if no provider is configured, a provider is unavailable, or every provider is removed.

- Projects, the eight stage keys, briefs, manual drafts, version history, reviews, approvals and delivery remain provider-neutral OcuEd data.
- Providers are isolated adapters implementing the shared `AIProvider` contract. Provider SDKs, credentials, API formats and error handling stay inside their adapter.
- There is no default provider. Enabling a provider requires an explicit administrator configuration and a per-request opt-in.
- Provider switching/removal must not require a database migration or alter existing projects, versions, review history or approvals.
- Provider failures may fail only the AI-draft action; manual edit, review and all non-AI features must remain available.
- Human review and approval, verified-reference restrictions and data minimisation apply to every provider.
- No paid service or automatic billing is enabled by default. Review price, quotas, retention and data-use terms before enabling any provider.

The accepted architecture decision and release acceptance tests are recorded in [ADR-001: Provider-independent AI and workflow continuity](architecture/ADR-001-provider-independent-ai.md).

For the temporary zero-cost operating mode, keep AI disabled and use Manual Edit / Review / Approval. Research and reference verification remain separate, provider-neutral ORIE functions. An administrator may use an existing consumer AI subscription manually outside OcuEd, but must independently verify all output and must not paste student identifiers or confidential data into an external consumer service.

The AI engine helps **OcuEd administrators** draft thesis stages. It never talks to students, never
approves anything and never publishes anything. Every output is an unapproved version that a qualified
person must check and approve in the admin workspace.

## Components

| Path | Role |
|---|---|
| `supabase/functions/_shared/thesis_production.ts` | Provider-neutral core: the 8-stage catalogue, `AIProvider` interface, system prompt (integrity rules), prompt builder, automated draft checks. |
| `supabase/functions/_shared/providers/index.ts` | Provider registry, selected by `OCUED_AI_PROVIDER`; no default provider (unset, `disabled`, `none`, `off` = disabled). |
| `supabase/functions/thesis-ai-draft/handler.ts` | Request handler: auth, admin check, context loading, provider call, saving the version. |
| `supabase/functions/thesis-ai-draft/index.ts` | Deno entry point (`Deno.serve`). |
| `supabase/functions/thesis-ai-draft/deno.json` | Import map pinning the Supabase SDK version (no AI SDK). |

## Request flow

1. Admin clicks **Generate AI draft** (after a confirmation that AI is optional and may cost money). The browser calls
   `client.functions.invoke('thesis-ai-draft', { body: { stage_id, instructions, reopen, ai_opt_in: true } })` with the
   admin's session.
2. The function rejects anything that is not `POST`, not from an allowed origin, or has no Bearer token.
3. It creates a Supabase client **with the caller's JWT** (anon key + user token, no service-role key) and calls
   `is_ocued_admin()`. Non-admins get 403 **before any AI call** (no cost).
   If AI is not enabled (`OCUED_AI_PROVIDER` unset or `disabled`/`none`/`off`), it returns 503 `kind: 'disabled'`
   here, before reading any data. A body without `ai_opt_in: true` gets 400 `kind: 'opt_in'`.
4. It loads, under RLS: the stage (409 if approved, unless `reopen: true`), the project, the request's service type and
   requirements, approved earlier stages, and **only the references that are ORIE-eligible now**
   (`orie_eligible_project_references`: linked to an ORIE reference VERIFIED under ORIE-RVP-001, current, no
   retraction or correction; see `docs/orie/ORIE-RVP-001.md`). If ORIE is unavailable the function returns 503
   (`kind: 'orie'`) and generates nothing; the legacy note-based `verification_status` is not used.
5. It builds the prompt. **No student name, email, phone or institution is sent.** The request's free-text
   requirements are sent, so admins should keep personal details out of that field and out of stage briefs.
6. It calls the provider; then runs `validateDraft()` and inserts a new `production_versions` row with `source = 'ai'`.
   The database trigger assigns the version number and recounts placeholders on the server.
7. The admin reviews the draft and approves it, or requests changes, through `prod_review_version()`.

## Integrity rules (system prompt)

- Never invent references, DOIs, PMIDs, authors, study results, patient data or statistics.
- Cite only the verified references supplied; otherwise write `[citation needed]`.
- Where facts or data are missing, write `[data needed: …]`.
- End with a **"For the reviewer"** section listing assumptions and items to verify.

## Automated checks (`validateDraft`)

| Check | Effect |
|---|---|
| Placeholders (`[citation needed]`, `[data needed: …]`, `XX`, `???`, `<<…>>`, …) | Counted on the server too; **approval blocked** until resolved. |
| DOI or PMID not in the verified list | `checks_blocking = true`; **approval blocked**. Treated as possibly fabricated. |
| Author–year mentions, numeric/statistical statements | Listed as warnings for the reviewer. |
| Missing "For the reviewer" section | Warning. |

`validated` is always `false`: the checks are automated only. They do not establish that a draft is correct.

## Configuration (Edge Function secrets)

| Variable | Required | Default | Notes |
|---|---|---|---|
| `OCUED_AI_PROVIDER` | No | *(unset = AI disabled)* | Leave unset. No provider is installed, so any other value is refused (503 `config`, after the admin check, nothing sent). `disabled`, `none`, `off` or empty keep AI off. |
| `OCUED_ALLOWED_ORIGINS` | Yes for browsers | — | Comma-separated, e.g. `https://ocued.example`. Requests from other origins are refused. |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` or `SUPABASE_PUBLISHABLE_KEYS` | Provided by Supabase | — | Injected automatically. If neither key is present, set `OCUED_SUPABASE_PUBLISHABLE_KEY` to the project's `sb_publishable_…` key (the same public key as in `index.html`). The service-role / secret key is never used. |

Deployment: paste the single-file build `deploy/edge-function/thesis-ai-draft/index.ts` into the dashboard editor
(generated by `deploy/build_edge_function.sh`), or `supabase functions deploy thesis-ai-draft` from a computer.
Keep **Verify JWT** on (Supabase's default): it validates both the legacy and the new asymmetric signing keys.
It is not the only check: the function also verifies the caller's login and admin rights itself. A 401 in the page
means the login expired: log out and in again.

## Cost

None. No AI provider is installed, so Thesis AI makes no external AI call and needs no paid account or key.

## Adding a provider (future, needs approval)

Implement `AIProvider` (`name`, `model`, `generate(req) → { text, provider, model, stopReason, usage }`) in a new
file in `_shared/providers/`, map its errors to `ProviderError` kinds (`config`, `upstream`, `refused`, `truncated`,
`empty`; `disabled` is used by the registry), and add it to `REGISTRY` in `providers/index.ts`. Nothing else changes.
Before adding one, get approval for its cost (OcuEd's policy is zero cost: no paid API) and for what data it
receives. Provider-specific settings (model, timeouts, keys) belong in its own file and its own secrets.

## Known limitations

- No AI provider is installed: **Generate AI draft** always answers that AI drafting is disabled. The prompt
  builder, draft checks and saving path are tested with a fake provider (`tests/production/production_core.test.mjs`);
  the real Deno entry point is tested up to the provider step (`tests/production/edge_function_e2e.mjs`).
- Manual versions get the server's placeholder count but not the DOI/PMID checks (those run in the Edge Function).
