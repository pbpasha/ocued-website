# OcuEd — Ocular Education & Research

Thesis support and learning platform for MS/DNB ophthalmology residents. A single-page site (`index.html`) on Supabase
(Auth, PostgreSQL with Row Level Security, one Edge Function).

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture, database schema, RPCs, student and admin workflows |
| [docs/SECURITY.md](docs/SECURITY.md) | Security review (F1–F14), RLS model, open items needing the live database |
| [docs/MIGRATIONS.md](docs/MIGRATIONS.md) | How to apply the SQL migrations safely |
| [docs/AI_ENGINE.md](docs/AI_ENGINE.md) | Thesis Production AI engine, configuration, cost |
| [docs/TESTING.md](docs/TESTING.md) | Test suites and how to run them |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Environment, deployment checklist, known limitations, roadmap |
| [OcuEd_PROJECT_LOG.md](OcuEd_PROJECT_LOG.md) | Development log and checkpoints |

Quick test run:

```
(cd tests/admin-sidebar && npm ci)
tests/rls/run_rls_tests.sh
node tests/phase2/phase2.test.js
(cd tests/admin-sidebar && node regression.test.js ../../index.html draft)
node tests/production/production_core.test.mjs
```
