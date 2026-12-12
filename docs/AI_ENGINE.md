# OcuEd — Thesis Production AI engine

The AI engine helps **OcuEd administrators** draft thesis stages. It never talks to students, never
approves anything and never publishes anything. Every output is an unapproved version that a qualified
person must check and approve in the admin workspace.

## Components

| Path | Role |
|---|---|
| `supabase/functions/_shared/thesis_production.ts` | Provider-neutral core: the 8-stage catalogue, `AIProvider` interface, system prompt (integrity rules), prompt builder, automated draft checks. |
| `supabase/functions/_shared/providers/anthropic.ts` | Claude adapter (official `@anthropic-ai/sdk` 1.20.0). |
| `supabase/functions/_shared/providers/index.ts` | Provider registry, selected by `OCUED_AI_PROVIDER`. |
| `supabase/functions/thesis-ai-draft/handler.ts` | Request handler: auth, admin check, context loading, provider call, saving the version. |
| `supabase/functions/thesis-ai-draft/index.ts` | Deno entry point (`Deno.serve`). |
| `supabase/functions/thesis-ai-draft/deno.json` | Import map pinning the SDK versions. |

## Request flow

1. Admin clicks **Generate AI draft** (after a cost confirmation). The browser calls
   `client.functions.invoke('thesis-ai-draft', { body: { stage_id, instructions, reopen } })` with the admin's session.
2. The function rejects anything that is not `POST`, not from an allowed origin, or has no Bearer token.
3. It creates a Supabase client **with the caller's JWT** (anon key + user token, no service-role key) and calls
   `is_ocued_admin()`. Non-admins get 403 **before any AI call** (no cost).
4. It loads, under RLS: the stage (409 if approved, unless `reopen: true`), the project, the request's service type and
   requirements, approved earlier stages, and **verified** references only.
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
| `ANTHROPIC_API_KEY` | Yes | — | Set with `supabase secrets set`. Never commit it. |
| `OCUED_AI_PROVIDER` | No | `anthropic` | Only `anthropic` exists today. |
| `OCUED_AI_MODEL` | No | `claude-opus-5-5` | Any Claude model ID available to the account. |
| `OCUED_AI_EFFORT` | No | `high` | `low`, `medium`, `high`, `xhigh`, `max`. Lower is faster and cheaper. |
| `OCUED_ALLOWED_ORIGINS` | Yes for browsers | — | Comma-separated, e.g. `https://ocued.example`. Requests from other origins are refused. |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Provided by Supabase | — | Injected automatically into Edge Functions. |

The Claude request uses streaming (`finalMessage()`), adaptive thinking, the configured effort, `max_tokens` 64,000,
and server-side refusal fallbacks (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`). Refusals and
output-limit cut-offs are reported to the admin and nothing is saved.

## Cost (requires approval before enabling)

The AI engine uses a **paid** API, billed per token to whoever owns the API key. At list price for Claude Opus 5.5
($4 per million input tokens, $20 per million output tokens, as of the date of this document — check the current
Anthropic pricing page) an estimated draft with ~15,000 input tokens and 5,000–20,000 output tokens (including
thinking) costs roughly **US$0.16–0.46**; the worst case at the 64,000-token output limit is about US$1.35.
These are estimates, not measurements. Set a monthly spend limit in the Anthropic Console before enabling the key.

## Adding another provider

Implement `AIProvider` (`name`, `model`, `generate(req) → { text, provider, model, stopReason, usage }`) in a new
file in `_shared/providers/`, map its errors to `ProviderError` kinds (`config`, `upstream`, `refused`, `truncated`,
`empty`), and add it to `REGISTRY` in `providers/index.ts`. Nothing else changes. **Only the Claude adapter is
implemented and type-checked; no other provider has been written or tested.**

## Known limitations

- **Not yet run against the live API**: the adapter is type-checked against the SDK's types, and the handler is
  unit-tested with a fake provider, but no real Claude call has been made from this repository.
- **Edge Function time limit**: long, high-effort drafts may exceed the Supabase Edge Function wall-clock limit on
  the project's plan. If that happens, lower `OCUED_AI_EFFORT`, narrow the brief, or move generation to a
  background job.
- Manual versions get the server's placeholder count but not the DOI/PMID checks (those run in the Edge Function).
