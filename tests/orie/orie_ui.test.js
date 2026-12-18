// ORIE admin workspace (assets/js/orie.js) in jsdom with a FAKE Supabase client: no network, no database.
// Checks every section renders, the workflows send the right calls, nothing auto-verifies, and external
// text is never interpreted as HTML.
// Usage: node tests/orie/orie_ui.test.js   (needs jsdom: cd tests/admin-sidebar && npm ci)
const fs = require('fs');
const path = require('path');
const { JSDOM } = require(path.join(__dirname, '../admin-sidebar/node_modules/jsdom'));

const ROOT = path.join(__dirname, '../..');
const SRC = fs.readFileSync(path.join(ROOT, 'assets/js/orie.js'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const ORIE_CSS = fs.readFileSync(path.join(ROOT, 'assets/css/orie.css'), 'utf8');
let pass = 0, fail = 0;
const check = (ok, name, detail) => { ok ? pass++ : fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ' — ' + detail : ''}`); };
const tick = () => new Promise(r => setTimeout(r, 0));
async function settle(n = 25) { for (let i = 0; i < n; i++) await tick(); }

const EVIL = '<img src=x onerror="window.__pwned=1">';
const U = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
function seed() {
  return {
    orie_providers: [
      { code: 'pubmed', name: 'PubMed (NCBI E-utilities)', role: 'discovery_and_verification', approved_for_verification: true, enabled: true, allowed_hosts: ['eutils.ncbi.nlm.nih.gov'], consecutive_failures: 0 },
      { code: 'europepmc', name: 'Europe PMC REST API', role: 'discovery', approved_for_verification: false, enabled: true, allowed_hosts: ['www.ebi.ac.uk'], consecutive_failures: 2, last_error: EVIL }
    ],
    orie_publications: [
      { id: U(1), doi: '10.1000/fict.1', pmid: '123', title: 'Fictional trial ' + EVIL, first_author: 'Rao', journal: 'Fict J', year: 2024, conflicts: {}, created_at: '2026-12-01' },
      { id: U(2), doi: '10.1000/fict.2', pmid: null, title: null, first_author: 'Iyer', journal: null, year: 2023,
        conflicts: { title: [{ provider: 'crossref', record_id: '10.1000/fict.2', value: 'A' }, { provider: 'europepmc', record_id: 'X', value: 'B' + EVIL }] }, created_at: '2026-12-02' }
    ],
    orie_publication_records: [{ publication_id: U(1), source_record_id: U(11), matched_by: 'doi' }, { publication_id: U(1), source_record_id: U(12), matched_by: 'pmid' }],
    orie_source_records: [
      { id: U(11), provider: 'crossref', provider_record_id: '10.1000/fict.1', source_url: 'https://api.crossref.org/works/10.1000/fict.1', retrieved_at: '2026-12-01', response_sha256: 'a'.repeat(64), response_bytes: 2048, metadata_sha256: 'b'.repeat(64), metadata: { title: EVIL } },
      { id: U(12), provider: 'pubmed', provider_record_id: '123', source_url: 'javascript:alert(1)', retrieved_at: '2026-12-01', metadata: {} }
    ],
    orie_searches: [{ id: U(21), query: { kind: 'topic', q: 'glaucoma' }, status: 'partial', created_at: '2026-12-01', publication_ids: [U(1), U(2)], provider_results: { pubmed: { status: 'ok', count: 1 }, crossref: { status: 'error', count: 0, error: { code: 'timeout' } } } }],
    orie_references: [{ id: U(31), original_citation: 'Rao A. Fictional trial. Fict J. 2024. doi:10.1000/fict.1 ' + EVIL, normalized_citation: null, origin: 'ai_generated', ai_generated: true, current_outcome: null, publication_id: U(1), created_at: '2026-12-03', parsed: {} }],
    orie_verification_attempts: [],
    orie_verification_decisions: [],
    orie_integrity_notices: [],
    orie_project_references: [],
    orie_topics: [{ id: U(41), subspecialty: 'glaucoma', name: 'Angle closure', parent_id: null }],
    orie_evidence_entries: [{ id: U(51), publication_id: U(1), topic_id: U(41), study_design: 'randomised_trial', evidence_status: 'emerging', status_rationale: 'One fictional trial ' + EVIL, main_findings: 'Fictional', created_at: '2026-12-04' }],
    orie_quality_appraisals: [],
    orie_statements: [{ id: U(61), topic_id: U(41), statement: 'A fictional statement without sources', certainty_label: 'insufficient', status: 'draft', created_at: '2026-12-04' }],
    orie_statement_sources: [],
    orie_research_projects: [{ id: U(71), title: 'Fictional project', question_type: 'therapy', pico: { P: 'adults' }, status: 'active', production_project_id: null, created_at: '2026-12-05' }],
    orie_matrix_rows: [], orie_research_notes: [],
    thesis_requests: [{ id: U(301), thesis_topic: 'Corneal imaging study', status: 'accepted' }],
    thesis_selection_cases: [
      { id: U(302), request_id: U(301), proposed_titles: ['Corneal imaging agreement study'], research_question: 'Does device A agree with device B?', pico: { population: 'adults', intervention: 'device A', comparison: 'device B', outcome: 'agreement' }, objectives: ['Compare agreement'], suggested_design: 'Cross-sectional agreement study', study_population: 'Adults attending clinic', feasibility: { clinical: 'good' }, recommendation: 'Proceed after guide review', decision: 'recommended', statistical_analysis_plan: 'Bland–Altman analysis', literature_gap: 'Local evidence gap', novelty_assessment: 'Novel in this setting', inclusion_criteria: 'Adults', exclusion_criteria: 'Prior surgery', updated_at: '2026-12-12' },
      { id: U(303), request_id: U(301), proposed_titles: ['Draft not approved'], research_question: '', decision: 'draft', updated_at: '2026-12-11' }
    ],
    production_projects: [{ id: U(81), title: 'Thesis X', created_at: '2026-11-01' }],
    production_references: [],
    orie_journal_items: [{ id: U(501), pmid: '39976940', doi: '10.1001/jamaophthalmol.2024.6555', title: 'Semaglutide and NAION ' + EVIL, journal: 'JAMA Ophthalmology', pub_date: '2025-04-01', authors: 'Cai CX, et al.', pub_types: ['Journal Article'], url: 'https://pubmed.ncbi.nlm.nih.gov/39976940/', status: 'new', found_at: '2026-12-16T00:00:00Z' }],
    thesis_compass_topics: [
      { id: U(601), subspecialty: 'Cornea & External Eye', title: 'Dry eye in pterygium ' + EVIL, study_design: 'Cross-sectional observational study', rationale: 'OPD based.', pubmed_query: 'pterygium AND dry eye', status: 'draft', refs_status: 'found', sort_order: 10,
        thesis_compass_refs: [{ pmid: '1', title: 'Paper one ' + EVIL, journal: 'Cornea', pub_year: 2020, url: 'https://pubmed.ncbi.nlm.nih.gov/1/', position: 1 }, { pmid: '2', title: 'Paper two', journal: 'Cornea', pub_year: 2021, url: 'javascript:alert(1)', position: 2 }] },
      { id: U(602), subspecialty: 'Cornea & External Eye', title: 'A topic with too few papers', pubmed_query: 'x', status: 'draft', refs_status: 'insufficient', sort_order: 20, thesis_compass_refs: [] },
      { id: U(603), subspecialty: 'Glaucoma', title: 'Glaucoma topic', pubmed_query: 'y', status: 'draft', refs_status: 'found', sort_order: 30, thesis_compass_refs: [] }
    ],
    orie_journal_scans: [{ ran_at: '2026-12-16T00:00:00Z', items_received: 12, items_new: 1, items_auto_published: 0, status: 'succeeded' }],
    orie_journal_settings: [{ auto_publish: true }],
    orie_conference_settings: [{ auto_publish: true }],
    orie_conference_sources: [
      { id: U(91), short_code: 'FICT', name: 'Fictional Society', organisation: 'Fict Org', scope: 'national', base_url: 'https://conf.example.org/', allowed_hosts: ['conf.example.org'], access_method: 'jsonld', enabled: false, is_official: false, official_verified_at: null, official_verified_by: null, robots_allows: null, terms_allow: null, policy_reviewed_at: null, policy_reviewed_by: null, consecutive_failures: 0 },
      { id: U(92), short_code: 'RECENT', name: 'Reviewed society', organisation: 'Fict Org', scope: 'international', base_url: 'https://recent.example.org/', allowed_hosts: ['recent.example.org'], access_method: 'jsonld', enabled: true, is_official: true, official_verified_at: '2026-11-01T00:00:00Z', official_verified_by: U(8), robots_allows: true, terms_allow: true, policy_reviewed_at: '2026-11-01T00:00:00Z', policy_reviewed_by: U(8), scan_interval: '7 days', last_scan_at: new Date(Date.now() - 8 * 86400000).toISOString(), consecutive_failures: 0 }
    ],
    orie_conferences: [{ id: U(101), name: 'Fictional Congress ' + EVIL, status: 'verification', origin: 'discovered', start_date: '2027-02-01', end_date: '2027-02-03', city: 'Pune', country: 'India', official_website: 'https://conf.example.org/2027', field_provenance: { start_date: { by: 'scanner', discovery_id: U(111) } }, official_source_verified: false, dates_verified: false, possible_calendar_duplicate: null, duplicate_of: null }],
    orie_conference_discoveries: [{ id: U(111), conference_id: U(101), source_id: U(91), name: 'Fictional Congress', match_status: 'matched', source_url: 'https://conf.example.org/2027', fetched_at: '2026-12-01', extraction_method: 'jsonld', extractor_version: 'orie-conf-1.0', evidence: { start_date: { snippet: '"startDate": "2027-02-01" ' + EVIL } }, dropped_fields: ['venue:no_evidence'], validation_issues: [], created_at: '2026-12-01' }],
    orie_conference_change_logs: [{ id: 5, conference_id: U(101), discovery_id: U(111), change_type: 'field_change', field_name: 'start_date', old_value: '2027-02-01', new_value: '2027-02-02', detected_by: 'scanner', review_status: 'pending', created_at: '2026-12-02' }],
    orie_conference_scan_logs: [{ id: U(121), source_id: U(91), status: 'failed', started_at: '2026-12-01', urls_fetched: 0, items_found: 0, discoveries_created: 0, discoveries_unchanged: 0, ai_used: false, errors: [{ code: 'robots_disallowed', url: 'https://conf.example.org/x' }] }]
  };
}

function fakeClient(opts = {}) {
  const db = seed();
  const calls = { rpc: [], fn: [], insert: [], update: [] };
  let nextId = 1000;
  function from(table) {
    const ops = [];
    let mode = 'select', payload = null, returning = false;
    const b = {
      select(c) { if (mode !== 'select') returning = true; ops.push(['select', c]); return b; },
      eq(c, v) { ops.push(['eq', c, v]); return b; },
      in(c, v) { ops.push(['in', c, v]); return b; },
      not(c, o, v) { ops.push(['not', c, o, v]); return b; },
      order(c, o) { ops.push(['order', c, o]); return b; },
      limit(n) { ops.push(['limit', n]); return b; },
      insert(v) { mode = 'insert'; payload = v; return b; },
      update(v) { mode = 'update'; payload = v; return b; },
      then(res, rej) {
        let out;
        if (opts.missing && table.startsWith('orie_')) out = { data: null, error: { code: '42P01', message: `relation "public.${table}" does not exist` } };
        else {
          let rows = (db[table] || []).slice();
          for (const o of ops) {
            if (o[0] === 'eq') rows = rows.filter(r => r[o[1]] === o[2]);
            if (o[0] === 'in') rows = rows.filter(r => o[2].includes(r[o[1]]));
            if (o[0] === 'not') rows = rows.filter(r => r[o[1]] !== null && r[o[1]] !== undefined);
          }
          if (mode === 'insert') {
            const list = (Array.isArray(payload) ? payload : [payload]).map(r => Object.assign({ id: U(nextId++), created_at: '2026-12-10' }, r));
            calls.insert.push({ table, rows: list });
            db[table] = (db[table] || []).concat(list);
            out = { data: returning ? list.map(r => ({ id: r.id })) : null, error: null };
          } else if (mode === 'update') {
            calls.update.push({ table, values: payload, ops });
            rows.forEach(r => Object.assign(r, payload));
            out = { data: null, error: null };
          } else {
            const lim = ops.find(o => o[0] === 'limit');
            out = { data: lim ? rows.slice(0, lim[1]) : rows, error: null };
          }
        }
        return Promise.resolve(out).then(res, rej);
      }
    };
    return b;
  }
  const rpcResults = Object.assign({
    orie_reference_status: { eligible: false, reason: 'no ORIE-RVP-001 decision' },
    orie_submit_reference: U(32), orie_record_attempt: U(33), orie_decide: U(34),
    orie_eligible_project_references: [], orie_import_thesis_selection: U(72)
  }, opts.rpc || {});
  return {
    db, calls,
    from,
    rpc(name, args) {
      calls.rpc.push({ name, args });
      if (name === 'orie_record_attempt') db.orie_verification_attempts.unshift({ id: U(33), reference_id: args.p_reference_id, attempt_no: 1, protocol_version: 'ORIE-RVP-001 v1.0', proposed_outcome: 'VERIFIED', checks: args.p_checks, publisher: args.p_publisher, matched_fields: [], mismatched_fields: [], integrity_screened: true, created_at: '2026-12-10' });
      if (name === 'orie_import_thesis_selection') db.orie_research_projects.unshift({
        id: rpcResults.orie_import_thesis_selection, title: 'Corneal imaging agreement study', question_type: 'other',
        production_project_id: U(81), source_selection_case_id: args.p_selection_case_id, source_request_id: U(301),
        source_assessment_imported_at: '2026-12-14T00:00:00Z', source_assessment_snapshot: { decision: 'recommended' },
        status: 'active', created_at: '2026-12-14'
      });
      const r = rpcResults[name];
      return Promise.resolve(r instanceof Error ? { data: null, error: r } : { data: r === undefined ? null : r, error: null });
    },
    functions: {
      invoke(name, { body }) {
        calls.fn.push({ name, body });
        const h = (opts.fn || {})[name];
        const r = typeof h === 'function' ? h(body) : h;
        if (r && r.httpStatus) return Promise.resolve({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status: r.httpStatus, json: async () => r.body } } });
        if (r && r.fetchError) return Promise.resolve({ data: null, error: { name: 'FunctionsFetchError', message: 'Failed to send a request to the Edge Function', context: null } });
        return Promise.resolve({ data: r || {}, error: null });
      }
    }
  };
}

function setup(clientOpts) {
  const dom = new JSDOM(`<!doctype html><body><section id="admin-orie" data-orie-tab="overview"><nav class="tabbar">${
    ['overview', 'literature', 'queue', 'evidence', 'workspace', 'conferences', 'journals', 'compass', 'council', 'studio', 'sources', 'audit'].map(t => `<a href="#admin-orie" data-orie-tab="${t}">${t}</a>`).join('')
  }</nav><div id="orieNotice"></div><div id="orieBody"></div></section></body>`, { runScripts: 'outside-only', url: 'https://ocued.example/' });
  const w = dom.window;
  w.eval(SRC);
  const client = fakeClient(clientOpts);
  const confirms = [];
  const ctl = w.OcuOrie.create({ client, root: w.document.getElementById('admin-orie'), body: w.document.getElementById('orieBody'), notice: w.document.getElementById('orieNotice'),
    confirm: m => { confirms.push(m); return true; } });
  const $ = s => w.document.querySelector(s);
  const $$ = s => [...w.document.querySelectorAll(s)];
  const btn = text => $$('#orieBody button').find(b => b.textContent.trim() === text);
  const submit = form => form.dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
  return { w, client, ctl, $, $$, btn, submit, confirms, body: () => w.document.getElementById('orieBody'), notice: () => w.document.getElementById('orieNotice') };
}

(async () => {
  // ---- static checks ----
  console.log('Static checks');
  check(!/\.innerHTML\s*=|insertAdjacentHTML|outerHTML\s*=|document\.write|\beval\(|new Function/.test(SRC), 'orie.js never writes HTML strings or evaluates code');
  check(!/service_role|SERVICE_ROLE|sb_secret|apikey/i.test(SRC), 'orie.js holds no keys and no service-role reference');
  check(!/anthropic|openai|gemini|claude/i.test(SRC), 'orie.js has no AI provider');
  check(/<script src="assets\/js\/orie\.js(\?v=[0-9a-z]+)?"><\/script>/.test(HTML) && /<link rel="stylesheet" href="assets\/css\/orie\.css">/.test(HTML), 'index.html loads orie.js and orie.css from the site itself (CSP self)');
  const tabs = [...HTML.matchAll(/<a href="#admin-orie" data-orie-tab="([a-z]+)">([^<]+)</g)].map(m => m[1] + ':' + m[2]);
  check(tabs.join('|') === 'overview:Overview|literature:Literature Search|queue:Reference Verification Queue|evidence:Evidence Library|workspace:Research Workspace|conferences:Conference Intelligence|journals:Journal Updates|compass:Thesis Compass|council:AI Council|studio:Presentation Studio|sources:Source / API Status|audit:Verification Audit History',
    'the ORIE page has the twelve sections in order', tabs.join('|'));
  check(/'admin-orie', 'admin-payments'/.test(HTML) && /if \(id === 'admin-orie'\) return run\(loadOrie\);/.test(HTML), 'admin-orie is an admin page (guarded) with its own loader');
  check((HTML.match(/href="#admin-orie" data-page="admin-orie"/g) || []).length >= 4, 'reachable from the sidebar, Command Centre (quick action and card) and Production tools');

  // ---- h() safety ----
  {
    const { w } = setup();
    let threw = false; try { w.OcuOrie.h('a', { onclick: 'x' }); } catch (_) { threw = true; }
    let threw2 = false; try { w.OcuOrie.h('div', { innerHTML: '<b>x</b>' }); } catch (_) { threw2 = true; }
    check(threw && threw2, 'h() refuses inline handlers and innerHTML');
    check(w.OcuOrie.safeUrl('javascript:alert(1)') === null && w.OcuOrie.safeUrl('http://x.org') === null && w.OcuOrie.safeUrl('https://x.org/a') === 'https://x.org/a', 'links only from https addresses');
  }

  // ---- every section renders ----
  console.log('Sections');
  {
    const t = setup();
    for (const tab of t.w.OcuOrie.TABS) {
      await t.ctl.show(tab); await settle();
      const active = t.$$('.tabbar [data-orie-tab].active').map(a => a.dataset.orieTab);
      check(active.join() === tab && t.$('#admin-orie').dataset.orieTab === tab && t.body().children.length > 0 && !t.notice().classList.contains('is-error'),
        `${tab} renders and is the active tab`, t.notice().textContent);
    }
    check(t.$$('#orieBody img, img').length === 0 && t.w.__pwned === undefined, 'no injected markup rendered anywhere (titles, notes, snippets, errors)');
    // tab bar click
    t.$('.tabbar [data-orie-tab="sources"]').dispatchEvent(new t.w.MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    check(t.ctl.state.tab === 'sources' && /Literature providers/.test(t.body().textContent), 'clicking a tab opens that section');
    check(/No \(discovery only\)/.test(t.body().textContent), 'status shows Europe PMC as discovery only');
  }

  // ---- ORIE not installed ----
  {
    const t = setup({ missing: true });
    await t.ctl.show('queue'); await settle();
    check(/not installed/.test(t.notice().textContent) && t.notice().classList.contains('is-error'), 'missing ORIE tables: a clear "not installed" message, nothing else breaks');
  }

  // ---- literature search ----
  console.log('Literature search');
  {
    const t = setup({ fn: { 'orie-literature': body => body.action === 'search'
      ? { cached: false, status: 'partial', providers: { pubmed: { status: 'ok', count: 1 }, crossref: { status: 'error', count: 0, error: { code: 'rate_limited', message: 'Rate limited' } } },
          warnings: [], groups: [{ publication_ids: [U(1)] }, { publication_ids: [U(2)] }] } : {} } });
    await t.ctl.show('literature'); await settle();
    const form = t.$('#orieBody form');
    form.elements.q.value = 'angle closure';
    form.elements.kind.value = 'topic';
    form.elements.from.value = '2015';
    t.$$('#orieBody input[name=providers]').find(i => i.value === 'europepmc').checked = false;
    t.submit(form); await settle();
    const call = t.client.calls.fn[0];
    check(call && call.name === 'orie-literature' && call.body.action === 'search' && call.body.query.q === 'angle closure' && call.body.query.from === '2015'
      && JSON.stringify(call.body.providers) === '["pubmed","crossref"]' && call.body.refresh === false, 'search sends the query, years and chosen sources to the Edge Function', JSON.stringify(call));
    const text = t.body().textContent;
    check(/crossref: error/.test(text) && /incomplete/.test(t.$('#orieBody .status-msg').textContent), 'a failed source is shown and the result is marked incomplete');
    check(/Sources disagree — not combined/.test(text) && /The sources give different titles/.test(text), 'conflicting metadata is listed, not merged');
    const anchors = t.$$('#orieBody a.orie-ext');
    check(anchors.length > 0 && anchors.every(a => a.href.startsWith('https://') && a.rel === 'noopener noreferrer' && a.target === '_blank'), 'external links: https only, new tab, noopener');
    check(!anchors.some(a => /javascript/i.test(a.getAttribute('href'))), 'a javascript: source URL is not turned into a link');
    check(/No \(discovery only\)/.test(text) || /Yes/.test(text), 'source records show provenance and verification eligibility');
    check(text.includes('Raw response SHA-256 (2048 bytes, response not stored): ' + 'a'.repeat(64)) && text.includes('Parsed metadata SHA-256: ' + 'b'.repeat(64)),
      'a source record shows the raw response fingerprint and, separately, the parsed metadata fingerprint');
    // send to queue: second card has no agreed title but has a DOI
    const sendButtons = t.$$('#orieBody button').filter(b => b.textContent === 'Send to verification queue');
    sendButtons[0].click(); await settle();
    const sub = t.client.calls.rpc.find(c => c.name === 'orie_submit_reference');
    check(sub && sub.args.p_origin === 'search' && sub.args.p_parsed.doi === '10.1000/fict.1' && !('volume' in sub.args.p_parsed), 'send to queue: origin "search", only stored values (nothing invented)', JSON.stringify(sub && sub.args));
    check(/It is NOT verified/.test(t.body().textContent), 'the admin is told the reference is not verified yet');
    check(!t.client.calls.rpc.some(c => c.name === 'orie_record_attempt' || c.name === 'orie_decide'), 'searching never records an attempt or a decision');
  }

  // ---- verification workflow ----
  console.log('Reference verification');
  {
    const checks = {};
    for (const k of ['title', 'authors', 'journal', 'year', 'doi', 'pmid', 'volume_issue', 'pages']) checks[k] = { status: 'match', submitted: 'x', authoritative: [{ provider: 'crossref', value: 'x' + (k === 'title' ? EVIL : '') }] };
    checks.retraction = { status: 'clear' }; checks.correction = { status: 'clear' };
    const proposal = { protocol: 'ORIE-RVP-001 v1.0', reference_id: U(31), note: 'Proposal only.', warnings: [], providers: { crossref: { status: 'ok' }, pubmed: { status: 'error', error: { code: 'timeout' } } },
      proposal: { publication_id: U(1), source_record_ids: [U(11)], extracted: { doi: '10.1000/fict.1' }, checks, identifiers: { doi_resolved: '10.1000/fict.1' }, integrity_screened: true, notices: [], steps: [{ step: 'extraction', at: 'x', detail: 'y' }], preview_outcome: 'VERIFIED' } };
    const t = setup({ fn: { 'orie-literature': () => proposal } });
    await t.ctl.show('queue'); await settle();
    check(/AI-generated/.test(t.body().textContent), 'AI-generated references are labelled in the queue');
    t.btn('Open').click(); await settle();
    check(/Not eligible/.test(t.body().textContent) && /no ORIE-RVP-001 decision/.test(t.body().textContent), 'the reference shows it is not eligible yet, with the reason');
    t.btn('Run ORIE-RVP-001 checks').click(); await settle();
    check(t.client.calls.fn.at(-1).body.action === 'verify' && t.client.calls.fn.at(-1).body.reference_id === U(31), 'run checks asks the Edge Function for a proposal');
    check(/pubmed failed/.test(t.body().textContent), 'a provider failure during verification is reported');
    const rows = t.$$('#orieBody tr[data-check]');
    check(rows.length === 10, 'the proposal shows all ten ORIE-RVP-001 checks', rows.length);
    check(t.client.calls.rpc.every(c => c.name !== 'orie_record_attempt'), 'nothing is recorded before the reviewer acts');
    const form = t.$('#orieBody form.orie-checks');
    form.elements.status_volume_issue.value = 'unavailable';
    form.elements.note_volume_issue.value = '';
    t.submit(form); await settle();
    check(!t.client.calls.rpc.some(c => c.name === 'orie_record_attempt') && /Explain why "volume_issue"/.test(t.body().textContent), '"unavailable" without a note is refused before sending');
    form.elements.note_volume_issue.value = 'Not in either record';
    form.elements.pub_checked.checked = true;
    t.submit(form); await settle();
    check(!t.client.calls.rpc.some(c => c.name === 'orie_record_attempt') && /Describe what the publisher record showed/.test(t.body().textContent), 'a claimed publisher check without notes is refused before sending');
    form.elements.pub_notes.value = 'ok';
    t.submit(form); await settle();
    check(!t.client.calls.rpc.some(c => c.name === 'orie_record_attempt'), 'publisher notes that are too short are refused before sending');
    form.elements.pub_notes.value = 'Publisher page shows the same title, authors and pages';
    t.submit(form); await settle();
    const att = t.client.calls.rpc.find(c => c.name === 'orie_record_attempt');
    check(att && Object.keys(att.args.p_checks).length === 10 && att.args.p_checks.volume_issue.status === 'unavailable' && att.args.p_checks.volume_issue.note === 'Not in either record'
      && att.args.p_publication_id === U(1) && att.args.p_integrity_screened === true && att.args.p_publisher.checked === true && att.args.p_publisher.url === 'https://doi.org/10.1000/fict.1' && att.args.p_publisher.notes === 'Publisher page shows the same title, authors and pages'
      && att.args.p_steps.some(s => s.step === 'human_review' && /volume_issue/.test(s.detail)), 'record attempt sends the reviewer\'s checks, evidence ids, publisher check and a human-review step', JSON.stringify(att && att.args.p_steps));
    await settle();
    const dform = t.$('#orieBody form.orie-decide');
    check(!!dform, 'after the attempt a decision form is shown');
    check(dform && /Publisher record checked: https:\/\/doi\.org\/10\.1000\/fict\.1/.test(dform.textContent) && /same title, authors and pages/.test(dform.textContent), 'the decision form shows the attempt\'s publisher evidence');
    dform.elements.outcome.value = 'VERIFIED';
    dform.elements.notes.value = 'Checked Crossref and PubMed records';
    t.submit(dform); await settle();
    check(!t.client.calls.rpc.some(c => c.name === 'orie_decide') && /Tick the confirmation/.test(t.body().textContent), 'VERIFIED without attestation is refused');
    dform.elements.attest.checked = true;
    t.submit(dform); await settle();
    check(!t.client.calls.rpc.some(c => c.name === 'orie_decide') && /Confirm that you checked the publisher/.test(t.body().textContent), 'VERIFIED without the publisher confirmation is refused before sending');
    dform.elements.publisher.checked = true;
    t.submit(dform); await settle();
    const dec = t.client.calls.rpc.find(c => c.name === 'orie_decide');
    check(dec && dec.args.p_outcome === 'VERIFIED' && dec.args.p_attest === true && dec.args.p_publisher_checked === true && dec.args.p_attempt_id === U(33) && t.confirms.length === 1, 'the decision is recorded only after confirmation, with attestation', JSON.stringify(dec && dec.args));
  }

  // ---- Edge Function error ----
  {
    const t = setup({ fn: { 'orie-literature': { httpStatus: 403, body: { error: 'Administrator access required.' } } } });
    await t.ctl.show('literature'); await settle();
    const form = t.$('#orieBody form'); form.elements.q.value = 'x';
    t.submit(form); await settle();
    check(/Administrator access required\./.test(t.$('#orieBody .status-msg').textContent), 'an Edge Function refusal shows its own message');
    const t2 = setup({ fn: { 'orie-literature': { httpStatus: 404, body: null } } });
    await t2.ctl.show('literature'); await settle();
    const f2 = t2.$('#orieBody form'); f2.elements.q.value = 'x';
    t2.submit(f2); await settle();
    check(/not deployed yet/.test(t2.$('#orieBody .status-msg').textContent), 'a missing Edge Function is reported as not deployed');
  }

  // ---- admin overview notifications ----
  {
    const t = setup();
    await t.ctl.show('overview'); await settle();
    const text = t.body().textContent;
    check(/Conference discovery alerts/.test(text) && /Fictional Congress/.test(text) && /Open evidence source/.test(text),
      'admin overview surfaces recent discoveries with source evidence links');
  }

  // ---- evidence and statements ----
  console.log('Evidence library');
  {
    const t = setup();
    await t.ctl.show('evidence'); await settle();
    const text = t.body().textContent;
    check(/Authenticity \(ORIE-RVP-001\)/.test(text) && /Quality appraisal/.test(text) && /Synthesis/.test(text) && /Statements \(human-approved\)/.test(text), 'authenticity, quality, synthesis and statements are separate');
    check(/Not decided/.test(text), 'an unverified publication shows its authenticity status, not a grade');
    check(/Unsupported: no supporting publication/.test(text), 'a statement without sources is labelled unsupported');
    t.btn('Approve').click(); await settle();
    const st = t.client.calls.rpc.find(c => c.name === 'orie_set_statement_status');
    check(st && st.args.p_status === 'approved', 'approval goes through orie_set_statement_status (the database checks sources)');
    check(!/score|\/10|grade [A-D]/i.test(text), 'no numerical scores or grades are shown');
  }

  // ---- workspace ----
  console.log('Research workspace');
  {
    const t = setup();
    await t.ctl.show('workspace'); await settle();
    const importForm = t.$$('#orieBody form').find(f => f.elements.selection_case);
    check(!!importForm && importForm.elements.selection_case.options.length === 2,
      'only recommended Thesis Selection assessments are offered for import');
    importForm.elements.selection_case.value = U(302);
    t.submit(importForm); await settle();
    const handoff = t.client.calls.rpc.find(c => c.name === 'orie_import_thesis_selection');
    check(handoff && handoff.args.p_selection_case_id === U(302) && /Thesis Selection handoff/.test(t.body().textContent),
      'import calls the admin handoff RPC and displays preserved source provenance');
    const existingProjectRow = t.$$('#orieBody tr').find(row => /Fictional project/.test(row.textContent));
    existingProjectRow.querySelector('button').click(); await settle();
    const text = t.body().textContent;
    check(/RoB 2/.test(text) && /not AI/.test(text), 'methodology guidance is rule-based and labelled');
    const qb = t.$$('#orieBody form').find(f => f.elements.pico_I);
    qb.elements.pico_I.value = 'laser iridotomy'; qb.elements.pico_O.value = 'IOP';
    t.btn('Build the question from PICO').click();
    check(qb.elements.question.value === 'In adults, does laser iridotomy change IOP?', 'the question builder composes the question from PICO', qb.elements.question.value);
    t.submit(qb); await settle();
    const up = t.client.calls.update.find(u => u.table === 'orie_research_projects');
    check(up && up.values.pico.I === 'laser iridotomy' && up.values.question.startsWith('In adults'), 'saving updates the project');
    const md = t.ctl.exportMarkdown({ title: 'P', question_type: 'therapy', pico: {}, question: 'Q' }, [],
      [{ kind: 'statement', support: 'unsupported', body: 'S1', publication_ids: [] }, { kind: 'note', support: 'uncertain', body: 'S2', publication_ids: [] }, { kind: 'statement', support: 'supported', body: 'S3', publication_ids: [U(1)] }],
      new Map([[U(1), { id: U(1), title: 'T', year: 2024, doi: '10.1/x' }]]), [{ r: { citation: 'C1' }, eligible: true }, { r: { citation: 'C2' }, eligible: false }]);
    check(/\[UNSUPPORTED\] S1/.test(md) && /\[UNCERTAIN \(not yet supported\)\] S2/.test(md) && /\[SUPPORTED\] S3 — sources: T \(2024\)/.test(md)
      && /\[ORIE VERIFIED, eligible\] C1/.test(md) && /\[NOT eligible\] C2/.test(md), 'the Markdown export labels support and ORIE eligibility');
  }

  // ---- approved Thesis Selection handoff ----
  {
    const t = setup();
    await t.ctl.show('workspace'); await settle();
    const form = t.$$('#orieBody form').find(f => f.elements.selection_case);
    check(!!form && [...form.elements.selection_case.options].some(o => o.value === U(302)),
      'recommended Thesis Selection assessments are offered for import');
    form.elements.selection_case.value = U(302);
    t.submit(form); await settle();
    const call = t.client.calls.rpc.find(c => c.name === 'orie_import_thesis_selection');
    check(call && call.args.p_selection_case_id === U(302) && t.ctl.state.projectId === U(72),
      'import calls the administrator RPC and opens the returned ORIE research project');
    check(/traceable source snapshot/.test(t.notice().textContent),
      'handoff confirms provenance and preserves the Thesis Production acceptance gate');
    const refreshed = t.$$('#orieBody form').find(f => f.elements.selection_case);
    check(![...refreshed.elements.selection_case.options].some(o => o.value === U(302)),
      'an imported assessment is removed from the available-import list');
  }

  // ---- conference intelligence ----
  console.log('Conference intelligence');
  {
    const t = setup({ fn: { 'orie-conference-scan': { scan_id: 'x', status: 'succeeded', urls_fetched: 1, items_found: 2, errors: [] } } });
    t.ctl.state.convTab = 'sources';
    await t.ctl.show('conferences'); await settle();
    check(t.btn('Enable').disabled && t.btn('Scan now').disabled && /Not attested/.test(t.body().textContent) && /Policy not reviewed/.test(t.body().textContent),
      'an unreviewed candidate cannot be enabled, scanned or batch-scanned from the UI');
    t.btn('Enable').click(); await settle();
    check(!t.client.calls.update.some(u => u.table === 'orie_conference_sources' && u.values.enabled === true),
      'the UI refuses enable attempts until official attestation and both policy reviews exist');
    const readyScanButton = t.$$('#orieBody button').find(b => b.textContent === 'Scan now' && !b.disabled);
    check(!!readyScanButton, 'a fully attested and policy-reviewed source exposes the scan action');
    readyScanButton.click(); await settle();
    const scan = t.client.calls.fn.find(c => c.name === 'orie-conference-scan');
    check(scan && scan.body.action === 'scan' && scan.body.source_id === U(92) && /Nothing was published/.test(t.notice().textContent) && t.notice().classList.contains('is-success'),
      'scan calls the Edge Function only for a fully reviewed source and says nothing was published');
    const batch = t.btn('Scan all due sources (1)');
    check(!!batch && !batch.disabled, 'only enabled, fully reviewed sources whose interval elapsed are available to the sequential batch scanner');
    batch.click(); await settle();
    check(t.client.calls.fn.filter(c => c.name === 'orie-conference-scan').length === 2 && /Batch complete/.test(t.notice().textContent) && /No conference was published/.test(t.notice().textContent),
      'batch scanner runs each eligible source sequentially and never publishes automatically');
    t.ctl.state.convTab = 'records';
    await t.ctl.show('conferences'); await settle();
    check(!!t.btn('Needs review (1)') && !!t.btn('Approved (0)') && !!t.btn('Rejected (0)') && /Source evidence available/.test(t.body().textContent), 'conference records use simple status filters and clear source-evidence labels');
    t.btn('All records (1)').click(); await settle();
    check(!!t.btn('All records (1)') && /Fictional Congress/.test(t.body().textContent), 'All records filter remains selected and lists the record');
    t.btn('Needs review (1)').click(); await settle();
    t.btn('Review details').click(); await settle();
    const text = t.body().textContent;
    check(/View source/.test(text) && /"startDate": "2027-02-01"/.test(text) && /venue:no_evidence/.test(text), 'a record shows simple field details, source evidence and dropped fields');
    check(t.$$('#orieBody button').some(b => b.textContent === 'Move to pending approval') && !t.$$('#orieBody button').some(b => /Publish/.test(b.textContent)), 'workflow moves follow the allowed transitions; no publish before approval');
    t.ctl.state.convTab = 'changes';
    await t.ctl.show('conferences'); await settle();
    t.btn('Accept').click(); await settle();
    const rc = t.client.calls.rpc.find(c => c.name === 'orie_review_change');
    check(rc && rc.args.p_change_id === 5 && rc.args.p_accept === true, 'a detected change is applied only when a person accepts it');
    t.ctl.state.convTab = 'new';
    await t.ctl.show('conferences'); await settle();
    const mf = t.$('#orieBody form');
    mf.elements.name.value = 'Manual Meet'; mf.elements.start_date.value = '2027-03-01';
    t.submit(mf); await settle();
    const ins = t.client.calls.insert.find(i => i.table === 'orie_conferences');
    check(ins && ins.rows[0].name === 'Manual Meet' && !('status' in ins.rows[0]) && !('published_at' in ins.rows[0]), 'a manual record is a draft (no status or publication fields sent)');
  }

  // ---- Edge Function transport diagnostics ----
  {
    const t = setup({ fn: { 'orie-literature': () => ({ fetchError: true }) } });
    await t.ctl.show('queue'); await settle();
    t.btn('Open').click(); await settle();
    t.btn('Run ORIE-RVP-001 checks').click(); await settle();
    check(/could not reach orie-literature/.test(t.body().textContent)
      && /https:\/\/ocued\.example/.test(t.body().textContent)
      && /CORS allowlist/.test(t.body().textContent),
      'a fetch/CORS failure explains the function, exact app origin and likely allowlist issue');
    check(t.client.calls.rpc.every(c => c.name !== 'orie_record_attempt' && c.name !== 'orie_decide'),
      'a failed Edge Function request cannot create an attempt or decision');
  }

  // ---- audit ----
  {
    const t = setup();
    t.client.db.orie_verification_decisions.push({ id: U(201), reference_id: U(31), attempt_id: U(202), outcome: 'VERIFIED', proposed_outcome: 'VERIFIED', protocol_version: 'ORIE-RVP-001 v1.0', reviewer: U(7), notes: 'Checked both records', attested: true, publisher_checked: false, decided_at: '2026-12-11' });
    await t.ctl.show('audit'); await settle();
    check(/Checked both records/.test(t.body().textContent) && /immutable/.test(t.body().textContent), 'the audit history lists decisions with protocol, reviewer and notes');
    const input = t.$('#orieBody input[type=search]');
    input.value = 'nothing-matches'; input.dispatchEvent(new t.w.Event('input'));
    check(!/Checked both records/.test(t.body().textContent), 'the audit filter narrows the list');
  }


  // ---- journal updates ----
  console.log('Journal updates');
  {
    const t = setup();
    await t.ctl.show('journals'); await settle();
    check(/Semaglutide and NAION/.test(t.body().textContent) && /12 found, 1 new/.test(t.body().textContent) && /never the abstract/.test(t.body().textContent),
      'journal candidates and the last lookup are listed, with the metadata-only rule stated');
    check(t.$$('#orieBody a').some(a => a.href === 'https://pubmed.ncbi.nlm.nih.gov/39976940/') && t.$$('#orieBody img').length === 0, 'PubMed link shown; title markup is not rendered');
    t.$('#orieBody input[name=note]').value = 'Risk smaller than first reported.';
    t.btn('Publish to students').click(); await settle();
    const call = t.client.calls.rpc.find(c => c.name === 'orie_publish_journal_item');
    check(call && call.args.p_item_id === U(501) && call.args.p_note === 'Risk smaller than first reported.', 'Publish calls the admin RPC with the item and note');
    await t.ctl.show('journals'); await settle();
    t.btn('Dismiss').click(); await settle();
    check(t.client.calls.rpc.some(c => c.name === 'orie_dismiss_journal_item') && t.confirms.some(m => /Dismiss this article/.test(m)), 'Dismiss asks for confirmation and calls the admin RPC');
  }

  // ---- Thesis Compass review ----
  console.log('Thesis Compass');
  {
    const t = setup();
    await t.ctl.show('compass'); await settle();
    const text = t.body().textContent;
    check(/Dry eye in pterygium/.test(text) && !/too few papers/.test(text) && !/Glaucoma topic/.test(text), 'shows ready topics of the chosen subspecialty only', text.slice(0, 300));
    const links = t.$$('#orieBody a').map(a => a.getAttribute('href'));
    check(links.includes('https://pubmed.ncbi.nlm.nih.gov/1/') && !links.some(l => /^javascript/i.test(l || '')), 'reference links are https only', links.join(' '));
    t.btn('Approve all ready topics in Cornea & External Eye').click(); await settle();
    const up = t.client.calls.update.find(u => u.table === 'thesis_compass_topics');
    check(up && up.values.status === 'published' && up.ops.some(o => o[0] === 'in' && o[2].join() === U(601)) && t.confirms.some(m => /Publish 1 topics in Cornea/.test(m)),
      'bulk approve asks first and publishes only the ready topics of that subspecialty', JSON.stringify(up));
  }

  // ---- responsive table layout ----
  check(/#admin-orie\s+\.orie-table\s*\{[^}]*min-width:\s*760px/s.test(ORIE_CSS), 'ORIE tables retain a readable minimum width on narrow screens');
  check(/#admin-orie\s+\.orie-table\s+th\s*\{[^}]*word-break:\s*normal[^}]*overflow-wrap:\s*normal/s.test(ORIE_CSS), 'ORIE table headings wrap at word boundaries instead of splitting into vertical letters');

  console.log(`RESULT orie ui: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
