# OcuEd — Ocular Education & Research

Thesis support and learning platform for MS/DNB ophthalmology residents. A single-page site (`index.html`) on Supabase
(Auth, PostgreSQL with Row Level Security, one Edge Function).

| Document | Contents |
|---|---|
| [docs/OCUED_BRAIN_REPLICATION.md](docs/OCUED_BRAIN_REPLICATION.md) | Portable project brain, account replication and new-account startup protocol |\n| [docs/OCUED_ADMIN_ACCOUNT_HANDOVER.md](docs/OCUED_ADMIN_ACCOUNT_HANDOVER.md) | Secure second administrator onboarding and access revocation |\n| [docs/OCUED_NEW_ACCOUNT_QUICKSTART.md](docs/OCUED_NEW_ACCOUNT_QUICKSTART.md) | Copy/paste quickstart for a new ChatGPT account |\n| [PROJECT_STATE.md](PROJECT_STATE.md) | **Current evidence-based project checkpoint — read first when resuming work** |
| [TASK_QUEUE.md](TASK_QUEUE.md) | **Prioritised implementation queue and approval gates** |
| [CHANGELOG.md](CHANGELOG.md) | Development batches and verified changes |
| [docs/MASTER_AGENT_OPERATIONS.md](docs/MASTER_AGENT_OPERATIONS.md) | Master Agent lifecycle, safe worker scope, zero-cost architecture and chat recovery |
| [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md) | Homepage, student/admin sign-in, Supabase Auth settings to check |
| [docs/BRAND.md](docs/BRAND.md) | Brand colours, accessibility rules, logo asset pipeline |
| [docs/RESEARCH_ENGINE.md](docs/RESEARCH_ENGINE.md) | Future Thesis Intelligence engine: what exists, rules, off by default |
| [docs/orie/ARCHITECTURE.md](docs/orie/ARCHITECTURE.md) | ORIE (Research Intelligence Engine): literature search, reference verification, evidence library, research workspace, conference intelligence; decisions and limits |
| [docs/orie/CONFERENCE_SOURCE_REGISTRY.md](docs/orie/CONFERENCE_SOURCE_REGISTRY.md) | Official conference-source candidates, source-review checklist and onboarding safeguards |
| [docs/orie/ORIE-RVP-001.md](docs/orie/ORIE-RVP-001.md) | ORIE-RVP-001 v1.0, the reference verification protocol used by Thesis AI and Publication Studio |
| [docs/orie/DEPLOY_ORIE.md](docs/orie/DEPLOY_ORIE.md) | Deploying and rolling back ORIE (separate from the core deploy; not yet applied) |
| [docs/ORIE_CONFERENCE_INTELLIGENCE.md](docs/ORIE_CONFERENCE_INTELLIGENCE.md) | ORIE Conference Intelligence: Phase 1 design (now implemented as migration 008) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture, database schema, RPCs, student and admin workflows |
| [docs/SECURITY.md](docs/SECURITY.md) | Security review (F1–F14), RLS model, open items needing the live database |
| [docs/MIGRATIONS.md](docs/MIGRATIONS.md) | How to apply the SQL migrations safely |
| [docs/AI_ENGINE.md](docs/AI_ENGINE.md) | Thesis Production AI engine, configuration, cost |
| [docs/TESTING.md](docs/TESTING.md) | Test suites and how to run them |
| [PROJECT_HANDOVER.md](PROJECT_HANDOVER.md) | Historical handover; use PROJECT_STATE.md for current state |
| [docs/DEPLOY_BROWSER.md](docs/DEPLOY_BROWSER.md) | Step-by-step deployment from a browser (no Termux) |
| [docs/INDEPENDENT_SETUP.md](docs/INDEPENDENT_SETUP.md) | Setup from scratch, backups, recovery, costs, maintenance |
| [docs/DEPLOY_TERMUX.md](docs/DEPLOY_TERMUX.md) | The few tasks that need a terminal (downloadable backup) |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Environment, deployment checklist, known limitations, roadmap |
| [OcuEd_PROJECT_LOG.md](OcuEd_PROJECT_LOG.md) | Development log and checkpoints |

Quick test run (developer machine):

```
(cd tests/admin-sidebar && npm ci)
DENO=/path/to/deno tests/run_all.sh
```
