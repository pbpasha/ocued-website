# OcuEd — Thesis Production AI engine

> **External thesis AI is disabled by OcuEd data policy.** The provider registry is intentionally empty. Setting
> `OCUED_AI_PROVIDER` cannot enable a provider; the request fails closed. Thesis stages, approved chapters,
> request requirements, statistics and manuscript content must not be sent to external models. The provider-neutral
> `AIProvider` interface remains for future local or separately reviewed non-sensitive integrations.

The AI engine helps **OcuEd administrators** draft thesis stages. It never talks to students, never
approves anything and never publishes anything. Every output is an unapproved version that a qualified
person must check and approve in the admin workspace.

## Components

| Path | Role |
|---|---|
| `supabase/functions/_shared/thesis_production.ts` | Provider-neutral core: the 8-stage catalogue, `AIProvider` interface, system prompt (integrity rules), prompt builder, automated draft checks. |
| `supabase/functions/_shared/providers/index.ts` | Intentionally empty external-provider registry under the current data policy. |
| `supabase/functions/thesis-ai-draft/handler.ts` | Request handler: auth, admin check, context loading, provider call, saving the version. |
| `supabase/functions/thesis-ai-draft/index.ts` | Deno entry point (`Deno.serve`). |
| `supabase/functions/thesis-ai-draft/deno.json` | Import map pinning the Supabase SDK version (no AI SDK). |

## Current request policy (2026-12-18)

1. The Edge Function verifies the caller and administrator permission.
2. `orie-ai` status reports `enabled: false`, no providers and `external_requests_blocked: true`. Every
   `run` or `speak` action returns 503 `data_policy_blocked` before usage accounting or provider access.
3. `thesis-ai-draft` retains the provider-neutral drafting core, but the external provider registry is empty.
   Even if `OCUED_AI_PROVIDER=orie` is present, no provider is selected and no request is sent.
4. No student, thesis, chapter, statistical-result or manuscript content may be transmitted to an external model.
   Do not add an environment-variable bypass. Any future non-sensitive integration requires a separately reviewed
   server-enforced data boundary and an explicit owner decision.

The UI may still expose legacy AI controls, but the server is authoritative and refuses external requests. Manual
thesis production, ORIE literature search, reference verification and deterministic statistics remain available.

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

## Configuration

No provider secret or `OCUED_AI_PROVIDER` value can activate external thesis AI while the registry is empty.
Do not add provider keys or change this policy as a routine setup step. Supabase-injected URL and publishable-key
configuration continues to be used only for caller-JWT database access.

Deployment bundles must be regenerated from source and checked for parity before any reviewed staging deployment.
Production must never receive a worker or provider change through this documentation.

## Adding a provider (future, needs approval)

Implement `AIProvider` (`name`, `model`, `generate(req) → { text, provider, model, stopReason, usage }`) in a new
file in `_shared/providers/`, map its errors to `ProviderError` kinds (`config`, `upstream`, `refused`, `truncated`,
`empty`; `disabled` is used by the registry), and add it to `REGISTRY` in `providers/index.ts`. Nothing else changes.
Before adding one, get approval for its cost (OcuEd's policy is zero cost: no paid API) and for what data it
receives. Provider-specific settings (model, timeouts, keys) belong in its own file and its own secrets.

## Known limitations

- External provider calls are currently blocked by policy. Fake-provider unit tests validate the provider-neutral core only; they do not authorize or exercise live model access.\n