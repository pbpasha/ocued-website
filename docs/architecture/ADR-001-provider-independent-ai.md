# ADR-001: Provider-independent AI and workflow continuity

- **Status:** Accepted
- **Date:** 2026-12-15
- **Decision owners:** OcuEd maintainers

## Context

OcuEd is an ophthalmology education and research platform, not an application tied to one language model. AI services, pricing, availability, terms, privacy controls and model quality can change. OcuEd must remain usable when an AI provider is unavailable, unaffordable, unsuitable, removed or deliberately disabled.

## Decision

The OcuEd thesis-production workflow is provider-independent and AI-optional.

1. **The workflow is the source of truth.** Projects, eight production stages, briefs, manual drafts, versions, review decisions, approvals and delivery are owned by OcuEd and its database. They must not depend on a model SDK or provider account.
2. **Manual mode is a first-class mode.** An administrator must be able to create, edit, version, review, approve and deliver work with every AI provider disabled or absent.
3. **Providers are replaceable adapters.** A provider implements the shared `AIProvider` contract in `supabase/functions/_shared/thesis_production.ts` and is registered explicitly. Provider-specific SDKs, prompts, request formats, credentials, timeouts and error mapping stay inside that adapter.
4. **No implicit provider.** No provider is selected by default. An administrator must configure a registered provider and explicitly opt in for each external AI request. Disabling or removing a provider must not affect manual work or stored projects and versions.
5. **Provider switching must not migrate workflow data.** Switching providers must preserve stage keys, project IDs, version records, review history and approval state. Provider/model metadata may be recorded for provenance, but provider-specific response formats must not leak into the workflow schema.
6. **Academic safeguards are provider-neutral.** Verified-reference-only citation rules, data minimisation, automated checks, human review and explicit approval apply regardless of provider. Automated checks never certify scientific correctness.
7. **Cost and privacy are explicit.** No paid provider, subscription, API key or automatic billing is enabled by default. Before enabling a provider, an administrator must review its cost, quotas, data-use terms, retention and the exact information sent to it. Never send student identifiers or unnecessary personal information.
8. **Failure is contained.** Provider timeout, quota exhaustion, invalid credentials, model retirement or provider removal may fail only the AI-draft action. The UI must explain the failure and keep manual editing and all other project functions available.

## Required acceptance tests

A release satisfies this decision only when tests demonstrate:

- The full eight-stage project workflow and manual version/review path work with no provider configured.
- An unset/disabled provider causes no external call and does not read thesis-stage data for AI generation.
- An unknown or removed provider fails with a clear configuration error, without damaging project data.
- A fake provider can exercise generation through the common contract without changing the handler or workflow.
- Provider errors do not create partial or approved versions.
- Every AI draft is stored as unapproved and requires the existing human review/approval action.
- Switching or removing a provider does not alter existing projects, versions, approvals or student-facing request tracking.

## Implementation map

- Shared contract and stage catalogue: `supabase/functions/_shared/thesis_production.ts`
- Explicit provider registry: `supabase/functions/_shared/providers/index.ts`
- Admin-only, RLS-scoped generation: `supabase/functions/thesis-ai-draft/handler.ts`
- Manual and AI draft versioning: Thesis Production UI and `production_versions`
- Automated regression coverage: `tests/production/production_core.test.mjs` and `tests/production/edge_function_e2e.mjs`

## Consequences

- OcuEd can operate indefinitely in manual-only mode.
- Gemini may be added later as one adapter, not as the architecture.
- Another provider can replace or coexist with Gemini without rewriting the thesis workflow.
- Provider integrations require separate security, privacy, cost and academic-integrity review.
