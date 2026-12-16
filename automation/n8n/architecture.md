# OcuEd hybrid automation architecture

## System responsibilities

| System | Responsibility | Boundary |
|---|---|---|
| n8n Community | Visual orchestration and service integration | No production credentials; initially read-only |
| GitHub Actions | Scheduled provider-free tests and CI | Existing workflows remain authoritative |
| GitHub repository | Code, TASK_QUEUE.md, PROJECT_STATE.md, CHANGELOG.md, PR history | Development branches and PRs; no automated merge |
| Supabase staging | Existing ocued_agent_tasks/runs/events/approvals control plane | Reuse existing tables; no duplicate queue |
| Telegram | Operational notification | Minimal task metadata only |
| OcuEd Intelligence | Existing admin-only visibility | Extend existing panel only through a separate reviewed change |

## Initial data flow

Manual Trigger -> HTTP Request (public TASK_QUEUE.md) -> Code (parse eligible unchecked items) -> IF (task exists) -> Telegram notification. A recurring schedule is deliberately deferred until persistent notification deduplication is implemented.

OAE-01 does not write to GitHub or Supabase. It is a read-only dispatcher prototype, not a worker.

## Task eligibility

- Only unchecked Markdown task lines under Priority 0, Priority 1 or Priority 2 sections are candidates.
- Skip sections whose heading contains BLOCKED or Approval gates.
- Select at most one task per run.
- Preserve the exact task text as untrusted data; never interpret it as executable code or shell commands.
- If no eligible task exists, send no task notification.
- The task queue itself remains the authoritative source; no task is marked claimed or completed by this workflow.

## Future phases

1. Verify zero-cost persistent n8n hosting.
2. Prove OAE-01 manual execution and Telegram delivery.
3. Add read-only GitHub PR/CI status workflow.
4. Design a staging-only Supabase worker after the atomic claim/lease RPC and least-privilege worker identity exist.
5. Add bounded, allowlisted execution and retry semantics.
6. Consider provider-neutral AI only as an optional adapter, disabled by default.

## Human approval gates

Never automate production deployments, production migrations, security-policy changes, secret rotation, destructive data operations, external publication, paid services, or external AI processing of OcuEd/student data.
