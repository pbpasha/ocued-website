# OADE zero-cost CI guardrails

**Scope:** the existing `.github/workflows/ocued-safe-checks.yml` only. This is not a worker, model runner, or deployment pipeline.

## Current cost basis

The repository is public. GitHub documents standard GitHub-hosted runner use in public repositories as free; larger runners are billed even for public repositories. The safe-check workflow uses the standard `ubuntu-24.04` runner, has a 20-minute job timeout, one job, per-ref concurrency cancellation, and a once-daily scheduled trigger in addition to normal PR/push/manual triggers.

Sources (checked 2026-12-16):
- [GitHub Actions billing and usage](https://docs.github.com/en/actions/concepts/billing-and-usage)
- [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

This does **not** prove the account's billing settings, paid add-ons, or other workflows' usage. Those account-level settings are not available to this repository-only audit. Do not enable larger runners, cloud sandboxes, paid services, or any workflow feature that can incur charges.

## Enforced workflow constraints

The regression test `tests/oade/ci-safety.test.mjs` protects these invariants:

- repository permissions stay read-only (`contents: read`);
- no secret references or model/Supabase credentials are introduced;
- only the standard Ubuntu runner is used, with a finite job timeout;
- the workflow remains test-only (no deploy command/job, artifact upload, or cache action);
- same-ref runs cancel older runs and the scheduled invocation remains daily.

The guard test itself runs inside the existing provider-free workflow. It uses only Node's built-in test/assert/fs modules and adds no dependency.

## Limits and owner-side checks

- Public standard-runner minutes are free under GitHub's published policy; larger runners are not.
- If the repository becomes private, standard hosted-runner usage is measured against the account's included compute quota and may be billed beyond it.
- This repository inspection cannot see account billing controls or aggregate Actions usage. The owner should verify those in GitHub Settings → Billing and licensing → Usage.
- Do not add workflow artifacts, caches, large runners, external model calls, deployment steps, or paid third-party services without a separate zero-cost proof and review.
