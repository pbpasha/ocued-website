/* OcuEd ORIE — "AI help" on the admin pages (admin only; free-tier AIs only; docs/orie/AI_COUNCIL.md).
 *
 * Adds one small "AI help" box to existing admin pages. Nothing existing is removed or changed: every page
 * works exactly as before without AI, and the AI only fills boxes or shows suggestions that an administrator
 * checks before saving.
 *   - Help in Thesis Selection: suggest a full thesis plan into the empty boxes of the form.
 *   - Manual Thesis chapter editor: draft a chapter, polish the chapter or the selected text, similarity check.
 *   - Manual Thesis references: paste a messy reference list; it is read, looked up on PubMed/Crossref
 *     through ORIE and added in Vancouver style (as unverified, as always).
 *   - Manual Thesis FOT: AI final review next to the existing quality checks, before Word export.
 *   - Statistics: suggest the right test; write the interpretation of a computed result.
 * Rules: numbers and citations are never changed by the AI (checked on the server and here); references are
 * never marked verified; all text is inserted as text (no HTML from the AI). Students never see any of this.
 */
(() => {
  'use strict';
  if (typeof document === 'undefined') return;
  const g = window;
  const $ = id => document.getElementById(id);

  // ---------- tiny DOM helper (text only) ----------
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
      else if (k === 'on') for (const [ev, f] of Object.entries(v)) e.addEventListener(ev, f);
      else if (k === 'value' || k === 'checked') e[k] = v;
      else e.setAttribute(k, v === true ? '' : String(v));
    }
    for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) e.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    return e;
  }
  const msg = () => el('div', { class: 'status-msg', role: 'status' });
  function say(box, kind, text) { box.className = 'status-msg' + (kind ? ' is-' + kind : ''); box.textContent = text || ''; }
  function button(label, ghost) { return el('button', { type: 'button', class: 'btn small' + (ghost ? ' ghost' : '') }, label); }
  function busy(btn, box, work) {
    return async () => {
      if (btn.dataset.busy === '1') return;
      btn.dataset.busy = '1'; btn.disabled = true; say(box, 'info', 'Working… (free AI, usually 10–40 seconds)');
      try { const r = await work(); if (r === false) say(box, null, ''); else say(box, 'success', r || 'Done.'); }
      catch (e) { say(box, 'error', (e && e.message) || 'Something went wrong.'); }
      finally { btn.dataset.busy = ''; btn.disabled = false; }
    };
  }
  const clientOk = () => typeof client !== 'undefined' && client && client.functions;

  // One confirmation per browser session, in plain words.
  function consent() {
    try { if (sessionStorage.getItem('ocuedAiConsent') === '1') return true; } catch (_) { /* private mode */ }
    const ok = g.confirm('AI help sends the text needed for this step to free external AI services (Gemini, Groq, OpenRouter free models or Cloudflare Workers AI). Do not use it for unpublished student manuscripts with personal or patient details. Nothing is saved until you save it yourself.\n\nContinue?');
    if (ok) { try { sessionStorage.setItem('ocuedAiConsent', '1'); } catch (_) { /* ignore */ } }
    return ok;
  }
  async function invoke(name, body) {
    if (!clientOk()) throw new Error('Sign in again: the connection to OcuEd is not ready.');
    const { data, error } = await client.functions.invoke(name, { body });
    if (error) {
      let b = null; try { b = await error.context.json(); } catch (_) { /* no body */ }
      const st = error.context && error.context.status;
      throw new Error(b && b.error ? b.error : st === 404 ? `The ${name} function is not deployed yet.` : /fetch|send a request/i.test(String(error.message)) ? `Could not reach ${name}. Check the site address in OCUED_ALLOWED_ORIGINS.` : (error.message || 'Request failed.'));
    }
    return data;
  }
  async function assist(kind, input) {
    if (!consent()) throw new Error('Cancelled. Nothing was sent.');
    const r = await invoke('orie-ai', { action: 'run', ai_opt_in: true, task: 'assist', stage: kind, provider: 'auto', input });
    return r;
  }
  const note = r => [r.note, ...(r.warnings || [])].filter(Boolean).join(' ');
  function aiBox(title, intro, ...kids) {
    return el('section', { class: 'panel', 'data-ai-help': '1' }, el('h3', { class: 'subhead' }, 'AI help — ' + title), intro ? el('p', { class: 'hint' }, intro) : null, kids);
  }
  // Real records from ORIE literature search (not verification).
  async function literature(topic, limit) {
    const data = await invoke('orie-literature', { action: 'search', query: { kind: 'topic', q: String(topic).slice(0, 300), limit: limit || 10 }, providers: ['pubmed', 'europepmc'] });
    const groups = data.groups || (data.search && data.search.groups) || [];
    return groups.map(gr => {
      const best = gr.records.find(r => r.provider === 'pubmed') || gr.records[0]; const m = Object.assign({}, best.metadata);
      gr.records.forEach(r => { for (const k of ['doi', 'pmid', 'journal', 'year', 'abstract', 'volume', 'issue', 'pages']) if (!m[k] && r.metadata[k]) m[k] = r.metadata[k]; });
      return m;
    }).filter(m => m.title);
  }
  const vancouver = m => (g.OcuEdManualThesisQuality && g.OcuEdManualThesisQuality.vancouverFromMetadata) ? g.OcuEdManualThesisQuality.vancouverFromMetadata(m)
    : [m.title, m.journal, m.year].filter(Boolean).join('. ');

  // =================================================================================== 1. Thesis selection
  function installSelection() {
    const editor = $('selectionEditor'), form = $('selectionForm');
    if (!editor || !form || editor.querySelector('[data-ai-help]')) return;
    const box = msg(); const onlyEmpty = el('input', { type: 'checkbox', checked: true }); const useLit = el('input', { type: 'checkbox', checked: true });
    const go = button('Suggest a thesis plan');
    const out = el('div', { class: 'hint' });
    go.addEventListener('click', busy(go, box, async () => {
      const act = g.__OcuSelectionActive;
      if (!act || (!act.topic && !act.requirements)) throw new Error('Open a thesis request that has a topic or requirements.');
      let sources = [];
      if (useLit.checked && (act.topic || '').length > 3) { try { sources = (await literature(act.topic, 8)).map(m => ({ citation: vancouver(m), doi: m.doi, pmid: m.pmid, abstract: (m.abstract || '').slice(0, 700) })); } catch (_) { sources = []; } }
      const r = await assist('selection_plan', { topic: act.topic, requirements: act.requirements, sources });
      const x = r.result; const f = form.elements; let filled = 0;
      const put = (name, value) => { const e = f[name]; if (!e || !value) return; if (onlyEmpty.checked && String(e.value || '').trim()) return; e.value = value; e.dispatchEvent(new Event('input', { bubbles: true })); filled++; };
      put('proposed_titles', (x.titles || []).join('\n')); put('research_question', x.research_question);
      put('literature_gap', x.literature_gap); put('novelty_assessment', x.novelty); put('objectives', (x.objectives || []).join('\n'));
      put('suggested_design', x.suggested_design); put('study_population', x.study_population); put('inclusion_criteria', x.inclusion);
      put('exclusion_criteria', x.exclusion); put('sample_size_notes', x.sample_size_notes); put('statistical_analysis_plan', x.statistical_plan);
      for (const k of ['population', 'intervention', 'comparison', 'outcome']) put('pico_' + k, x.pico && x.pico[k]);
      for (const k of ['clinical', 'sample_access', 'time', 'resources', 'ethics']) put('feas_' + k, x.feasibility && x.feasibility[k]);
      out.textContent = sources.length ? 'Literature used (search results, not verified): ' + sources.slice(0, 5).map((s, i) => `[S${i + 1}] ${s.citation}`).join(' · ') : '';
      return `Filled ${filled} box${filled === 1 ? '' : 'es'}. Read and edit them, then tap Save as usual. ${note(r)}`;
    }));
    form.parentNode.insertBefore(aiBox('suggest a plan', 'Fills the form with suggested titles, research question, PICO, objectives, design, criteria and plans for this request. It does not save or publish anything.',
      el('label', { class: 'check' }, onlyEmpty, ' Only fill empty boxes'), el('label', { class: 'check' }, useLit, ' Use ORIE literature search for real references'),
      el('div', { class: 'row-actions' }, go), box, out), form);
  }

  // =================================================================================== 2. Chapter editor
  function chapterBody() { return $('manualThesisChapterBody'); }
  function project() { try { return (manualThesisState.projects || []).find(p => p.id === manualThesisState.projectId) || null; } catch (_) { return null; } }
  function touched() { const b = chapterBody(); if (b) b.dispatchEvent(new Event('input', { bubbles: true })); try { if (typeof manualThesisUpdatePreview === 'function') manualThesisUpdatePreview(); } catch (_) { /* optional */ } }
  async function verifiedRefs() {
    const p = project(); if (!p) return [];
    const { data, error } = await client.from('manual_thesis_references').select('id,vancouver_text,doi,pmid,verification_status').eq('project_id', p.id).order('created_at', { ascending: true });
    if (error) return [];
    return (data || []).filter(r => r.verification_status === 'verified' && r.vancouver_text).slice(0, 25);
  }
  // Plain paragraphs only; each citation <sup data-manual-cite> becomes [k] and is put back afterwards.
  function polishable(root) {
    const items = [];
    root.querySelectorAll('p, li').forEach(node => {
      if (node.closest('figure, table, figcaption')) return;
      const sups = []; let text = ''; let ok = true;
      node.childNodes.forEach(c => {
        if (c.nodeType === 3) text += c.nodeValue;
        else if (c.nodeType === 1 && c.tagName === 'SUP' && c.hasAttribute('data-manual-cite')) { sups.push(c); text += `[${sups.length}]`; }
        else if (c.nodeType === 1 && c.tagName === 'BR') text += ' ';
        else ok = false;
      });
      if (ok && text.trim().length > 20) items.push({ node, sups, text: text.replace(/\s+/g, ' ').trim() }); else if (text.trim().length > 20) items.push({ node, skip: true });
    });
    return items;
  }
  function rebuild(item, text) {
    const parts = String(text).split(/\[(\d+)\]/); const frag = document.createDocumentFragment();
    parts.forEach((part, i) => { if (i % 2 === 0) { if (part) frag.appendChild(document.createTextNode(part)); } else { const s = item.sups[Number(part) - 1]; if (s) frag.appendChild(s); } });
    while (item.node.firstChild) item.node.removeChild(item.node.firstChild);
    item.node.appendChild(frag);
  }
  // DOMParser builds an inert document: nothing in the stored HTML runs or loads.
  function stripHtml(html) { const d = new DOMParser().parseFromString(String(html || ''), 'text/html'); d.querySelectorAll('script,style').forEach(n => n.remove()); return (d.body.textContent || '').replace(/\s+/g, ' ').trim(); }

  function installChapter() {
    const editor = $('manualThesisChapterEditor'), body = chapterBody();
    if (!editor || !body || editor.querySelector('[data-ai-help]')) return;
    const box = msg(); const out = el('div', { class: 'item-list' }); let undo = null;
    const notes = el('textarea', { rows: 2, maxlength: 2000, placeholder: 'Optional: what this chapter should cover, word count, points to include…' });
    const mode = el('select', null, [['polish', 'Correct grammar and flow'], ['formal', 'More formal'], ['shorter', 'Shorter'], ['simpler', 'Simpler']].map(([v, t]) => el('option', { value: v }, t)));
    const draft = button('Draft this chapter'), polishAll = button('Polish whole chapter', true), polishSel = button('Polish selected text', true), simil = button('Similarity check', true), undoBtn = button('Undo last AI change', true);
    undoBtn.disabled = true;
    const remember = () => { undo = body.innerHTML; undoBtn.disabled = false; };
    undoBtn.addEventListener('click', () => { if (undo === null) return; body.innerHTML = undo; undo = null; undoBtn.disabled = true; touched(); say(box, 'success', 'Last AI change undone.'); });
    let savedRange = null;
    body.addEventListener('mouseup', () => { const s = g.getSelection(); if (s && s.rangeCount && body.contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange(); });
    body.addEventListener('keyup', () => { const s = g.getSelection(); if (s && s.rangeCount && body.contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange(); });
    document.addEventListener('selectionchange', () => { const s = g.getSelection(); if (s && s.rangeCount && body.contains(s.anchorNode) && !s.isCollapsed) savedRange = s.getRangeAt(0).cloneRange(); });

    draft.addEventListener('click', busy(draft, box, async () => {
      const p = project(); const title = ($('manualThesisChapterTitle') || {}).value || '';
      if (!p) throw new Error('Open a project first.'); if (!title.trim()) throw new Error('Open or name a chapter first.');
      const refs = await verifiedRefs();
      const r = await assist('chapter_draft', { thesis_title: p.title, design: p.study_design || '', chapter_title: title, notes: notes.value, existing: (body.textContent || '').slice(0, 6000),
        sources: refs.map(x => ({ citation: x.vancouver_text, doi: x.doi, pmid: x.pmid })) });
      out.textContent = '';
      const preview = el('div', { class: 'item' }, el('div', { style: 'flex:1;min-width:0' }, el('strong', null, 'Suggested draft (not inserted yet)'),
        r.result.paragraphs.map(t => /^##\s/.test(t) ? el('h4', null, t.replace(/^##\s*/, '')) : el('p', null, t))));
      const insert = button('Insert into the chapter');
      insert.addEventListener('click', () => {
        remember();
        const frag = document.createDocumentFragment();
        r.result.paragraphs.forEach(t => {
          const heading = /^##\s/.test(t); const node = document.createElement(heading ? 'h3' : 'p');
          const parts = String(heading ? t.replace(/^##\s*/, '') : t).split(/\[(S\d{1,2})\]/i);
          parts.forEach((part, i) => {
            if (i % 2 === 0) { const txt = i + 1 < parts.length ? part.replace(/\s+$/, '') : part; if (txt) node.appendChild(document.createTextNode(txt)); return; }
            const ref = refs[Number(part.slice(1)) - 1]; if (!ref) return;
            const sup = document.createElement('sup'); sup.setAttribute('data-manual-cite', ref.id); sup.textContent = String(Number(part.slice(1))); node.appendChild(sup);
          });
          frag.appendChild(node);
        });
        body.appendChild(frag); touched(); out.textContent = '';
        say(box, 'success', 'Draft added at the end of the chapter. Edit it, fill every [data needed: …], then tap Save chapter. "Undo last AI change" removes it.');
      });
      out.append(preview, el('div', { class: 'row-actions' }, insert));
      return `Draft ready below${refs.length ? ', citing your ' + refs.length + ' verified references' : ' (no verified references in this project yet, so claims are marked [citation needed])'}. ${note(r)}`;
    }));

    async function polishItems(items) {
      const usable = items.filter(i => !i.skip); const skipped = items.length - usable.length; let kept = 0;
      if (!usable.length) throw new Error('No plain paragraphs to polish here (paragraphs with formatting, tables or figures are left as they are).');
      remember();
      for (let start = 0; start < usable.length;) {
        let end = start, chars = 0;
        while (end < usable.length && end - start < 20 && chars + usable[end].text.length < 10000) { chars += usable[end].text.length; end++; }
        if (end === start) end = start + 1;
        const batch = usable.slice(start, end);
        say(box, 'info', `Polishing paragraphs ${start + 1}–${end} of ${usable.length}…`);
        const r = await assist('text_polish', { paragraphs: batch.map(b => b.text), mode: mode.value });
        batch.forEach((b, k) => { if ((r.result.unchanged || []).includes(k + 1)) kept++; else rebuild(b, r.result.paragraphs[k]); });
        start = end;
      }
      touched();
      return `Polished ${usable.length - kept} paragraph${usable.length - kept === 1 ? '' : 's'}${kept ? `; ${kept} kept as they were (the AI tried to change a number or citation)` : ''}${skipped ? `; ${skipped} with formatting, tables or figures left untouched` : ''}. Read it, then tap Save chapter. "Undo last AI change" restores the previous text.`;
    }
    polishAll.addEventListener('click', busy(polishAll, box, async () => polishItems(polishable(body))));
    polishSel.addEventListener('click', busy(polishSel, box, async () => {
      const range = savedRange;
      if (!range || range.collapsed || !body.contains(range.commonAncestorContainer)) throw new Error('Select some text in the chapter first.');
      const frag = range.cloneContents();
      if (frag.querySelector && frag.querySelector('*')) throw new Error('Select plain text only (without citations, figures or formatting).');
      const text = range.toString(); if (text.trim().length < 10) throw new Error('Select at least a sentence.');
      const r = await assist('text_polish', { paragraphs: [text], mode: mode.value });
      if ((r.result.unchanged || []).length) throw new Error('The AI tried to change a number or citation, so the text was kept as it was.');
      remember(); range.deleteContents(); range.insertNode(document.createTextNode(r.result.paragraphs[0])); savedRange = null; touched();
      return 'Selected text polished. Tap Save chapter to keep it. ' + (r.warnings || []).join(' ');
    }));

    simil.addEventListener('click', busy(simil, box, async () => {
      const p = project(); const text = (body.textContent || '').replace(/\s+/g, ' ').trim();
      if (text.length < 200) throw new Error('The chapter is too short to check.');
      const topic = [p && p.title, ($('manualThesisChapterTitle') || {}).value].filter(Boolean).join(' ');
      say(box, 'info', 'Finding related published abstracts through ORIE (PubMed, Europe PMC)…');
      const pubs = (await literature(topic, 20)).filter(m => m.abstract);
      const found = similarPassages(text, pubs);
      out.textContent = '';
      if (!found.length) return `No sentence closely matched the ${pubs.length} related published abstracts checked. This is a free check against abstracts only, not a full plagiarism (Turnitin/iThenticate) report.`;
      let advice = null;
      try { advice = await assist('originality_review', { passages: found.slice(0, 12).map(f => ({ text: f.sentence, match: f.match, source: f.source })) }); } catch (e) { advice = null; }
      found.slice(0, 12).forEach((f, i) => {
        const a = advice && advice.result.items.find(x => x.index === i);
        out.appendChild(el('div', { class: 'item' }, el('div', { style: 'flex:1;min-width:0' },
          el('strong', null, `${Math.round(f.score * 100)}% word overlap`), el('p', null, f.sentence), el('p', { class: 'muted' }, 'Similar to: ' + f.source),
          a ? el('p', { class: 'hint' }, `${a.risk.toUpperCase()}: ${a.advice}`) : null, a && a.rewrite ? el('p', { class: 'hint' }, 'Suggested rewrite: ' + a.rewrite) : null)));
      });
      return `${found.length} sentence${found.length === 1 ? '' : 's'} closely match published abstracts (checked ${pubs.length}). Rewrite them in your own words or quote and cite them. Free check against abstracts only, not a full plagiarism report.`;
    }));

    const panel = aiBox('writing', 'Draft a chapter from the project title and its verified references, polish the language, or check for sentences that closely match published abstracts. Numbers and citations are never changed. Nothing is saved until you tap Save chapter.',
      el('div', { class: 'form-grid' }, el('div', { class: 'field' }, el('label', null, 'Notes for the AI (optional)'), notes), el('div', { class: 'field' }, el('label', null, 'Polish style'), mode)),
      el('div', { class: 'row-actions' }, draft, polishAll, polishSel, simil, undoBtn), box, out);
    const anchor = body.closest('form') || body.closest('.field') || body;
    anchor.parentNode.insertBefore(panel, anchor.nextSibling);
  }
  // Sentences sharing many 5-word sequences with a published abstract (computed here, not by AI).
  function shingles(t) { const w = t.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean); const s = new Set(); for (let i = 0; i + 5 <= w.length; i++) s.add(w.slice(i, i + 5).join(' ')); return s; }
  function similarPassages(text, pubs) {
    const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z])/).map(s => s.trim()).filter(s => s.split(/\s+/).length >= 10);
    const pubSh = pubs.map(m => ({ m, sh: shingles(m.abstract) }));
    const out = [];
    for (const s of sentences) {
      const sh = shingles(s); if (sh.size < 4) continue;
      let best = null;
      for (const p of pubSh) { let n = 0; sh.forEach(x => { if (p.sh.has(x)) n++; }); const score = n / sh.size; if (!best || score > best.score) best = { score, p }; }
      if (best && best.score >= 0.3) out.push({ sentence: s.slice(0, 1500), score: best.score, source: vancouver(best.p.m).slice(0, 300), match: String(best.p.m.abstract).slice(0, 1500) });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  // =================================================================================== 3. References
  function installReferences() {
    const panel = $('manualThesisRefPanel');
    if (!panel || panel.querySelector('[data-ai-help]')) return;
    const box = msg(), list = el('div', { class: 'item-list' });
    const pasted = el('textarea', { rows: 5, maxlength: 20000, placeholder: 'Paste a reference list in any style, one reference per line or numbered…' });
    const read = button('Read the list'); const addAll = button('Look up and add all', true); addAll.disabled = true;
    let parsed = [], lines = [];
    const statusEl = () => $('manualThesisRefStatus') || box;
    async function addOne(ref, line) {
      const p = project(); if (!p) throw new Error('Open a project first.');
      let meta = null;
      const q = ref.doi ? { kind: 'doi', q: ref.doi } : ref.pmid ? { kind: 'pmid', q: ref.pmid } : { kind: 'title', q: ref.title };
      try {
        const data = await invoke('orie-literature', { action: 'search', query: Object.assign({ limit: 3 }, q), providers: ['pubmed', 'crossref'] });
        const groups = data.groups || (data.search && data.search.groups) || [];
        const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        for (const gr of groups) {
          const best = gr.records.find(r => r.provider === 'crossref') || gr.records[0]; const m = Object.assign({}, best.metadata);
          gr.records.forEach(r => { for (const k of ['doi', 'pmid', 'journal', 'volume', 'issue', 'pages', 'year']) if (!m[k] && r.metadata[k]) m[k] = r.metadata[k]; });
          if (ref.doi || ref.pmid || norm(m.title).slice(0, 60) === norm(ref.title).slice(0, 60)) { meta = m; break; }
        }
      } catch (_) { meta = null; }
      const authorsArr = meta ? (meta.authors || []) : String(ref.authors || '').split(/\s*,\s*/).filter(Boolean).map(a => { const x = a.trim().split(/\s+/); return { family: x[0], given: x.slice(1).join(' ') }; });
      const m = meta || { title: ref.title, journal: ref.journal, year: ref.year, volume: ref.volume, issue: ref.issue, pages: ref.pages, doi: ref.doi, authors: authorsArr };
      const row = { project_id: p.id, authors: authorsArr.map(a => (a.family + ' ' + String(a.given || '').split(/[\s.-]+/).filter(Boolean).map(x => x[0].toUpperCase()).join('')).trim()).join(', ') || null,
        title: m.title || ref.title, journal: m.journal || null, pub_year: Number(m.year) || null, volume: m.volume || null, issue: m.issue || null, pages: m.pages || null,
        doi: m.doi || null, pmid: m.pmid || null, url: m.doi ? 'https://doi.org/' + m.doi : m.pmid ? 'https://pubmed.ncbi.nlm.nih.gov/' + m.pmid + '/' : null, vancouver_text: vancouver(m) };
      const { error } = await client.from('manual_thesis_references').insert(row);
      if (error) { line.textContent = error.code === '23505' ? 'Already in the project library.' : 'Not saved: ' + (error.message || 'error'); return false; }
      line.textContent = meta ? 'Added: found on PubMed/Crossref, formatted in Vancouver style (unverified until you verify it).' : 'Added as read from your list (not found online; check it by hand).';
      return true;
    }
    read.addEventListener('click', busy(read, box, async () => {
      if (pasted.value.trim().length < 20) throw new Error('Paste the reference list first.');
      const r = await assist('references_parse', { text: pasted.value });
      parsed = r.result.references; list.textContent = ''; lines = [];
      parsed.forEach(ref => {
        const line = el('div', { class: 'muted' }); lines.push(line); const add = button('Look up and add', true);
        add.addEventListener('click', busy(add, line, async () => { const ok = await addOne(ref, line); if (ok && g.OcuEdManualThesisQuality) await g.OcuEdManualThesisQuality.loadReferences(); return false; }));
        list.appendChild(el('div', { class: 'item' }, el('div', { style: 'flex:1;min-width:0' }, el('div', null, [ref.authors, ref.title, ref.journal, ref.year].filter(Boolean).join('. ')),
          el('div', { class: 'muted' }, [ref.doi && 'DOI ' + ref.doi, ref.pmid && 'PMID ' + ref.pmid].filter(Boolean).join(' · ')), line), add));
      });
      addAll.disabled = !parsed.length;
      return `${parsed.length} reference${parsed.length === 1 ? '' : 's'} read. Tap "Look up and add" to find each on PubMed/Crossref and add it in Vancouver style. ${note(r)}`;
    }));
    addAll.addEventListener('click', busy(addAll, box, async () => {
      let n = 0;
      for (let i = 0; i < parsed.length; i++) { say(box, 'info', `Looking up ${i + 1} of ${parsed.length}…`); if (await addOne(parsed[i], lines[i] || el('div'))) n++; }
      if (g.OcuEdManualThesisQuality) await g.OcuEdManualThesisQuality.loadReferences();
      say(statusEl(), 'success', `${n} reference${n === 1 ? '' : 's'} added as unverified.`);
      return `${n} of ${parsed.length} added. Each is unverified until you record its verification, as before.`;
    }));
    panel.appendChild(aiBox('reference list', 'Paste references in any style. The AI only splits and reads them (it never adds a DOI or PMID that is not in your text); each one is then looked up on PubMed/Crossref and formatted in Vancouver style by OcuEd.',
      el('div', { class: 'field full' }, el('label', null, 'Reference list'), pasted), el('div', { class: 'row-actions' }, read, addAll), box, list));
  }

  // =================================================================================== 4. Final review (FOT)
  function installReview() {
    const fot = $('manualThesisFotPanel');
    if (!fot || fot.querySelector('[data-ai-help]')) return;
    const box = msg(), out = el('div', { class: 'item-list' }); const go = button('AI final review');
    go.addEventListener('click', busy(go, box, async () => {
      const p = project(); if (!p) throw new Error('Open a project first.');
      const { data, error } = await client.from('manual_thesis_chapters').select('title,content_html,sort_order,archived_at').eq('project_id', p.id).order('sort_order', { ascending: true });
      if (error) throw new Error('Chapters could not be loaded.');
      const chapters = (data || []).filter(c => !c.archived_at).map(c => ({ title: c.title, text: stripHtml(c.content_html).slice(0, 4000) })).filter(c => c.text);
      if (!chapters.length) throw new Error('The project has no chapter text yet.');
      const r = await assist('thesis_review', { title: p.title, chapters });
      out.textContent = '';
      if (r.result.overall) out.appendChild(el('p', { class: 'notice' }, r.result.overall));
      r.result.issues.forEach(x => out.appendChild(el('div', { class: 'item' }, el('div', { style: 'flex:1;min-width:0' }, el('strong', null, `${x.severity.toUpperCase()} · ${x.chapter || 'Whole thesis'}`), el('p', null, x.issue), x.suggestion ? el('p', { class: 'hint' }, x.suggestion) : null))));
      return `${r.result.issues.length} point${r.result.issues.length === 1 ? '' : 's'} to look at. This adds to (does not replace) the quality check and your own review. ${note(r)}`;
    }));
    fot.appendChild(aiBox('final review', 'An AI examiner reads the chapters and lists problems (missing content, numbers that differ between chapters, objectives not answered, tone). Use it before the Word export; fix things in the chapter editor.',
      el('div', { class: 'row-actions' }, go), box, out));
  }

  // =================================================================================== 5. Statistics
  function installStatistics() {
    const output = $('statsAnalysisOutput'), interp = $('statsInterpretation');
    if (!output || !interp || $('admin-tables-statistics').querySelector('[data-ai-help]')) return;
    const box = msg(), out = el('div', { class: 'item-list' });
    const question = el('input', { maxlength: 800, placeholder: 'e.g. Is IOP lower 3 months after SLT than before?' });
    const rec = button('Which test should I use?', true); const explain = button('Write the interpretation');
    rec.addEventListener('click', busy(rec, box, async () => {
      const vars = g.OcuStatsAi ? g.OcuStatsAi.variables() : [];
      if (question.value.trim().length < 5 && !vars.length) throw new Error('Type your research question (or open a validated dataset).');
      const r = await assist('stats_recommend', { question: question.value, variables: vars.slice(0, 40) });
      out.textContent = '';
      r.result.recommendations.forEach(x => out.appendChild(el('div', { class: 'item' }, el('div', { style: 'flex:1;min-width:0' }, el('strong', null, x.test), el('p', null, x.why),
        x.assumptions ? el('p', { class: 'hint' }, 'Assumptions: ' + x.assumptions) : null, x.alternative ? el('p', { class: 'hint' }, 'If not met: ' + x.alternative) : null))));
      if (r.result.note) out.appendChild(el('p', { class: 'hint' }, r.result.note));
      return 'Suggestions below. Run the test with the calculator above; OcuEd computes every number. ' + (r.warnings || []).join(' ');
    }));
    explain.addEventListener('click', busy(explain, box, async () => {
      const cur = g.OcuStatsAi && g.OcuStatsAi.current();
      if (!cur) throw new Error('Run an analysis first.');
      const r = await assist('stats_explain', { title: cur.title, test: cur.test, results: cur.results });
      if (interp.value.trim() && !g.confirm('Replace the interpretation already written?')) return false;
      interp.value = r.result.paragraph + (r.result.caution ? ' ' + r.result.caution : '');
      interp.dispatchEvent(new Event('input', { bubbles: true }));
      return 'Interpretation written into the box (it uses only the computed numbers). Edit it, then save the analysis as usual.';
    }));
    const panel = aiBox('statistics', 'Get a suggestion for the right test, or let the AI write the interpretation of the result you just calculated. Only the summary results are sent (never the patient data); the AI cannot change or add numbers.',
      el('div', { class: 'form-grid' }, el('div', { class: 'field' }, el('label', null, 'Research question'), question)), el('div', { class: 'row-actions' }, rec, explain), box, out);
    // After the analysis form (not inside it, so Enter in these boxes never runs or saves an analysis).
    const anchor = interp.closest('form') || interp.closest('.field') || interp; anchor.parentNode.insertBefore(panel, anchor.nextSibling);
  }

  function install() {
    if (!clientOk()) return;
    try { installSelection(); } catch (e) { console.warn('AI help (selection):', e); }
    try { installChapter(); } catch (e) { console.warn('AI help (chapter):', e); }
    try { installReferences(); } catch (e) { console.warn('AI help (references):', e); }
    try { installReview(); } catch (e) { console.warn('AI help (review):', e); }
    try { installStatistics(); } catch (e) { console.warn('AI help (statistics):', e); }
  }
  g.OcuAssist = { install, similarPassages, polishable, assist };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(install, 0), { once: true }); else setTimeout(install, 0);
  g.addEventListener('hashchange', () => setTimeout(install, 50));
  document.addEventListener('click', e => { if (e.target && e.target.closest && e.target.closest('#adminNav a, .tabbar a, button')) setTimeout(install, 300); });
  // Panels added later by other admin scripts (e.g. the references panel) get their AI box too.
  let pending = 0;
  try { new MutationObserver(() => { if (pending) return; pending = setTimeout(() => { pending = 0; install(); }, 400); }).observe(document.body || document.documentElement, { childList: true, subtree: true }); } catch (_) { /* old browser */ }
})();
