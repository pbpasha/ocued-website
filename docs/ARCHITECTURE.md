# OcuEd — Architecture, schema and workflows

## Overview

OcuEd is a thesis-support and learning platform for MS/DNB ophthalmology residents in India.

```
Browser: index.html (HTML + CSS + JS, single page)
   │  supabase-js 2.120.0 (CDN, SRI-pinned)
   ▼
Supabase
   ├─ Auth (email + password)
   ├─ PostgreSQL + Row Level Security  ← all authorisation lives here
   │     tables, RPCs (SECURITY DEFINER), triggers
   └─ Edge Function: thesis-ai-draft (Deno)  (no AI provider installed; AI drafting off)
```

- There is no application server. Everything the browser can do is limited by RLS, column grants and RPC checks.
  Hiding a button is never the security control.
- Admins are identified by `public.is_ocued_admin()` (exists on the live project; its definition is not in the
  repository — see SECURITY.md).
- The obsolete localStorage prototype `index (8).html` was removed (it is still in git history, commit `ca62978`).

## Schema (public)

| Table | Created by | Who can do what |
|---|---|---|
| `profiles` | live (not in repo) | Student: own row. Admin: read all. |
| `thesis_requests` | live (not in repo) | Student: create and read own; cannot set status/quotation (002 guard). Admin: update status/quotation. |
| `thesis_updates` | 001 | Admin: all. Student: read updates on own requests marked visible. |
| `thesis_messages` | 001, 002 | Student: read own threads, post as self. Admin: read, post as admin, mark read. No edits or deletes. |
| `payments` | 001, 002 | Admin: read, insert, void. Student: read own. Append-only. |
| `conferences`, `digest_posts` | 001 | Admin: all. Anyone: read published (digest: released by IST date). |
| `quiz_questions` | 001, 002 | Admin only. Others use `ocued_released_quiz()` / `ocued_check_quiz_answer()`. |
| `ocued_audit_log` | 002 | Admin read-only; written by triggers. |
| `production_projects` | 003 | Admin only. One per accepted request. |
| `production_stages` | 003 | Admin only. Eight per project; status changes only through RPCs. |
| `production_versions` | 003 | Admin only. Insert-only, immutable, numbered by the server. |
| `production_reviews` | 003 | Admin only. Written by `prod_review_version()`; immutable. |
| `production_references` | 003 | Admin only. Inserted unverified; verified/rejected by `prod_verify_reference()`. |

### RPCs

| Function | Caller | Purpose |
|---|---|---|
| `respond_to_quotation(p_request_id, p_accept, p_note, p_expected_quotation)` | Student | Accept/decline the current quotation; refuses if the amount changed. |
| `ocued_released_quiz(p_limit)` / `ocued_check_quiz_answer(p_question_id, p_answer)` | Anyone | Quiz without exposing keys. |
| `ocued_void_payment(p_payment_id, p_reason)` | Admin | Void a payment with a reason. |
| `prod_create_project(p_request_id)` | Admin | Start production (request must be accepted / in progress / completed). |
| `prod_submit_for_review(p_stage_id)` | Admin | Mark a drafted stage as in review. |
| `prod_review_version(p_version_id, p_decision, p_notes, p_attest)` | Admin | Approve or request changes. |
| `prod_verify_reference(p_reference_id, p_status, p_notes)` | Admin | Verify or reject a reference. |

## Thesis Production stages

1. Thesis setup and research protocol
2. Research question, aims and objectives
3. Literature review
4. Methodology
5. Sample size and statistical analysis
6. Results, tables and interpretation
7. Discussion and conclusion
8. Final thesis compilation and formatting

Stage status: `not_started → drafting → in_review → approved`, or `changes_requested → drafting`.
A new version on an approved stage reopens it (`drafting`); the earlier approval stays in the review history.

## Workflows

Every visitor starts on the public homepage; the dashboard needs a Supabase session, admin pages a server-confirmed admin (`docs/AUTHENTICATION.md`).

### Student
1. Register (email confirmation) / log in → complete profile.
2. Submit a thesis request (service, topic, requirements, deadline).
3. Thesis Update page: see status, quotation, published progress updates, payments; accept or decline the quotation
   (the amount shown is confirmed by the server); message the OcuEd team.
4. Public content: conferences, daily digest, daily quiz (answer checked on the server).

### Admin
1. Command Centre: students, requests, pending count, unread messages, net payments; set status and quotation;
   one-click decisions (start review, request clarification, reject with reason, approve & start work, mark completed);
   activity and audit trail (`ocued_audit_log`).
2. Update Thesis: post progress updates (internal or visible), reply to messages.
3. Payments: record received/refunded/pending payments; void mistakes with a reason.
4. Quiz, Digest, Conferences: content management.
5. **Thesis Production** (after the student accepts):
   1. Start a production project for the request.
   2. Add references and verify each against PubMed / DOI / the journal.
   3. For each stage: write the brief (facts, guide's instructions, real data), then generate an AI draft or write
      a version by hand.
   4. Read the version and its automated checks; resolve every placeholder in a new version.
   5. Send for review; a qualified reviewer approves with attestation and notes, or requests changes.
   6. Approved stages feed the context of later stages.
   Nothing in production is visible to students. Sharing approved work with a student is a separate, deliberate
   step (for example a progress update or message) and is not automated.
