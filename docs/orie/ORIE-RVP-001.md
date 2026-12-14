# ORIE-RVP-001 — Reference Verification Protocol, version 1.0

| | |
|---|---|
| Protocol ID | ORIE-RVP-001 |
| Version | 1.0 (`public.orie_rvp_protocol()` returns `ORIE-RVP-001 v1.0`) |
| Applies to | Every reference used by OcuEd Thesis AI and Publication Studio |
| Owner | OcuEd administrators (the reviewer of each reference) |
| Enforced by | Migration 007 (`supabase/migrations/20261217_007_orie_research_core.sql`), the `orie-literature` Edge Function (proposal only) and the ORIE admin workspace |

## 1. Purpose and scope

ORIE-RVP-001 answers one question about a reference: **does this publication exist, and is it cited correctly?**
It does not judge whether the study is good, relevant or correctly interpreted. **Authenticity is not scientific
quality**: quality appraisal is recorded separately in the Evidence Library (section 10).

## 2. Principles

1. **A search result is not verification.** Finding a record in a search proves nothing until a person compares it
   with the citation under this protocol.
2. **Never auto-verify.** Software proposes; a person decides. No reference becomes VERIFIED without a named
   reviewer, recorded notes and an explicit attestation.
3. **References written by AI are never trusted.** They are labelled `ai_generated` and go through the same protocol;
   they are never verified automatically.
4. **Never invent and never overwrite.** Missing values stay missing. Conflicting metadata from different sources is
   listed side by side, not merged. Nothing a reviewer recorded is silently changed.
5. **History is immutable.** Attempts, decisions and integrity notices cannot be edited or deleted (database
   triggers refuse it). A new finding means a new attempt and a new decision.

## 3. Approved sources

| Source | Discovery | Verification evidence |
|---|---|---|
| Crossref REST API | yes | **yes** |
| PubMed (NCBI E-utilities) | yes | **yes** |
| PubMed Central (NCBI ID converter) | — | **yes** |
| Publisher record (DOI resolution) | — | **yes** |
| Europe PMC REST API | yes | **no — discovery only** |

The database enforces this: `orie_record_attempt` refuses evidence from a provider whose
`approved_for_verification` flag is false (`orie_providers`). Changing that flag requires a new protocol version.
All sources are free public APIs; no paid service, licence or AI is involved.

## 4. Workflow

| Step | What happens | Where |
|---|---|---|
| 1. Received | The citation is stored exactly as written (`original_citation`), with a normalised copy and its origin (`manual`, `search`, `thesis`, `publication`, `ai_generated`). | `orie_submit_reference` |
| 2. Extraction | Title, first author, journal, year, volume, issue, pages, DOI and PMID are parsed from the citation (Vancouver style). A reviewer's stored corrections (`parsed`) take precedence. | `orie-literature` `verify` |
| 3. Exact-title search | When the citation gives no DOI or PMID, PubMed and Crossref are searched by title; only an exact (normalised) or near-exact title is a candidate. | same |
| 4. Comparison | The candidate's authoritative records (Crossref, PubMed) are compared field by field (section 5). | same |
| 5. DOI / PMID resolution | The DOI is resolved at Crossref and PubMed; a PMID found from the DOI (or the reverse) is resolved on the other source. | same |
| 6. Publisher check | The reviewer opens the publisher's record (via the DOI) and documents it: that it was checked, its https address and what it showed (section 5a). **Required for VERIFIED.** | workspace, `p_publisher` |
| 7. Volume / issue / pages | Compared with the authoritative records. | section 5 |
| 8. Retraction screening | Crossref `updates` notices, PubMed CommentsCorrections and the "Retracted Publication" type. | same |
| 9. Outcome | The database derives the outcome the evidence supports (section 6). | `orie_record_attempt` |
| 10. Human review | The reviewer checks every value, may change any check, records notes and decides. | `orie_decide` |
| 11. Immutable audit | Attempt, decision and notices are stored with timestamps, reviewer and protocol version. | Verification Audit History |

Steps 2–5, 7 and 8 produce a **proposal**. The `verify` action of `orie-literature` never records anything. The
reviewer records the attempt (`orie_record_attempt`) and then the decision (`orie_decide`).

## 5. The ten checks

Each check has a status. Ordinary checks: `match`, `mismatch`, `unavailable`, `not_applicable`. Screening checks:
`clear`, `notice`, `unavailable`. **`unavailable` and `not_applicable` must carry a note** (at least 3 characters).
The database refuses an attempt whose checks are missing, unknown or undocumented (`orie_rvp_checks_problem`).

| # | Check | Proposal rule (the reviewer can change it) |
|---|---|---|
| 1 | Title | Exact match after normalisation; similarity ≥ 0.9 is a match with a note to check the wording. |
| 2 | Authors and author order | The first author's family name and position. **The reviewer must compare the full author list on the record**; the attestation covers this. |
| 3 | Journal | Full title or abbreviation, compared word by word (e.g. *Am J Ophthalmol* = *American Journal of Ophthalmology*). |
| 4 | Year (online vs issue) | Matches the issue year, or the online (electronic) year with a note saying so. |
| 5 | DOI | Must resolve to the same record at every authoritative source. Not stated in the citation but unanimous across sources → `match` ("resolved"). Sources disagree → `unavailable` or `mismatch`. |
| 6 | PMID | As for the DOI. |
| 7 | Volume / issue | Volume must match; issue too when both sides state it. |
| 8 | Pages / article number | Normalised ranges (`601-9` = `601-609`). |
| 9 | Retraction | `notice` if any retraction notice is found; `clear` only if screening ran completely. |
| 10 | Correction / erratum | Corrections, errata and expressions of concern; same rule. |

A citation that states no volume or pages leaves those checks `unavailable`. Such a reference can be at most
PARTIALLY VERIFIED until the citation is completed.

## 5a. Publisher-record check (step 6) — required for VERIFIED

The publisher check is evidence recorded with the attempt (`orie_verification_attempts.publisher`). The database
accepts a claimed check only when it is complete (`public.orie_publisher_evidence_problem`):

| Field | Rule |
|---|---|
| `checked` | the JSON boolean `true` (not `"true"`, not `1`) |
| `url` | an `https://` address with a real host name (letters in the top-level domain; no IP address, no user name, no spaces), at most 1000 characters; a DOI link (`https://doi.org/...`) is accepted |
| `notes` | what the publisher record showed: at least 20 characters and three words, at most 1000 |
| `checked_at` | set by the server when the attempt is recorded (a value sent by the caller is ignored) |

No other field is accepted. An incomplete claim is **refused** (the attempt is not recorded). A reviewer who could
not check the publisher record leaves it unchecked (optionally with a note why): the attempt is then stored with
`{"checked": false}` and **its proposed outcome is at most PARTIALLY VERIFIED**, so PARTIALLY VERIFIED and UNVERIFIED
remain possible without publisher evidence. VERIFIED additionally needs the reviewer to confirm the publisher check
in the decision (`p_publisher_checked = true`). These rules are enforced by the recording functions **and** by table
constraints (a VERIFIED proposal needs complete publisher evidence; a VERIFIED decision needs `attested` and
`publisher_checked`), so a direct RPC call or table write cannot bypass them.

## 6. Outcomes

The database derives the **proposed outcome** from the checks (`public.orie_rvp_outcome`), in this order:

| Outcome | When |
|---|---|
| **RETRACTED OR CORRECTED** | Retraction or correction check is `notice`. |
| **UNVERIFIED** | No matched publication; or the title is not `match`; or title, authors, journal, DOI or PMID is `mismatch`. |
| **PARTIALLY VERIFIED** | The publication is genuine, but integrity screening did not run completely, or any check is `mismatch` / `unavailable`, or neither DOI nor PMID is `match` (unless both are documented `not_applicable`). |
| **VERIFIED** | Everything else: every check `match` / `clear` / documented `not_applicable`, screening complete, at least one identifier matched, **and the publisher-record check documented (section 5a)** — otherwise PARTIALLY VERIFIED. |

The reviewer's decision (`orie_decide`):

- may **confirm or lower** the proposed outcome, never raise it;
- must record notes of at least 10 characters;
- for VERIFIED: must attest that they reviewed the authoritative records themselves, must confirm the publisher
  check (`p_publisher_checked`), the attempt must carry complete publisher evidence (section 5a), and the attempt
  must be at most 180 days old;
- must be taken on the **latest** attempt;
- RETRACTED OR CORRECTED is required when a notice was found, and allowed only then (record the notice in a new
  attempt first).

A notice found later (for example a journal's retraction announcement) is recorded with
`orie_record_integrity_notice`. It immediately sets every reference to that publication to RETRACTED OR CORRECTED.

## 7. Eligibility: what Thesis AI and Publication Studio may use

One database definition (`orie_ref_status_internal`) decides eligibility. A reference is eligible **now** only when
all of these hold:

- its latest decision is VERIFIED, attested, with the publisher check confirmed, by a reviewer, under the current
  protocol version;
- that decision's attempt is the latest attempt, proposed VERIFIED, integrity-screened, matched to a publication and
  carries complete publisher-record evidence (checked again here, not only at recording time);
- the attempt's checks are still valid;
- no integrity notice is recorded for the publication;
- the decision is at most 180 days old (`orie_rvp_max_age()`); after that, the reference must be verified again.

Thesis AI uses only project references **linked** to an eligible ORIE reference
(`orie_eligible_project_references`); the link requires the DOI / PMID of both to agree. If ORIE is unavailable,
Thesis AI generates nothing (it fails closed). Publication Studio refuses **approval** and **recording of submission**
of a package unless every cited reference is eligible at that moment (`orie_pub_reference_gate`). The legacy note-only
"verified" status of migration 003 is not accepted by either.

## 8. What is stored

| Record | Content |
|---|---|
| `orie_references` | Original and normalised citation, parsed fields, origin, AI flag, matched publication, current outcome. |
| `orie_source_records` (immutable) | Each provider record as retrieved: provider, record ID, URL, retrieval time, the **raw response fingerprint** (`response_sha256`, `response_bytes`: SHA-256 and size of the exact HTTP response body the record was parsed from; the body itself is not stored), the separate **parsed metadata fingerprint** (`metadata_sha256`) and the metadata. API keys are never stored in URLs. |
| `orie_publications` | Identifiers and the values every source agreed on; conflicting values in `conflicts` (never merged). |
| `orie_verification_attempts` (immutable) | Attempt number, protocol version, publication, evidence record IDs, extracted citation, the ten checks, identifiers, publisher-record evidence (checked, address, notes, server time), screening result and time, workflow steps, matched and mismatched fields, proposed outcome, author of the attempt. |
| `orie_verification_decisions` (immutable) | Outcome, proposed outcome, protocol version, reviewer, notes, attestation, publisher check, time. |
| `orie_integrity_notices` (immutable) | Type, URL, DOI, date, details, source, attempt, recorder. |

Every recording function also writes to the existing audit log (`ocued_audit_write`).

## 9. Failures and outages

A provider that fails, times out or rate-limits is reported in the proposal and on Source / API Status. Its checks
stay `unavailable`, so the outcome cannot exceed PARTIALLY VERIFIED. Nothing is guessed to fill the gap.

## 10. Separation from quality and synthesis

The Evidence Library keeps four things apart: **authenticity** (this protocol), **quality appraisal** (the
reviewer's own words with a named tool such as RoB 2, ROBINS-I, NOS or QUADAS-2; no numerical scores), **synthesis**
(an evidence status with a rationale) and **human-approved statements**. A statement can be approved only when every
cited publication has an eligible reference.

## 11. Changing the protocol

A change to the checks, outcomes, approved sources or maximum age is a new version (`ORIE-RVP-001 v1.1`, …): update
`orie_rvp_protocol()`, this document and the tests together. Decisions under an older version stop being eligible and
the references must be verified again.
