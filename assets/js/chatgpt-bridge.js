/* OcuEd — "Write with ChatGPT" in the Manual Thesis chapter editor (admin only).
 *
 * Uses the team's own ChatGPT subscription (for example ChatGPT Go) with no API and no cost: a ChatGPT
 * subscription cannot be connected to a website, so this is copy and paste.
 *   1. "Copy instructions for ChatGPT" builds a complete brief for this chapter — thesis title, study design,
 *      university rules, the team's Thesis Brain standards for writing, the chapter's protocol, the verified
 *      references (numbered [1], [2] …) and the integrity rules — and copies it.
 *   2. "Open ChatGPT" opens chatgpt.com in a new tab; paste the brief there.
 *   3. Paste ChatGPT's answer back and tap "Insert into the chapter". It is added as plain text (no HTML from
 *      outside), headings become chapter headings and [n] becomes a citation of verified reference n.
 *      Citation numbers outside the verified list, DOIs/PMIDs that are not in it, and author–year mentions
 *      are listed as warnings. Nothing is saved until the administrator taps Save revision.
 * Nothing is sent anywhere by this script. E-mails, phone numbers, ID numbers and patient names are removed
 * from the copied brief. Students never see any of this.
 */
(() => {
  'use strict';
  if (typeof document === 'undefined') return;
  const g = window;
  const $ = id => document.getElementById(id);
  const CHATGPT_URL = 'https://chatgpt.com/';

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
      else if (k === 'on') for (const [ev, f] of Object.entries(v)) e.addEventListener(ev, f);
      else e.setAttribute(k, v === true ? '' : String(v));
    }
    for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) e.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    return e;
  }
  const say = (box, kind, text) => { box.className = 'status-msg' + (kind ? ' is-' + kind : ''); box.textContent = text || ''; };
  const clientOk = () => typeof client !== 'undefined' && client && client.from;

  // Same identifier removal as the server-side AI help (supabase/functions/_shared/orie/ai.ts redactPersonal).
  function redact(text) {
    return String(text || '')
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email removed]')
      .replace(/\b(?:UHID|MRD|MRN|CRN)(?:\s*(?:No\.?|Number|ID|#))?\s*[:#-]?\s*[A-Za-z0-9\/-]*\d[A-Za-z0-9\/-]*/gi, '[hospital ID removed]')
      .replace(/\b(?:MR|IP|OP|CR|OPD|IPD|Reg(?:istration)?|Hospital|Patient|Case)\s*(?:No\.?|Number|ID|#)\s*[:#-]?\s*[A-Za-z0-9\/-]*\d[A-Za-z0-9\/-]*/gi, '[hospital ID removed]')
      .replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g, '[ID number removed]')
      .replace(/(?:\+?\d[\d\s-]{8,}\d)/g, m => (m.replace(/\D/g, '').length >= 10 ? '[phone removed]' : m))
      .replace(/\b(?:Patient(?:'s)?\s+name|Name\s+of\s+(?:the\s+)?patient|Pt\.?\s*name)\s*[:=-]\s*[^\n,;|]{1,60}/gi, 'Patient name: [name removed]');
  }

  function project() { try { return (manualThesisState.projects || []).find(p => p.id === manualThesisState.projectId) || null; } catch (_) { return null; } }
  async function verifiedRefs(p) {
    const { data, error } = await client.from('manual_thesis_references').select('id,vancouver_text,doi,pmid,verification_status').eq('project_id', p.id).order('created_at', { ascending: true });
    if (error) return [];
    return (data || []).filter(r => r.verification_status === 'verified' && r.vancouver_text).slice(0, 60);
  }
  async function brainItems(chapterTitle) {
    const { data, error } = await client.from('thesis_brain_items').select('kind,scope,title,content,active,standard').eq('active', true);
    if (error || !Array.isArray(data)) return { rules: [], protocol: null };
    const rules = data.filter(x => x.kind === 'instruction' && (x.scope === 'all' || x.scope === 'writing' || x.scope === 'references'));
    const key = String(chapterTitle || '').toLowerCase().replace(/[^a-z ]+/g, ' ').trim();
    const protocol = data.filter(x => x.kind === 'protocol').find(x => { const t = x.title.toLowerCase().replace(/^protocol:\s*/, ''); return key && t.split(/ and |,|\s+/).filter(w => w.length > 4).some(w => key.includes(w)); }) || null;
    return { rules, protocol };
  }

  const TASKS = {
    draft: 'Write this chapter in full, ready for the team to review.',
    improve: 'Rewrite and improve the existing chapter text below: better structure, flow and academic language. Keep every number, result and citation exactly as it is.',
    complete: 'Keep the existing chapter text below and add the missing parts, so the chapter is complete. Keep every existing number, result and citation exactly as it is.',
  };

  async function buildBrief(task, notes) {
    const p = project(); if (!p) throw new Error('Open a thesis project first.');
    const title = (($('manualThesisChapterTitle') || {}).value || '').trim(); if (!title) throw new Error('Open or name a chapter first.');
    const body = $('manualThesisChapterBody');
    const existing = redact((body && body.innerText || '').replace(/\n{3,}/g, '\n\n').trim()).slice(0, 30000);
    if (task !== 'draft' && existing.length < 50) throw new Error('This chapter has no text yet. Choose "Write the chapter".');
    const [refs, brain] = await Promise.all([verifiedRefs(p), brainItems(title)]);
    const ctx = typeof g.OcuEdThesisContext === 'function' ? g.OcuEdThesisContext() : null;
    const parts = [
      'You are helping the OcuEd team (ophthalmology thesis support, India) write one chapter of a postgraduate ophthalmology thesis (MS / DNB). A qualified ophthalmologist on the team will review and correct your text before it is used.',
      `TASK: ${TASKS[task]}`,
      `THESIS TITLE: ${redact(p.title)}`,
      p.study_design ? `STUDY DESIGN: ${redact(p.study_design)}` : '',
      `CHAPTER: ${title}`,
      ctx && (ctx.university || ctx.degree) ? `UNIVERSITY / DEGREE: ${[ctx.university, ctx.degree].filter(Boolean).join(', ')}` : '',
      ctx && ctx.rules ? `UNIVERSITY RULES (these win over everything else):\n${redact(String(ctx.rules)).slice(0, 4000)}` : '',
      notes ? `NOTES FROM THE TEAM:\n${redact(notes).slice(0, 3000)}` : '',
      brain.protocol ? `HOW OCUED WRITES THIS CHAPTER:\n${brain.protocol.content}` : '',
      brain.rules.length ? `OCUED STANDARDS:\n${brain.rules.map(r => `- ${r.title}: ${r.content}`).join('\n').slice(0, 9000)}` : '',
      `VERIFIED REFERENCES (the ONLY sources you may cite; cite them as [1], [2] … using these numbers):\n${refs.length ? refs.map((r, i) => `[${i + 1}] ${r.vancouver_text}`).join('\n') : 'None verified yet. Do not cite anything; write [citation needed] where a source is required.'}`,
      existing && task !== 'draft' ? `EXISTING CHAPTER TEXT:\n"""\n${existing}\n"""` : (existing ? `TEXT ALREADY IN THIS CHAPTER (for context; do not repeat it):\n"""\n${existing.slice(0, 8000)}\n"""` : ''),
      'RULES (follow strictly):\n1. Never invent references, authors, DOIs, PMIDs, study results, patient data, statistics or p values. Cite only the verified references above, as [n].\n2. Where a statement needs a source that is not in the list, write [citation needed] after it.\n3. Where a number, result or local detail is not given, write [data needed: what is missing] instead of a value.\n4. Never include patient names, hospital numbers or other identifying details.\n5. Clear academic English suitable for an Indian MS/DNB ophthalmology thesis; past tense for methods and results.',
      'FORMAT OF YOUR ANSWER:\n- Plain text only: no tables in Markdown, no bold, no code blocks.\n- Start every heading on its own line with "## " (sub-headings with "### ").\n- One paragraph per block, with an empty line between paragraphs.\n- Do not write the chapter title again at the top.\n- After the chapter, add a last section "## For the reviewer" listing every assumption, every [citation needed] and every [data needed] you left.',
    ].filter(Boolean);
    return { text: parts.join('\n\n'), refs, title };
  }

  // ChatGPT's answer -> chapter nodes (text only). [n] -> citation of verified reference n.
  function toNodes(answer, refs) {
    const warnings = [];
    const clean = String(answer || '').replace(/\r/g, '').replace(/```[a-z]*\n?/gi, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1');
    const blocks = clean.split(/\n\s*\n/).flatMap(b => {
      const lines = b.split('\n').map(l => l.trim()).filter(Boolean);
      // A heading line followed by text in the same block becomes two blocks.
      const out = []; let cur = [];
      for (const l of lines) { if (/^#{1,6}\s/.test(l)) { if (cur.length) out.push(cur.join(' ')); out.push(l); cur = []; } else cur.push(l.replace(/^[-*•]\s+/, '• ')); }
      if (cur.length) out.push(cur.join(' '));
      return out;
    }).filter(Boolean);
    const frag = document.createDocumentFragment(); let count = 0; const badNums = new Set();
    for (const b of blocks) {
      const h = /^(#{1,6})\s+(.*)$/.exec(b);
      const node = document.createElement(h ? (h[1].length >= 3 ? 'h4' : 'h3') : 'p');
      const text = h ? h[2].replace(/#+\s*$/, '').trim() : b;
      const pieces = text.split(/\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\]/);
      pieces.forEach((piece, i) => {
        if (i % 2 === 0) { if (piece) node.appendChild(document.createTextNode(piece)); return; }
        const nums = []; piece.split(/\s*,\s*/).forEach(part => { const m = /^(\d+)\s*[–-]\s*(\d+)$/.exec(part); if (m) { for (let k = +m[1]; k <= +m[2] && k - +m[1] < 30; k++) nums.push(k); } else nums.push(+part); });
        const okNums = nums.filter(n => refs[n - 1]);
        nums.filter(n => !refs[n - 1]).forEach(n => badNums.add(n));
        if (!okNums.length) { node.appendChild(document.createTextNode(`[${piece}]`)); return; }
        okNums.forEach((n, j) => {
          const sup = document.createElement('sup'); sup.setAttribute('data-manual-cite', refs[n - 1].id); sup.textContent = String(n); node.appendChild(sup);
          if (j < okNums.length - 1) { const sep = document.createElement('sup'); sep.textContent = ','; node.appendChild(sep); }
        });
      });
      frag.appendChild(node); count++;
    }
    if (badNums.size) warnings.push(`Citation number${badNums.size > 1 ? 's' : ''} ${[...badNums].join(', ')} ${badNums.size > 1 ? 'are' : 'is'} not in the verified list and ${badNums.size > 1 ? 'were' : 'was'} left as plain text: check ${badNums.size > 1 ? 'them' : 'it'}.`);
    const known = new Set(refs.flatMap(r => [String(r.doi || '').toLowerCase(), String(r.pmid || '')]).filter(Boolean));
    const dois = (clean.match(/\b10\.\d{4,9}\/[^\s"'<>\]),;]+/g) || []).filter(d => !known.has(d.toLowerCase().replace(/[.]$/, '')));
    const pmids = [...clean.matchAll(/\bPMID:?\s*(\d{1,9})\b/gi)].map(m => m[1]).filter(x => !known.has(x));
    if (dois.length || pmids.length) warnings.push(`The answer mentions ${dois.length + pmids.length} DOI/PMID that is not in the verified references (possibly invented): ${[...dois, ...pmids.map(x => 'PMID ' + x)].slice(0, 5).join(', ')}.`);
    const authorYear = clean.match(/\b[A-Z][A-Za-z'’-]+(?: et al\.?| and [A-Z][A-Za-z'’-]+)?,? \(?(?:19|20)\d{2}[a-z]?\)?/g) || [];
    if (authorYear.length) warnings.push(`It names ${authorYear.length} author–year source${authorYear.length > 1 ? 's' : ''} (for example "${authorYear[0]}"): check each one is real and in the verified list.`);
    const placeholders = (clean.match(/\[(citation needed|data needed[^\]]*)\]/gi) || []).length;
    if (placeholders) warnings.push(`${placeholders} [citation needed] / [data needed] placeholder${placeholders > 1 ? 's' : ''} to fill before approval.`);
    return { frag, count, warnings };
  }

  function install() {
    if (!clientOk()) return;
    const editor = $('manualThesisChapterEditor'), body = $('manualThesisChapterBody');
    if (!editor || !body || editor.querySelector('[data-chatgpt-bridge]')) return;
    const box = el('div', { class: 'status-msg', role: 'status' });
    const task = el('select', { 'aria-label': 'What ChatGPT should do' }, [['draft', 'Write the chapter'], ['improve', 'Improve the existing chapter'], ['complete', 'Complete the missing parts']].map(([v, t]) => el('option', { value: v }, t)));
    const notes = el('textarea', { rows: 2, maxlength: 3000, placeholder: 'Optional: points to include, word count, sub-headings…' });
    const answer = el('textarea', { rows: 6, placeholder: "Paste ChatGPT's whole answer here…", 'aria-label': "ChatGPT's answer" });
    const copyBtn = el('button', { type: 'button', class: 'btn small' }, '1. Copy instructions for ChatGPT');
    const openBtn = el('a', { class: 'btn small ghost', href: CHATGPT_URL, target: '_blank', rel: 'noopener noreferrer' }, '2. Open ChatGPT ↗');
    const insertBtn = el('button', { type: 'button', class: 'btn small' }, '3. Insert into the chapter');
    const undoBtn = el('button', { type: 'button', class: 'btn small ghost', disabled: true }, 'Undo insert');
    const preview = el('textarea', { rows: 5, readonly: true, 'aria-label': 'Instructions copied for ChatGPT', hidden: true });
    let refsUsed = [], undo = null;

    copyBtn.addEventListener('click', async () => {
      if (copyBtn.dataset.busy) return; copyBtn.dataset.busy = '1';
      try {
        say(box, 'info', 'Preparing the instructions…');
        const b = await buildBrief(task.value, notes.value.trim());
        refsUsed = b.refs; preview.value = b.text; preview.hidden = false;
        let copied = false;
        try { await navigator.clipboard.writeText(b.text); copied = true; } catch (_) { preview.select(); try { copied = document.execCommand('copy'); } catch (_) { copied = false; } }
        say(box, 'success', (copied ? 'Copied. ' : 'Select all the text in the box below and copy it. ') + `Now tap "Open ChatGPT", paste, and send. ${b.refs.length ? `It includes your ${b.refs.length} verified reference${b.refs.length > 1 ? 's' : ''}.` : 'This project has no verified references yet, so ChatGPT will mark claims [citation needed].'} When ChatGPT has finished, copy its whole answer and paste it in box 3.`);
      } catch (e) { say(box, 'error', e.message || 'Could not prepare the instructions.'); }
      finally { delete copyBtn.dataset.busy; }
    });
    insertBtn.addEventListener('click', async () => {
      const text = answer.value.trim();
      if (text.length < 40) return say(box, 'error', "Paste ChatGPT's answer in the box first.");
      const p = project(); if (!p) return say(box, 'error', 'Open a thesis project first.');
      if (!refsUsed.length) refsUsed = await verifiedRefs(p);
      const { frag, count, warnings } = toNodes(text, refsUsed);
      if (!count) return say(box, 'error', 'Nothing usable was found in the pasted answer.');
      undo = body.innerHTML;
      let appended = task.value === 'draft';
      if (!appended) {
        if (body.querySelector('figure, table, img')) appended = true;   // never delete figures or tables
        else if (confirm('Replace the current chapter text with ChatGPT\'s version? (You can undo this before saving.)')) body.innerHTML = '';
        else appended = true;
      }
      body.appendChild(frag); undoBtn.disabled = false;
      body.dispatchEvent(new Event('input', { bubbles: true }));
      try { if (typeof manualThesisUpdatePreview === 'function') manualThesisUpdatePreview(); } catch (_) { /* optional */ }
      answer.value = '';
      say(box, warnings.length ? 'info' : 'success', `Inserted ${count} paragraph${count > 1 ? 's' : ''}${appended ? ' at the end of the chapter' + (task.value !== 'draft' ? ' (figures, tables and your old text were kept: delete the old paragraphs you no longer need)' : '') : ''}. Read it, fix every placeholder, then tap Save revision.${warnings.length ? ' Check: ' + warnings.join(' ') : ''}`);
    });
    undoBtn.addEventListener('click', () => { if (undo === null) return; body.innerHTML = undo; undo = null; undoBtn.disabled = true; body.dispatchEvent(new Event('input', { bubbles: true })); say(box, 'success', 'Insert undone.'); });

    const panel = el('section', { class: 'panel chatgpt-bridge', 'data-chatgpt-bridge': '1' },
      el('h3', { class: 'subhead' }, 'Write with ChatGPT (your ChatGPT Go account)'),
      el('p', { class: 'hint' }, 'Free, using your own ChatGPT plan: copy the ready-made instructions, paste them in ChatGPT, then paste its answer back here. Citations become links to your verified references; anything that looks invented is flagged. Nothing is saved until you tap Save revision.'),
      el('div', { class: 'form-grid' }, el('div', { class: 'field' }, el('label', null, 'What ChatGPT should do'), task), el('div', { class: 'field' }, el('label', null, 'Notes for ChatGPT (optional)'), notes)),
      el('div', { class: 'row-actions' }, copyBtn, openBtn), preview,
      el('div', { class: 'field', style: 'margin-top:10px' }, el('label', null, "3. ChatGPT's answer"), answer),
      el('div', { class: 'row-actions' }, insertBtn, undoBtn), box,
      el('p', { class: 'hint' }, 'The instructions you copy contain the thesis title, design, university rules, OcuEd standards and verified references. E-mails, phone numbers, ID numbers and patient names are removed first, but do not paste patient details into ChatGPT.'));
    const ai = editor.querySelector('[data-ai-help]');
    const anchor = ai || body.closest('form') || body.closest('.field') || body;
    anchor.parentNode.insertBefore(panel, anchor.nextSibling);
  }

  g.OcuChatGPT = { install, buildBrief, toNodes, redact };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(install, 50), { once: true }); else setTimeout(install, 50);
  g.addEventListener('hashchange', () => setTimeout(install, 100));
  let pending = 0;
  try { new MutationObserver(() => { if (pending) return; pending = setTimeout(() => { pending = 0; install(); }, 500); }).observe(document.body || document.documentElement, { childList: true, subtree: true }); } catch (_) { /* old browser */ }
})();
