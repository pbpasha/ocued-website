# OcuEd ORIE — architecture, decisions and limits

ORIE (Ophthalmology Research Intelligence Engine) is an admin-only module of the OcuEd website. It provides literature
search, reference verification under [ORIE-RVP-001](ORIE-RVP-001.md), an evidence library, a research workspace and
conference intelligence. It feeds **only** verified references to Thesis AI and Publication Studio.

**Budget: ₹0.** ORIE uses only Supabase (already in use), free public APIs (PubMed E-utilities, Crossref, Europe PMC)
and open-source code. Search, verification and conference extraction are rule-based.

**Decision 2026-12-17 (owner):** ORIE also hosts the **AI Council** — several free-tier AIs (Gemini, Groq, Cloudflare
Workers AI, OpenRouter `:free`) behind the admin-only `orie-ai` Edge Function, off by default — and the
**Presentation Studio** (topic or PDF → editable PPTX or video). AI drafts; it never verifies a reference, calculates a
statistic, approves or publishes. Everything else in ORIE keeps working with AI switched off. See
[AI_COUNCIL.md](AI_COUNCIL.md).

## 1. Components

```
index.html  ── #admin-orie page (admin sidebar, Command Centre, Production tools)
assets/js/orie.js, assets/css/orie.css  ── the 8-section workspace (same origin; CSP 'self')
   │  supabase-js with the admin's own session (RLS applies)
   ├──► PostgREST  ── public.orie_* tables (RLS: admins only) and orie_* RPCs (security definer, search_path '')
   └──► Edge Functions (admin's JWT forwarded; is_ocued_admin() checked BEFORE any external request)
          orie-literature        search (PubMed, Crossref, Europe PMC)  ·  verify (ORIE-RVP-001 proposal only)
          orie-conference-scan   one attested, reviewed, enabled official source
          └─ _shared/orie/net.ts  safeFetch: https only, exact host allowlist, every redirect hop re-checked,
                                   no IP literals / private addresses (DNS checked), size, time, content-type limits,
                                   robots.txt (RFC 9309), 429/503 handled as rate limits
Thesis AI (thesis-ai-draft)  ──► orie_eligible_project_references(project)  (fails closed)
Publication Studio           ──► trigger orie_pub_reference_gate on production_publications (approval, submission)
Conference calendar          ◄── orie_publish_conference (only approved records; the manual workflow is untouched)
```

### Workspace sections (`#admin-orie`)

| Section | What it does |
|---|---|
| Overview | Counts (awaiting decision, verified, partial / unverified, retracted; conference work; failing providers), plus the eight most recent conference discoveries with direct evidence-source links for admin review. |
| Literature Search | Topic, title, author, DOI, PMID, year range; choice of sources; 24-hour cache; per-source status; conflicts listed, not merged; source records with provenance; "Send to verification queue". |
| Reference Verification Queue | Add a citation; run the ORIE-RVP-001 proposal; review and edit the ten checks; record the attempt (with publisher check); decide (attestation for VERIFIED); attempt history; record a later retraction / correction; link to a thesis project reference; current eligibility with its reason. |
| Evidence Library | Topics; evidence entries (design, PICO, findings, limitations, evidence status with rationale); quality appraisals in words; authenticity shown separately; statements with sources, approved only through the database. |
| Research Workspace | Projects; PICO question builder; design, methodology, statistics and gaps; rule-based methodology guidance; literature matrix; side-by-side study comparison; notes labelled supported / uncertain / unsupported; thesis reference library with Thesis AI eligibility; Markdown export. |
| Conference Intelligence | Sources (add, attest, robots / terms review, enable, scan); records (values with provenance and evidence, verification, duplicates, workflow, publication); pending changes detected at sources (accept / dismiss); manual records. |
| Source / API Status | Provider health, conference source status, recent scans (including "AI used: No"), recent searches. |
| Verification Audit History | Every decision, attempt and integrity notice, filterable. Immutable. |

## 2. Database (migrations 007–009)

| Migration | Contents |
|---|---|
| `20261217_007_orie_research_core.sql` | 18 tables: providers, searches, source records, publications and their records, references, attempts, decisions, integrity notices, project-reference links, topics, evidence entries, quality appraisals, statements and their sources, research projects, matrix rows, notes. RPCs for literature storage, verification, eligibility, linking and statements. The Publication Studio gate trigger. |
| `20261218_008_orie_conference_intelligence.sql` | 5 tables: conference sources, scan logs, ORIE conference records, discoveries, change logs. RPCs for attestation, policy review, scans, ingestion, verification, duplicates, status, publication and change review. The calendar guard trigger. |
| `20261219_009_orie_scheduled_scanning.sql` | A private one-time tick ledger; Vault-backed HMAC verification; five tick-bound anon RPCs for claim, due-source selection and scan start/ingest/finish. Revokes service-role EXECUTE on every ORIE RPC. Does not create a cron job. |

Rules applied throughout:

- **ORIE-owned names only** (`orie_` prefix). Nothing is added to core tables: no new columns on
  `public.conferences`, `production_references` or `production_publications`. The only core-table objects are two
  triggers (`orie_pub_reference_gate`, `orie_guard_calendar`), removed by the ORIE rollback.
- **RLS on every table, admins only** (`is_ocued_admin()`); `anon` has no privilege; writes are column-granted.
  Workflow columns (status, approval, attestation, enabled flags set by RPCs) are not writable directly.
- **Security definer functions use `set search_path = ''`** and start with `orie_require_admin()`. The scheduler-only RPC family requires an HMAC-verified, one-time tick capability and is EXECUTE-granted to `anon` only; ordinary anonymous calls fail without a valid tick.
- **Immutability**: source records, searches, attempts, decisions, integrity notices, quality appraisals and
  conference discoveries refuse UPDATE and DELETE; change logs are append-only; statements and notes cannot be
  deleted through the API.
- **No AI column can be true**: `orie_conference_scan_logs.ai_used` has `check (not ai_used)`; extraction method
  `ai_assisted` is refused by ingestion.

## 3. Literature pipeline

1. The admin's query is validated (`validateQuery`: kind, length, dates) and canonicalised; its SHA-256 is the cache key.
   Dates may be `YYYY`, `YYYY-MM` or `YYYY-MM-DD` and must be real dates. A start date means its first day (`2024` →
   2024-01-01, `2024-02` → 2024-02-01), an end date its last day (`2024` → 2024-12-31, `2024-02` → 2024-02-29,
   `2023-02` → 2023-02-28, `2024-04` → 2024-04-30). All three providers receive the same normalised day bounds
   (PubMed `YYYY/MM/DD[dp]`, Crossref `from-pub-date` / `until-pub-date`, Europe PMC `FIRST_PDATE:[from TO to]`).
2. Unless refresh is asked, a search less than 24 hours old with the same key is returned from the cache.
3. Each chosen provider is queried through `safeFetch` (PubMed: `tool=ocued-orie`, 350 ms between requests, or 110 ms
   with an optional free NCBI key `ORIE_NCBI_API_KEY`, never stored; Crossref: polite headers; Europe PMC).
4. Each record is stored as an immutable `orie_source_records` row with URL, time, metadata and two separate
   fingerprints: `response_sha256` / `response_bytes` — the SHA-256 and size of the exact raw HTTP response body the
   record was parsed from, computed by `safeFetch` (the body itself is never stored) — and `metadata_sha256`, the
   SHA-256 of the parsed metadata (used to deduplicate identical records). The search result also lists, per
   provider, the request URLs (without API keys) with their response fingerprints.
5. `orie_ingest_record` matches publications conservatively: **DOI, then PMID, then PMCID, then exact normalised
   title + first author + year**. A disagreeing value is recorded in `conflicts`; the agreed value is kept only when
   all sources agree. Two records are never merged on a weak signal.
6. Provider status (success / failure / consecutive failures / last error) is recorded; a search is `complete`,
   `partial` or `failed`.

Only bibliographic metadata is stored (no full text). Abstracts are not shown.

## 4. Conference intelligence

Unchanged in substance from the reviewed design in `docs/ORIE_CONFERENCE_INTELLIGENCE.md`, implemented as migration
008 with these decisions:

- A source is created **disabled**. Enabling requires an official-source attestation and a recorded robots.txt and
  terms-of-use review (database constraint). Changing a source's URLs or hosts clears the attestation, the reviews
  and the enabled flag.
- Hosts must be DNS names (no IP literals, no local names); every URL must be https on an allowed host.
- Scans: an admin can scan one source or run the new **Scan all due sources** action. Batch scans run sequentially, only include enabled non-manual sources whose configured interval has elapsed, and report per-source outcomes; the database independently enforces scan eligibility and rate limits. Per source: at most one scan per configured interval (minimum 1 day in the schema), at most 10 URLs and 200 items; robots.txt is read
  for each host and honoured; one request per second; abandoned scans are closed; 5 consecutive failures disable the
  source automatically.
- A value is stored only with its evidence (the exact snippet and where it was found); values without evidence,
  unknown fields, invalid dates and non-https links are dropped and listed.
- A record matched by name and year receives **pending change logs** instead of being overwritten. A possible
  duplicate of an existing calendar entry must be resolved before approval.
- Publication writes to the existing `public.conferences` columns only (name, city, state, dates, registration
  deadline, fees, website). The student conference page is unchanged.
- **Calendar guard** (`orie_guard_calendar`, BEFORE UPDATE OR DELETE on `public.conferences`, every column). For a
  calendar row linked to an ORIE record (looked up by the row's *old* id), the factual fields — name, city, state,
  start and end date, registration deadline, fees, website — and the id itself cannot be changed by anyone (admin,
  owner or the manual page) unless the change is exactly the ORIE-verified values of a published record with
  verified dates, no pending change and no sync flag. That is the only path `orie_publish_conference` uses: it marks
  the record published and then copies the ORIE values, so it needs no bypass flag, setting or session variable.
  Non-factual columns (e.g. notes, `published`) stay editable, and unpublish / delete keep the ORIE record in sync.
  Unlinked (manual) calendar entries are not affected at all.

## 5. Integration with Thesis AI and Publication Studio

- **Thesis AI** (`supabase/functions/thesis-ai-draft/handler.ts`): the reference list sent to the AI is
  `orie_eligible_project_references(project)`. If that call fails or returns malformed data, the function returns
  503 (`kind: 'orie'`) and generates nothing. The legacy `production_references.verification_status` is not read.
  **Consequence: after this change is deployed, Thesis AI drafts need ORIE to be deployed** (deploy ORIE first).
- **Publication Studio**: a BEFORE UPDATE trigger refuses the transition to `approved` and to `submitted` unless every
  reference in the manuscript is eligible now (verified, current, linked to the project, no integrity notice).
  Draft editing and the other transitions are unaffected; the 005 / 006 checks still apply in addition.
  The preflight shows this as INFO: packages that relied only on note-based verification can no longer be approved
  until their references are verified in ORIE.

## 6. Security summary

| Threat | Control |
|---|---|
| Non-admin use | Page guard; RLS admin-only on every ORIE table; ordinary RPCs require `orie_require_admin()`. The scheduler's five anon RPCs require a valid, fresh HMAC tick and cannot verify, approve or publish. |
| Key leakage | Interactive functions forward the administrator's JWT with the publishable key. The isolated scheduler verifies a timestamped HMAC signature and claims each tick once. It uses the publishable key only; migration 009 exposes five narrowly scoped anon RPCs and no service-role key is used. The optional NCBI key is stripped from stored URLs. |
| SSRF | https only; exact host allowlists; every redirect re-validated; IP literals and private / loopback / link-local / CGNAT / ULA / mapped addresses refused; DNS answers checked; port 443 only; no credentials in URLs. |
| Resource abuse | Timeouts, streamed size caps, content-type checks, rate limits, scan intervals, item caps. |
| Hostile content | All external text is untrusted: the page renders it with `textContent` only (no `innerHTML` with data; tested), links only from https, `rel="noopener noreferrer"`; the database bounds every field's size. |
| Tampering with history | Immutable tables; append-only logs; decisions only through RPCs that re-check the rules. |
| Fabricated references | Never auto-verified; AI-generated origin labelled; eligibility needs a human attested decision; Thesis AI and publication gates fail closed. |

## 7. Branch reconciliation (decisions)

| Branch | Decision |
|---|---|
| `origin/main` (79e9c45) | Base. Migrations 001–006 are not changed. ORIE is 007 and 008. |
| `feature/orie-conference-intelligence` (6829ff3, f210039) | Preserved: its documents are kept; its draft SQL became migration 008 (changes listed in section 4). The draft is kept for history and marked superseded. |
| `feature/deploy-module-bundles` (cfc48b7) | Superseded by main's deploy module. Only its idea of a guard on core rollbacks was adopted: `deploy/97`, `98`, `99` refuse while ORIE is installed. |
| `feature/thesis-ai-generator` | Not merged. Its own migration 005 conflicts with main's 005 and must be renumbered after 008 before it can land. Its Step 4 (rich-text editor) is unreviewed and stays out of this branch. |
| `claude/final-audit-thesis-publication` (423a7fc, 472b6f1) | Not merged; it may conflict with the Thesis AI handler change. Reconcile when it is reviewed. |

The core RLS suites keep testing 001–006 exactly as before (`run_rls_tests.sh` and `deploy/build_deploy.sh` skip
`*_orie_*` files); ORIE has its own suites and its own deploy bundle.

## 8. Known limitations

- The sandbox used for development cannot reach NCBI, Crossref or EBI: provider code is tested against FICTIONAL
  fixtures shaped like real responses, not against the live APIs. A live smoke test is needed before production
  (see DEPLOY_ORIE.md).
- The authors check compares the first author's name and position; the reviewer compares the full list (covered by
  the attestation).
- PMC and publisher records are recorded as reviewer evidence (publisher check) rather than fetched automatically.
  The database requires the evidence to be complete for VERIFIED (https address, notes, explicit check, reviewer
  confirmation) but cannot prove the reviewer actually opened the page; that is covered by the attestation.
- The raw response fingerprint proves which bytes a record was parsed from only to someone who still has, or
  re-fetches, the same response; the response body is deliberately not stored. Providers may return different bytes
  later for the same record.
- A calendar row linked to ORIE cannot be corrected by hand: correct the ORIE record (or unlink by deleting the
  calendar row) and publish again.
- Conference extraction understands schema.org JSON-LD Event objects (including nested `@graph`, `@included` and
  item-list containers), schema.org Event microdata, iCalendar VEVENT and RSS / Atom. JSON-LD and microdata for the
  same event (matching normalised name and explicit start date) are combined with JSON-LD taking precedence.
  Microdata properties are read within their own item scopes so nested organiser / venue values cannot leak into
  the conference name. Plain HTML pages without machine-readable Event markup still yield no dates or guessed
  event records; ORIE does not infer dates from page text, publication dates or generic time elements. Extractor v1.1.
- Organiser, venue and abstract deadline are kept in ORIE but not shown on the student calendar (its schema is unchanged).
- Manual scans run under the administrator's own JWT. An optional separate scheduler authenticates with a timestamped HMAC-SHA256 signature (the raw secret is not sent in pg_net headers), claims a tick once to prevent replay, and uses the publishable key only. The database grants anon only five scheduler RPCs: claim tick, select due sources, start scan, ingest discovery and finish scan. Every wrapper requires the fresh claimed tick. It cannot verify, approve or publish. The cron job is created only by the separate admin setup script; migration 009 does not activate scheduling. See `docs/orie/SCHEDULED_SCANNING.md`.
- Verification older than 180 days must be redone; there is no reminder yet beyond the eligibility reason shown.
- Rolling back ORIE with data requires archive mode (data is copied to a kept schema), because history is immutable.
