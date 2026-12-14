# Thesis Selection handoff validation

This branch mirrors the proposed PR #26 implementation so push-triggered CI can validate the exact migration, deployment bundle, admin workspace and regression tests.

The validation suites run only against disposable PostgreSQL clusters. No Supabase migration or production deployment is performed.

Required checks: ORIE UI regression, ORIE PostgreSQL/RLS tests, ORIE deployment/idempotency/rollback tests, and core RLS/deployment regression.
