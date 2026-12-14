# Thesis Selection → ORIE handoff validation

This branch mirrors the implementation proposed in PR #26 and exists to run the repository's push-triggered regression suites without changing the live Supabase or Cloudflare environments.

Run the same checks used by CI:

- `node tests/orie/orie_ui.test.js`
- `bash tests/orie/run_orie_tests.sh`
- `bash tests/orie/orie_deploy_test.sh`
- `bash tests/rls/run_rls_tests.sh --deploy-file`

The PostgreSQL tests use a throwaway local cluster. They cover administrator-only import, student/anonymous denial, duplicate-import idempotency, immutable source provenance, the student-acceptance gate for Thesis Production, and the eight production stages.

Migration 018 is additive and must be applied only after core Thesis Selection migrations 011 and 017. No live migration is run by this validation branch.
