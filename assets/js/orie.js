/* OcuEd ORIE (Ophthalmology Research Intelligence Engine): the admin workspace.
 *
 * Admin-only. The page guard (showPage) already refuses non-admins; every table and RPC used here is also
 * refused by the database (RLS + orie_require_admin()) and both Edge Functions check is_ocued_admin() before
 * any external request. This file never decides anything the database decides again.
 *
 * Safety rules for this file (tested in tests/orie/orie_ui.test.js):
 *   - All external and stored text is rendered with textContent (the h() helper); no innerHTML with data.
 *   - Links are made only from https:// addresses, open in a new tab with rel="noopener noreferrer".
 *   - Calls go through the signed-in admin's own Supabase client (their JWT). No keys live here.
 *   - No AI in this file. The AI Council and Presentation Studio sections live in assets/js/orie-studio.js and
 *     reach free-tier AI only through the orie-ai Edge Function (docs/orie/AI_COUNCIL.md).
 *     Nothing is verified, approved or published automatically: every such step is a person's action.
 */
(function (global) {
  'use strict';

  const TABS = ['overview', 'literature', 'queue', 'evidence', 'workspace', 'conferences', 'journals', 'compass', 'council', 'studio', 'sources', 'audit'];
  const TAB_LABELS = {
    overview: 'Overview', literature: 'Literature Search', queue: 'Reference Verification Queue', evidence: 'Evidence Library',
    workspace: 'Research Workspace', conferences: 'Conference Intelligence', journals: 'Journal Updates', compass: 'Thesis Compass', council: 'AI Council', studio: 'Presentation Studio', sources: 'Source / API Status', audit: 'Verification Audit History'
  };
  const PROTOCOL = 'ORIE-RVP-001 v1.0';
  const CHECKS = [
    ['title', 'Title'], ['authors', 'Authors and author order'], ['journal', 'Journal'], ['year', 'Year (online vs issue)'],
    ['doi', 'DOI'], ['pmid', 'PMID'], ['volume_issue', 'Volume / issue'], ['pages', 'Pages / article number'],
    ['retraction', 'Retraction screening'], ['correction', 'Correction / erratum screening']
  ];
  const CHECK_STATUSES = ['match', 'mismatch', 'unavailable', 'not_applicable'];
  const SCREEN_STATUSES = ['clear', 'notice', 'unavailable'];
  const OUTCOMES = ['VERIFIED', 'PARTIALLY VERIFIED', 'UNVERIFIED', 'RETRACTED OR CORRECTED'];
  const SUBSPECIALTIES = ['general', 'cornea', 'cataract', 'glaucoma', 'retina', 'uvea', 'neuro_ophthalmology', 'paediatric',
    'oculoplasty', 'refractive', 'community', 'research_methods'];
  const DESIGNS = ['randomised_trial', 'non_randomised_trial', 'cohort', 'case_control', 'cross_sectional', 'case_series', 'case_report',
    'systematic_review', 'meta_analysis', 'diagnostic_accuracy', 'qualitative', 'guideline', 'narrative_review', 'laboratory', 'other'];
  const EVIDENCE_STATUS = ['insufficient', 'emerging', 'established', 'conflicting', 'unsupported'];
  const QUESTION_TYPES = ['therapy', 'diagnosis', 'prognosis', 'aetiology', 'prevalence', 'qualitative', 'methodology', 'other'];
  const CONF_STATUS = ['discovered', 'verification', 'pending_approval', 'approved', 'published', 'rejected', 'archived'];
  const CONF_NEXT = {
    discovered: ['verification', 'rejected', 'archived'], verification: ['pending_approval', 'discovered', 'rejected'],
    pending_approval: ['approved', 'verification', 'rejected'], approved: ['verification', 'archived'],
    published: ['approved', 'archived'], rejected: ['discovered', 'archived'], archived: ['discovered']
  };
  const CONF_FIELDS = [['name', 'Name'], ['organiser', 'Organiser'], ['edition_year', 'Edition year'], ['start_date', 'Start date'],
    ['end_date', 'End date'], ['venue', 'Venue'], ['city', 'City'], ['state', 'State'], ['country', 'Country'],
    ['registration_deadline', 'Registration deadline'], ['abstract_deadline', 'Abstract deadline'], ['fees_text', 'Fees'],
    ['official_website', 'Official website'], ['registration_url', 'Registration page'], ['source_url', 'Source page']];

  // General, rule-based study-design guidance (no AI). Shown with a note that it does not replace a statistician.
  const METHOD_GUIDE = {
    therapy: ['Preferred design: randomised controlled trial; otherwise a prospective comparative cohort.',
      'Risk of bias: RoB 2 (trials) or ROBINS-I (non-randomised). Report with CONSORT / STROBE.',
      'Pre-specify the primary outcome and calculate the sample size from it.',
      'Two eyes of one patient are not independent: analyse one eye per patient or use GEE / mixed models.'],
    diagnosis: ['Design: cross-sectional diagnostic accuracy study against an accepted reference standard.',
      'Risk of bias: QUADAS-2. Report with STARD.',
      'Report sensitivity, specificity and predictive values with 95% confidence intervals; ROC analysis for continuous tests.'],
    prognosis: ['Design: inception cohort with complete follow-up.',
      'Risk of bias: QUIPS; prediction models: PROBAST and TRIPOD.',
      'Time-to-event outcomes: Kaplan–Meier and Cox regression; report losses to follow-up.'],
    aetiology: ['Design: cohort or case-control study.',
      'Risk of bias: Newcastle–Ottawa Scale or ROBINS-E. Report with STROBE.',
      'Report odds or risk ratios with 95% CIs; adjust for confounders chosen in advance.'],
    prevalence: ['Design: population-based cross-sectional survey with a defined sampling frame.',
      'Appraisal: JBI checklist for prevalence studies. Report with STROBE.',
      'Report proportions with 95% CIs; account for the design effect of cluster sampling.'],
    qualitative: ['Design: interviews or focus groups with purposive sampling until saturation.',
      'Appraisal: CASP qualitative checklist. Report with COREQ / SRQR.', 'Analysis: thematic or framework analysis.'],
    methodology: ['State the measurement property studied (reliability, agreement, validity).',
      'Agreement: Bland–Altman limits of agreement; reliability: intraclass correlation.'],
    other: ['Define the question (PICO / PECO) before choosing a design.', 'Name the reporting guideline that fits the design (EQUATOR Network).']
  };

  // ---------- DOM helpers ----------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = String(v);
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
        else if (k === 'value' || k === 'checked' || k === 'selected' || k === 'disabled' || k === 'multiple') el[k] = v;
        else if (/^on/i.test(k) || k === 'innerHTML' || k === 'outerHTML') throw new Error('h(): ' + k + ' is not allowed');
        else el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    append(el, kids);
    return el;
  }
  function append(el, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k === null || k === undefined || k === false) continue;
      el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    }
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  function safeUrl(u) { return typeof u === 'string' && /^https:\/\/[^\s/]+(\/\S*)?$/i.test(u.trim()) ? u.trim() : null; }
  function link(url, text) {
    const u = safeUrl(url);
    return u ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer', class: 'orie-ext' }, text || u) : h('span', null, text || '');
  }
  const doiUrl = d => (d ? 'https://doi.org/' + encodeURI(String(d)) : null);
  const pmidUrl = p => (/^\d{1,9}$/.test(String(p || '')) ? 'https://pubmed.ncbi.nlm.nih.gov/' + p + '/' : null);
  function fmt(v) {
    if (!v) return '—';
    const d = new Date(v);
    return isNaN(d) ? String(v) : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function fmtDay(v) {
    if (!v) return '—';
    const d = new Date(String(v).length === 10 ? v + 'T00:00:00' : v);
    return isNaN(d) ? String(v) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  const short = id => (id ? String(id).slice(0, 8) : '—');
  const words = s => String(s || '').replace(/_/g, ' ');
  function badge(text, kind) { return h('span', { class: 'orie-badge' + (kind ? ' is-' + kind : '') }, text); }
  function outcomeBadge(o) {
    if (!o) return badge('Not decided', 'none');
    return badge(o, { 'VERIFIED': 'ok', 'PARTIALLY VERIFIED': 'warn', 'UNVERIFIED': 'bad', 'RETRACTED OR CORRECTED': 'bad' }[o] || 'none');
  }
  function field(label, control, hint) {
    const id = control.id || ('orie-f-' + Math.random().toString(36).slice(2, 9));
    control.id = id;
    return h('div', { class: 'field' + (control.tagName === 'TEXTAREA' ? ' full' : '') }, h('label', { for: id }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
  }
  function select(name, options, value, extra) {
    return h('select', Object.assign({ name }, extra || {}), options.map(o => {
      const [v, t] = Array.isArray(o) ? o : [o, words(o)];
      return h('option', { value: v, selected: String(v) === String(value ?? '') }, t);
    }));
  }
  function table(headers, rows, cls) {
    return h('div', { class: 'table-wrap' }, h('table', { class: 'mini-table orie-table' + (cls ? ' ' + cls : '') },
      h('thead', null, h('tr', null, headers.map(x => h('th', { scope: 'col' }, x)))),
      h('tbody', null, rows.length ? rows : h('tr', null, h('td', { colspan: headers.length, class: 'muted' }, 'Nothing yet.')))));
  }
  function panel(title, ...kids) { return h('section', { class: 'panel orie-panel' }, title ? h('h3', { class: 'subhead' }, title) : null, kids); }
  function status() { return h('div', { class: 'status-msg', role: 'status' }); }
  function setMsg(el, type, text) {
    if (!el) return;
    el.classList.add('status-msg');
    el.classList.remove('is-info', 'is-success', 'is-error');
    el.textContent = text || '';
    if (type) el.classList.add('is-' + type);
  }
  function download(name, text, type) {
    const blob = new Blob([text], { type: type || 'text/markdown;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- controller ----------
  function create(opts) {
    const client = opts.client;
    const root = opts.root;                  // the #admin-orie section
    const body = opts.body;                  // where sections render
    const notice = opts.notice;
    const friendly = opts.friendlyError || (e => (e && e.message) || 'Something went wrong.');
    const confirmFn = opts.confirm || (m => global.confirm(m));
    const state = { tab: 'overview', token: 0, convTab: 'records', refId: null, projectId: null, confId: null, lastProposal: null };

    async function q(promise) {
      const { data, error } = await promise;
      if (error) throw error;
      return data;
    }
    async function rpc(name, args) { return q(client.rpc(name, args || {})); }
    async function fn(name, payload) {
      const { data, error } = await client.functions.invoke(name, { body: payload });
      if (error) {
        let b = null;
        try { b = await error.context.json(); } catch (_) { /* fetch/CORS failures have no readable response */ }
        const st = error.context && error.context.status;
        const raw = String(error.message || error.name || '');
        const fetchFailure = /FunctionsFetchError|failed to send a request|fetch failed|networkerror/i.test(error.name + ' ' + raw);
        const origin = global.location && global.location.origin ? global.location.origin : 'this website';
        const message = b && b.error ? b.error
          : st === 404 ? `The ${name} function is not deployed yet.`
          : st === 401 ? 'Supabase rejected your login. Log out, log in again and retry.'
          : fetchFailure ? `The browser could not reach ${name}; no backend response was received. Check the Edge Function CORS allowlist for ${origin}, then check network connectivity. Original error: ${raw || error.name || 'request failed'}`
          : raw || friendly(error, `The ${name} function is not available.`);
        const e = new Error(message);
        e.status = st; throw e;
      }
      return data;
    }
    const errText = e => (e && e.status !== undefined ? e.message : friendly(e));
    // Runs an action from a button: busy state, message, refresh.
    function action(btn, msgEl, work, done) {
      return async ev => {
        if (ev) ev.preventDefault();
        if (btn && btn.dataset.busy === '1') return;
        if (btn) { btn.dataset.busy = '1'; btn.disabled = true; }
        setMsg(msgEl, 'info', 'Working…');
        try {
          const res = await work();
          const text = typeof res === 'string' ? res : 'Saved.';
          if (res === false) setMsg(msgEl, null);
          else if (done) { await done(res); setMsg(notice, 'success', text); }   // the section was redrawn: report at page level
          else setMsg(msgEl, 'success', text);
        } catch (e) {
          setMsg(msgEl, 'error', errText(e));
        } finally {
          if (btn) { btn.dataset.busy = ''; btn.disabled = false; }
        }
      };
    }
    function tabButton(tab, text) {
      return h('button', { type: 'button', class: 'btn small ghost', on: { click: () => show(tab) } }, text || TAB_LABELS[tab]);
    }

    function setTab(tab) {
      if (!TABS.includes(tab)) tab = 'overview';
      state.tab = tab;
      root.dataset.orieTab = tab;
      root.querySelectorAll('.tabbar [data-orie-tab]').forEach(a => {
        const on = a.dataset.orieTab === tab;
        a.classList.toggle('active', on);
        if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      });
    }
    async function show(tab) {
      setTab(tab);
      const token = ++state.token;
      setMsg(notice, null);
      clear(body).appendChild(h('div', { class: 'empty' }, 'Loading…'));
      let node;
      try {
        node = await RENDER[state.tab]();
      } catch (e) {
        if (token !== state.token) return;
        clear(body);
        setMsg(notice, 'error', /orie_|does not exist|schema cache|PGRST/i.test(String(e && (e.message || e.code)))
          ? 'ORIE is not installed in this database yet (deploy/orie). Nothing else is affected.' : errText(e));
        return;
      }
      if (token !== state.token) return;   // a newer tab was opened meanwhile
      clear(body).appendChild(node);
    }
    const reload = () => show(state.tab);

    root.addEventListener('click', e => {
      const a = e.target.closest('.tabbar [data-orie-tab]');
      if (!a || !root.contains(a)) return;
      e.preventDefault();
      show(a.dataset.orieTab);
    });

    // ---------- shared loaders ----------
    async function publicationsById(ids) {
      if (!ids.length) return [];
      return q(client.from('orie_publications').select('id,doi,pmid,pmcid,title,first_author,journal,year,conflicts,created_at').in('id', ids.slice(0, 200)));
    }
    async function recordsFor(pubIds) {
      if (!pubIds.length) return new Map();
      const links = await q(client.from('orie_publication_records').select('publication_id,source_record_id,matched_by').in('publication_id', pubIds));
      const recIds = links.map(l => l.source_record_id);
      const recs = recIds.length ? await q(client.from('orie_source_records').select('id,provider,provider_record_id,source_url,retrieved_at,response_sha256,response_bytes,metadata_sha256,metadata').in('id', recIds)) : [];
      const byId = new Map(recs.map(r => [r.id, r]));
      const out = new Map();
      for (const l of links) {
        const r = byId.get(l.source_record_id);
        if (!r) continue;
        if (!out.has(l.publication_id)) out.set(l.publication_id, []);
        out.get(l.publication_id).push(Object.assign({ matched_by: l.matched_by }, r));
      }
      return out;
    }
    async function allPublications() {
      return q(client.from('orie_publications').select('id,doi,pmid,title,first_author,journal,year').order('created_at', { ascending: false }).limit(500));
    }
    const pubLabel = p => `${p.title || '[title differs between sources]'}${p.year ? ' (' + p.year + ')' : ''}${p.doi ? ' · ' + p.doi : p.pmid ? ' · PMID ' + p.pmid : ''}`;

    function publicationCard(p, records, refsByPub) {
      const recs = records || [];
      const conflicts = p.conflicts && typeof p.conflicts === 'object' ? Object.entries(p.conflicts) : [];
      const refs = (refsByPub && refsByPub.get(p.id)) || [];
      const msg = status();
      const addBtn = h('button', { type: 'button', class: 'btn small' }, 'Send to verification queue');
      addBtn.addEventListener('click', action(addBtn, msg, async () => {
        // Built only from values every source agreed on; nothing is filled in.
        const parts = [p.first_author, p.title, p.journal, p.year, p.doi ? 'doi:' + p.doi : null, p.pmid ? 'PMID: ' + p.pmid : null].filter(Boolean);
        if (!p.title && !p.doi && !p.pmid) throw new Error('The sources disagree on the title and give no identifier: add this citation by hand.');
        const parsed = {};
        for (const k of ['title', 'doi', 'pmid', 'journal', 'year']) if (p[k]) parsed[k] = String(p[k]);
        if (p.first_author) parsed.first_author = p.first_author;
        await rpc('orie_submit_reference', { p_citation: parts.join('. '), p_origin: 'search', p_parsed: parsed });
        return 'Added to the verification queue. It is NOT verified: open the queue and run ORIE-RVP-001.';
      }));
      return h('article', { class: 'orie-card', dataset: { publication: p.id } },
        h('h4', null, p.title || h('em', null, 'The sources give different titles (see conflicts)')),
        h('p', { class: 'muted' }, [p.first_author, p.journal, p.year].filter(Boolean).join(' · ') || 'No agreed author, journal or year'),
        h('p', { class: 'orie-ids' },
          p.doi ? ['DOI ', link(doiUrl(p.doi), p.doi), ' '] : null,
          p.pmid ? ['PMID ', link(pmidUrl(p.pmid), p.pmid), ' '] : null,
          p.pmcid ? ['PMCID ' + p.pmcid] : null),
        refs.length ? h('p', null, 'In the verification queue: ', refs.map(r => outcomeBadge(r.current_outcome))) : null,
        conflicts.length ? h('div', { class: 'orie-conflicts' }, h('strong', null, 'Sources disagree — not combined:'),
          h('ul', null, conflicts.map(([f, vals]) => h('li', null, f + ': ',
            (Array.isArray(vals) ? vals : []).map((v, i) => [i ? '; ' : '', `${v.provider} ${v.record_id || ''}: ${typeof v.value === 'object' ? JSON.stringify(v.value) : v.value}`]))))) : null,
        h('details', null, h('summary', null, `Source records (${recs.length}) — provenance`),
          table(['Provider', 'Record', 'Matched by', 'Retrieved', 'Approved for verification'], recs.map(r => h('tr', null,
            h('td', null, r.provider), h('td', null, link(r.source_url, r.provider_record_id)), h('td', null, words(r.matched_by)),
            h('td', null, fmt(r.retrieved_at)), h('td', null, r.provider === 'europepmc' ? 'No (discovery only)' : 'Yes')))),
          recs.map(r => h('details', { class: 'orie-raw' }, h('summary', null, `${r.provider} metadata as retrieved`),
            h('p', { class: 'muted orie-fingerprint' }, `Raw response SHA-256 (${r.response_bytes} bytes, response not stored): ${r.response_sha256}`),
            h('p', { class: 'muted orie-fingerprint' }, `Parsed metadata SHA-256: ${r.metadata_sha256}`),
            h('pre', null, JSON.stringify(r.metadata, null, 2))))),
        h('div', { class: 'row-actions' }, addBtn), msg);
    }

    // ---------- 1. Overview ----------
    async function renderOverview() {
      const [refs, provs, changes, confs, sources, discoveries, journalNew] = await Promise.all([
        q(client.from('orie_references').select('id,current_outcome').limit(2000)),
        q(client.from('orie_providers').select('code,name,enabled,last_success_at,last_failure_at,consecutive_failures')),
        q(client.from('orie_conference_change_logs').select('id').eq('review_status', 'pending').limit(500)).catch(() => []),
        q(client.from('orie_conferences').select('id,status').limit(2000)).catch(() => []),
        q(client.from('orie_conference_sources').select('id,enabled,name').limit(500)).catch(() => []),
        q(client.from('orie_conference_discoveries').select('id,name,source_id,source_url,match_status,created_at').order('created_at', { ascending: false }).limit(8)).catch(() => []),
        q(client.from('orie_journal_items').select('id').eq('status', 'new').limit(500)).catch(() => [])
      ]);
      const count = o => refs.filter(r => (r.current_outcome || null) === o).length;
      const stat = (label, value, tab) => h('article', { class: 'card stat orie-stat' }, h('h3', null, label),
        h('p', { class: 'admin-stat-value' }, String(value)), tab ? tabButton(tab, 'Open') : null);
      const failing = provs.filter(p => p.consecutive_failures > 0);
      return h('div', null,
        h('div', { class: 'admin-stats stat-row orie-stats' },
          stat('Awaiting a decision', count(null), 'queue'), stat('Verified', count('VERIFIED'), 'audit'),
          stat('Partially verified / unverified', count('PARTIALLY VERIFIED') + count('UNVERIFIED'), 'queue'),
          stat('Retracted or corrected', count('RETRACTED OR CORRECTED'), 'queue')),
        h('div', { class: 'admin-stats stat-row orie-stats' },
          stat('Conference records to review', confs.filter(c => ['discovered', 'verification', 'pending_approval'].includes(c.status)).length, 'conferences'),
          stat('Pending detected changes', changes.length, 'conferences'),
          stat('Enabled conference sources', `${sources.filter(s => s.enabled).length} / ${sources.length}`, 'sources'),
          stat('Journal articles waiting', journalNew.length, 'journals'),
          stat('Providers with recent failures', failing.length, 'sources')),
        panel('Conference discovery alerts',
          discoveries.length ? h('div', { class: 'item-list' }, discoveries.map(d => {
            const source = sources.find(x => x.id === d.source_id);
            return h('article', { class: 'item' },
              h('div', { class: 'item-main' },
                h('strong', null, d.name || 'Unlabelled discovery'),
                h('p', { class: 'muted' }, `${source ? source.name : 'Conference source'} · ${d.match_status} · ${new Date(d.created_at).toLocaleString()}`),
                h('a', { href: d.source_url, target: '_blank', rel: 'noopener noreferrer' }, 'Open evidence source')));
          })) : h('p', { class: 'muted' }, 'No conference discoveries yet. New scan results will appear here for admin review.'),
          h('div', { class: 'row-actions' }, tabButton('conferences', 'Review discoveries'), tabButton('sources', 'Manage sources'))),
        panel('How ORIE works',
          h('ul', { class: 'orie-list' },
            h('li', null, 'Literature search uses PubMed, Crossref and Europe PMC public APIs. No AI is used, and nothing here needs a paid service.'),
            h('li', null, 'A search result is not verification. References are verified only through ', h('strong', null, PROTOCOL),
              ' by a person, against Crossref, PubMed, PMC or the publisher record. Europe PMC is used for discovery only.'),
            h('li', null, 'Thesis AI and Publication Studio accept only references that are VERIFIED now, with complete evidence, a human decision, no retraction or correction notice, and a link to the project.'),
            h('li', null, 'Conference sources stay disabled until a person attests them and reviews robots.txt and the terms of use. Nothing is published to the student calendar without approval.'),
            h('li', null, 'AI assistance: disabled. ORIE works fully without it.'))),
        h('div', { class: 'row-actions' }, TABS.slice(1).map(t => tabButton(t))));
    }

    // ---------- 2. Literature search ----------
    async function renderLiterature() {
      const msg = status();
      const results = h('div', { class: 'item-list' });
      const form = h('form', { class: 'admin-form orie-form', novalidate: true },
        h('div', { class: 'form-grid' },
          field('Search by', select('kind', [['topic', 'Topic / keywords'], ['title', 'Title'], ['author', 'Author'], ['doi', 'DOI'], ['pmid', 'PMID']], 'topic')),
          field('Search for', h('input', { name: 'q', type: 'search', maxlength: 300, required: true, placeholder: 'e.g. primary angle closure glaucoma laser iridotomy' })),
          field('Published from (year)', h('input', { name: 'from', type: 'number', min: 1800, max: 2200, inputmode: 'numeric' })),
          field('Published to (year)', h('input', { name: 'to', type: 'number', min: 1800, max: 2200, inputmode: 'numeric' })),
          field('Results per source', h('input', { name: 'limit', type: 'number', min: 1, max: 50, value: '20' }))),
        h('fieldset', { class: 'orie-providers' }, h('legend', null, 'Sources'),
          [['pubmed', 'PubMed'], ['crossref', 'Crossref'], ['europepmc', 'Europe PMC (discovery only)']].map(([v, t]) =>
            h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'providers', value: v, checked: true }), ' ' + t))),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'refresh' }), ' Ignore the cached result (search again now)'),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn', type: 'submit' }, 'Search')),
        h('p', { class: 'hint' }, 'A search result is not verification. Send a record to the verification queue to check it under ' + PROTOCOL + '.'));
      form.addEventListener('submit', action(form.querySelector('button[type=submit]'), msg, async () => {
        const f = form.elements;
        const providers = [...form.querySelectorAll('input[name=providers]:checked')].map(i => i.value);
        const query = { kind: f.kind.value, q: f.q.value.trim() };
        if (!query.q) throw new Error('Type what to search for.');
        if (!providers.length) throw new Error('Choose at least one source.');
        if (f.from.value) query.from = f.from.value;
        if (f.to.value) query.to = f.to.value;
        if (f.limit.value) query.limit = Number(f.limit.value);
        const data = await fn('orie-literature', { action: 'search', query, providers, refresh: f.refresh.checked });
        await showResults(data, results);
        const st = data.cached ? 'cached' : data.status;
        if (st === 'failed') throw new Error('Every source failed. Check Source / API Status and try again later.');
        return st === 'partial' ? 'Some sources failed; results are incomplete (see the source list above the results).'
          : data.cached ? 'Showing a result cached in the last 24 hours. Tick "Ignore the cached result" to search again.' : 'Search complete.';
      }));
      const recent = await q(client.from('orie_searches').select('id,query,status,created_at,publication_ids').order('created_at', { ascending: false }).limit(10));
      return h('div', null, panel('Search the literature', form, msg), results,
        panel('Recent searches', table(['When', 'Query', 'Status', 'Results', ''], recent.map(s => {
          const b = h('button', { type: 'button', class: 'btn small ghost' }, 'Show');
          b.addEventListener('click', action(b, msg, async () => { await showResults({ cached: true, search: s }, results); return 'Showing a saved search.'; }));
          return h('tr', null, h('td', null, fmt(s.created_at)), h('td', null, `${s.query && s.query.kind}: ${s.query && s.query.q}`),
            h('td', null, s.status), h('td', null, String((s.publication_ids || []).length)), h('td', null, b));
        }))));
    }
    async function showResults(data, into) {
      clear(into);
      const ids = data.cached ? ((data.search && data.search.publication_ids) || [])
        : [...new Set((data.groups || []).flatMap(g => g.publication_ids || []))];
      const provs = data.cached ? (data.search && data.search.provider_results) || {} : data.providers || {};
      into.appendChild(h('div', { class: 'orie-provstatus' }, Object.entries(provs).map(([p, r]) =>
        badge(`${p}: ${r.status}${r.count !== undefined ? ' (' + r.count + ')' : ''}${r.error ? ' — ' + (r.error.message || r.error.code || r.error) : ''}`,
          r.status === 'ok' ? 'ok' : r.status === 'skipped' ? 'none' : 'bad'))));
      for (const w of data.warnings || []) into.appendChild(h('p', { class: 'notice' }, w));
      const pubs = await publicationsById(ids);
      const order = new Map(ids.map((id, i) => [id, i]));
      pubs.sort((a, b) => order.get(a.id) - order.get(b.id));
      const recs = await recordsFor(pubs.map(p => p.id));
      const refs = pubs.length ? await q(client.from('orie_references').select('id,publication_id,current_outcome').in('publication_id', pubs.map(p => p.id))) : [];
      const refsByPub = new Map();
      for (const r of refs) { if (!refsByPub.has(r.publication_id)) refsByPub.set(r.publication_id, []); refsByPub.get(r.publication_id).push(r); }
      if (!pubs.length) into.appendChild(h('div', { class: 'empty' }, 'No records found.'));
      for (const p of pubs) into.appendChild(publicationCard(p, recs.get(p.id), refsByPub));
    }

    // ---------- 3. Reference verification queue ----------
    async function renderQueue() {
      const msg = status();
      const [refs, attempts, decisions] = await Promise.all([
        q(client.from('orie_references').select('id,original_citation,origin,ai_generated,current_outcome,publication_id,created_at').order('created_at', { ascending: false }).limit(300)),
        q(client.from('orie_verification_attempts').select('id,reference_id,attempt_no,proposed_outcome,created_at').order('attempt_no', { ascending: false }).limit(2000)),
        q(client.from('orie_verification_decisions').select('id,reference_id,attempt_id,outcome,decided_at').order('decided_at', { ascending: false }).limit(2000))
      ]);
      const latestAttempt = new Map(), latestDecision = new Map();
      for (const a of attempts) if (!latestAttempt.has(a.reference_id)) latestAttempt.set(a.reference_id, a);
      for (const d of decisions) if (!latestDecision.has(d.reference_id)) latestDecision.set(d.reference_id, d);
      const needs = r => { const a = latestAttempt.get(r.id), d = latestDecision.get(r.id); return !a || !d || d.attempt_id !== a.id; };
      const form = h('form', { class: 'admin-form orie-form', novalidate: true },
        field('Citation', h('textarea', { name: 'citation', rows: 3, maxlength: 2000, required: true, placeholder: 'Paste one reference exactly as written (Vancouver or similar)' })),
        h('div', { class: 'form-grid' }, field('Where it came from', select('origin', [['manual', 'Typed or pasted by a person'], ['thesis', 'Thesis draft'], ['publication', 'Publication manuscript'], ['ai_generated', 'AI-generated text']], 'manual'),
          'AI-generated references are never verified automatically.')),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn', type: 'submit' }, 'Add to queue')));
      form.addEventListener('submit', action(form.querySelector('button'), msg, async () => {
        const c = form.elements.citation.value.trim();
        if (c.length < 5) throw new Error('Paste the full citation.');
        state.refId = await rpc('orie_submit_reference', { p_citation: c, p_origin: form.elements.origin.value });
        form.reset();
        return 'Added. Run the ORIE-RVP-001 checks below.';
      }, reload));
      const filter = select('filter', [['needs', 'Needs a decision'], ['all', 'All references']], state.queueFilter || 'needs');
      filter.addEventListener('change', () => { state.queueFilter = filter.value; reload(); });
      const shown = (state.queueFilter || 'needs') === 'all' ? refs : refs.filter(needs);
      const rows = shown.map(r => {
        const a = latestAttempt.get(r.id), d = latestDecision.get(r.id);
        const open = h('button', { type: 'button', class: 'btn small' + (state.refId === r.id ? '' : ' ghost') }, 'Open');
        open.addEventListener('click', () => { state.refId = r.id; reload(); });
        return h('tr', { class: state.refId === r.id ? 'chosen' : null }, h('td', { class: 'orie-cite' }, r.original_citation, r.ai_generated ? [' ', badge('AI-generated', 'warn')] : null),
          h('td', null, outcomeBadge(r.current_outcome)), h('td', null, a ? `#${a.attempt_no}: ${a.proposed_outcome}` : 'None'),
          h('td', null, d && a && d.attempt_id === a.id ? fmt(d.decided_at) : 'Awaiting review'), h('td', null, open));
      });
      const detail = h('div');
      if (state.refId) detail.appendChild(await renderReference(state.refId));
      return h('div', null, panel('Add a reference', form, msg),
        panel('Verification queue', field('Show', filter), table(['Citation', 'Current outcome', 'Latest attempt (proposed)', 'Decision', ''], rows)), detail);
    }

    async function renderReference(id) {
      const [ref] = await q(client.from('orie_references').select('*').eq('id', id).limit(1));
      if (!ref) return h('div', { class: 'empty' }, 'Reference not found.');
      const [attempts, decisions, st] = await Promise.all([
        q(client.from('orie_verification_attempts').select('*').eq('reference_id', id).order('attempt_no', { ascending: false })),
        q(client.from('orie_verification_decisions').select('*').eq('reference_id', id).order('decided_at', { ascending: false })),
        rpc('orie_reference_status', { p_reference_id: id }).catch(() => null)
      ]);
      const pub = ref.publication_id ? (await publicationsById([ref.publication_id]))[0] : null;
      const notices = ref.publication_id ? await q(client.from('orie_integrity_notices').select('*').eq('publication_id', ref.publication_id)) : [];
      const msg = status();
      const work = h('div');
      const runBtn = h('button', { type: 'button', class: 'btn' }, 'Run ORIE-RVP-001 checks');
      runBtn.addEventListener('click', action(runBtn, msg, async () => {
        const data = await fn('orie-literature', { action: 'verify', reference_id: id });
        state.lastProposal = { id, data };
        clear(work).appendChild(proposalEditor(ref, data, msg));
        const failed = Object.entries(data.providers || {}).filter(([, v]) => v.status === 'error');
        return failed.length ? `Proposal ready, but ${failed.map(f => f[0]).join(', ')} failed: unavailable checks stay unverified.` : 'Proposal ready. Review every check before recording it.';
      }));
      if (state.lastProposal && state.lastProposal.id === id) work.appendChild(proposalEditor(ref, state.lastProposal.data, msg));
      const latest = attempts[0];
      const latestDecided = latest && decisions.some(d => d.attempt_id === latest.id);
      return panel('Reference ' + short(id),
        h('dl', { class: 'orie-dl' },
          h('dt', null, 'Original citation'), h('dd', { class: 'orie-cite' }, ref.original_citation),
          h('dt', null, 'Normalised'), h('dd', null, ref.normalized_citation || '—'),
          h('dt', null, 'Origin'), h('dd', null, words(ref.origin), ref.ai_generated ? [' ', badge('AI-generated: never auto-verified', 'warn')] : null),
          h('dt', null, 'Matched publication'), h('dd', null, pub ? [pubLabel(pub), ' ', pub.doi ? link(doiUrl(pub.doi), 'DOI') : null, ' ', pub.pmid ? link(pmidUrl(pub.pmid), 'PubMed') : null] : 'None yet'),
          h('dt', null, 'Current outcome'), h('dd', null, outcomeBadge(ref.current_outcome)),
          h('dt', null, 'Usable in thesis / publication'), h('dd', null, st ? (st.eligible ? badge('Eligible now', 'ok') : [badge('Not eligible', 'bad'), ' ', st.reason || '']) : '—')),
        notices.length ? h('div', { class: 'notice orie-notice' }, h('strong', null, 'Integrity notices recorded for this publication:'),
          h('ul', null, notices.map(n => h('li', null, `${words(n.notice_type)} (${n.source}, ${fmtDay(n.notice_date)}): ${n.details} `, link(n.notice_url, 'notice'))))) : null,
        h('div', { class: 'row-actions' }, runBtn), msg, work,
        latest && !latestDecided ? decisionForm(ref, latest) : null,
        latest && latestDecided ? h('p', { class: 'muted' }, 'The latest attempt has a decision. To change it, run the checks again and decide on the new attempt.') : null,
        attemptsHistory(attempts, decisions),
        pub ? noticeForm(pub) : null,
        pub ? linkForm(ref) : null);
    }

    function proposalEditor(ref, data, msg) {
      const p = data.proposal || {};
      const checks = p.checks || {};
      const rows = CHECKS.map(([k, label]) => {
        const c = checks[k] || { status: 'unavailable', note: 'Not proposed' };
        const statuses = k === 'retraction' || k === 'correction' ? SCREEN_STATUSES : CHECK_STATUSES;
        const sel = select('status_' + k, statuses, c.status, { 'aria-label': label + ' status' });
        const note = h('input', { name: 'note_' + k, value: c.note || '', maxlength: 500, 'aria-label': label + ' note' });
        return h('tr', { dataset: { check: k } }, h('th', { scope: 'row' }, label), h('td', null, c.submitted || '—'),
          h('td', null, (c.authoritative || []).map((v, i) => h('div', null, h('strong', null, v.provider + ': '), String(v.value)))),
          h('td', null, sel), h('td', null, note));
      });
      const form = h('form', { class: 'orie-form orie-checks', novalidate: true },
        h('p', { class: 'muted' }, data.note || 'Proposal only.'),
        h('p', null, 'Proposed by the rules: ', outcomeBadge(p.preview_outcome), ' — the database derives the final proposed outcome when you record the attempt.'),
        (data.warnings || []).map(w => h('p', { class: 'notice' }, w)),
        table(['Check', 'Citation says', 'Authoritative records say', 'Your finding', 'Note (required for unavailable / not applicable)'], rows),
        (p.notices || []).length ? h('div', { class: 'notice orie-notice' }, h('strong', null, 'Notices found by screening (recorded with the attempt):'),
          h('ul', null, p.notices.map(n => h('li', null, `${words(n.type)} (${n.source}) ${n.details || ''} `, link(n.url, 'notice'))))) : null,
        h('fieldset', null, h('legend', null, 'Publisher record (step 6, required for VERIFIED)'),
          h('p', { class: 'muted' }, 'Without a documented publisher-record check the evidence supports PARTIALLY VERIFIED at most.'),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'pub_checked' }), ' I opened the publisher\'s record of this article'),
          field('Publisher record address (https)', h('input', { name: 'pub_url', type: 'url', maxlength: 1000, value: p.identifiers && p.identifiers.doi_resolved ? doiUrl(p.identifiers.doi_resolved) : '' })),
          field('What the publisher record showed (at least 20 characters; or why it could not be checked)', h('input', { name: 'pub_notes', maxlength: 1000 }))),
        h('details', null, h('summary', null, 'Workflow steps and identifiers'), h('pre', null, JSON.stringify({ identifiers: p.identifiers, steps: p.steps, integrity_screened: p.integrity_screened }, null, 2))),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn', type: 'submit' }, 'Record this attempt')));
      form.addEventListener('submit', action(form.querySelector('button[type=submit]'), msg, async () => {
        const edited = {};
        const changed = [];
        for (const [k] of CHECKS) {
          const orig = checks[k] || {};
          const s = form.elements['status_' + k].value, n = form.elements['note_' + k].value.trim();
          edited[k] = Object.assign({}, orig, { status: s, note: n || undefined });
          if (s !== orig.status || (n || '') !== (orig.note || '')) changed.push(k);
          if ((s === 'unavailable' || s === 'not_applicable') && n.length < 3) throw new Error(`Explain why "${k}" is ${words(s)}.`);
        }
        const pubUrl = form.elements.pub_url.value.trim();
        const pubNotes = form.elements.pub_notes.value.trim();
        if (form.elements.pub_checked.checked) {
          if (!safeUrl(pubUrl)) throw new Error('Give the publisher record\'s https address.');
          if (pubNotes.length < 20 || (pubNotes.match(/[A-Za-z0-9]+/g) || []).length < 3) throw new Error('Describe what the publisher record showed (at least 20 characters).');
        }
        const steps = (p.steps || []).concat([{ step: 'human_review', at: new Date().toISOString(), detail: changed.length ? 'Reviewer changed: ' + changed.join(', ') : 'Reviewer accepted the proposed checks' }]);
        if (form.elements.pub_checked.checked) steps.push({ step: 'publisher_check', at: new Date().toISOString(), detail: pubUrl });
        await rpc('orie_record_attempt', {
          p_reference_id: ref.id, p_publication_id: p.publication_id || null, p_source_record_ids: p.source_record_ids || [],
          p_extracted: p.extracted || {}, p_checks: edited, p_identifiers: p.identifiers || {},
          p_publisher: form.elements.pub_checked.checked ? { checked: true, url: pubUrl, notes: pubNotes } : (pubNotes ? { checked: false, notes: pubNotes } : { checked: false }),
          p_integrity_screened: !!p.integrity_screened, p_notices: p.notices || [], p_steps: steps
        });
        state.lastProposal = null;
        return 'Attempt recorded (immutable). Now record your decision.';
      }, reload));
      return form;
    }

    function decisionForm(ref, attempt) {
      const msg = status();
      const form = h('form', { class: 'admin-form orie-form orie-decide', novalidate: true },
        h('h4', null, `Decision on attempt #${attempt.attempt_no}`),
        h('p', null, 'The evidence supports at most: ', outcomeBadge(attempt.proposed_outcome), '. You may confirm or lower it, never raise it.'),
        h('div', { class: 'form-grid' }, field('Outcome', select('outcome', OUTCOMES, attempt.proposed_outcome))),
        publisherEvidence(attempt.publisher),
        field('What you checked (at least 10 characters)', h('textarea', { name: 'notes', rows: 3, maxlength: 5000 })),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'publisher' }), ' I checked the publisher\'s record recorded above (required for VERIFIED)'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'attest' }),
          ' I reviewed the authoritative records myself and confirm the checks. (Required for VERIFIED. Authenticity is not a judgement of scientific quality.)'),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn', type: 'submit' }, 'Record decision')), msg);
      form.addEventListener('submit', action(form.querySelector('button'), msg, async () => {
        const f = form.elements;
        if (f.notes.value.trim().length < 10) throw new Error('Record what you checked (at least 10 characters).');
        if (f.outcome.value === 'VERIFIED' && !f.attest.checked) throw new Error('Tick the confirmation to record VERIFIED.');
        if (f.outcome.value === 'VERIFIED' && !f.publisher.checked) throw new Error('Confirm that you checked the publisher\'s record to record VERIFIED.');
        if (!confirmFn(`Record ${f.outcome.value} for this reference? Decisions cannot be edited or deleted.`)) return false;
        await rpc('orie_decide', { p_reference_id: ref.id, p_attempt_id: attempt.id, p_outcome: f.outcome.value, p_notes: f.notes.value.trim(), p_attest: f.attest.checked, p_publisher_checked: f.publisher.checked });
        return 'Decision recorded.';
      }, reload));
      return form;
    }

    function publisherEvidence(pe) {
      if (!pe || pe.checked !== true) {
        return h('p', { class: 'muted orie-publisher' }, 'Publisher record: not documented in this attempt' + (pe && pe.notes ? ` (${pe.notes})` : '') + '. VERIFIED is not possible on this attempt.');
      }
      return h('p', { class: 'orie-publisher' }, 'Publisher record checked: ', link(pe.url, pe.url), ` — ${pe.notes || ''}` + (pe.checked_at ? ` (${fmt(pe.checked_at)})` : ''));
    }

    function attemptsHistory(attempts, decisions) {
      if (!attempts.length) return h('p', { class: 'muted' }, 'No verification attempts yet.');
      return h('details', { class: 'orie-history' }, h('summary', null, `Attempts and decisions (${attempts.length} / ${decisions.length}) — immutable`),
        attempts.map(a => h('div', { class: 'orie-attempt' },
          h('h4', null, `Attempt #${a.attempt_no} · ${a.protocol_version} · ${fmt(a.created_at)} · proposed `, outcomeBadge(a.proposed_outcome)),
          h('p', { class: 'muted' }, `Matched: ${(a.matched_fields || []).join(', ') || 'none'} · Mismatched / notice: ${(a.mismatched_fields || []).join(', ') || 'none'} · Integrity screened: ${a.integrity_screened ? 'yes' : 'no'}`),
          publisherEvidence(a.publisher),
          table(['Check', 'Status', 'Note'], CHECKS.map(([k, label]) => { const c = (a.checks || {})[k] || {}; return h('tr', null, h('td', null, label), h('td', null, words(c.status)), h('td', null, c.note || '')); })),
          decisions.filter(d => d.attempt_id === a.id).map(d => h('p', { class: 'orie-decision' }, 'Decision: ', outcomeBadge(d.outcome),
            ` by ${short(d.reviewer)} on ${fmt(d.decided_at)} — attested: ${d.attested ? 'yes' : 'no'}, publisher checked: ${d.publisher_checked ? 'yes' : 'no'}. Notes: ${d.notes}`)))));
    }

    function noticeForm(pub) {
      const msg = status();
      const form = h('form', { class: 'admin-form orie-form', novalidate: true },
        h('div', { class: 'form-grid' },
          field('Type', select('type', ['retraction', 'correction', 'erratum', 'expression_of_concern'], 'retraction')),
          field('Notice address (https)', h('input', { name: 'url', type: 'url', maxlength: 1000 })),
          field('Notice date', h('input', { name: 'date', type: 'date' }))),
        field('Details', h('textarea', { name: 'details', rows: 2, maxlength: 2000 })),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn small danger-outline', type: 'submit' }, 'Record notice')), msg);
      form.addEventListener('submit', action(form.querySelector('button'), msg, async () => {
        const f = form.elements;
        if (!safeUrl(f.url.value)) throw new Error('Give the notice\'s https address.');
        if (f.details.value.trim().length < 3) throw new Error('Describe the notice.');
        if (!confirmFn('Record this notice? Every reference to this publication becomes RETRACTED OR CORRECTED and is blocked in thesis and publication workflows.')) return false;
        await rpc('orie_record_integrity_notice', { p_publication_id: pub.id, p_type: f.type.value, p_url: f.url.value.trim(), p_date: f.date.value || null, p_details: f.details.value.trim() });
        return 'Notice recorded.';
      }, reload));
      return h('details', null, h('summary', null, 'Record a retraction or correction found elsewhere'), form);
    }

    function linkForm(ref) {
      const msg = status();
      const projSel = h('select', { name: 'project' }, h('option', { value: '' }, 'Choose a thesis project'));
      const refSel = h('select', { name: 'pref' }, h('option', { value: '' }, 'Choose the project reference'));
      const loadProjects = async () => {
        const ps = await q(client.from('production_projects').select('id,title').order('created_at', { ascending: false }).limit(200));
        for (const p of ps) projSel.appendChild(h('option', { value: p.id }, p.title));
      };
      projSel.addEventListener('change', async () => {
        clear(refSel).appendChild(h('option', { value: '' }, 'Choose the project reference'));
        if (!projSel.value) return;
        try {
          const rs = await q(client.from('production_references').select('id,citation,doi,pmid').eq('project_id', projSel.value).order('created_at'));
          for (const r of rs) refSel.appendChild(h('option', { value: r.id }, `${r.citation.slice(0, 120)}${r.doi ? ' · ' + r.doi : r.pmid ? ' · PMID ' + r.pmid : ' · (no DOI/PMID)'}`));
        } catch (e) { setMsg(msg, 'error', errText(e)); }
      });
      const btn = h('button', { class: 'btn small', type: 'submit' }, 'Link');
      const form = h('form', { class: 'admin-form orie-form', novalidate: true },
        h('p', { class: 'muted' }, 'Thesis AI and Publication Studio use a project reference only when it is linked here and this ORIE reference is eligible. The DOI / PMID must agree.'),
        h('div', { class: 'form-grid' }, field('Thesis project', projSel), field('Project reference', refSel)), h('div', { class: 'row-actions' }, btn), msg);
      form.addEventListener('submit', action(btn, msg, async () => {
        if (!refSel.value) throw new Error('Choose the project reference.');
        await rpc('orie_link_project_reference', { p_project_reference_id: refSel.value, p_reference_id: ref.id });
        return 'Linked.';
      }));
      const det = h('details', null, h('summary', null, 'Link to a thesis project reference'), form);
      det.addEventListener('toggle', () => { if (det.open && projSel.options.length === 1) loadProjects().catch(e => setMsg(msg, 'error', errText(e))); });
      return det;
    }

    // ---------- 4. Evidence library ----------
    async function renderEvidence() {
      const msg = status();
      const [topics, entries, pubs, statements, sources, refs] = await Promise.all([
        q(client.from('orie_topics').select('*').order('subspecialty').order('name')),
        q(client.from('orie_evidence_entries').select('*').order('created_at', { ascending: false }).limit(300)),
        allPublications(),
        q(client.from('orie_statements').select('*').order('created_at', { ascending: false }).limit(300)),
        q(client.from('orie_statement_sources').select('*').limit(2000)),
        q(client.from('orie_references').select('id,publication_id,current_outcome').not('publication_id', 'is', null).limit(2000))
      ]);
      const pubMap = new Map(pubs.map(p => [p.id, p]));
      const topicMap = new Map(topics.map(t => [t.id, t]));
      const topicName = id => (topicMap.get(id) ? `${words(topicMap.get(id).subspecialty)} · ${topicMap.get(id).name}` : 'No topic');
      const authenticity = pid => {
        const rs = refs.filter(r => r.publication_id === pid);
        if (!rs.length) return badge('Not verified (no ORIE reference)', 'none');
        const best = OUTCOMES.find(o => rs.some(r => r.current_outcome === o)) || null;
        return outcomeBadge(best);
      };
      const topicOpts = [['', 'No topic']].concat(topics.map(t => [t.id, topicName(t.id)]));
      const pubOpts = [['', 'Choose a publication']].concat(pubs.map(p => [p.id, pubLabel(p).slice(0, 140)]));
      const filterSel = select('topic', [['', 'All topics']].concat(topics.map(t => [t.id, topicName(t.id)])), state.evTopic || '');
      filterSel.addEventListener('change', () => { state.evTopic = filterSel.value; reload(); });

      const topicForm = h('form', { class: 'admin-form orie-form', novalidate: true },
        h('div', { class: 'form-grid' }, field('Subspecialty', select('subspecialty', SUBSPECIALTIES, 'general')),
          field('Topic name', h('input', { name: 'name', maxlength: 200 })), field('Parent topic', select('parent', topicOpts, ''))),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn small', type: 'submit' }, 'Add topic')));
      topicForm.addEventListener('submit', action(topicForm.querySelector('button'), msg, async () => {
        const f = topicForm.elements;
        await q(client.from('orie_topics').insert({ subspecialty: f.subspecialty.value, name: f.name.value.trim(), parent_id: f.parent.value || null }));
        return 'Topic added.';
      }, reload));

      const entryForm = h('form', { class: 'admin-form orie-form', novalidate: true },
        h('div', { class: 'form-grid' }, field('Publication', select('publication', pubOpts, '')), field('Topic', select('topic', topicOpts, state.evTopic || '')),
          field('Study design', select('design', DESIGNS, 'other')), field('Evidence status', select('status', EVIDENCE_STATUS, 'insufficient'))),
        ['population', 'intervention', 'comparator', 'outcomes', 'main_findings', 'limitations', 'conflicting_findings'].map(k =>
          field(words(k)[0].toUpperCase() + words(k).slice(1), h('textarea', { name: k, rows: 2, maxlength: 4000 }))),
        field('Why this status (required unless insufficient / unsupported)', h('textarea', { name: 'rationale', rows: 2, maxlength: 2000 })),
        h('p', { class: 'hint' }, 'Write only what the publication reports. No numerical grades are used.'),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn small', type: 'submit' }, 'Add evidence entry')));
      entryForm.addEventListener('submit', action(entryForm.querySelector('button'), msg, async () => {
        const f = entryForm.elements;
        if (!f.publication.value) throw new Error('Choose the publication.');
        const row = { publication_id: f.publication.value, topic_id: f.topic.value || null, study_design: f.design.value, evidence_status: f.status.value, status_rationale: f.rationale.value.trim() || null };
        for (const k of ['population', 'intervention', 'comparator', 'outcomes', 'main_findings', 'limitations', 'conflicting_findings']) row[k] = f[k].value.trim() || null;
        await q(client.from('orie_evidence_entries').insert(row));
        return 'Evidence entry added.';
      }, reload));

      const shown = state.evTopic ? entries.filter(e => e.topic_id === state.evTopic) : entries;
      const apprIds = shown.map(e => e.id);
      const appraisals = apprIds.length ? await q(client.from('orie_quality_appraisals').select('*').in('entry_id', apprIds)) : [];
      const cards = shown.map(e => {
        const p = pubMap.get(e.publication_id) || { id: e.publication_id };
        const amsg = status();
        const af = h('form', { class: 'orie-inline', novalidate: true },
          h('input', { name: 'tool', maxlength: 100, placeholder: 'Tool (e.g. RoB 2, ROBINS-I, NOS, QUADAS-2)', 'aria-label': 'Appraisal tool' }),
          h('textarea', { name: 'judgement', rows: 2, maxlength: 4000, placeholder: 'Your judgement, in words', 'aria-label': 'Appraisal judgement' }),
          h('button', { class: 'btn small ghost', type: 'submit' }, 'Add appraisal'), amsg);
        af.addEventListener('submit', action(af.querySelector('button'), amsg, async () => {
          await q(client.from('orie_quality_appraisals').insert({ entry_id: e.id, tool: af.elements.tool.value.trim(), judgement: af.elements.judgement.value.trim() }));
          return 'Appraisal added (appraisals are kept; add another to revise).';
        }, reload));
        return h('article', { class: 'orie-card' },
          h('h4', null, pubLabel(p)), h('p', { class: 'muted' }, topicName(e.topic_id), ' · ', words(e.study_design)),
          h('div', { class: 'orie-evgrid' },
            h('div', null, h('h5', null, 'Authenticity (ORIE-RVP-001)'), authenticity(e.publication_id), h('p', { class: 'hint' }, 'Is the reference real and correctly cited? Not a quality judgement.')),
            h('div', null, h('h5', null, 'Quality appraisal'), appraisals.filter(a => a.entry_id === e.id).map(a => h('p', null, h('strong', null, a.tool + ': '), a.judgement)), af),
            h('div', null, h('h5', null, 'Synthesis'), badge(words(e.evidence_status), e.evidence_status === 'established' ? 'ok' : e.evidence_status === 'unsupported' ? 'bad' : 'warn'),
              e.status_rationale ? h('p', null, e.status_rationale) : null,
              h('dl', { class: 'orie-dl' }, ['population', 'intervention', 'comparator', 'outcomes', 'main_findings', 'limitations', 'conflicting_findings']
                .filter(k => e[k]).map(k => [h('dt', null, words(k)), h('dd', null, e[k])])))));
      });

      // Statements: separate from entries; approval only through orie_set_statement_status().
      const stForm = h('form', { class: 'admin-form orie-form', novalidate: true },
        field('Statement', h('textarea', { name: 'statement', rows: 2, maxlength: 4000 })),
        h('div', { class: 'form-grid' }, field('Topic', select('topic', topicOpts, state.evTopic || '')), field('Certainty label', select('certainty', EVIDENCE_STATUS, 'insufficient'))),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn small', type: 'submit' }, 'Add draft statement')));
      stForm.addEventListener('submit', action(stForm.querySelector('button'), msg, async () => {
        const f = stForm.elements;
        await q(client.from('orie_statements').insert({ statement: f.statement.value.trim(), topic_id: f.topic.value || null, certainty_label: f.certainty.value }));
        return 'Draft statement added. Add its sources, then approve it.';
      }, reload));
      const stShown = state.evTopic ? statements.filter(s => s.topic_id === state.evTopic) : statements;
      const stCards = stShown.map(s => {
        const smsg = status();
        const srcs = sources.filter(x => x.statement_id === s.id);
        const addSrc = h('form', { class: 'orie-inline', novalidate: true }, select('publication', pubOpts, '', { 'aria-label': 'Source publication' }),
          select('relation', ['supports', 'contradicts', 'context'], 'supports', { 'aria-label': 'Relation' }), h('button', { class: 'btn small ghost', type: 'submit' }, 'Add source'));
        addSrc.addEventListener('submit', action(addSrc.querySelector('button'), smsg, async () => {
          if (!addSrc.elements.publication.value) throw new Error('Choose a publication.');
          await q(client.from('orie_statement_sources').insert({ statement_id: s.id, publication_id: addSrc.elements.publication.value, relation: addSrc.elements.relation.value }));
          return 'Source added.' + (s.status === 'approved' ? ' The statement went back to draft for re-approval.' : '');
        }, reload));
        const notes = h('input', { name: 'notes', maxlength: 4000, placeholder: 'What you checked / why', 'aria-label': 'Approval notes' });
        const mk = (label, st, cls) => {
          const b = h('button', { type: 'button', class: 'btn small ' + (cls || 'ghost') }, label);
          b.addEventListener('click', action(b, smsg, async () => { await rpc('orie_set_statement_status', { p_id: s.id, p_status: st, p_notes: notes.value.trim() || null }); return 'Statement ' + st + '.'; }, reload));
          return b;
        };
        return h('article', { class: 'orie-card' }, h('p', null, s.statement),
          h('p', null, badge(s.status, s.status === 'approved' ? 'ok' : s.status === 'withdrawn' ? 'bad' : 'none'), ' ', badge(words(s.certainty_label)), ' ',
            srcs.some(x => x.relation === 'supports') ? null : badge('Unsupported: no supporting publication', 'bad')),
          s.status === 'approved' ? h('p', { class: 'muted' }, `Approved ${fmt(s.approved_at)} by ${short(s.approved_by)}: ${s.approval_notes || ''}`) : null,
          h('ul', { class: 'orie-list' }, srcs.map(x => h('li', null, `${x.relation}: `, pubLabel(pubMap.get(x.publication_id) || { id: x.publication_id }), ' ', authenticity(x.publication_id)))),
          addSrc, h('div', { class: 'row-actions' }, notes, s.status !== 'approved' ? mk('Approve', 'approved', '') : null, s.status !== 'withdrawn' ? mk('Withdraw', 'withdrawn', 'danger-outline') : null,
            s.status !== 'draft' ? mk('Back to draft', 'draft') : null), smsg);
      });
      return h('div', null, msg,
        panel('Evidence library', h('p', { class: 'muted' }, 'Authenticity, quality, synthesis and approved statements are kept apart. Only approved statements whose every source is ORIE-verified are usable as conclusions.'),
          field('Topic', filterSel), shown.length ? h('div', { class: 'item-list' }, cards) : h('div', { class: 'empty' }, 'No evidence entries yet.')),
        panel('Statements (human-approved)', stCards.length ? h('div', { class: 'item-list' }, stCards) : h('div', { class: 'empty' }, 'No statements yet.'),
          h('details', null, h('summary', null, 'Add a statement'), stForm)),
        panel(null, h('details', null, h('summary', null, 'Add an evidence entry'), entryForm), h('details', null, h('summary', null, 'Add a topic'), topicForm)));
    }

    // ---------- 5. Research workspace ----------
    async function renderWorkspace() {
      const msg = status();
      const [projects, prodProjects] = await Promise.all([
        q(client.from('orie_research_projects').select('*').order('created_at', { ascending: false }).limit(200)),
        q(client.from('production_projects').select('id,title').order('created_at', { ascending: false }).limit(200)).catch(() => [])
      ]);

      // Do not silently turn a failed selection lookup into an empty dropdown.
      // Only an administrator's explicit "recommended" decision is eligible for handoff.
      let selectionCases = [];
      let selectionLoadError = null;
      try {
        selectionCases = await q(client.from('thesis_selection_cases')
          .select('id,request_id,proposed_titles,research_question,pico,objectives,suggested_design,study_population,feasibility,recommendation,decision,statistical_analysis_plan,literature_gap,novelty_assessment,inclusion_criteria,exclusion_criteria,updated_at')
          .eq('decision', 'recommended').order('updated_at', { ascending: false }).limit(100));
      } catch (error) {
        selectionLoadError = error;
      }

      const requestIds = [...new Set(selectionCases.map(c => c.request_id).filter(Boolean))];
      let requests = [];
      let requestLoadError = null;
      if (requestIds.length) {
        try {
          requests = await q(client.from('thesis_requests').select('id,thesis_topic,status').in('id', requestIds));
        } catch (error) {
          requestLoadError = error;
        }
      }
      const requestMap = new Map(requests.map(r => [r.id, r]));
      const imported = new Set(projects.map(p => p.source_selection_case_id).filter(Boolean));
      const available = selectionCases.filter(c => !imported.has(c.id));
      const importOptions = [['', selectionLoadError ? 'Could not load approved assessments' :
        available.length ? 'Choose an approved assessment' : 'No approved assessments yet']];
      const importForm = h('form', { class: 'admin-form orie-form', novalidate: true },
        field('Approved Thesis Selection assessment', select('selection_case',
          importOptions.concat(available.map(c => {
            const req = requestMap.get(c.request_id) || {};
            const title = Array.isArray(c.proposed_titles) && c.proposed_titles[0] ? c.proposed_titles[0] : req.thesis_topic || c.research_question || 'Thesis assessment';
            const stateLabel = req.status ? ' · Request ' + words(req.status) : '';
            return [c.id, title + ' · Admin approved' + stateLabel];
          })), '')),
        h('p', { class: 'hint' }, selectionLoadError
          ? 'The approved-assessment list could not be loaded. Check administrator access to Thesis Selection assessments, then refresh. Details: ' + String(selectionLoadError.message || selectionLoadError)
          : requestLoadError
            ? 'Assessments loaded, but student request labels could not be loaded. Import remains available. Details: ' + String(requestLoadError.message || requestLoadError)
            : available.length
              ? 'Shows assessments explicitly marked “Recommended for supervisor review” by an OcuEd administrator. Import preserves a read-only source snapshot. Thesis Production is linked only after the student accepts the quotation.'
              : 'No assessment is available yet. In Help in Thesis Selection, open a request, complete and save its assessment with status “Recommended for supervisor review”. It will appear here automatically after refresh.'),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn small', type: 'submit', disabled: available.length === 0 || !!selectionLoadError }, 'Import approved assessment into ORIE')));
      importForm.addEventListener('submit', action(importForm.querySelector('button'), msg, async () => {
        const caseId = importForm.elements.selection_case.value;
        if (!caseId) throw new Error('Choose an administrator-approved Thesis Selection assessment.');
        state.projectId = await rpc('orie_import_thesis_selection', { p_selection_case_id: caseId });
        return 'Assessment imported with a traceable source snapshot. Thesis Production is linked only when its acceptance gate is met.';
      }, reload));
      const form = h('form', { class: 'admin-form orie-form', novalidate: true },
        h('div', { class: 'form-grid' }, field('Working title', h('input', { name: 'title', maxlength: 300 })), field('Question type', select('qtype', QUESTION_TYPES, 'therapy'))),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn small', type: 'submit' }, 'Create research project')));
      form.addEventListener('submit', action(form.querySelector('button'), msg, async () => {
        const rows = await q(client.from('orie_research_projects').insert({ title: form.elements.title.value.trim(), question_type: form.elements.qtype.value }).select('id'));
        state.projectId = rows && rows[0] && rows[0].id;
        return 'Project created.';
      }, reload));
      const list = table(['Title', 'Type', 'Status', ''], projects.map(p => {
        const b = h('button', { type: 'button', class: 'btn small' + (state.projectId === p.id ? '' : ' ghost') }, 'Open');
        b.addEventListener('click', () => { state.projectId = p.id; reload(); });
        return h('tr', null, h('td', null, p.title), h('td', null, words(p.question_type)), h('td', null, p.status), h('td', null, b));
      }));
      const p = projects.find(x => x.id === state.projectId);
      return h('div', null, panel('Research projects', list,
        h('details', null, h('summary', null, 'Import approved Thesis Selection'), importForm),
        h('details', null, h('summary', null, 'New research project'), form), msg),
        p ? await renderProject(p, prodProjects) : null);
    }

    async function renderProject(p, prodProjects) {
      const msg = status();
      const [rows, notes, pubs] = await Promise.all([
        q(client.from('orie_matrix_rows').select('*').eq('research_project_id', p.id).order('created_at')),
        q(client.from('orie_research_notes').select('*').eq('research_project_id', p.id).order('created_at', { ascending: false })),
        allPublications()
      ]);
      const pubMap = new Map(pubs.map(x => [x.id, x]));
      const pico = p.pico || {};
      const qb = h('form', { class: 'admin-form orie-form', novalidate: true },
        h('div', { class: 'form-grid' }, field('Title', h('input', { name: 'title', maxlength: 300, value: p.title })),
          field('Question type', select('qtype', QUESTION_TYPES, p.question_type)),
          field('Linked thesis project', select('prod', [['', 'None']].concat(prodProjects.map(x => [x.id, x.title])), p.production_project_id || '')),
          field('Status', select('status', ['active', 'archived'], p.status))),
        h('div', { class: 'form-grid' }, [['P', 'Population / patients'], ['I', 'Intervention / exposure'], ['C', 'Comparator'], ['O', 'Outcome'], ['T', 'Time frame / setting']]
          .map(([k, l]) => field(`${k} — ${l}`, h('input', { name: 'pico_' + k, maxlength: 1000, value: pico[k] || '' })))),
        field('Research question', h('textarea', { name: 'question', rows: 2, maxlength: 2000, value: p.question || '' })),
        h('div', { class: 'row-actions' }, (() => {
          const b = h('button', { type: 'button', class: 'btn small ghost' }, 'Build the question from PICO');
          b.addEventListener('click', () => {
            const f = qb.elements, v = k => f['pico_' + k].value.trim();
            const parts = v('P') && v('O') ? `In ${v('P')}${v('I') ? ', does ' + v('I') : ''}${v('C') ? ' compared with ' + v('C') : ''} ${v('I') ? 'change' : 'relate to'} ${v('O')}${v('T') ? ' (' + v('T') + ')' : ''}?` : '';
            if (!parts) { setMsg(msg, 'error', 'Fill in at least P and O.'); return; }
            f.question.value = parts;
          });
          return b;
        })()),
        field('Study design plan', h('textarea', { name: 'design_plan', rows: 3, maxlength: 8000, value: p.design_plan || '' })),
        field('Methodology notes', h('textarea', { name: 'methodology_notes', rows: 3, maxlength: 8000, value: p.methodology_notes || '' })),
        field('Statistics plan', h('textarea', { name: 'statistics_plan', rows: 3, maxlength: 8000, value: p.statistics_plan || '' })),
        field('Research gaps (state the evidence for each)', h('textarea', { name: 'gaps', rows: 3, maxlength: 8000, value: p.gaps || '' })),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn small', type: 'submit' }, 'Save')));
      qb.addEventListener('submit', action(qb.querySelector('button[type=submit]'), msg, async () => {
        const f = qb.elements;
        const pc = {}; for (const k of ['P', 'I', 'C', 'O', 'T']) if (f['pico_' + k].value.trim()) pc[k] = f['pico_' + k].value.trim();
        await q(client.from('orie_research_projects').update({ title: f.title.value.trim(), question_type: f.qtype.value, production_project_id: f.prod.value || null, status: f.status.value,
          pico: pc, question: f.question.value.trim() || null, design_plan: f.design_plan.value.trim() || null, methodology_notes: f.methodology_notes.value.trim() || null,
          statistics_plan: f.statistics_plan.value.trim() || null, gaps: f.gaps.value.trim() || null }).eq('id', p.id));
        return 'Saved.';
      }, reload));

      const guide = h('div', { class: 'orie-guide' }, h('h4', null, 'Methodology and statistics guidance (' + words(p.question_type) + ')'),
        h('ul', { class: 'orie-list' }, (METHOD_GUIDE[p.question_type] || METHOD_GUIDE.other).map(x => h('li', null, x))),
        h('p', { class: 'hint' }, 'General, rule-based guidance (not AI). Confirm the design and analysis with a statistician.'));

      const pubOpts = [['', 'Choose a publication']].concat(pubs.map(x => [x.id, pubLabel(x).slice(0, 140)]));
      const MF = ['design', 'population', 'intervention', 'comparator', 'outcomes', 'findings', 'limitations', 'notes'];
      const mform = h('form', { class: 'admin-form orie-form', novalidate: true }, field('Publication', select('publication', pubOpts, '')),
        h('div', { class: 'form-grid' }, MF.map(k => field(words(k)[0].toUpperCase() + words(k).slice(1), h('input', { name: k, maxlength: 2000 })))),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn small', type: 'submit' }, 'Add to matrix')));
      mform.addEventListener('submit', action(mform.querySelector('button'), msg, async () => {
        const f = mform.elements;
        if (!f.publication.value) throw new Error('Choose a publication.');
        const row = { research_project_id: p.id, publication_id: f.publication.value };
        for (const k of MF) row[k] = f[k].value.trim() || null;
        await q(client.from('orie_matrix_rows').insert(row));
        return 'Added to the matrix.';
      }, reload));
      const matrix = table(['Publication'].concat(MF.map(words)), rows.map(r => h('tr', null, h('td', null, pubLabel(pubMap.get(r.publication_id) || { id: r.publication_id })), MF.map(k => h('td', null, r[k] || '—')))), 'orie-matrix');
      const compare = rows.length >= 2 ? h('div', { class: 'orie-compare' }, rows.map(r => h('article', { class: 'orie-card' },
        h('h5', null, pubLabel(pubMap.get(r.publication_id) || { id: r.publication_id })),
        h('dl', { class: 'orie-dl' }, ['design', 'population', 'outcomes', 'findings', 'limitations'].map(k => [h('dt', null, words(k)), h('dd', null, r[k] || '—')]))))) : h('p', { class: 'muted' }, 'Add at least two studies to compare them side by side.');

      const nform = h('form', { class: 'admin-form orie-form', novalidate: true },
        h('div', { class: 'form-grid' }, field('Kind', select('kind', ['note', 'statement', 'gap', 'method'], 'note')),
          field('Support', select('support', [['uncertain', 'Uncertain'], ['supported', 'Supported (cite publications)'], ['unsupported', 'Unsupported']], 'uncertain'))),
        field('Text', h('textarea', { name: 'body', rows: 3, maxlength: 8000 })),
        field('Cited publications (hold Ctrl / Cmd to choose several)', h('select', { name: 'pubs', multiple: true, size: 4 }, pubs.map(x => h('option', { value: x.id }, pubLabel(x).slice(0, 140))))),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn small', type: 'submit' }, 'Add note')));
      nform.addEventListener('submit', action(nform.querySelector('button'), msg, async () => {
        const f = nform.elements;
        const ids = [...f.pubs.selectedOptions].map(o => o.value);
        if (f.support.value === 'supported' && !ids.length) throw new Error('A supported note must cite at least one publication.');
        await q(client.from('orie_research_notes').insert({ research_project_id: p.id, kind: f.kind.value, body: f.body.value.trim(), support: f.support.value, publication_ids: ids }));
        return 'Note added (notes are kept; add a new one to revise).';
      }, reload));
      const noteList = h('div', { class: 'item-list' }, notes.map(n => h('article', { class: 'orie-card' },
        h('p', null, badge(n.kind), ' ', n.support === 'supported' ? badge('Supported', 'ok') : n.support === 'unsupported' ? badge('UNSUPPORTED', 'bad') : badge('Uncertain — not yet supported', 'warn'), ' ', h('span', { class: 'muted' }, fmt(n.created_at))),
        h('p', { class: 'orie-pre' }, n.body),
        n.publication_ids.length ? h('ul', { class: 'orie-list' }, n.publication_ids.map(id => h('li', null, pubLabel(pubMap.get(id) || { id })))) : null)));

      // Thesis reference library: the linked thesis project's references and their ORIE eligibility.
      let library = h('p', { class: 'muted' }, 'Link a thesis project above to see which of its references Thesis AI may use.');
      let libraryRows = [];
      if (p.production_project_id) {
        const [prefs, eligible, links] = await Promise.all([
          q(client.from('production_references').select('id,citation,doi,pmid,verification_status').eq('project_id', p.production_project_id).order('created_at')),
          rpc('orie_eligible_project_references', { p_project_id: p.production_project_id }),
          q(client.from('orie_project_references').select('project_reference_id,reference_id').limit(2000))
        ]);
        const elig = new Set((eligible || []).map(e => e.project_reference_id));
        const linked = new Map(links.map(l => [l.project_reference_id, l.reference_id]));
        libraryRows = prefs.map(r => ({ r, eligible: elig.has(r.id), linked: linked.has(r.id) }));
        library = table(['Reference', 'ORIE link', 'Thesis AI / publication'], libraryRows.map(x => h('tr', null, h('td', { class: 'orie-cite' }, x.r.citation),
          h('td', null, x.linked ? 'Linked' : 'Not linked'), h('td', null, x.eligible ? badge('Eligible (ORIE-RVP-001 VERIFIED)', 'ok') : badge('Not usable', 'bad')))));
      }
      const exportBtn = h('button', { type: 'button', class: 'btn small ghost' }, 'Export notes (Markdown)');
      exportBtn.addEventListener('click', () => {
        download(`orie-${p.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40)}.md`, exportMarkdown(p, rows, notes, pubMap, libraryRows));
      });
      const provenance = p.source_selection_case_id ? panel('Thesis Selection handoff',
        h('p', null, 'Source assessment: ' + short(p.source_selection_case_id)),
        h('p', null, 'Student request: ' + short(p.source_request_id)),
        h('p', null, 'Imported: ' + fmt(p.source_assessment_imported_at)),
        h('p', { class: 'hint' }, 'The approved assessment snapshot is preserved at import time; later edits to the source assessment do not silently rewrite this ORIE project.')
      ) : null;
      return h('div', null,
        panel('Question builder and plan: ' + p.title, qb, guide, msg, h('div', { class: 'row-actions' }, exportBtn)),
        provenance,
        panel('Literature matrix', matrix, h('details', null, h('summary', null, 'Add a study to the matrix'), mform)),
        panel('Study comparison', compare),
        panel('Notes, statements and gaps', h('p', { class: 'hint' }, 'Statements without cited publications are labelled unsupported or uncertain. Nothing here is AI-generated.'), noteList,
          h('details', null, h('summary', null, 'Add a note'), nform)),
        panel('Thesis reference library', library));
    }

    function exportMarkdown(p, rows, notes, pubMap, libraryRows) {
      const md = [];
      const esc = s => String(s == null ? '' : s).replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
      const cite = id => { const x = pubMap.get(id); return x ? pubLabel(x) : `[publication ${short(id)}]`; };
      md.push(`# ${esc(p.title)}`, '', `Exported from OcuEd ORIE on ${new Date().toISOString().slice(0, 10)}. Reference authenticity follows ${PROTOCOL}; unsupported statements are labelled.`, '');
      md.push('## Question', '', `Type: ${words(p.question_type)}`, '', esc(p.question || '(not written yet)'), '');
      const pico = p.pico || {};
      md.push('## PICO', '', ...['P', 'I', 'C', 'O', 'T'].map(k => `- **${k}**: ${esc(pico[k] || '—')}`), '');
      for (const [k, t] of [['design_plan', 'Study design plan'], ['methodology_notes', 'Methodology notes'], ['statistics_plan', 'Statistics plan'], ['gaps', 'Research gaps']])
        if (p[k]) md.push(`## ${t}`, '', String(p[k]), '');
      if (rows.length) {
        md.push('## Literature matrix', '', '| Publication | Design | Population | Outcomes | Findings | Limitations |', '|---|---|---|---|---|---|');
        for (const r of rows) md.push(`| ${esc(cite(r.publication_id))} | ${esc(r.design)} | ${esc(r.population)} | ${esc(r.outcomes)} | ${esc(r.findings)} | ${esc(r.limitations)} |`);
        md.push('');
      }
      if (notes.length) {
        md.push('## Notes', '');
        for (const n of notes) {
          const label = n.support === 'supported' ? 'SUPPORTED' : n.support === 'unsupported' ? 'UNSUPPORTED' : 'UNCERTAIN (not yet supported)';
          md.push(`- [${n.kind}] [${label}] ${esc(n.body)}${n.publication_ids.length ? ' — sources: ' + n.publication_ids.map(cite).map(esc).join('; ') : ''}`);
        }
        md.push('');
      }
      if (libraryRows.length) {
        md.push('## Thesis reference library', '');
        for (const x of libraryRows) md.push(`- ${x.eligible ? '[ORIE VERIFIED, eligible]' : '[NOT eligible]'} ${esc(x.r.citation)}`);
        md.push('');
      }
      return md.join('\n');
    }

    // ---------- 6. Conference intelligence ----------
    async function renderConferences() {
      const sub = h('nav', { class: 'orie-subtabs', 'aria-label': 'Conference intelligence sections' },
        [['records', 'Records'], ['changes', 'Pending changes'], ['sources', 'Sources'], ['new', 'Add a record by hand']].map(([k, t]) => {
          const b = h('button', { type: 'button', class: 'btn small' + (state.convTab === k ? '' : ' ghost'), 'aria-pressed': state.convTab === k ? 'true' : 'false' }, t);
          b.addEventListener('click', () => { state.convTab = k; reload(); });
          return b;
        }));
      const [inner, cset] = await Promise.all([
        state.convTab === 'sources' ? confSources() : state.convTab === 'changes' ? confChanges() : state.convTab === 'new' ? confManual() : confRecords(),
        q(client.from('orie_conference_settings').select('*').limit(1)).catch(() => [])
      ]);
      const auto = cset[0] ? cset[0].auto_publish !== false : true;
      const autoMsg = status();
      const autoBtn = h('button', { type: 'button', class: 'btn small' + (auto ? ' ghost' : '') }, auto ? 'Turn automatic publishing off' : 'Turn automatic publishing on');
      autoBtn.addEventListener('click', action(autoBtn, autoMsg, async () => { await rpc('orie_set_conference_auto_publish', { p_on: !auto }); return auto ? 'Automatic publishing is off. New conferences now wait for approval.' : 'Automatic publishing is on.'; }, reload));
      return h('div', null,
        h('p', { class: 'muted' }, 'Independent of the manual calendar (Conferences page), which keeps working. ORIE re-reads the enabled official calendars once a day.'),
        h('p', null, auto
          ? 'Automatic publishing is ON: a new conference found on an enabled official calendar goes to the student Conferences page when its name and future start and end dates are clear and it is not a possible duplicate. Anything else waits here for you. Archive a record to take it down.'
          : 'Automatic publishing is OFF: nothing reaches the student calendar until a person verifies, approves and publishes it.'),
        h('div', { class: 'row-actions' }, autoBtn), autoMsg, sub, inner);
    }

    async function confSources() {
      const msg = status();
      const sources = await q(client.from('orie_conference_sources').select('*').order('name'));
      // The browser only selects candidates. The database remains authoritative for source
      // attestation, policy review, rate limits and scan intervals.
      const intervalMs = value => {
        const s = String(value || '7 days').trim().toLowerCase();
        const days = /^(\d+(?:\.\d+)?)\s+days?$/.exec(s);
        if (days) return Number(days[1]) * 86400000;
        const hours = /^(\d+(?:\.\d+)?)\s+hours?$/.exec(s);
        if (hours) return Number(hours[1]) * 3600000;
        const clock = /^(\d+):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/.exec(s);
        if (clock) return (Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3] || 0)) * 1000;
        return 7 * 86400000;
      };
      const now = Date.now();
      const sourceReady = s => Boolean(s.is_official && s.official_verified_at && s.official_verified_by &&
        s.robots_allows === true && s.terms_allow === true && s.policy_reviewed_at && s.policy_reviewed_by);
      const dueSources = sources.filter(s => s.enabled && sourceReady(s) && s.access_method !== 'manual' &&
        (!s.last_scan_at || now - Date.parse(s.last_scan_at) >= intervalMs(s.scan_interval)));
      const batch = h('button', { type: 'button', class: 'btn small', disabled: dueSources.length === 0 },
        dueSources.length ? `Scan all due sources (${dueSources.length})` : 'No enabled sources due');
      batch.addEventListener('click', action(batch, msg, async () => {
        const outcomes = [];
        for (let i = 0; i < dueSources.length; i++) {
          const source = dueSources[i];
          msg.textContent = `Scanning ${i + 1}/${dueSources.length}: ${source.name}…`;
          try {
            const result = await fn('orie-conference-scan', { action: 'scan', source_id: source.id });
            outcomes.push({ name: source.name, status: result.status, pages: result.urls_fetched || 0, items: result.items_found || 0, error: null });
          } catch (error) {
            outcomes.push({ name: source.name, status: 'not scanned', pages: 0, items: 0,
              error: String(error && error.message || error).slice(0, 140) });
          }
        }
        const scanned = outcomes.filter(x => x.status === 'succeeded' || x.status === 'partial').length;
        const found = outcomes.reduce((n, x) => n + x.items, 0);
        const failed = outcomes.filter(x => x.error || x.status === 'failed' || x.status === 'not scanned').length;
        return `Batch complete: ${scanned}/${outcomes.length} scanned, ${found} discovery item(s), ${failed} problem(s). No conference was published. ` +
          outcomes.map(x => `${x.name}: ${x.status}${x.error ? ' (' + x.error + ')' : ''}`).join('; ');
      }, reload));
      const add = h('form', { class: 'admin-form orie-form', novalidate: true },
        h('div', { class: 'form-grid' },
          field('Short code', h('input', { name: 'short_code', maxlength: 30, placeholder: 'AIOS' })), field('Name', h('input', { name: 'name', maxlength: 200 })),
          field('Organisation', h('input', { name: 'organisation', maxlength: 200 })), field('Scope', select('scope', ['international', 'national', 'state', 'regional', 'university', 'subspecialty'], 'national')),
          field('Official website (https)', h('input', { name: 'base_url', type: 'url', maxlength: 500 })),
          field('Allowed hosts (comma-separated, exact)', h('input', { name: 'hosts', maxlength: 500 })),
          field('Access method', select('access', ['jsonld', 'ical', 'rss', 'atom', 'json_api', 'html', 'manual'], 'jsonld')),
          field('Scan interval', select('scan_interval', [['1 day', 'Every day'], ['3 days', 'Every 3 days'], ['7 days', 'Every week'], ['14 days', 'Every 2 weeks'], ['30 days', 'Every month']], '7 days')),
          field('Feed address (optional, https)', h('input', { name: 'feed_url', type: 'url', maxlength: 500 }))),
        field('Pages to scan (one https address per line)', h('textarea', { name: 'scan_urls', rows: 2, maxlength: 4000 })),
        h('p', { class: 'hint' }, 'New sources are disabled. Attest the official source and review robots.txt and the terms of use before enabling.'),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn small', type: 'submit' }, 'Add source')));
      add.addEventListener('submit', action(add.querySelector('button'), msg, async () => {
        const f = add.elements;
        const baseUrl = f.base_url.value.trim();
        const hosts = [...new Set(f.hosts.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean))];
        const scanUrls = f.scan_urls.value.split(/\s+/).filter(Boolean);
        const urls = [baseUrl, f.feed_url.value.trim(), ...scanUrls].filter(Boolean);
        if (!f.short_code.value.trim() || !f.name.value.trim() || !baseUrl) throw new Error('Enter a short code, source name and official HTTPS website.');
        if (!hosts.length) throw new Error('Add at least one exact allowed hostname.');
        for (const value of urls) {
          let u;
          try { u = new URL(value); } catch (_) { throw new Error('One of the source addresses is not a valid URL.'); }
          if (u.protocol !== 'https:' || u.username || u.password || !hosts.includes(u.hostname.toLowerCase())) {
            throw new Error('Every source address must use HTTPS and match an exact allowed hostname.');
          }
        }
        await q(client.from('orie_conference_sources').insert({
          short_code: f.short_code.value.trim().toUpperCase(), name: f.name.value.trim(), organisation: f.organisation.value.trim(), scope: f.scope.value,
          base_url: baseUrl, allowed_hosts: hosts, access_method: f.access.value, scan_interval: f.scan_interval.value,
          feed_url: f.feed_url.value.trim() || null, scan_urls: scanUrls
        }));
        return 'Source added (disabled).';
      }, reload));
      const cards = sources.map(s => {
        const smsg = status();
        const attest = h('form', { class: 'orie-inline', novalidate: true }, h('input', { name: 'evidence', maxlength: 1000, minlength: 10, required: true, placeholder: 'How you confirmed this is the official source (min. 10 characters)', 'aria-label': 'Attestation evidence' }),
          h('button', { class: 'btn small ghost', type: 'submit' }, 'Attest official source'));
        attest.addEventListener('submit', action(attest.querySelector('button'), smsg, async () => { await rpc('orie_attest_source', { p_source_id: s.id, p_evidence: attest.elements.evidence.value }); return 'Attested.'; }, reload));
        const review = h('form', { class: 'orie-inline', novalidate: true },
          h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'robots', checked: s.robots_allows === true }), ' robots.txt allows the pages'),
          h('input', { name: 'robots_notes', maxlength: 1000, minlength: 10, required: true, value: s.robots_notes || '', placeholder: 'robots.txt review notes (min. 10 characters)', 'aria-label': 'robots.txt notes' }),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'terms', checked: s.terms_allow === true }), ' terms of use allow automated reading'),
          h('input', { name: 'terms_notes', maxlength: 1000, minlength: 10, required: true, value: s.terms_notes || '', placeholder: 'terms of use review notes (min. 10 characters)', 'aria-label': 'Terms notes' }),
          h('button', { class: 'btn small ghost', type: 'submit' }, 'Record policy review'));
        review.addEventListener('submit', action(review.querySelector('button'), smsg, async () => {
          const f = review.elements;
          await rpc('orie_review_source_policy', { p_source_id: s.id, p_robots_allows: f.robots.checked, p_robots_notes: f.robots_notes.value, p_terms_allow: f.terms.checked, p_terms_notes: f.terms_notes.value });
          return 'Review recorded.';
        }, reload));
        const ready = sourceReady(s);
        const toggle = h('button', { type: 'button', disabled: !s.enabled && !ready,
          title: !s.enabled && !ready ? 'Complete official-source attestation and both policy reviews first.' : '',
          class: 'btn small ' + (s.enabled ? 'danger-outline' : '') }, s.enabled ? 'Disable' : 'Enable');
        toggle.addEventListener('click', action(toggle, smsg, async () => {
          if (!s.enabled && !sourceReady(s)) throw new Error('Complete official-source attestation and both policy reviews before enabling.');
          if (!s.enabled && !confirmFn('Enable this reviewed official source for controlled scanning?')) return false;
          await q(client.from('orie_conference_sources').update({ enabled: !s.enabled }).eq('id', s.id));
          return s.enabled ? 'Source disabled.' : 'Source enabled for controlled scanning.';
        }, reload));
        const scan = h('button', { type: 'button', class: 'btn small', disabled: !s.enabled || !ready || s.access_method === 'manual' }, 'Scan now');
        scan.addEventListener('click', action(scan, smsg, async () => {
          const r = await fn('orie-conference-scan', { action: 'scan', source_id: s.id });
          return `Scan ${r.status}: ${r.urls_fetched} page(s), ${r.items_found} item(s)${r.unchanged_since_last_scan ? ', unchanged since the last scan' : ''}${(r.errors || []).length ? ', ' + r.errors.length + ' problem(s): ' + r.errors.map(e => e.code).join(', ') : ''}. Nothing was published.`;
        }, reload));
        const readiness = [];
        if (!s.is_official || !s.official_verified_at || !s.official_verified_by) readiness.push('official-source attestation');
        if (s.robots_allows !== true || !s.policy_reviewed_at || !s.policy_reviewed_by) readiness.push('robots.txt review');
        if (s.terms_allow !== true || !s.policy_reviewed_at || !s.policy_reviewed_by) readiness.push('terms-of-use review');
        return h('article', { class: 'orie-card' }, h('h4', null, `${s.name} (${s.short_code})`),
          h('p', null, s.enabled ? badge('Enabled', 'ok') : badge('Disabled', 'none'), ' ', s.is_official ? badge('Official source attested', 'ok') : badge('Not attested', 'warn'), ' ',
            s.robots_allows === null || s.terms_allow === null ? badge('Policy not reviewed', 'warn') : s.robots_allows && s.terms_allow ? badge('robots / terms allow', 'ok') : badge('robots / terms do not allow', 'bad'),
            s.consecutive_failures ? [' ', badge(s.consecutive_failures + ' failed scans in a row', 'bad')] : null),
          h('p', { class: 'muted' }, `${s.organisation} · ${s.scope} · ${s.access_method} · hosts: ${(s.allowed_hosts || []).join(', ')} · interval ${s.scan_interval || '7 days'} · last scan ${fmt(s.last_scan_at)}`),
          readiness.length ? h('p', { class: 'hint' }, 'Still required: ' + [...new Set(readiness)].join('; ') + '.') : h('p', { class: 'hint' }, 'Source onboarding complete; eligible for controlled scanning.'),
          h('p', null, link(s.base_url)),
          h('details', null, h('summary', null, 'Attest and review'), attest, review),
          h('div', { class: 'row-actions' }, toggle, scan), smsg);
      });
      return h('div', null, msg, h('div', { class: 'row-actions' }, batch),
        h('p', { class: 'hint' }, 'Batch scans run sequentially and only for enabled sources whose scan interval has elapsed. Each source is still checked again by the database.'),
        cards.length ? h('div', { class: 'item-list' }, cards) : h('div', { class: 'empty' }, 'No sources yet.'),
        panel(null, h('details', null, h('summary', null, 'Add a source'), add)));
    }

    async function confRecords() {
      const msg = status();
      const recs = await q(client.from('orie_conferences').select('*').order('start_date', { ascending: true, nullsFirst: false }).limit(500));
      const groups = [
        ['open', 'Needs review', r => ['discovered', 'verification', 'pending_approval'].includes(r.status)],
        ['approved', 'Approved', r => ['approved', 'published'].includes(r.status)],
        ['rejected', 'Rejected', r => r.status === 'rejected'],
        ['', 'All records', () => true]
      ];
      const active = state.confFilter === undefined ? 'open' : state.confFilter;
      const selected = groups.find(g => g[0] === active) || groups[0];
      const filters = h('nav', { class: 'orie-conf-filters', 'aria-label': 'Filter conferences' },
        groups.map(([key, label, test]) => {
          const count = recs.filter(test).length;
          const b = h('button', { type: 'button', class: 'btn small' + (active === key ? '' : ' ghost'), 'aria-pressed': active === key ? 'true' : 'false' }, `${label} (${count})`);
          b.addEventListener('click', () => { state.confFilter = key; state.confId = null; reload(); });
          return b;
        }));
      const shown = recs.filter(selected[2]);
      const cards = shown.map(r => {
        const opened = state.confId === r.id;
        const b = h('button', { type: 'button', class: 'btn small' + (opened ? ' ghost' : '') }, opened ? 'Viewing details' : 'Review details');
        b.addEventListener('click', () => { state.confId = opened ? null : r.id; reload(); });
        const hasEvidence = r.origin === 'discovered' || r.field_provenance && Object.keys(r.field_provenance).length > 0;
        return h('article', { class: 'orie-conf-card' },
          h('div', { class: 'orie-conf-card-head' }, h('h4', null, r.name || 'Unnamed conference'),
            badge(words(r.status), r.status === 'approved' || r.status === 'published' ? 'ok' : r.status === 'rejected' ? 'bad' : 'warn')),
          h('p', { class: 'orie-conf-meta' }, h('strong', null, `${fmtDay(r.start_date)}${r.end_date && r.end_date !== r.start_date ? ' – ' + fmtDay(r.end_date) : ''}`),
            ' · ', [r.city, r.country].filter(Boolean).join(', ') || 'Place not available'),
          h('p', { class: 'orie-conf-meta' }, hasEvidence ? 'Source evidence available' : 'Manually added record',
            r.possible_calendar_duplicate || r.duplicate_of ? ' · Possible duplicate' : ''),
          h('div', { class: 'row-actions' }, b));
      });
      const cur = recs.find(r => r.id === state.confId);
      return h('div', null,
        panel('Conference review', h('p', { class: 'muted' }, 'Check the details and source before making a decision. Nothing is published automatically.'),
          filters,
          cards.length ? h('div', { class: 'orie-conf-grid' }, cards) : h('div', { class: 'empty' }, 'No conferences in this section yet.'), msg),
        cur ? await confDetail(cur, recs) : null);
    }

    async function confDetail(r, all) {
      const msg = status();
      const [discoveries, changes] = await Promise.all([
        q(client.from('orie_conference_discoveries').select('*').eq('conference_id', r.id).order('created_at', { ascending: false }).limit(20)),
        q(client.from('orie_conference_change_logs').select('*').eq('conference_id', r.id).order('created_at', { ascending: false }).limit(100))
      ]);
      const prov = r.field_provenance || {};
      const latestEvidence = k => { for (const d of discoveries) { const e = d.evidence && d.evidence[k]; if (e) return { e, d }; } return null; };
      const factRows = CONF_FIELDS.map(([k, label]) => {
        const ev = latestEvidence(k);
        const v = r[k];
        return h('tr', null, h('th', { scope: 'row' }, label),
          h('td', null, v == null || v === '' ? h('span', { class: 'muted' }, 'Not available yet') : /url|website/.test(k) ? link(v) : /date|deadline/.test(k) ? fmtDay(v) : String(v)),
          h('td', { class: 'orie-evidence' }, ev ? [h('q', null, String(ev.e.snippet || '').slice(0, 300)), ' ', link(ev.d.source_url, 'View source')] : 'No source evidence'));
      });
      const ver = h('form', { class: 'orie-inline', novalidate: true },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'official', checked: r.official_source_verified }), ' Checked on the official source'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'dates', checked: r.dates_verified }), ' Dates checked'),
        h('input', { name: 'notes', maxlength: 2000, value: r.verification_notes || '', placeholder: 'Verification notes', 'aria-label': 'Verification notes' }),
        h('button', { class: 'btn small ghost', type: 'submit' }, 'Record verification'));
      ver.addEventListener('submit', action(ver.querySelector('button'), msg, async () => {
        await rpc('orie_verify_conference', { p_id: r.id, p_official_source: ver.elements.official.checked, p_dates: ver.elements.dates.checked, p_notes: ver.elements.notes.value });
        return 'Verification recorded.';
      }, reload));
      const note = h('input', { maxlength: 1000, placeholder: 'Reason / note (required to reject or archive)', 'aria-label': 'Status note' });
      const moves = (CONF_NEXT[r.status] || []).map(to => {
        const b = h('button', { type: 'button', class: 'btn small ' + (to === 'rejected' || to === 'archived' ? 'danger-outline' : 'ghost') }, 'Move to ' + words(to));
        b.addEventListener('click', action(b, msg, async () => { await rpc('orie_set_conference_status', { p_id: r.id, p_to: to, p_note: note.value.trim() || null }); return 'Status changed.'; }, reload));
        return b;
      });
      let publish = null;
      if (r.status === 'approved' || (r.status === 'published' && r.sync_required)) {
        publish = h('button', { type: 'button', class: 'btn small' }, r.status === 'published' ? 'Update the calendar entry' : 'Publish to the student calendar');
        publish.addEventListener('click', action(publish, msg, async () => {
          if (!confirmFn('Publish this conference to the student calendar?')) return false;
          await rpc('orie_publish_conference', { p_id: r.id });
          return 'Published to the calendar.';
        }, reload));
      }
      let dup = null;
      if (r.possible_calendar_duplicate || r.duplicate_of || ['discovered', 'verification'].includes(r.status)) {
        const others = all.filter(x => x.id !== r.id && !x.duplicate_of);
        const df = h('form', { class: 'orie-inline', novalidate: true },
          select('action', [['not_duplicate', 'Not a duplicate'], ['adopt_calendar', 'Same as the existing calendar entry (adopt it)'], ['duplicate_of', 'Duplicate of another ORIE record']], r.possible_calendar_duplicate ? 'adopt_calendar' : 'not_duplicate', { 'aria-label': 'Duplicate action' }),
          select('other', [['', 'Other ORIE record (for "duplicate of")']].concat(others.map(x => [x.id, `${x.name} (${fmtDay(x.start_date)})`])), '', { 'aria-label': 'Other record' }),
          h('input', { name: 'note', maxlength: 1000, placeholder: 'Reason', 'aria-label': 'Duplicate reason' }), h('button', { class: 'btn small ghost', type: 'submit' }, 'Resolve'));
        df.addEventListener('submit', action(df.querySelector('button'), msg, async () => {
          await rpc('orie_resolve_duplicate', { p_id: r.id, p_action: df.elements.action.value, p_note: df.elements.note.value, p_other: df.elements.other.value || null });
          return 'Resolved.';
        }, reload));
        dup = h('div', null, h('h5', null, 'Duplicates'), r.possible_calendar_duplicate ? h('p', { class: 'notice' }, 'A calendar entry with the same name and year already exists.') : null,
          r.duplicate_of ? h('p', { class: 'notice' }, 'Marked as a duplicate of another ORIE record.') : null, df);
      }
      return panel(r.name,
        h('p', null, badge(words(r.status)), ' ', r.official_source_verified ? badge('official source checked', 'ok') : badge('official source not checked', 'warn'), ' ',
          r.dates_verified ? badge('dates checked', 'ok') : badge('dates not checked', 'warn'), r.conference_id ? [' ', badge('linked to the calendar', 'ok')] : null),
        table(['What', 'Conference details', 'Where this came from'], factRows),
        h('h5', null, 'Confirm the details'), h('p', { class: 'muted' }, 'Open the official source, check the dates, then record your verification.'), ver,
        dup,
        h('h5', null, 'Workflow'), h('div', { class: 'row-actions' }, note, moves, publish), msg,
        h('details', null, h('summary', null, `History (${changes.length}) — append-only`), table(['When', 'Change', 'Field', 'Old', 'New', 'By', 'Review', 'Note'], changes.map(c => h('tr', null,
          h('td', null, fmt(c.created_at)), h('td', null, words(c.change_type)), h('td', null, c.field_name || ''), h('td', null, c.old_value == null ? '' : JSON.stringify(c.old_value)),
          h('td', null, c.new_value == null ? '' : JSON.stringify(c.new_value)), h('td', null, c.detected_by), h('td', null, words(c.review_status)), h('td', null, c.note || ''))))),
        h('details', null, h('summary', null, `Discoveries (${discoveries.length}) — immutable`), discoveries.map(d => h('div', { class: 'orie-attempt' },
          h('p', null, `${fmt(d.fetched_at)} · ${d.extraction_method} ${d.extractor_version || ''} · `, link(d.source_url, 'source page')),
          d.dropped_fields && d.dropped_fields.length ? h('p', { class: 'muted' }, 'Dropped (no evidence or invalid): ' + d.dropped_fields.join(', ')) : null,
          d.validation_issues && d.validation_issues.length ? h('p', { class: 'muted' }, 'Date checks: ' + d.validation_issues.join(', ')) : null))));
    }

    async function confChanges() {
      const msg = status();
      const changes = await q(client.from('orie_conference_change_logs').select('*').eq('review_status', 'pending').order('created_at').limit(300));
      const ids = [...new Set(changes.map(c => c.conference_id))];
      const recs = ids.length ? await q(client.from('orie_conferences').select('id,name,status').in('id', ids)) : [];
      const recMap = new Map(recs.map(r => [r.id, r]));
      const discIds = [...new Set(changes.map(c => c.discovery_id).filter(Boolean))];
      const discs = discIds.length ? await q(client.from('orie_conference_discoveries').select('id,source_url,evidence').in('id', discIds)) : [];
      const discMap = new Map(discs.map(d => [d.id, d]));
      const rows = changes.map(c => {
        const d = discMap.get(c.discovery_id);
        const ev = d && d.evidence && d.evidence[c.field_name];
        const note = h('input', { maxlength: 1000, placeholder: 'Note', 'aria-label': 'Review note' });
        const mk = (label, accept) => {
          const b = h('button', { type: 'button', class: 'btn small ' + (accept ? '' : 'ghost') }, label);
          b.addEventListener('click', action(b, msg, async () => { await rpc('orie_review_change', { p_change_id: c.id, p_accept: accept, p_note: note.value.trim() || null }); return accept ? 'Change accepted and applied. Verify the record again.' : 'Change dismissed.'; }, reload));
          return b;
        };
        return h('tr', null, h('td', null, (recMap.get(c.conference_id) || {}).name || short(c.conference_id)), h('td', null, c.field_name || ''),
          h('td', null, c.old_value == null ? '—' : JSON.stringify(c.old_value)), h('td', null, c.new_value == null ? '—' : JSON.stringify(c.new_value)),
          h('td', { class: 'orie-evidence' }, ev ? [h('q', null, String(ev.snippet || '').slice(0, 300)), ' ', link(d.source_url, 'source')] : '—'),
          h('td', null, note, mk('Accept', true), ' ', mk('Dismiss', false)));
      });
      return panel('Changes detected at the sources', h('p', { class: 'muted' }, 'A detected change is never applied automatically. Accepting it applies the value and requires verification again.'),
        table(['Conference', 'Field', 'Current', 'Found at source', 'Evidence', 'Review'], rows), msg);
    }

    function confManual() {
      const msg = status();
      const form = h('form', { class: 'admin-form orie-form', novalidate: true },
        h('div', { class: 'form-grid' }, CONF_FIELDS.map(([k, label]) => field(label, h('input', {
          name: k, maxlength: 300, type: /date|deadline/.test(k) ? 'date' : k === 'edition_year' ? 'number' : /url|website/.test(k) ? 'url' : 'text'
        })))),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn', type: 'submit' }, 'Save as draft record')), msg);
      form.addEventListener('submit', action(form.querySelector('button'), msg, async () => {
        const row = {};
        for (const [k] of CONF_FIELDS) { const v = form.elements[k].value.trim(); if (v) row[k] = k === 'edition_year' ? Number(v) : v; }
        if (!row.name) throw new Error('Give the conference name.');
        await q(client.from('orie_conferences').insert(row));
        form.reset();
        return 'Draft saved. Open Records to verify and approve it.';
      }));
      return panel('Add a conference record by hand', h('p', { class: 'muted' }, 'Manual records follow the same verification, approval and publication workflow.'), form);
    }

    // ---------- 7. Source / API status ----------
    async function renderSources() {
      const [provs, sources, scans, searches] = await Promise.all([
        q(client.from('orie_providers').select('*').order('code')),
        q(client.from('orie_conference_sources').select('id,name,short_code,enabled,is_official,robots_allows,terms_allow,last_scan_at,last_success_at,consecutive_failures').order('name')).catch(() => []),
        q(client.from('orie_conference_scan_logs').select('*').order('started_at', { ascending: false }).limit(20)).catch(() => []),
        q(client.from('orie_searches').select('id,query,status,provider_results,created_at').order('created_at', { ascending: false }).limit(20))
      ]);
      const srcName = new Map(sources.map(s => [s.id, s.name]));
      return h('div', null,
        panel('Literature providers', table(['Provider', 'Role', 'Approved for verification', 'Enabled', 'Last success', 'Last failure', 'Failures in a row', 'Last error', 'Hosts'], provs.map(p => h('tr', null,
          h('td', null, p.name), h('td', null, words(p.role)), h('td', null, p.approved_for_verification ? 'Yes' : 'No (discovery only)'), h('td', null, p.enabled ? 'Yes' : 'No'),
          h('td', null, fmt(p.last_success_at)), h('td', null, fmt(p.last_failure_at)), h('td', null, p.consecutive_failures ? badge(String(p.consecutive_failures), 'bad') : '0'),
          h('td', null, p.last_error || ''), h('td', null, (p.allowed_hosts || []).join(', '))))),
          h('p', { class: 'hint' }, 'All providers are free public APIs. Searches are cached for 24 hours; providers are rate-limited and failures are shown here, never hidden.')),
        panel('Conference sources', table(['Source', 'Enabled', 'Attested', 'robots / terms', 'Last scan', 'Last success', 'Failures in a row'], sources.map(s => h('tr', null,
          h('td', null, `${s.name} (${s.short_code})`), h('td', null, s.enabled ? 'Yes' : 'No'), h('td', null, s.is_official ? 'Yes' : 'No'),
          h('td', null, s.robots_allows === null || s.terms_allow === null ? 'Not reviewed' : s.robots_allows && s.terms_allow ? 'Allowed' : 'Not allowed'),
          h('td', null, fmt(s.last_scan_at)), h('td', null, fmt(s.last_success_at)), h('td', null, String(s.consecutive_failures || 0)))))),
        panel('Recent scans', table(['Started', 'Source', 'Status', 'Pages', 'Items', 'New', 'Unchanged', 'AI used', 'Problems'], scans.map(s => h('tr', null,
          h('td', null, fmt(s.started_at)), h('td', null, srcName.get(s.source_id) || short(s.source_id)), h('td', null, s.status), h('td', null, String(s.urls_fetched)),
          h('td', null, String(s.items_found)), h('td', null, String(s.discoveries_created)), h('td', null, String(s.discoveries_unchanged)), h('td', null, s.ai_used ? 'Yes' : 'No'),
          h('td', null, (Array.isArray(s.errors) ? s.errors : []).map(e => `${e.code}${e.url ? ' ' + e.url : ''}`).join('; ')))))),
        panel('Recent literature searches', table(['When', 'Query', 'Status', 'Per provider'], searches.map(s => h('tr', null,
          h('td', null, fmt(s.created_at)), h('td', null, `${s.query && s.query.kind}: ${s.query && s.query.q}`), h('td', null, s.status),
          h('td', null, Object.entries(s.provider_results || {}).map(([k, v]) => `${k}: ${v.status}${v.count !== undefined ? ' (' + v.count + ')' : ''}`).join('; ')))))));
    }

    // ---------- 8. Verification audit history ----------
    async function renderAudit() {
      const [decisions, attempts, notices] = await Promise.all([
        q(client.from('orie_verification_decisions').select('*').order('decided_at', { ascending: false }).limit(300)),
        q(client.from('orie_verification_attempts').select('id,reference_id,attempt_no,protocol_version,proposed_outcome,matched_fields,mismatched_fields,integrity_screened,created_at,created_by').order('created_at', { ascending: false }).limit(300)),
        q(client.from('orie_integrity_notices').select('*').order('recorded_at', { ascending: false }).limit(200))
      ]);
      const refIds = [...new Set(decisions.map(d => d.reference_id).concat(attempts.map(a => a.reference_id)))];
      const refs = refIds.length ? await q(client.from('orie_references').select('id,original_citation').in('id', refIds)) : [];
      const cite = new Map(refs.map(r => [r.id, r.original_citation]));
      const attMap = new Map(attempts.map(a => [a.id, a]));
      const search = h('input', { type: 'search', placeholder: 'Filter by citation, outcome or reviewer', value: state.auditQ || '' });
      const match = (...xs) => !state.auditQ || xs.join(' ').toLowerCase().includes(state.auditQ.toLowerCase());
      const body = h('div');
      const draw = () => {
        clear(body).appendChild(h('div', null,
          panel('Decisions', table(['Decided', 'Reference', 'Attempt', 'Proposed', 'Decision', 'Protocol', 'Reviewer', 'Attested', 'Publisher checked', 'Notes'],
            decisions.filter(d => match(cite.get(d.reference_id), d.outcome, d.reviewer, d.notes)).map(d => h('tr', null,
              h('td', null, fmt(d.decided_at)), h('td', { class: 'orie-cite' }, cite.get(d.reference_id) || short(d.reference_id)),
              h('td', null, attMap.get(d.attempt_id) ? '#' + attMap.get(d.attempt_id).attempt_no : short(d.attempt_id)), h('td', null, d.proposed_outcome), h('td', null, outcomeBadge(d.outcome)),
              h('td', null, d.protocol_version), h('td', null, short(d.reviewer)), h('td', null, d.attested ? 'Yes' : 'No'), h('td', null, d.publisher_checked ? 'Yes' : 'No'), h('td', null, d.notes))))),
          panel('Attempts', table(['Recorded', 'Reference', 'No.', 'Protocol', 'Proposed', 'Matched', 'Mismatched / notice', 'Screened', 'By'],
            attempts.filter(a => match(cite.get(a.reference_id), a.proposed_outcome, a.created_by)).map(a => h('tr', null,
              h('td', null, fmt(a.created_at)), h('td', { class: 'orie-cite' }, cite.get(a.reference_id) || short(a.reference_id)), h('td', null, '#' + a.attempt_no),
              h('td', null, a.protocol_version), h('td', null, a.proposed_outcome), h('td', null, (a.matched_fields || []).join(', ')), h('td', null, (a.mismatched_fields || []).join(', ')),
              h('td', null, a.integrity_screened ? 'Yes' : 'No'), h('td', null, short(a.created_by)))))),
          panel('Integrity notices', table(['Recorded', 'Type', 'Source', 'Date', 'Details', 'Link'], notices.filter(n => match(n.notice_type, n.details, n.source)).map(n => h('tr', null,
            h('td', null, fmt(n.recorded_at)), h('td', null, words(n.notice_type)), h('td', null, n.source), h('td', null, fmtDay(n.notice_date)), h('td', null, n.details),
            h('td', null, link(n.notice_url, 'notice'))))))));
      };
      search.addEventListener('input', () => { state.auditQ = search.value; draw(); });
      draw();
      return h('div', null, h('p', { class: 'muted' }, 'Every attempt, decision and notice is immutable: the database refuses edits and deletions. Protocol: ' + PROTOCOL + '.'),
        field('Filter', search), body);
    }


    // ---------- Journal Updates: PubMed candidates found by the scheduler; an admin publishes to students ----------
    async function renderJournals() {
      const statusFilter = state.journalStatus || 'new';
      const [items, scans, settings] = await Promise.all([
        q(client.from('orie_journal_items').select('id,pmid,doi,title,journal,pub_date,authors,pub_types,url,status,admin_note,found_at,reviewed_at,reviewed_by')
          .eq('status', statusFilter).order('found_at', { ascending: false }).order('pub_date', { ascending: false }).limit(100)),
        q(client.from('orie_journal_scans').select('ran_at,items_received,items_new,items_auto_published,status,error').order('ran_at', { ascending: false }).limit(5)),
        q(client.from('orie_journal_settings').select('auto_publish').limit(1)).catch(() => [])
      ]);
      const last = scans[0];
      const auto = settings[0] ? settings[0].auto_publish !== false : true;
      const autoMsg = status();
      const autoBtn = h('button', { type: 'button', class: 'btn small' + (auto ? ' ghost' : '') }, auto ? 'Turn automatic publishing off' : 'Turn automatic publishing on');
      autoBtn.addEventListener('click', action(autoBtn, autoMsg, async () => { await rpc('orie_set_journal_auto_publish', { p_on: !auto }); return auto ? 'Automatic publishing is off. Every article now waits for approval.' : 'Automatic publishing is on.'; }, reload));
      const filter = select('journal_status', [['new', 'Waiting — published over the next days'], ['published', 'Published to students'], ['dismissed', 'Dismissed']], statusFilter,
        { on: { change: e => { state.journalStatus = e.target.value; reload(); } } });
      const cards = items.map(it => {
        const msg = status();
        const note = h('input', { name: 'note', maxlength: 1000, placeholder: 'Optional: one line on why it matters for residents' });
        const pub = h('button', { type: 'button', class: 'btn small' }, 'Publish to students');
        const dis = h('button', { type: 'button', class: 'btn small ghost' }, 'Dismiss');
        const rem = h('button', { type: 'button', class: 'btn small ghost' }, 'Remove from students');
        rem.addEventListener('click', action(rem, msg, async () => { if (!confirmFn('Remove this article from the student Journal Updates page?')) return false; await rpc('orie_unpublish_journal_item', { p_item_id: it.id }); return 'Removed from students.'; }, reload));
        pub.addEventListener('click', action(pub, msg, async () => { await rpc('orie_publish_journal_item', { p_item_id: it.id, p_note: note.value.trim() || null }); return 'Published to the student Journal Updates tab.'; }, reload));
        dis.addEventListener('click', action(dis, msg, async () => { if (!confirmFn('Dismiss this article? Students will not see it.')) return false; await rpc('orie_dismiss_journal_item', { p_item_id: it.id }); return 'Dismissed.'; }, reload));
        return h('article', { class: 'item' },
          h('div', null,
            h('strong', null, it.title),
            h('div', { class: 'muted' }, [it.journal, fmtDay(it.pub_date), (it.pub_types || []).join(', ')].filter(Boolean).join(' · ')),
            it.authors ? h('div', { class: 'muted' }, it.authors) : null,
            h('div', { class: 'row-actions' }, link(it.url, 'Open on PubMed'), it.doi ? link(doiUrl(it.doi), 'DOI ' + it.doi) : null),
            it.status === 'published' && it.admin_note ? h('p', { class: 'hint' }, 'Note: ' + it.admin_note) : null),
          it.status === 'new' ? h('div', null, field('Note for students (optional)', note), h('div', { class: 'row-actions' }, pub, dis), msg)
            : it.status === 'published' ? h('div', null, h('span', { class: 'muted' }, (it.reviewed_by ? 'Published by an administrator ' : 'Published automatically ') + fmt(it.reviewed_at)), h('div', { class: 'row-actions' }, rem), msg)
            : h('span', { class: 'muted' }, 'Dismissed ' + fmt(it.reviewed_at)));
      });
      return h('div', null,
        panel('How journal updates work',
          h('p', { class: 'muted' }, 'Every day ORIE looks up new articles on PubMed from the Indian Journal of Ophthalmology, major international and subspecialty journals (new research, trials, reviews and guidelines) and ophthalmology trials and meta-analyses anywhere on PubMed. Only the citation details are stored, never the abstract.'),
          h('p', null, auto ? `Automatic publishing is ON: up to ${(settings[0] && settings[0].daily_limit) || 5} eye articles from all journals go to students each day, trials, reviews and guidelines first. No approval is needed: the rest wait here for the following days. Papers that are not about the eye are not shown to students. You can remove any article at any time.`
            : 'Automatic publishing is OFF: every article waits here until an administrator taps Publish.'),
          h('div', { class: 'row-actions' }, autoBtn), autoMsg,
          h('p', { class: 'muted' }, last ? `Last lookup: ${fmt(last.ran_at)} · ${last.status === 'succeeded' ? `${last.items_received} found, ${last.items_new} new, ${last.items_auto_published || 0} published automatically` : 'failed: ' + (last.error || 'unknown error')}` : 'No lookup has run yet. The first runs with the next scheduled ORIE scan (every hour).')),
        panel('Articles', field('Show', filter),
          cards.length ? h('div', { class: 'item-list' }, cards) : h('div', { class: 'empty' }, statusFilter === 'new' ? 'No new articles waiting. New ones appear after the next daily lookup.' : 'Nothing here yet.')));
    }


    // ---------- Thesis Compass: topic ideas for students, references attached from PubMed by the scheduler ----------
    const COMPASS_SUBS = ['Cornea & External Eye', 'Retina & Vitreous', 'Glaucoma', 'Neuro-ophthalmology', 'Paediatric Ophthalmology', 'Refractive Surgery',
      'Uvea', 'Oculoplasty', 'Squint & Strabismus', 'Lacrimal', 'Cataract & Anterior Segment', 'Ocular Oncology'];
    const REF_LABEL = { pending: 'Waiting for PubMed lookup', found: 'References found', insufficient: 'Too few papers found — edit the search', failed: 'Lookup failed — will retry' };
    async function renderCompass() {
      const sub = state.compassSub || COMPASS_SUBS[0], show = state.compassShow || 'ready';
      const all = await q(client.from('thesis_compass_topics').select('id,subspecialty,title,study_design,rationale,pubmed_query,status,refs_status,sort_order,thesis_compass_refs(pmid,title,journal,pub_year,url,position)').order('sort_order').limit(2000));
      const inSub = all.filter(t => t.subspecialty === sub);
      const count = (list, f) => list.filter(f).length;
      const ready = t => t.status === 'draft' && t.refs_status === 'found';
      const pick = { ready, published: t => t.status === 'published', flagged: t => t.status === 'draft' && t.refs_status !== 'found', archived: t => t.status === 'archived' }[show] || ready;
      const msg = status();
      const subSel = select('compass_sub', COMPASS_SUBS.map(n => [n, n + ' (' + count(all, t => t.subspecialty === n && t.status === 'published') + ' live / ' + count(all, t => t.subspecialty === n && t.status !== 'archived') + ')']), sub,
        { on: { change: e => { state.compassSub = e.target.value; reload(); } } });
      const showSel = select('compass_show', [['ready', 'Ready to approve (' + count(inSub, ready) + ')'], ['published', 'Live for students (' + count(inSub, t => t.status === 'published') + ')'],
        ['flagged', 'Needs attention (' + count(inSub, t => t.status === 'draft' && t.refs_status !== 'found') + ')'], ['archived', 'Archived (' + count(inSub, t => t.status === 'archived') + ')']], show,
        { on: { change: e => { state.compassShow = e.target.value; reload(); } } });
      const bulk = h('button', { type: 'button', class: 'btn small' }, 'Approve all ready topics in ' + sub);
      bulk.addEventListener('click', action(bulk, msg, async () => {
        const ids = inSub.filter(ready).map(t => t.id);
        if (!ids.length) return 'Nothing is ready to approve in ' + sub + '.';
        if (!confirmFn('Publish ' + ids.length + ' topics in ' + sub + ' to students? Review the titles and references first.')) return false;
        const { error } = await client.from('thesis_compass_topics').update({ status: 'published' }).in('id', ids);
        if (error) throw error; return ids.length + ' topics are now live for students.';
      }, reload));
      const setStatusBtn = (t, to, label, ghost) => {
        const b = h('button', { type: 'button', class: 'btn small' + (ghost ? ' ghost' : '') }, label), m = status();
        b.addEventListener('click', action(b, m, async () => { const { error } = await client.from('thesis_compass_topics').update({ status: to }).eq('id', t.id); if (error) throw error; return 'Saved.'; }, reload));
        return [b, m];
      };
      const editForm = t => {
        const f = h('form', { class: 'stack', style: 'display:none;margin-top:10px' },
          field('Title', h('input', { name: 'title', value: t.title, maxlength: 300 })),
          field('Study design', h('input', { name: 'study_design', value: t.study_design || '', maxlength: 200 })),
          field('Why it suits a thesis', h('textarea', { name: 'rationale', rows: 2, maxlength: 600 }, t.rationale || '')),
          field('PubMed search (changing it re-checks the references)', h('input', { name: 'pubmed_query', value: t.pubmed_query, maxlength: 600 })),
          h('button', { type: 'submit', class: 'btn small' }, 'Save topic'));
        const m = status();
        f.addEventListener('submit', async e => { e.preventDefault(); const v = n => f.elements[n].value.trim();
          const { error } = await client.from('thesis_compass_topics').update({ title: v('title'), study_design: v('study_design'), rationale: v('rationale'), pubmed_query: v('pubmed_query') }).eq('id', t.id);
          if (error) { m.textContent = error.message; m.className = 'status-msg is-error'; return; } reload(); });
        return [f, m];
      };
      const cards = inSub.filter(pick).map(t => {
        const refs = [...(t.thesis_compass_refs || [])].sort((a, b) => a.position - b.position);
        const [f, fm] = editForm(t), edit = h('button', { type: 'button', class: 'btn small ghost' }, 'Edit');
        edit.addEventListener('click', () => { f.style.display = f.style.display === 'none' ? '' : 'none'; });
        const actions = t.status === 'published' ? setStatusBtn(t, 'draft', 'Take off student list', true)
          : t.status === 'archived' ? setStatusBtn(t, 'draft', 'Restore', true)
          : t.refs_status === 'found' ? setStatusBtn(t, 'published', 'Publish') : [h('span', { class: 'muted' }, ''), status()];
        const archive = t.status !== 'archived' ? setStatusBtn(t, 'archived', 'Archive', true) : [null, null];
        return h('article', { class: 'item' },
          h('div', null, h('strong', null, t.title),
            h('div', { class: 'muted' }, [t.study_design, REF_LABEL[t.refs_status] || t.refs_status].filter(Boolean).join(' · ')),
            t.rationale ? h('p', { class: 'hint' }, t.rationale) : null,
            refs.length ? h('ol', { class: 'hint' }, refs.map(r => h('li', null, r.title + ' ' + (r.journal || '') + (r.pub_year ? ' ' + r.pub_year : '') + ' ', link(r.url, 'PubMed')))) : null,
            h('div', { class: 'muted', style: 'font-size:11px' }, 'Search: ' + t.pubmed_query)),
          h('div', null, h('div', { class: 'row-actions' }, actions[0], edit, archive[0]), actions[1], archive[1], f, fm));
      });
      return h('div', null,
        panel('How Thesis Compass works',
          h('p', { class: 'muted' }, 'Students see these thesis topic ideas under Thesis Compass by OcuEd. Each topic has a PubMed search; every hour ORIE runs waiting searches and attaches the 2–3 most relevant real papers (title, journal, year and link only). Topics with fewer than two papers are flagged here instead. Nothing reaches students until an administrator publishes it.'),
          h('p', { class: 'muted' }, 'Overall: ' + count(all, t => t.status === 'published') + ' live, ' + count(all, ready) + ' ready to approve, ' + count(all, t => t.status === 'draft' && t.refs_status === 'pending') + ' waiting for PubMed, ' + count(all, t => t.status === 'draft' && ['insufficient', 'failed'].includes(t.refs_status)) + ' need attention.')),
        panel('Topics', h('div', { class: 'form-grid' }, field('Subspecialty', subSel), field('Show', showSel)), h('div', { class: 'row-actions' }, bulk), msg,
          cards.length ? h('div', { class: 'item-list' }, cards) : h('div', { class: 'empty' }, 'Nothing in this list.')));
    }

    // ---------- AI Council and Presentation Studio (assets/js/orie-studio.js) ----------
    const kit = { client, h, clear, panel, field, select, table, status, setMsg, action, fn, q, rpc, badge, link, fmt, state, notice,
      confirm: m => confirmFn(m), reload: () => reload() };
    function studio(name) {
      return async () => {
        const S = global.OcuOrieStudio;
        if (!S || typeof S[name] !== 'function') return panel(TAB_LABELS[state.tab], h('p', { class: 'muted' }, 'This section did not load (assets/js/orie-studio.js). Reload the page.'));
        return S[name](kit);
      };
    }

    const RENDER = { overview: renderOverview, literature: renderLiterature, queue: renderQueue, evidence: renderEvidence, workspace: renderWorkspace,
      conferences: renderConferences, journals: renderJournals, compass: renderCompass, council: studio('renderCouncil'), studio: studio('renderStudio'),
      sources: renderSources, audit: renderAudit };
    return { show, reload, state, setTab, exportMarkdown };
  }

  global.OcuOrie = { create, TABS, TAB_LABELS, h, safeUrl, CHECKS, PROTOCOL };
})(typeof window !== 'undefined' ? window : globalThis);
