# OcuEd Thesis Intelligence (Ophthalmology Research Intelligence Engine) — readiness

This is a placeholder for a future product. **Nothing here is switched on.** No paid AI service is called unless an
administrator deploys and configures it with your approval.

## What already exists and can be reused

| Building block | Where | State |
|---|---|---|
| Provider-neutral AI interface (`AIProvider`), prompt builder, integrity rules, draft checks | `supabase/functions/_shared/thesis_production.ts` | Ready, tested without any AI call |
| Provider registry (add a provider in one file) | `supabase/functions/_shared/providers/index.ts` | Only `anthropic` registered |
| Admin-only Edge Function with server-side `is_ocued_admin()` check | `supabase/functions/thesis-ai-draft/` | **Not deployed / not configured** unless you did steps 7–10 of `docs/DEPLOY_BROWSER.md` |
| Human review at every stage (immutable versions, approve / request changes) | migration 003, admin page **Thesis Production** | Live after the deploy |
| Verified-reference list per project | `production_references` | Live after the deploy |
| Audit trail | `ocued_audit_log` (migration 002), shown in the Command Centre | Live after the deploy |

## Rules any future engine must keep

1. Admin-only. Students submit requests and messages; they never call AI or production tools.
2. Every output is an unapproved draft. A qualified person reviews and approves each stage; nothing is delivered
   to a student automatically.
3. No invented references, data or results; cite only verified references.
4. No student personal data in prompts.
5. Off by default. Turning it on needs: an API key stored as a Supabase secret (never in the page or the repository),
   a spend limit at the provider, and your written approval of the cost (`docs/AI_ENGINE.md`, "Cost").

## Possible next modules (not built)

Literature search assistant (PubMed / Crossref lookups to *suggest* references for admin verification), sample-size
calculators, statistics plan templates, and a de-identified case library. Each would follow the rules above.

## Conference Intelligence (designed, not built)

The first ORIE module, Conference Intelligence, is designed in `docs/ORIE_CONFERENCE_INTELLIGENCE.md` (Phase 1:
inspection, architecture, draft schema tested locally only). It follows the rules above: discovery is admin-only,
nothing is published without an administrator's approval, and AI is optional and off.
