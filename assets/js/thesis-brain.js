/* Thesis Brain (admin only; migration 049).
 * The OcuEd team's own instructions, knowledge notes, approved examples and source preferences.
 * The orie-ai Edge Function reads them (thesis_brain_context) before every Thesis Studio AI help call.
 * Source preferences are also used by the reference finder and the sample-size helper (window.OcuEdThesisBrain).
 * Uses only existing page classes. Nothing here is shown to students.
 */
(function (g) {
  'use strict';
  const STARTER = [
    { scope: 'writing', title: 'Language and tense', content: 'Write in formal British English as used in Indian MS/MD/DNB ophthalmology theses. Use past tense for Materials and Methods and Results, present tense for established facts in the Review of Literature. Avoid "we" and "our" unless the guide prefers it.' },
    { scope: 'writing', title: 'Never invent data', content: 'Never invent patient numbers, results, p values or percentages. Where the thesis data are needed, write [data needed: ...] so the student fills it in.' },
    { scope: 'references', title: 'References', content: 'Use Vancouver style. Cite at most three references for one sentence. Prefer studies from the last 10 years, and landmark trials whatever their age. Prefer Indian studies when they exist, then international ones.' },
    { scope: 'statistics', title: 'Statistics wording', content: 'Report mean ± SD with 2 decimals, p values to 3 decimals (p < 0.001 when smaller). Say which test was used and why. When both eyes of a patient are included, say how this was handled.' },
    { scope: 'review', title: 'Final check focus', content: 'Check that numbers in the Abstract, Results and Discussion agree; that every table and figure is cited in the text; that abbreviations are expanded at first use; and that the objectives in the Introduction are answered in the Conclusion.' },
    { scope: 'topics', title: 'Feasible topics', content: 'Suggest topics that a postgraduate can finish in 18 months in an Indian teaching hospital with 60–150 patients, using equipment usually available (slit lamp, applanation tonometer, OCT, perimeter). Avoid topics that need costly investigations or long follow-up.' },
  ];
  const HELP = {
    standard: 'The fixed OcuEd standard for ophthalmology theses: standing instructions, chapter-by-chapter protocols, ethics and reporting rules, and the standard classifications with their original references. Every AI button uses it. It cannot be changed here; the university rules of each thesis (Thesis Studio → Thesis details and university rules) and the topic are added on top, and the university rules win where they differ.',
    instruction: 'Standing orders the AI must always follow (for example language, tense, how many references per sentence). Choose "Used for" to apply one only to writing, references, statistics, the final check or topic selection.',
    knowledge: 'Facts and preferences the AI should know: your teaching notes, guideline summaries in your own words, how you like each chapter written. The AI picks the notes that best match each request.',
    example: 'Approved work the AI should copy the style of. Use "Save to Thesis Brain" on a finished chapter in Thesis Studio, or paste an approved paragraph here. No patient names.',
  };
  const S = { items: [], tab: 'standard', sources: null, loaded: false, open: new Set() };
  const $ = id => document.getElementById(id);
  const E = s => (typeof esc === 'function' ? esc(s) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const say = (kind, text) => { const el = $('brainStatus'); if (!el) return; if (typeof setStatus === 'function') setStatus(el, kind, text); else { el.className = 'status-msg' + (kind ? ' is-' + kind : ''); el.textContent = text || ''; } };
  const errText = e => (typeof friendlyError === 'function' ? friendlyError(e) : (e && e.message) || 'Something went wrong.');
  const SCOPE = { all: 'All AI help', writing: 'Writing', references: 'References', statistics: 'Statistics', review: 'Final check', topics: 'Topics' };
  const KIND = { instruction: 'Instruction', knowledge: 'Knowledge note', example: 'Approved example', protocol: 'Protocol' };
  // E-mail addresses and phone numbers are removed before anything is saved.
  const redact = t => String(t || '').replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email removed]').replace(/(?:\+?\d[\d\s-]{8,}\d)/g, m => (m.replace(/\D/g, '').length >= 10 ? '[phone removed]' : m));

  // ---------------------------------------------------------------- source preferences (used by other pages too)
  const DEFAULT_SOURCES = { databases: ['pubmed', 'europepmc'], from_year: null, indian_first: false, journals: [], avoid: [], topic_sources: '' };
  function normSources(v) {
    const o = Object.assign({}, DEFAULT_SOURCES, v && typeof v === 'object' ? v : {});
    const lines = x => (Array.isArray(x) ? x : String(x || '').split(/\n/)).map(s => String(s).trim()).filter(Boolean).slice(0, 40);
    const dbs = (Array.isArray(o.databases) ? o.databases : []).filter(d => d === 'pubmed' || d === 'europepmc');
    const y = Number(o.from_year);
    return { databases: dbs.length ? dbs : ['pubmed', 'europepmc'], from_year: Number.isInteger(y) && y >= 1950 && y <= 2100 ? y : null, indian_first: !!o.indian_first,
      journals: lines(o.journals), avoid: lines(o.avoid), topic_sources: String(o.topic_sources || '').slice(0, 3000) };
  }
  // Order and filter literature results by the team's preferences (pure; used by thesis-studio.js).
  function applySources(results, src) {
    const p = normSources(src), low = s => String(s || '').toLowerCase();
    const journalRank = r => { const j = low(r.journal); const i = p.journals.findIndex(x => j && (j === low(x) || j.includes(low(x)))); return i < 0 ? 999 : i; };
    const indian = r => /\bindia|indian\b/.test(low(r.journal) + ' ' + low(r.title));
    return (results || []).map((r, i) => ({ r, i }))
      .filter(({ r }) => !(p.from_year && Number(r.year) && Number(r.year) < p.from_year))
      .filter(({ r }) => !p.avoid.some(a => low(r.journal).includes(low(a)) || low(r.title).includes(low(a))))
      .sort((a, b) => (p.indian_first ? (indian(b.r) - indian(a.r)) : 0) || (journalRank(a.r) - journalRank(b.r)) || (a.i - b.i))
      .map(x => x.r);
  }
  const api = { normSources, applySources, STARTER, redact };
  g.OcuEdThesisBrainApi = api;
  if (typeof document === 'undefined' || typeof client === 'undefined' || g.__OcuEdThesisBrainTest) return;

  let sourcesPromise = null;
  g.OcuEdThesisBrain = {
    sources() {
      if (!sourcesPromise) sourcesPromise = client.from('thesis_brain_settings').select('sources').eq('id', 1).maybeSingle()
        .then(r => normSources(r.data && r.data.sources)).catch(() => normSources(null));
      return sourcesPromise;
    },
    applySources,
    // Saves approved chapter text as an example (from Thesis Studio's chapter tabs).
    async remember(title, text, projectId, tags) {
      const content = redact(text).replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000);
      if (content.length < 40) throw new Error('This chapter is still empty.');
      const { error } = await client.from('thesis_brain_items').insert({ kind: 'example', scope: 'writing', active: true, title: String(title).slice(0, 200), content, tags: String(tags || '').slice(0, 400), source_project_id: projectId || null });
      if (error) throw error;
      S.loaded = false;
    },
  };

  // ---------------------------------------------------------------- page
  async function load() {
    say('info', 'Loading…');
    const [it, st] = await Promise.all([
      client.from('thesis_brain_items').select('id,kind,scope,title,content,tags,active,standard,code,created_at,updated_at').order('created_at', { ascending: true }),
      client.from('thesis_brain_settings').select('sources').eq('id', 1).maybeSingle(),
    ]);
    if (it.error) { say('error', /thesis_brain|does not exist|schema cache/i.test(it.error.message || '') ? 'Thesis Brain is not installed yet (database migration 049).' : errText(it.error)); return; }
    S.items = it.data || []; S.sources = normSources(st.data && st.data.sources); S.loaded = true; sourcesPromise = Promise.resolve(S.sources);
    say('', ''); render(); fillSources();
  }
  function setTab(tab) {
    S.tab = ['standard', 'instruction', 'knowledge', 'sources', 'example'].includes(tab) ? tab : 'standard';
    const root = $('admin-thesis-brain'); root.dataset.brainTab = S.tab;
    root.querySelectorAll('.tabbar [data-brain-tab]').forEach(a => { const on = a.dataset.brainTab === S.tab; a.classList.toggle('active', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    $('brainItemsPanel').style.display = S.tab === 'sources' ? 'none' : '';
    $('brainSourcesPanel').style.display = S.tab === 'sources' ? '' : 'none';
    $('brainStarter').style.display = S.tab === 'instruction' ? '' : 'none';
    $('brainAdd').style.display = S.tab === 'standard' ? 'none' : '';
    if (S.tab !== 'sources') { $('brainHelp').textContent = HELP[S.tab]; closeForm(); render(); }
  }
  function render() {
    const mine = k => S.items.filter(i => !i.standard && (i.kind === k || (k === 'knowledge' && i.kind === 'protocol')));
    ['instruction', 'knowledge', 'example'].forEach(k => { const c = $('brainCount_' + k); if (c) c.textContent = String(mine(k).length || ''); });
    const cs = $('brainCount_standard'); if (cs) cs.textContent = String(S.items.filter(i => i.standard).length || '');
    const box = $('brainList'); if (!box || S.tab === 'sources') return;
    const q = ($('brainSearch').value || '').trim().toLowerCase();
    const ORDER = { instruction: 0, protocol: 1, knowledge: 2, example: 3 };
    const list = (S.tab === 'standard' ? S.items.filter(i => i.standard).sort((a, b) => ORDER[a.kind] - ORDER[b.kind]) : mine(S.tab))
      .filter(i => !q || (i.title + ' ' + i.content + ' ' + i.tags).toLowerCase().includes(q));
    const body = i => { const full = S.open.has(i.id) || i.content.length <= 260; return '<div class="muted" style="white-space:pre-wrap">' + E(full ? i.content : i.content.slice(0, 260) + '…') + '</div>'; };
    box.innerHTML = list.length ? list.map(i => i.standard
      ? '<div class="item"><div style="flex:1;min-width:0"><strong>' + E(i.title) + '</strong><div class="muted">OcuEd standard (fixed) · ' + E(KIND[i.kind] || i.kind) + ' · ' + E(SCOPE[i.scope] || i.scope) + '</div>' + body(i) + '</div>' +
        (i.content.length > 260 ? '<div class="row-actions"><button class="btn ghost small" type="button" data-brain-more="' + E(i.id) + '" aria-expanded="' + (S.open.has(i.id) ? 'true' : 'false') + '">' + (S.open.has(i.id) ? 'Show less' : 'Show all') + '</button></div>' : '') + '</div>'
      : '<div class="item"><div style="flex:1;min-width:0"><strong>' + E(i.title) + '</strong>' +
      '<div class="muted">' + E(KIND[i.kind] || i.kind) + ' · ' + E(SCOPE[i.scope] || i.scope) + (i.active ? '' : ' · switched off') + (i.tags ? ' · ' + E(i.tags) : '') + '</div>' +
      body(i) + '</div>' +
      '<div class="row-actions"><button class="btn ghost small" type="button" data-brain-edit="' + E(i.id) + '">Edit</button>' +
      '<button class="btn ghost small" type="button" data-brain-toggle="' + E(i.id) + '" aria-pressed="' + (i.active ? 'true' : 'false') + '">' + (i.active ? 'Switch off' : 'Switch on') + '</button>' +
      '<button class="btn ghost small" type="button" data-brain-del="' + E(i.id) + '">Delete</button></div></div>').join('')
      : '<div class="empty">' + (q ? 'Nothing matches this search.' : 'Nothing here yet. Tap Add.') + '</div>';
  }
  function openForm(item) {
    const f = $('brainForm'); f.style.display = '';
    f.elements.id.value = item ? item.id : ''; f.elements.title.value = item ? item.title : ''; f.elements.content.value = item ? item.content : '';
    f.elements.kind.value = item ? item.kind : (S.tab === 'standard' ? 'knowledge' : S.tab); f.elements.scope.value = item ? item.scope : 'all'; f.elements.tags.value = item ? item.tags : '';
    $('brainSave').textContent = item ? 'Save changes' : 'Save';
    f.elements.title.focus();
  }
  function closeForm() { const f = $('brainForm'); if (f) { f.reset(); f.elements.id.value = ''; f.style.display = 'none'; } }
  async function save(e) {
    e.preventDefault();
    const f = $('brainForm'), id = f.elements.id.value;
    const row = { kind: f.elements.kind.value, scope: f.elements.scope.value, title: f.elements.title.value.trim(), content: redact(f.elements.content.value).trim(), tags: f.elements.tags.value.trim() };
    if (row.title.length < 2 || row.content.length < 2) return say('error', 'Give a title and the text.');
    $('brainSave').disabled = true;
    try {
      const r = id ? await client.from('thesis_brain_items').update(row).eq('id', id) : await client.from('thesis_brain_items').insert(Object.assign({ active: true }, row));
      if (r.error) throw r.error;
      closeForm(); await load(); setTab(row.kind); say('success', 'Saved. The AI will use it from the next request.');
    } catch (err) { say('error', errText(err)); } finally { $('brainSave').disabled = false; }
  }
  async function starter() {
    const have = new Set(S.items.filter(i => i.kind === 'instruction').map(i => i.title.toLowerCase()));
    const rows = STARTER.filter(x => !have.has(x.title.toLowerCase())).map(x => Object.assign({ kind: 'instruction', tags: '', active: true }, x));
    if (!rows.length) return say('info', 'The starter instructions are already here. Edit them to suit you.');
    const { error } = await client.from('thesis_brain_items').insert(rows);
    if (error) return say('error', errText(error));
    await load(); setTab('instruction'); say('success', rows.length + ' starter instructions added. Edit or delete any of them to suit you.');
  }
  function fillSources() {
    const f = $('brainSourcesForm'), p = S.sources || normSources(null); if (!f) return;
    f.elements.db_pubmed.checked = p.databases.includes('pubmed'); f.elements.db_europepmc.checked = p.databases.includes('europepmc');
    f.elements.from_year.value = p.from_year || ''; f.elements.indian_first.checked = p.indian_first;
    f.elements.journals.value = p.journals.join('\n'); f.elements.avoid.value = p.avoid.join('\n'); f.elements.topic_sources.value = p.topic_sources;
  }
  async function saveSources(e) {
    e.preventDefault();
    const f = $('brainSourcesForm');
    const dbs = [f.elements.db_pubmed.checked && 'pubmed', f.elements.db_europepmc.checked && 'europepmc'].filter(Boolean);
    if (!dbs.length) return say('error', 'Keep at least one database.');
    const sources = normSources({ databases: dbs, from_year: f.elements.from_year.value, indian_first: f.elements.indian_first.checked, journals: f.elements.journals.value, avoid: f.elements.avoid.value, topic_sources: f.elements.topic_sources.value });
    const { error } = await client.from('thesis_brain_settings').upsert({ id: 1, sources, updated_at: new Date().toISOString() });
    if (error) return say('error', errText(error));
    S.sources = sources; sourcesPromise = Promise.resolve(sources); say('success', 'Saved. Reference finding and topic help will follow these settings.');
  }

  function install() {
    const root = $('admin-thesis-brain'); if (!root || root.dataset.tbReady) return; root.dataset.tbReady = '1';
    root.addEventListener('click', e => {
      const t = e.target.closest('.tabbar [data-brain-tab]'); if (t) { e.preventDefault(); setTab(t.dataset.brainTab); return; }
      const mo = e.target.closest('[data-brain-more]'); if (mo) { const id = mo.dataset.brainMore; if (S.open.has(id)) S.open.delete(id); else S.open.add(id); render(); return; }
      const ed = e.target.closest('[data-brain-edit]'); if (ed) { openForm(S.items.find(i => i.id === ed.dataset.brainEdit)); return; }
      const tg = e.target.closest('[data-brain-toggle]');
      if (tg) { const it = S.items.find(i => i.id === tg.dataset.brainToggle); client.from('thesis_brain_items').update({ active: !it.active }).eq('id', it.id).then(r => { if (r.error) say('error', errText(r.error)); else load(); }); return; }
      const dl = e.target.closest('[data-brain-del]');
      if (dl) { const it = S.items.find(i => i.id === dl.dataset.brainDel); if (!confirm('Delete "' + it.title + '" from the Thesis Brain?')) return; client.from('thesis_brain_items').delete().eq('id', it.id).then(r => { if (r.error) say('error', errText(r.error)); else { load(); say('success', 'Deleted.'); } }); }
    });
    $('brainAdd').addEventListener('click', () => openForm(null));
    $('brainCancel').addEventListener('click', closeForm);
    $('brainForm').addEventListener('submit', save);
    $('brainStarter').addEventListener('click', starter);
    $('brainSourcesForm').addEventListener('submit', saveSources);
    $('brainSearch').addEventListener('input', render);
    $('brainRefresh').addEventListener('click', load);
    // Load whenever the page is opened.
    let shown = false;
    const onShow = () => { const on = root.classList.contains('active'); if (on && !shown) { setTab(S.tab); load(); } shown = on; };
    new MutationObserver(onShow).observe(root, { attributes: true, attributeFilter: ['class'] });
    onShow();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
})(typeof window !== 'undefined' ? window : globalThis);
