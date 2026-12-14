# ORIE — Conference Intelligence (Phase 1: inspection and design)

> **Update (Phase 2, branch `feature/orie-engine`):** this design is now implemented as migration
> `supabase/migrations/20261218_008_orie_conference_intelligence.sql`, the `orie-conference-scan` Edge Function and the
> Conference Intelligence section of the ORIE workspace. Differences from the draft are listed in
> `docs/orie/ARCHITECTURE.md` section 4 (notably: no columns are added to `public.conferences`). The text below is the
> original Phase 1 design, kept for review history.

**Status (2026-12-14):** Conference Intelligence implementation is complete on `feature/orie-engine` and is under final review in PR #9. The admin-only scanner, evidence-backed discovery workflow, eight disabled candidate sources, review workspace, and optional HMAC-authenticated scheduler are implemented. Automated GitHub regression checks pass on commit `e3ef23d99d9808dcd269c09da8a710d16b027ac2`. Cloudflare reported the staging preview build as failed (not deployed), so staging validation remains outstanding. No Supabase migration or Edge Function has been deployed, no Cron job is active, and no source is enabled.

ORIE (OcuEd Ophthalmology Research Intelligence Engine) Conference Intelligence finds ophthalmology conferences
on official society websites, extracts their facts with evidence, checks them, and puts them in front of an
administrator. **Nothing reaches students unless an administrator approves and publishes it.**

Files of this phase:

| File | What it is |
|---|---|
| `docs/ORIE_CONFERENCE_INTELLIGENCE.md` | This design |
| `docs/orie/PHASE2_PLAN.md` | Phase 2 plan and migration-sequence resolution (proposal) |
| `docs/orie/orie_conference_intelligence.draft.sql` | Proposed schema, RLS and workflow RPCs. **Not a migration** (see §5.1) |
| `tests/orie/run_orie_schema_tests.sh`, `tests/orie/orie_schema_tests.sql` | Tests the draft in a throwaway local PostgreSQL, together with the existing RLS suites |

---

## 1. Repository findings

| Area | Finding |
|---|---|
| Branches | Work started on `ccr-a89c0782-cr5grp` (clean, identical to `main` at `c5ddce8`). This work is on the new `feature/orie-conference-intelligence`. `main` untouched. |
| Application | One static page, `index.html` (≈200 KB, HTML + CSS + JS), served by Cloudflare Workers static assets (`wrangler.jsonc`, `npm run build` copies files to `dist/`). supabase-js 2.120.0 from jsDelivr with SRI. |
| CSP | `connect-src 'self' https://lnmkirecnigsybzbcqeg.supabase.co wss://…`. The browser can only talk to Supabase, so any website scanning **must run server-side** (Edge Function), never in the admin's browser. |
| Database | Supabase PostgreSQL. Live tables `profiles`, `thesis_requests`, `admin_users` (not in repo; modelled in `deploy/fresh_project/00_base_schema.sql`). Migrations 001–004 add messages, updates, payments, **conferences**, quiz, digest, audit log, Thesis Production. |
| Admin authorisation | `public.is_ocued_admin()` (SECURITY DEFINER lookup in `admin_users`). Every admin table policy and RPC uses it. The UI's `requireAdmin()` is cosmetic; RLS is the control. |
| Audit | `ocued_audit_log` + `ocued_audit_write()` (migration 002), admin read-only, written by triggers / definer functions. Currently covers requests and payments, **not conferences**. |
| Event trigger | `ensure_rls` on the live project enables RLS on any new public table automatically (tested in the deploy suite). |
| Edge Functions | Thesis AI plus ORIE literature search, admin-JWT manual conference scanning, and the optional HMAC-authenticated scheduler. No service-role key in ORIE. Provider registry `supabase/functions/_shared/providers/` (AI drafting off). |
| Scheduling | **None.** No pg_cron, pg_net, GitHub Actions or queues in the repository. `docs/ci/tests.yml` is an un-enabled CI workflow. |
| ORIE | Exists only as a concept: `docs/RESEARCH_ENGINE.md` (rules: admin-only, drafts unapproved, no invented facts, off by default). No ORIE code or tables. |
| Deploy kit | `deploy/build_deploy.sh` concatenates **every** `supabase/migrations/*.sql` into `deploy/02_ocued_deploy.sql`; the deploy-file test fails if that file is stale; `99_rollback.sql` restores a recorded snapshot. Adding a migration therefore changes the production deploy and needs a matching rollback and verify update — a Phase 2 task, deliberately not done now. |
| Tests | `tests/run_all.sh`: real-PostgreSQL RLS suites, deploy round trip, jsdom UI suites (mock backend), production core, asset checks, optional Deno and Playwright suites. |

## 2. Existing conference system — assessment

**What exists** (migration 001, grants tightened in 002):

```
public.conferences(id, name*, city, state, start_date*, end_date, registration_deadline,
                   fees (text ≤300), website (http/https), notes (≤2000), published bool, created_at, updated_at)
RLS: admin all (is_ocued_admin) · anon + authenticated select where published
Grants: anon select · authenticated select/insert/update/delete (RLS restricts to admin)
```

- Admin UI: `#admin-conferences` ("Update Conferences"), generic content manager `CM.conferences` in
  `index.html` (add / edit / publish-unpublish / delete). Sidebar item *Conferences*, Command Centre tile and
  *New Conference* quick link all point to it.
- Student UI: `#conferences` → `loadPublicConferences()` selects published rows, hides ended ones client-side.
- Tests: RLS suite (anon sees only published, cannot write; student cannot delete), jsdom suites for the UI.

**Strengths:** simple; secure by RLS; one published table; manual workflow is clear.

**Gaps relevant to ORIE:** no organiser, venue, abstract deadline, registration link, subspecialty or source URL;
`start_date` is mandatory (a discovered conference with unknown dates cannot be stored there); no audit trail,
verification or provenance; publication is a single boolean any admin can flip; hard delete; no duplicate or
change detection; no browser test of the admin conferences tab.

**Decision:** keep `public.conferences` as the **single published calendar** (manual entries stay there and work
exactly as today). ORIE keeps its own workflow tables and publishes into `public.conferences` through one
admin-only function. No second public table, no second student page.

## 2.1 Curated source registry (migration 008)

The migration seeds five **candidate** sources: AIOS Meetings Calendar, Karnataka Ophthalmic Society Conferences, AAO Meetings, APAO Meeting Calendar, and PAAO Events Calendar. Their official pages were identified from the organisations' own websites:

- AIOS: https://aios.org/aios-events1.php
- Karnataka Ophthalmic Society: https://kosonline.org/conferences/
- AAO: https://www.aao.org/meetings
- APAO: https://apaophth.org/congress/calendar/
- PAAO: https://paao.org/events-calendar/

All five records are deliberately created **disabled**, without official attestation and without robots.txt or terms-of-use approval. These are candidate sources, not a claim that automated access is permitted. An administrator must independently verify the canonical domain, robots policy, terms, and extraction suitability; changing a source URL clears its trust attestations. Sources are never enabled by the seed migration.

The first registry focuses on India (AIOS and KOS) and adds major international calendars (AAO, APAO and PAAO). Additional subspecialty and regional societies can be onboarded after the same review.

## 3. Architecture

```
                         ┌───────────────────────────── Supabase (existing project, Free plan) ─────────────────────────────┐
 Official sources        │                                                                                                  │
 (AIOS, AAO, ESCRS, …)   │  Edge Function  orie-conference-scan  (Phase 2, admin-triggered; one source per call)           │
  RSS / Atom / iCal ◀────┼──  fetch policy: https only · host allowlist per source · robots.txt · size/time limits         │
  JSON-LD / JSON APIs    │  ─  extractors: JSON-LD Event · iCal · RSS/Atom · JSON API · per-source HTML rules           │
  HTML pages             │  ─  normalise · validate dates · confidence · fingerprint                                    │
                         │  ─  optional AI assist (off; provider registry; output kept only if grounded in page text)   │
                         │            │ caller's admin JWT → PostgREST (RLS applies; no service-role key)                │
                         │            ▼                                                                                      │
                         │  PostgreSQL (RLS)                                                                                 │
                         │   orie_conference_sources ──< orie_conference_scan_logs ──< orie_conference_discoveries          │
                         │            │                                                     │ matched by dedupe_key         │
                         │            └──────────────────────────────▶ orie_conferences ◀───┘                               │
                         │                                               │   └──< orie_conference_change_logs              │
                         │      orie_publish_conference() (admin only)   ▼                                                  │
                         │   public.conferences  (existing published calendar; manual entries unchanged)                    │
                         │   ocued_audit_log     (existing; ORIE writes status/publish events)                              │
                         └──────────────────────────────────────────────────────────────────────────────────────────────────┘
                                    ▲ admin JWT (RPCs, RLS)                         ▲ anon / student: published rows only
                         Admin Command Centre → Conferences workspace       Student "Conferences" page (unchanged)
```

Principles:

1. **Deterministic first.** Structured data (JSON-LD `Event`, iCal, RSS, JSON APIs) and per-source rules extract
   facts. AI is never required.
2. **Evidence or nothing.** A field is stored only with the text snippet it came from. Unknown stays `NULL`.
3. **Discovery is not publication.** Scanners can only add discoveries. Status and publication change only
   through admin-only RPCs.
4. **No service-role key** anywhere in the scanning path (same model as `thesis-ai-draft`).
5. **₹0.** Supabase Free (Edge Functions, PostgreSQL, pg_cron/pg_net later), no paid APIs.

## 4. Discovery methodology

### 4.1 Source registry (to be onboarded in Phase 2)

Every source starts **disabled** and **unattested**. An administrator confirms that the domain belongs to the
organisation (`orie_attest_source()`, evidence required) before it can be enabled — the database refuses
otherwise (`check (not enabled or is_official)`). The domains below are starting points **to be confirmed by the
administrator**; none has been fetched or verified in Phase 1 (this environment has no access to them).

| Code | Organisation | Scope | Starting point (confirm) | Expected method (confirm during onboarding) |
|---|---|---|---|---|
| AIOS | All India Ophthalmological Society | national | aios.org | HTML rules (events / annual conference pages) |
| KOS | Karnataka Ophthalmological Society | state | official site to be identified | HTML rules or manual |
| STATE-* | Other Indian state societies (TNOA, KSOS, MOS, DOS, …) | state | each society's official site | HTML rules or manual |
| AAO | American Academy of Ophthalmology | international | aao.org | HTML / JSON-LD |
| ESCRS | European Society of Cataract & Refractive Surgeons | international | escrs.org | HTML / JSON-LD |
| ARVO | Association for Research in Vision and Ophthalmology | international | arvo.org | HTML / JSON-LD |
| ASCRS | American Society of Cataract and Refractive Surgery | international | ascrs.org | HTML / JSON-LD |
| APAO | Asia-Pacific Academy of Ophthalmology | international | apaophth.org | HTML |
| ICO / WOC | International Council of Ophthalmology / World Ophthalmology Congress | international | icoph.org (WOC sites change per edition) | HTML; WOC host added per edition |
| RGUHS | Rajiv Gandhi University of Health Sciences | university | rguhs.ac.in | HTML / PDF notices (PDF: Phase 3) |

Many Indian society announcements are PDFs, images or WhatsApp/Telegram circulars. Those are not scanned; they
are entered with **Manual Entry** (origin `manual`) and still go through verification and approval.

### 4.2 Fetch policy (Edge Function)

- HTTPS only; the URL's host must be in the source's `allowed_hosts`; redirects re-checked (off-list → refused).
- Respect `robots.txt`; at most 1 request / s per scan; manual scan capped at 10 URLs and scheduled scan at 3 URLs per tick; 15 s timeout;
  2 MB per response; content types limited to HTML, RSS/Atom, iCal, JSON.
- Generic User-Agent (`OcuEd-ORIE-ConferenceBot/1.0` plus the site URL); no personal contact data.
- Change detection first: normalised page text → SHA-256 `content_hash`. Unchanged hash → scan logged as
  unchanged, no extraction.

### 4.3 Extraction

| Order | Extractor | Notes |
|---|---|---|
| 1 | JSON-LD / microdata `schema.org/Event` | `name`, `startDate`, `endDate`, `location`, `url`, `offers`, `organizer` |
| 2 | iCal (`.ics`) | `SUMMARY`, `DTSTART`, `DTEND`, `LOCATION`, `URL` |
| 3 | RSS / Atom | item title + link → candidate; same-source allowlisted HTTPS links are followed with independent robots / safe-fetch checks |
| 4 | Public JSON API | only where the society publishes one |
| 5 | Per-source HTML rules | Admin-configured selectors are supported through migration 009. Up to 20 rules per source; approved fields only; selectors limited to tag, class, id, attribute and tag.class/tag#id. Values retain exact evidence snippets and selector locators; no arbitrary CSS, scripts, regexes or AI |
| 6 | Optional AI assist (off) | Gets only the page text. Each suggested value must appear in that text (normalised substring match) or it is dropped. Method recorded as `ai_assisted`, lower confidence. |

Fields: name, organiser, edition year, start / end date, venue, city, state, country, registration deadline,
abstract deadline, fees (text, as written), official website, registration link, subspecialties (fixed
vocabulary: cataract, cornea, glaucoma, retina, uvea, paediatric, strabismus, neuro-ophthalmology, oculoplasty,
refractive, community, general), source URL.

Date parsing handles Indian and international formats ("12th–14th February 2027", "Feb 12-14, 2027",
"12.02.2027", ranges across months). Ambiguous numeric dates (`03/04/2027`) are **not** guessed: stored as an
issue and left blank.

## 5. Database design

### 5.1 Why a draft and not a migration

`deploy/build_deploy.sh` bundles every file in `supabase/migrations/` into the production deploy file, and the
rollback/verify kit is built around migrations 001–004. Adding a migration now would change what is deployed.
The schema is therefore in `docs/orie/orie_conference_intelligence.draft.sql` and is tested only locally. In
Phase 2 it becomes `supabase/migrations/2027xxxx_005_orie_conferences.sql` with rollback and verify updates.

Existing names checked: no table starts with `orie_`; `conferences` exists and is reused as the published table.

### 5.2 Tables

| Table | Purpose | Key columns | Written by |
|---|---|---|---|
| `orie_conference_sources` | Official source registry | `short_code` unique, `scope`, `base_url` (https), `allowed_hosts[]`, `access_method`, `feed_url`, `scan_urls[]`, `scan_interval ≥ 1 day`, `enabled` (default false), `is_official` + evidence/verifier, failure counters, `last_content_hash` | Admin (config columns); `orie_attest_source()` for `is_official` |
| `orie_conference_scan_logs` | One scan of one source | `source_id`, `trigger_kind` (manual / scheduled / test), optional `scheduler_tick_id`, status, timings, URLs/bytes fetched, items found, created/unchanged counts, `extractor_version`, `ai_used`, `errors` | Scan RPCs only (Phase 2) |
| `orie_conference_discoveries` | Immutable extracted candidate + evidence | all extracted fields (nullable), `evidence` jsonb per field, `field_confidence`, `confidence`, `validation_issues[]`, `content_hash`, `fingerprint`, bounded `raw_excerpt`, generated `dedupe_key`, `conference_id` match, `match_status`; unique (`source_id`, `source_url`, `fingerprint`) | Ingest RPC only (Phase 2) |
| `orie_conferences` | Canonical record + workflow | facts (all nullable except name), `status`, `origin` (discovered / manual / adopted), generated `dedupe_key`, `confidence`, checklist (`official_source_verified`, `dates_verified`, verifier), approval and publication stamps, `status_reason`, `duplicate_of`, `sync_required`, `conference_id` → `public.conferences` (unique) | Admin edits facts; workflow columns only via RPCs |
| `orie_conference_change_logs` | Append-only history | `change_type` (field_change, status_change, source_change, publish, unpublish, merge, note), field, old/new jsonb, `detected_by` (scanner / admin / system), `review_status` (pending / accepted / dismissed / not_applicable) | Triggers and RPCs only |

Additive, nullable columns on `public.conferences`: `organiser`, `venue`, `abstract_deadline`,
`registration_url`, `subspecialties`, `source_url`, `last_verified_at`. The manual form writes only its own
fields and the student page renders only the fields it knows, so neither changes until Phase 2 shows the new
fields.

Relationships: source 1—n scan logs 1—n discoveries; discoveries n—1 `orie_conferences` (match);
`orie_conferences` 1—n change logs; `orie_conferences` 0..1—0..1 `public.conferences`; `duplicate_of`
self-reference.

Indexes: `(status, start_date)` for queues; `dedupe_key` on records and discoveries; `(source_id, started_at
desc)` for scan history; `(conference_id, created_at desc)` and a partial index on pending changes.

### 5.3 Functions

| Function | Who | Does |
|---|---|---|
| `orie_dedupe_key(name, year)` | pure | lower-case, strip punctuation, years, ordinals and filler words + `|year` (`AIOS 85th Annual Conference 2027` → `aios|2027`) |
| `orie_date_issues(start, end, reg, abstract, today)` | pure | issue codes: missing start, end before start, registration after end, abstract after start, already ended, > 3 years ahead, > 14 days long |
| `orie_attest_source(id, evidence)` | admin | marks a source official (evidence ≥ 10 chars), audited |
| `orie_verify_conference(id, official_ok, dates_ok, notes)` | admin | records the verification checklist |
| `orie_set_conference_status(id, to, note)` | admin | enforces the transition matrix (§6), gates, reasons; logs and audits |
| `orie_publish_conference(id)` | admin | the **only** way an ORIE record enters `public.conferences` (insert or re-sync) |
| `orie_review_change(change_id, accept, note)` | admin | accept / dismiss a change detected at the source |
| Phase 2: `orie_start_scan`, `orie_ingest_discovery`, `orie_finish_scan` | admin (later: scoped ingest token) | create scan log; insert discovery, match by `dedupe_key`, create `discovered` record or `pending` field changes; close scan |

Triggers: `orie_conferences_track` (logs every fact change; a change re-opens verification; an approved record
goes back to `verification`; a published one is flagged `sync_required` while the calendar keeps the approved
values); `orie_guard_calendar` on `public.conferences` (a calendar row linked to an unapproved ORIE record cannot
be published by hand; unpublishing or deleting a linked row in *Update Conferences* moves the record back to
`approved` and logs it). **Unlinked manual conferences are not affected** (tested).

## 6. Verification and approval workflow

```mermaid
stateDiagram-v2
  [*] --> discovered : scan / manual entry
  discovered --> verification
  discovered --> rejected
  discovered --> archived
  verification --> pending_approval : checklist + date checks pass
  verification --> discovered
  verification --> rejected
  pending_approval --> approved : admin approves
  pending_approval --> verification : send back
  pending_approval --> rejected
  approved --> published : orie_publish_conference()
  approved --> verification
  approved --> archived
  published --> approved : unpublish
  published --> archived
  rejected --> discovered : reopen
  rejected --> archived
  archived --> discovered : restore
```

Gates for `pending_approval` and `approved`: no date issues; official source verified; dates verified;
official website or source URL present; not marked duplicate. `rejected` and `archived` need a reason.
Publishing needs `approved` (or `published` + re-verified for a re-sync) and passing date checks.
Any fact edit after approval sends the record back to verification (re-approval required).

### 6.1 Official-source verification

- Source level: the administrator attests the domain (link from the society's known homepage, society
  circular, etc.); evidence stored and audited.
- Record level: the discovery's `source_url` host must be in the source's `allowed_hosts`. A registration link on
  another host (payment portals are common) is shown with a warning and must be opened and checked by the admin.

### 6.2 Duplicate detection

1. Exact: same `dedupe_key` (normalised name + year) → matched to the existing record.
2. Same official website path + year → matched.
3. Fuzzy (Phase 2, `pg_trgm`, available on Supabase Free): name similarity ≥ 0.6 and start dates within 7 days →
   `possible_duplicate`; the admin merges or keeps separate (`duplicate_of`, `merge` change log).
4. Discoveries identical to an earlier one (same source, URL and `fingerprint`) are not stored again
   (unique constraint) — counted as "unchanged" in the scan log.

### 6.3 Confidence score (0–1, prioritises queues; never approves anything)

```
confidence = 0.35·source_trust + 0.25·method + 0.20·completeness + 0.20·corroboration − 0.10·issues (max −0.30)
source_trust   attested official 1.0 · not attested 0.5
method         jsonld / ical 1.0 · json_api 0.95 · manual 0.9 · rss 0.8 · html_rules 0.7 · ai_assisted 0.5
completeness   share of name, start, end, city or venue, official website present
corroboration  second official page agrees on dates 1.0 · single source 0.5 · conflict 0
bands          ≥ 0.80 high · 0.55–0.79 medium · < 0.55 low (shown in the queue, needs a note to proceed)
```

Field-level confidence is stored in `field_confidence` so the reviewer sees which values are weak.

### 6.4 Date validation

`orie_date_issues()` (tested) plus extractor checks: year missing → not guessed; date in the past at discovery
time → `already_ended` (kept for history, not queued); deadlines after the event; implausible length.

### 6.5 Change detection and history

Each scan compares the new discovery with the matched record field by field. Differences become
`field_change` rows with `review_status = 'pending'` — **never applied automatically**, even to unpublished
records. The Overview shows "published conference changed at source" first. Accepting a change records the
decision; the admin applies it with an edit (itself logged, re-opening verification). All status changes,
publications and edits are in `orie_conference_change_logs`; status and publish events also go to
`ocued_audit_log`.

## 7. Admin dashboard plan (Phase 2)

No new top-level navigation. The existing sidebar item **Conferences** (`#admin-conferences`) becomes a group,
the same pattern as *Thesis Production* (`data-prod-tab`), using `data-conf-tab` on the existing page:

| Tab | Contents |
|---|---|
| Overview | Counts per status, pending source changes, sources failing, last scans, upcoming published |
| Discovery Sources | Registry, attest official, enable/disable, "Scan now" (one source) |
| Scan History | Scan logs, errors, unchanged/created counts |
| Discovered Conferences | New and possible-duplicate records with evidence and confidence |
| Verification Queue | Checklist (official source, dates), date issues, evidence side by side |
| Approval Queue | Pending approval; approve / send back / reject |
| Published Conferences | Published calendar rows (ORIE and manual), sync-required flags, unpublish |
| Change History | Change log, pending source changes (accept / dismiss) |
| Manual Entry | **The existing *Update Conferences* form and list, unchanged** (default tab) |

- Feature detection: if the ORIE tables are missing (migration not applied: PostgREST error `42P01`/`PGRST205`),
  only *Manual Entry* is shown — the page keeps working before and after the migration.
- The Command Centre *New Conference* link opens *Manual Entry*; the tile opens *Overview* once installed.
- All rendering through the existing `esc()` / `safeUrl()`; scraped text is never inserted as HTML.
- The student *Conferences* page later shows the extra fields (venue, abstract deadline, registration link,
  "last verified") when present; otherwise unchanged.

## 8. Security and RLS

| Risk | Control |
|---|---|
| Unapproved data published | Status/approval/publication columns have no UPDATE grant; only definer RPCs with `is_ocued_admin()` change them; `orie_guard_calendar` blocks hand-publishing a linked unapproved row. Tested. |
| Students or visitors reading ORIE data | RLS on every ORIE table, admin-only SELECT policies; anon has no table privileges and can execute only five HMAC tick-bound scheduler RPCs. Ordinary anon requests without a fresh claimed tick fail. No service-role key is used by the scheduler. |
| Privilege escalation via definer functions | All `SECURITY DEFINER` with `set search_path = ''`; execute revoked from `public`/`anon`; internal helpers revoked from `authenticated`. Tested. |
| Service-role key exposure | Not used. Manual functions forward the administrator's JWT. Scheduled scans use a Vault-backed HMAC tick, one-time claim and five anon-only wrappers; scan ownership is bound to the tick, and no status, approval or publication RPC is exposed. |
| SSRF / abuse of the fetcher | HTTPS, per-source host allowlist, redirect re-check, size/time/rate limits, content-type allowlist, origin allowlist on the function. |
| Prompt injection (if AI is ever enabled) | Page text is data; AI output is a suggestion only, kept only if found verbatim in the page; never decides status. |
| XSS from scraped content | Plain text only, length-bounded columns, URL scheme checks, `esc()` on render. |
| Legal / etiquette | `robots.txt`, low request rate, facts plus short evidence snippets only, no personal contact details stored. |
| Data loss | Discoveries and change logs are append-only; calendar delete keeps the ORIE record and logs it. |

## 9. Testing strategy

| Level | Phase 1 (now) | Phase 2 |
|---|---|---|
| Database (real PostgreSQL) | `tests/orie/run_orie_schema_tests.sh`: draft applied twice, **the existing RLS suites re-run on top of it**, plus 63 ORIE checks (anon/student isolation, column privileges, transition matrix, gates, publication, re-sync, calendar guard, audit, catalogue checks) | Same suite on migration 005; deploy round trip incl. rollback of 005; verify checks |
| Extraction (Node unit) | — | Fixture pages written by us (JSON-LD, iCal, RSS, HTML tables, Indian date formats, ambiguous dates, missing fields → blank), dedupe and confidence |
| Edge Function (Deno) | — | Mock source server: allowlist, redirects, robots, limits, unchanged hash, admin JWT for manual scans, HMAC tick and publishable-key wrappers for scheduled scans; no service-role key |
| UI (jsdom mock) | — | Workspace tabs, feature detection, Manual Entry unchanged (existing tests keep passing) |
| Browser (Chromium + PostgREST) | — | Admin publish flow end to end; student sees only published |
| Regression | Full `tests/run_all.sh` | Same |

## 10. Phase 2 implementation roadmap

Each step is a separate, reviewable commit; nothing deployed without approval.

Completed on feature/orie-engine:
1. Conference schema and RPCs in migrations 008–009, separate deploy/verify/rollback bundle.
2. Safe TypeScript extraction library with HTTPS/allowlist/redirect/robots limits and structured parsers.
3. Admin-JWT manual Edge Function scanner; sequential Scan all due sources UI.
4. Admin workspace tabs for sources, records, pending changes, manual entries and review.
5. Curated starter source registry (AIOS, KOS, AAO, APAO, PAAO), all disabled until human attestation and policy review.
6. Recent-discovery alerts on the admin Overview with evidence-source links.
7. Optional scheduled scanner: Vault-backed HMAC-SHA256, five-minute signature window, one-time tick ledger, anon-only tick-bound RPCs, scan-log ownership binding. No service-role key; no automatic approval or publication. The Cron job is intentionally not created by migrations.

Remaining optional Phase 3 work: weekly admin digest of changes, PDF notice extraction, optional AI assist through the provider registry (off by default), and student-facing filters by subspecialty and state.
## 11. Risks and recommendations

| Risk | Recommendation |
|---|---|
| Society sites change layout; HTML rules break | Versioned per-source rules, fixtures, failure counter → source flagged on Overview after 3 failures |
| Many Indian announcements are PDFs/images/social posts | Manual Entry stays first-class; PDF extraction only in Phase 3 |
| Supabase Free project pauses when inactive; scheduled jobs then stop | Before activating the optional Cron job, check Free-plan limits and pause behaviour; manual scans remain available. |
| Edge Function time limits | Scheduled scans process one source and at most three URLs per tick; manual scans retain their existing cap. |
| Single administrator approves own verification | Acceptable now; optional "approver ≠ verifier" rule in Phase 2 if more admins join |
| Website terms of use | Check each source's terms during onboarding; prefer feeds/structured data; low rate |
| Over-trust in confidence score | Score orders queues only; every publication is a human decision |
| Deploy kit complexity grows | Migrations 007–009 ship with the ORIE deploy bundle, verification and rollback together |
