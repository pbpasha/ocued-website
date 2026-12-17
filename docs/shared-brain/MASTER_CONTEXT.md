# OcuEd Shared Brain — Master Context

**Purpose:** Give any authorised ChatGPT account or human collaborator a reliable, maintainable understanding of OcuEd without depending on private ChatGPT conversation history.

**Repository:** `pbpasha/ocued-website`  
**Product:** OcuEd — Ocular Education & Research  
**Audience:** MS/DNB ophthalmology residents and the OcuEd administrative/research team.  
**Brand:** Navy `#0B2D4D`, teal `#00A79D`, blue `#08A0E9`. Tagline: “Learn. Research. Connect. Advance.”

## 1. Mission and product boundaries

OcuEd is an ophthalmology education, thesis-support and research-workflow platform. Educational content should remain free. Thesis/research support and workshops may be paid services.

The website has distinct public/student and admin-only areas. Students may register, manage their own profile, submit thesis requests, receive permitted updates/messages and access published educational content. Admin-only tools must remain inaccessible to students at the database/API level, not merely hidden in the UI.

## 2. Architecture

The documented architecture is a browser-based single-page application (`index.html`) using Supabase JS, Supabase Auth, PostgreSQL, Row Level Security, database functions/RPCs and Supabase Edge Functions. Cloudflare hosts/deploys the web experience. GitHub is the source of truth for code and technical documentation.

Core principles:
- PostgreSQL grants, RLS, triggers and server-side RPC checks enforce authorisation.
- Front-end visibility is never a security boundary.
- Never expose Supabase service-role keys, API secrets, credentials, student records or private datasets in browser code, Git, logs or shared project files.
- Preserve existing student and thesis-request data. Back up and inspect before database changes.
- Treat production and staging as separate environments; verify the target before every operation.
- Use migrations in documented order and the repository's preflight/deploy/verify/rollback procedures. Never improvise a production SQL change.

## 3. Major modules

### Student-facing
- Public welcome and authentication.
- Student profile.
- Thesis request submission and status/quotation updates.
- Permitted student messages and progress updates.
- Published conferences, digest and quizzes.
- Student pages must not expose admin production workspaces, internal notes, answer keys or other students' records.

### Admin Command Centre
- Dashboard and thesis request management.
- Thesis updates and student messages.
- Payments with auditability; void mistakes rather than deleting financial history.
- Quiz, digest and conference content management.
- Admin-only Thesis Production and research tools.

### Thesis Production
The documented core workflow has eight stages:
1. Thesis setup and research protocol.
2. Research question, aims and objectives.
3. Literature review.
4. Methodology.
5. Sample size and statistical analysis.
6. Results, tables and interpretation.
7. Discussion and conclusion.
8. Final thesis compilation and formatting.

Versions are immutable; corrections create new versions. Human review/attestation is required for approval. Placeholder checks and reference verification are mandatory. Students do not access internal production drafts by default; only explicitly published updates are shared.

### ORIE — Ophthalmology Research Intelligence Engine
ORIE is ADMIN-ONLY. It is a research intelligence/workflow module, not a student-facing chatbot. Its documented capabilities include literature search, provenance, reference verification using ORIE-RVP-001, evidence library, research workspace, and conference intelligence.

Important integrity rules:
- Never fabricate citations, DOI/PMID, journal details, study findings, statistics or academic claims.
- Distinguish verified, unverified, conflicting, retracted and unsupported information.
- Preserve source provenance and verification history.
- External-source retrieval must use approved safe-fetch controls and source policies.
- Only verified eligible references may flow into downstream thesis/publication workflows.
- Conference ingestion requires approved official sources, evidence, deduplication and human review before publication.
- ORIE must remain admin-only.

### Thesis selection and research production
The repository's migration documentation describes an admin-only thesis selection workspace for PICO, objectives, design, feasibility and statistical planning. Figures/tables, statistics and research-table workspaces are also documented as admin-only. Their live deployment status must be independently checked before claiming availability.

### Publication Studio
Build publication packages from approved thesis content, use verified references, confirm journal instructions, retain checklists and human approval. OcuEd must not submit manuscripts to journals automatically; a human author performs submission.

## 4. AI and budget policy

Standing product constraint: **₹0 additional development/runtime budget unless the owner explicitly changes it.** Do not assume paid APIs, subscriptions, licences, upgrades or external services are approved.

AI provider independence is required. AI is optional, replaceable and disabled by default unless explicitly approved and safely configured. Existing repository documentation states that no AI provider is installed and AI drafting is off. Do not enable an AI provider, incur API costs or send student data to an external model without explicit owner approval.

Rule-based workflows and free public research APIs are preferred where appropriate. AI output, if ever enabled, is an unapproved draft only; human review remains mandatory.

## 5. Security, privacy and governance

- Each human/ChatGPT account must use its own identity and separately authorised GitHub/Supabase/Cloudflare access.
- Never share login credentials or private keys between accounts.
- Give collaborators only the permissions they need, but the owner may authorise equal development access.
- Do not place student personal data, thesis datasets, patient images, credentials or secrets in the shared knowledge base.
- Patient data must be de-identified and consent/licensing checks satisfied before any figure or dataset workflow.
- Production database changes and deployments require preflight, backup, explicit target confirmation, verification and rollback readiness.
- Keep an auditable record of changes and decisions.

## 6. How to use this knowledge base

Read, in order:
1. `docs/shared-brain/OPERATING_RULES.md`
2. `docs/shared-brain/CURRENT_STATE.md`
3. `PROJECT_HANDOVER.md`
4. `OcuEd_PROJECT_LOG.md`
5. `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/MIGRATIONS.md`
6. `docs/orie/ARCHITECTURE.md`, `docs/orie/ORIE-RVP-001.md`
7. Relevant module and deployment documents linked in `README.md`.

Repository documents are the primary evidence. A conversation summary is context, not proof that code is deployed. Check current branches, commits, pull requests, live environments and test results before stating a feature is complete.

## 7. Known project context from owner decisions

- OcuEd is intended to be developed and operated collaboratively by the owner and a trusted friend.
- The two ChatGPT accounts should have equivalent project knowledge and independently authorised development access.
- Shared project knowledge must live in repository documentation and/or a shared ChatGPT Project, not only in either account's private memory.
- The owner prefers Android/mobile-friendly, step-by-step instructions and minimal manual work.
- Do not ask the owner to repeat information already available in current repository documentation or verified project history.
