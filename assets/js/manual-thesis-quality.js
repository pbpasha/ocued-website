/* OcuEd Manual Thesis — references, Vancouver citations and ORIE final quality checks.
 * Admin-only. No AI and no paid service: checks run in the browser on the assembled FOT;
 * literature lookup reuses the existing ORIE literature service (PubMed, Crossref, Europe PMC).
 * Integrity rules: nothing is marked verified automatically; a search result is not verification;
 * the similarity check compares the thesis with itself only and is never presented as plagiarism detection.
 * Uses only existing OcuEd styles (panel, field, btn, item, tag, status-msg, hint, muted, empty).
 */
(() => {
  'use strict';

  // ---------------------------------------------------------------- pure helpers (tested in Node)
  const STATUS_LABEL = { unverified: 'Unverified', partially_verified: 'Partially verified', verified: 'Verified', rejected: 'Rejected' };
  const REQUIRED_CHAPTERS = [
    ['introduction', /^introduction$/i],
    ['aims and objectives', /^aims?( and objectives?)?$|^objectives$/i],
    ['review of literature', /^review of (the )?literature$|^literature review$/i],
    ['materials and methods', /^(materials and methods|methodology|methods)$/i],
    ['results', /^(results|observations( and results)?)$/i],
    ['discussion', /^discussion$/i],
    ['conclusion', /^conclusions?$/i],
    ['summary', /^summary$/i],
    ['bibliography', /^(bibliography|references)$/i],
    ['annexures', /^(annexures?|appendix|appendices)$/i]
  ];
  const CITATION_CHAPTERS = /^(introduction|review of (the )?literature|literature review|discussion)$/i;
  const BIBLIOGRAPHY_CHAPTER = /^(bibliography|references)$/i;
  // Short, conservative list of misspellings seen in ophthalmology theses. Not a full spell checker.
  const MISSPELLINGS = {
    opthalmology: 'ophthalmology', opthalmic: 'ophthalmic', opthalmologist: 'ophthalmologist', ophthalmolgy: 'ophthalmology',
    occular: 'ocular', glaucomma: 'glaucoma', catract: 'cataract', cataracct: 'cataract', keratoconous: 'keratoconus',
    retinophaty: 'retinopathy', retinopahty: 'retinopathy', diabetis: 'diabetes', conjuctiva: 'conjunctiva', conjuctival: 'conjunctival',
    conjuctivitis: 'conjunctivitis', tonometery: 'tonometry', perimetery: 'perimetry', astigmatsim: 'astigmatism', refration: 'refraction',
    recieve: 'receive', recieved: 'received', seperate: 'separate', seperately: 'separately', occured: 'occurred', occurence: 'occurrence',
    accomodation: 'accommodation', acheive: 'achieve', acheived: 'achieved', significent: 'significant', statisticaly: 'statistically',
    signficant: 'significant', comparision: 'comparison', persue: 'pursue', untill: 'until', wich: 'which', thier: 'their',
    alot: 'a lot', definately: 'definitely', independant: 'independent', existance: 'existence', maintainance: 'maintenance',
    preceeding: 'preceding', proceedure: 'procedure', patinets: 'patients', pateints: 'patients', paitents: 'patients'
  };

  const textOf = n => (n.textContent || '').replace(/\s+/g, ' ').trim();
  const sentences = text => text.split(/(?<=[.!?])\s+(?=[A-Z0-9(])/).map(s => s.trim()).filter(Boolean);

  function initials(given) {
    return String(given || '').split(/[\s.-]+/).filter(Boolean).map(p => p[0].toUpperCase()).join('');
  }
  // Vancouver (ICMJE/NLM) style from provider metadata only. Missing parts are left out, never invented.
  function vancouverFromMetadata(m) {
    const authors = (m.authors || []).filter(a => a && a.family);
    const names = authors.slice(0, 6).map(a => (a.family + ' ' + initials(a.given)).trim());
    let s = names.length ? names.join(', ') + (authors.length > 6 ? ', et al' : '') + '. ' : '';
    if (m.title) s += String(m.title).trim().replace(/[.\s]+$/, '') + '. ';
    if (m.journal) s += String(m.journal).trim().replace(/[.\s]+$/, '') + '. ';
    const year = m.year || m.online_year;
    if (year) {
      s += year;
      if (m.volume) s += ';' + m.volume + (m.issue ? '(' + m.issue + ')' : '');
      if (m.pages) s += ':' + m.pages;
      s += '.';
    }
    if (m.doi) s += ' doi:' + m.doi;
    return s.trim();
  }
  // [1,2,3,5] -> "1–3,5"
  function citationLabel(numbers) {
    const n = [...new Set(numbers)].sort((a, b) => a - b), out = [];
    for (let i = 0; i < n.length; i++) {
      let j = i;
      while (j + 1 < n.length && n[j + 1] === n[j] + 1) j++;
      out.push(j - i >= 2 ? n[i] + '–' + n[j] : j > i ? n[i] + ',' + n[j] : String(n[i]));
      i = j;
    }
    return out.join(',');
  }
  // Number citations in order of first appearance (Vancouver). Each citation is <sup data-manual-cite="id,id">.
  function numberCitations(root, refsById) {
    const order = [], missing = new Set(), rejected = new Set(), number = new Map();
    let count = 0;
    root.querySelectorAll('sup').forEach(sup => {
      const raw = sup.getAttribute('data-manual-cite');
      if (raw === null) return;
      count++;
      const ids = raw.split(',').map(s => s.trim()).filter(Boolean);
      const nums = [];
      ids.forEach(id => {
        const ref = refsById.get(id);
        if (!ref) { missing.add(id); return; }
        if (ref.verification_status === 'rejected') rejected.add(id);
        if (!number.has(id)) { order.push(id); number.set(id, order.length); }
        nums.push(number.get(id));
      });
      sup.textContent = nums.length ? citationLabel(nums) : '?';
    });
    return { order, number, missing: [...missing], rejected: [...rejected], count };
  }
  function bibliographyHtml(order, refsById, esc) {
    if (!order.length) return '';
    return '<ol class="manual-thesis-bibliography">' + order.map(id => '<li>' + esc(refsById.get(id).vancouver_text) + '</li>').join('') + '</ol>';
  }

  // ORIE final quality checks on the assembled FOT. Returns a report; nothing is changed.
  // severity: 'blocking' (must be fixed before approval), 'warning' (review), 'info'.
  function runQualityChecks({ doc, chapters, references, citations, figures, tables, unavailableImages = 0 }) {
    const checks = [];
    const add = (id, title, severity, items, note) => checks.push({ id, title, severity: items.length ? severity : 'pass', count: items.length, items: items.slice(0, 50), note: note || null });
    const sections = [...doc.querySelectorAll('section')].filter(s => s.classList.contains('manual-thesis-fot-chapter'));
    const titled = sections.map(s => ({ section: s, title: textOf(s.querySelector('h1') || s).toLowerCase() }));
    const chapterText = t => titled.filter(x => x.title === t).map(x => textOf(x.section)).join(' ');

    // Structure
    const titles = chapters.map(c => String(c.title || '').trim());
    add('structure', 'Required thesis sections present', 'warning',
      REQUIRED_CHAPTERS.filter(([, re]) => !titles.some(t => re.test(t))).map(([name]) => 'Missing section: ' + name),
      'Follows the reference thesis structure; confirm against the university guidelines.');
    add('empty', 'Chapters with no content', 'blocking',
      chapters.filter(c => !String(c.content_html || '').replace(/<[^>]+>/g, '').trim() && !/<(img|table)/i.test(c.content_html || '') && !BIBLIOGRAPHY_CHAPTER.test(String(c.title).trim())).map(c => c.title));
    add('unsaved', 'Chapters never saved as a revision', 'blocking', chapters.filter(c => !c.version_no).map(c => c.title));
    const order = sections.map(s => Number(s.dataset.manualSortOrder || 0));
    add('order', 'Chapter order', 'warning', order.some((v, i) => i && v < order[i - 1]) ? ['Chapters are not in outline order'] : []);

    // Headings and formatting
    const headingIssues = [];
    sections.forEach(s => {
      let sawH2 = false;
      s.querySelectorAll('h2, h3').forEach(h => {
        if (h.tagName === 'H2') sawH2 = true;
        else if (!sawH2) headingIssues.push(textOf(s.querySelector('h1')) + ': minor heading "' + textOf(h) + '" has no subheading above it');
        if (!textOf(h)) headingIssues.push(textOf(s.querySelector('h1')) + ': empty heading');
      });
    });
    add('headings', 'Heading hierarchy', 'warning', headingIssues);
    const longParas = [], capsParas = [];
    doc.querySelectorAll('p').forEach(p => {
      const t = textOf(p); const words = t.split(' ').filter(Boolean).length;
      if (words > 300) longParas.push(t.slice(0, 80) + '… (' + words + ' words)');
      if (t.length > 40 && t === t.toUpperCase() && /[A-Z]/.test(t)) capsParas.push(t.slice(0, 80));
    });
    add('long-paragraphs', 'Very long paragraphs (over 300 words)', 'info', longParas);
    add('caps', 'Paragraphs written in capital letters', 'warning', capsParas);

    // Figures and tables
    add('figures', 'Figures with missing images, captions or unfilled placeholders', 'blocking', [
      ...(unavailableImages ? [unavailableImages + ' figure image(s) unavailable or not authorised'] : []),
      ...[...doc.querySelectorAll('figure')].filter(f => f.getAttribute('data-manual-placeholder') !== null).map(f => 'Placeholder not yet replaced: ' + textOf(f.querySelector('figcaption') || f)),
      ...figures.filter(f => !f.label || /caption required/i.test(f.label)).map(f => 'Figure ' + f.number + ' has no caption')
    ]);
    add('tables', 'Tables with placeholder titles or cells', 'blocking', [
      ...tables.filter(t => /title (required|to be completed)/i.test(t.label)).map(t => 'Table ' + t.number + ' has no title'),
      ...[...doc.querySelectorAll('table')].filter(t => /enter data|heading \d/i.test(textOf(t))).map((t, i) => (textOf(t.querySelector('caption') || t).slice(0, 60) || 'Table ' + (i + 1)) + ' still contains template text')
    ]);
    const bodyText = titled.map(x => textOf(x.section)).join(' ');
    const refsTo = kind => [...bodyText.matchAll(new RegExp('\\b' + kind + 's?\\s+(\\d+)', 'gi'))].map(m => Number(m[1]));
    const fig = refsTo('Figure'), tab = refsTo('Table');
    // Captions themselves contain "Figure N"; only numbers beyond the count are wrong references.
    add('cross-references', 'Cross-references to figures or tables that do not exist', 'blocking', [
      ...[...new Set(fig.filter(n => n > figures.length || n < 1))].map(n => 'Text refers to Figure ' + n + ' but the thesis has ' + figures.length + ' figure(s)'),
      ...[...new Set(tab.filter(n => n > tables.length || n < 1))].map(n => 'Text refers to Table ' + n + ' but the thesis has ' + tables.length + ' table(s)')
    ]);
    const mentioned = kind => new Set([...bodyText.matchAll(new RegExp('(?:see|in|shown in|refer to|as in|\\()\\s*' + kind + 's?\\s+(\\d+)', 'gi'))].map(m => Number(m[1])));
    const mf = mentioned('Figure'), mt = mentioned('Table');
    add('unreferenced', 'Figures or tables never referred to in the text', 'info', [
      ...figures.filter(f => !mf.has(f.number)).map(f => 'Figure ' + f.number + ' — ' + f.label),
      ...tables.filter(t => !mt.has(t.number)).map(t => 'Table ' + t.number + ' — ' + t.label)
    ]);

    // References and citations
    const refsById = new Map(references.map(r => [r.id, r]));
    const cited = citations.order.map(id => refsById.get(id));
    add('citation-missing', 'Citations pointing to a reference that is not in the library', 'blocking', citations.missing.map(id => 'Unknown reference ' + id));
    add('citation-rejected', 'Cited references marked rejected', 'blocking', cited.filter(r => r.verification_status === 'rejected').map(r => r.vancouver_text));
    add('citation-unverified', 'Cited references not yet verified against the source', 'blocking', cited.filter(r => r.verification_status === 'unverified').map(r => r.vancouver_text),
      'Verify each against PubMed, Crossref, the DOI or the publisher record (ORIE-RVP-001).');
    add('citation-partial', 'Cited references only partially verified', 'warning', cited.filter(r => r.verification_status === 'partially_verified').map(r => r.vancouver_text + (r.verification_note ? ' — ' + r.verification_note : '')));
    add('uncited', 'References in the library that are never cited', 'info', references.filter(r => r.verification_status !== 'rejected' && !citations.number.has(r.id)).map(r => r.vancouver_text));
    const manualBib = titled.filter(x => BIBLIOGRAPHY_CHAPTER.test(x.title)).some(x => [...x.section.querySelectorAll('li, p')].some(n => !n.closest('.manual-thesis-bibliography') && /\b(19|20)\d{2}\b/.test(textOf(n))));
    add('bibliography', 'Bibliography', 'warning', [
      ...(citations.order.length === 0 && references.length ? ['No in-text citations: the bibliography is empty'] : []),
      ...(manualBib && citations.order.length ? ['The References chapter also has typed entries; check they are not duplicated in the generated list'] : [])
    ]);
    const needs = [];
    titled.filter(x => CITATION_CHAPTERS.test(x.title)).forEach(x => {
      x.section.querySelectorAll('p, li').forEach(p => {
        if (p.closest('.manual-thesis-bibliography')) return;
        // Split on citations: a sentence is cited when a citation follows it before the next sentence.
        const html = p.innerHTML;
        const pieces = html.split(/<sup[^>]*data-manual-cite[^>]*>.*?<\/sup>/i);
        pieces.forEach((piece, i) => {
          const plain = piece.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
          const ss = sentences(plain);
          ss.forEach((s, k) => {
            const citedHere = i < pieces.length - 1 && k === ss.length - 1;
            if (!citedHere && /(\d+(\.\d+)?\s?%|\bprevalence\b|\bincidence\b|\bstud(y|ies) (have |has )?(shown|reported|found)|\breported\b|\baccording to\b|\bet al\b|\b(19|20)\d{2}\b)/i.test(s))
              needs.push(x.title.replace(/\b\w/g, c => c.toUpperCase()) + ': "' + s.slice(0, 140) + (s.length > 140 ? '…' : '') + '"');
          });
        });
      });
    });
    add('needs-citation', 'Statements that may need a citation', 'warning', needs,
      'Statistics, prevalence figures, years and reported findings in Introduction, Review of Literature and Discussion usually need a source.');

    // Language (basic, local)
    const language = [];
    titled.forEach(x => {
      const t = textOf(x.section);
      for (const m of t.matchAll(/\b(\w+)\s+\1\b/gi)) if (!/^\d+$/.test(m[1]) && m[1].length > 1) language.push(x.title + ': repeated word "' + m[0] + '"');
      for (const m of t.matchAll(/\b[a-z]+\b/gi)) { const w = m[0].toLowerCase(); if (MISSPELLINGS[w]) language.push(x.title + ': "' + m[0] + '" → "' + MISSPELLINGS[w] + '"'); }
      for (const m of t.matchAll(/\s[,.;:](?=\s|$)/g)) language.push(x.title + ': space before punctuation near "' + t.slice(Math.max(0, m.index - 20), m.index + 5) + '"');
      const open = (t.match(/\(/g) || []).length, close = (t.match(/\)/g) || []).length;
      if (open !== close) language.push(x.title + ': unbalanced brackets (' + open + ' "(" and ' + close + ' ")")');
    });
    add('language', 'Spelling and typing errors (basic check)', 'warning', [...new Set(language)],
      'A short built-in list and simple rules only — not a full spelling or grammar checker. Proofread the final text.');

    // Statistics consistency
    const stats = [];
    for (const m of bodyText.matchAll(/\bp\s*(=|<|>|≤|≥)\s*(\d*\.?\d+)/gi)) {
      const v = Number(m[2]);
      if (v > 1) stats.push('Impossible p-value: "' + m[0] + '"');
      else if (m[1] === '=' && v === 0) stats.push('Report "' + m[0] + '" as p < 0.001');
    }
    for (const m of bodyText.matchAll(/(\d+(?:\.\d+)?)\s?%/g)) if (Number(m[1]) > 100) stats.push('Percentage over 100: "' + m[0] + '"');
    const ns = new Map();
    titled.forEach(x => { for (const m of textOf(x.section).matchAll(/\b[nN]\s*=\s*(\d+)/g)) { if (!ns.has(x.title)) ns.set(x.title, new Set()); ns.get(x.title).add(Number(m[1])); } });
    const methodsN = [...ns.entries()].filter(([t]) => /materials and methods|methodology|methods/.test(t)).flatMap(([, v]) => [...v]);
    const resultsN = [...ns.entries()].filter(([t]) => /results|observations/.test(t)).flatMap(([, v]) => [...v]);
    if (methodsN.length && resultsN.length && !resultsN.some(n => methodsN.includes(n)))
      stats.push('Sample size in Materials and Methods (n = ' + methodsN.join(', ') + ') does not appear in Results (n = ' + resultsN.join(', ') + ')');
    add('statistics', 'Statistical values and consistency between chapters', 'warning', stats,
      'Compare every value with the approved Statistical Analysis output.');

    // Consistency between chapters (Thesis Studio): the kind of mistakes examiners find when a Summary or Abstract
    // is copied from another study, or Results and Methods disagree.
    // Body text of a chapter, without its heading and with spaces between blocks.
    const bodyOf = sec => [...sec.children].filter(c => c.tagName !== 'H1').map(textOf).join(' ');
    const chapterOf = re => titled.filter(x => re.test(x.title));
    const COUNT_RE = /\b(?:among|total of|a total of|comprising|comprises|comprised|included|includes|consisted of|on|of)\s+(\d{2,5})\s+(patients|subjects|participants|cases|eyes|children|individuals)\b/gi;
    const counts = new Map();
    titled.forEach(x => { for (const m of bodyOf(x.section).matchAll(COUNT_RE)) { const key = m[2].toLowerCase(); if (!counts.has(key)) counts.set(key, []); counts.get(key).push({ chapter: x.title, n: Number(m[1]) }); } });
    const mismatch = [];
    counts.forEach((list, unit) => {
      const core = list.filter(c => /materials and methods|methodology|methods|results|observations/.test(c.chapter));
      if (!core.length) return;
      const tally = new Map(); core.forEach(c => tally.set(c.n, (tally.get(c.n) || 0) + 1));
      const main = [...tally.entries()].sort((a, b2) => b2[1] - a[1] || b2[0] - a[0])[0][0];
      list.filter(c => c.n !== main).forEach(c => mismatch.push(c.chapter.replace(/\b\w/g, ch => ch.toUpperCase()) + ': "' + c.n + ' ' + unit + '", but Methods/Results say ' + main + ' ' + unit));
    });
    add('consistency-counts', 'Number of patients / eyes differs between chapters', 'blocking', [...new Set(mismatch)],
      'Check the Abstract, Summary, Discussion, figure captions and tables against the final Results.');
    const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
    const PERIOD_RE = new RegExp('\\b(' + MONTHS + ')[a-z]*[\\s,]+((?:19|20)\\d{2})\\s*(?:to|till|until|–|-|—)\\s*(' + MONTHS + ')[a-z]*[\\s,]+((?:19|20)\\d{2})', 'gi');
    const periods = [];
    titled.forEach(x => { for (const m of bodyOf(x.section).matchAll(PERIOD_RE)) periods.push({ chapter: x.title, p: (m[1].slice(0, 3) + ' ' + m[2] + ' – ' + m[3].slice(0, 3) + ' ' + m[4]).toLowerCase() }); });
    const periodSet = [...new Set(periods.map(x => x.p))];
    add('consistency-period', 'Study period differs between chapters', 'blocking',
      periodSet.length > 1 ? periods.map(x => x.chapter.replace(/\b\w/g, ch => ch.toUpperCase()) + ': ' + x.p.replace(/\b\w/g, ch => ch.toUpperCase())) : []);
    const methodsText = chapterOf(/materials and methods|methodology|^methods$/).map(x => bodyOf(x.section)).join(' ');
    const design = [];
    if (methodsText) {
      const claims = [['randomi[sz]ed', 'randomised'], ['double[- ]blind(ed)?', 'double-blind'], ['retrospective', 'retrospective'], ['case[- ]control', 'case–control'], ['cross[- ]sectional', 'cross-sectional']];
      titled.filter(x => !/materials and methods|methodology|^methods$/.test(x.title) && !/review of literature/.test(x.title)).forEach(x => {
        const t = bodyOf(x.section);
        claims.forEach(([re, name]) => { const r = new RegExp('\\b(this|our|present|the present)\\s+(?:\\w+\\s+){0,3}' + re + '|' + re + '\\s+(?:\\w+\\s+){0,2}(study|trial)\\s+(was\\s+)?(conducted|done|carried out)', 'i');
          if (r.test(t) && !new RegExp(re, 'i').test(methodsText)) design.push(x.title.replace(/\b\w/g, ch => ch.toUpperCase()) + ' calls the study ' + name + ', but Materials and Methods does not'); });
      });
    }
    add('consistency-design', 'Study design described differently', 'blocking', [...new Set(design)]);
    // "n (x%)" where x is not n / total × 100 (total = the main patient count).
    const totalN = (() => { const l = (counts.get('patients') || counts.get('subjects') || counts.get('participants') || counts.get('eyes') || []).filter(c => /materials and methods|methodology|methods|results/.test(c.chapter)); return l.length ? l[0].n : 0; })();
    const pct = [];
    if (totalN) titled.filter(x => /results|observations|discussion|summary|abstract|conclusion/.test(x.title)).forEach(x => {
      for (const m of bodyOf(x.section).matchAll(/\b(\d{1,5})\s*\(\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)/g)) {
        const n = Number(m[1]), shown = Number(m[2]); if (n > totalN) continue;
        const expect = n / totalN * 100, dp = (m[2].split('.')[1] || '').length, tol = dp ? 0.6 * Math.pow(10, -dp) + 0.05 : 0.6;
        if (Math.abs(expect - shown) > tol && Math.abs(expect - shown) > 0.06) pct.push(x.title.replace(/\b\w/g, ch => ch.toUpperCase()) + ': "' + m[0] + '" — ' + n + ' of ' + totalN + ' is ' + expect.toFixed(1) + '%');
      }
    });
    add('consistency-percent', 'Percentages that do not match the counts', 'warning', [...new Set(pct)],
      'Checked against the main sample size (' + (totalN || 'not found') + '). Subgroup percentages with another denominator can be ignored.');
    // References: duplicates and empty citation brackets.
    const normTitle = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const dupRefs = [], seenRef = new Map();
    references.forEach(r => { [['doi', String(r.doi || '').toLowerCase()], ['pmid', String(r.pmid || '')], ['title', normTitle(r.title)]].forEach(([k, v]) => {
      if (!v || (k === 'title' && v.length < 25)) return; const key = k + ':' + v;
      if (seenRef.has(key) && seenRef.get(key) !== r.id) dupRefs.push('Same ' + k.toUpperCase() + ' twice: ' + String(r.vancouver_text || r.title).slice(0, 120)); else seenRef.set(key, r.id); }); });
    add('duplicate-references', 'The same paper appears more than once in the references', 'blocking', [...new Set(dupRefs)],
      'Vancouver style lists each source once and reuses its number.');
    const emptyCites = [];
    titled.forEach(x => { for (const m of bodyOf(x.section).matchAll(/\[\s*\]|\(\s*\)/g)) emptyCites.push(x.title.replace(/\b\w/g, ch => ch.toUpperCase()) + ': empty citation "' + m[0] + '" near "' + bodyOf(x.section).slice(Math.max(0, m.index - 50), m.index).trim() + '"'); });
    add('empty-citations', 'Empty citation brackets', 'blocking', emptyCites);

    // The university's own rules (saved in Thesis Studio): required chapters, their order, and rules to check by hand.
    const uni = (typeof window !== 'undefined' && typeof window.OcuEdThesisRules === 'function' && window.OcuEdThesisRules()) || null;
    if (uni && Array.isArray(uni.chapters) && uni.chapters.length) {
      const norm = t => String(t || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z]+/g, ' ').trim();
      const key = t => { const n = norm(t); if (/^(references|bibliography|references and bibliography)$/.test(n)) return 'bibliography'; if (/consent/.test(n)) return 'consent'; if (/proforma|case sheet|case record/.test(n)) return 'proforma'; if (/^(aims?|objectives?|aims? and objectives?)( of the study)?$/.test(n)) return 'aims'; if (/^(materials? and methods?|methodology|methods)$/.test(n)) return 'methods'; if (/^(results|observations( and results)?|results and observations)$/.test(n)) return 'results'; if (/^(annexures?|appendix|appendices)$/.test(n)) return 'annexures'; return n; };
      const have = titles.map(key), want = uni.chapters.map(key);
      const missing = uni.chapters.filter((t, i) => !have.includes(want[i]));
      const seq = have.filter(k => want.includes(k)), expected = want.filter(k => seq.includes(k));
      const firstWrong = seq.findIndex((k, i) => k !== expected[i]);
      add('university-rules', 'University rules: required chapters and order', 'blocking', [
        ...missing.map(t => 'Missing chapter required by the rules: ' + t),
        ...(firstWrong >= 0 ? ['Chapter order differs from the rules from "' + titles[have.indexOf(seq[firstWrong])] + '" (expected "' + uni.chapters[want.indexOf(expected[firstWrong])] + '" there)'] : [])
      ], 'From the rules saved in Thesis Studio' + (uni.university ? ' for ' + uni.university : '') + '.');
      const manual = (uni.other_rules || []).slice(0, 25).map(r => 'Check by hand: ' + r);
      if (uni.similarity_limit_percent !== null && uni.similarity_limit_percent !== undefined) manual.unshift('Similarity (plagiarism) report from the university\'s software must be below ' + uni.similarity_limit_percent + '%.');
      add('university-manual', 'University rules to confirm by hand', 'info', manual);
    }

    // Within-thesis similarity only
    const seen = new Map(), dup = [];
    titled.forEach(x => sentences(textOf(x.section)).forEach(s => {
      if (s.split(' ').length < 12) return;
      const key = s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ');
      if (seen.has(key) && seen.get(key) !== x.title) dup.push('"' + s.slice(0, 100) + '…" appears in ' + seen.get(key) + ' and ' + x.title);
      else if (!seen.has(key)) seen.set(key, x.title);
    }));
    add('repetition', 'Sentences repeated across chapters', 'warning', dup,
      'Compares the thesis with itself only. This is not a plagiarism check: no external comparison database is connected.');
    checks.push({ id: 'plagiarism', title: 'Plagiarism / external similarity report', severity: 'unavailable', count: 0, items: [],
      note: 'Not available: OcuEd has no licensed comparison database. Use the university’s approved plagiarism service and attach its report.' });

    const blocking = checks.filter(c => c.severity === 'blocking').reduce((n, c) => n + c.count, 0);
    const warnings = checks.filter(c => c.severity === 'warning').reduce((n, c) => n + c.count, 0);
    return { version: 1, generated_at: new Date().toISOString(), blocking, warnings, checks };
  }

  // Approved Statistical Analysis outputs rendered for a thesis chapter. Values are copied exactly as
  // approved (never recalculated or rounded here) and the provenance stays with the table.
  const humanKey = k => String(k).replace(/_/g, ' ').replace(/\b(sd|se|ci|df|n|p|iqr|or|rr|loa)\b/gi, m => m.toUpperCase()).replace(/^\w/, c => c.toUpperCase());
  function statisticsTableHtml(t, esc) {
    const cols = Array.isArray(t.columns_data) ? t.columns_data : [], rows = Array.isArray(t.rows_data) ? t.rows_data : [];
    const note = [t.footnotes, t.source_note ? 'Source: ' + t.source_note : ''].filter(Boolean).join(' ');
    return '<table><caption>Table 1 — ' + esc(t.title) + '</caption><thead><tr>' + cols.map(c => '<th>' + esc(c.label || c.key || '') + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map(r => '<tr>' + cols.map((_, i) => '<td>' + esc(r[i] ?? '') + '</td>').join('') + '</tr>').join('') + '</tbody></table>' +
      '<p>' + esc((note ? note + ' ' : '') + '(Approved Statistical Analysis table' + (t.reviewed_at ? ', approved ' + String(t.reviewed_at).slice(0, 10) : '') + '.)') + '</p>';
  }
  // p-values the way theses report them: p < 0.001 instead of 0.000.
  function formatP(v) { const n = Number(v); if (!Number.isFinite(n)) return String(v); if (n < 0.001) return '< 0.001'; return n.toFixed(3); }
  const fmt = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n.toFixed(d) : String(v ?? '—'); };
  function statisticsRunHtml(r, esc) {
    const res = r.results || {};
    // Sample size: the Materials and Methods paragraph with the workings (Statistical Analysis, migration 048).
    if (String(r.run_type || '').startsWith('sample_size_') && res.methods_text) {
      return '<p>' + esc(res.methods_text) + '</p>' + (res.formula_reference ? '<p>' + esc('(Formula source: ' + res.formula_reference + '. Add it to the references.)') + '</p>' : '');
    }
    let tables = '';
    if (Array.isArray(res.groups) && res.groups.length) {
      const sd = res.groups.every(g => Number.isFinite(Number(g.mean)) && Number.isFinite(Number(g.sd)));
      tables += '<table><caption>Table 1 — ' + esc(r.title) + '</caption><thead><tr><th>Group</th><th>n</th>' + (sd ? '<th>Mean ± SD</th>' : '') + '<th>Median</th></tr></thead><tbody>' +
        res.groups.map(g => '<tr><td>' + esc(g.label) + '</td><td>' + esc(g.n) + '</td>' + (sd ? '<td>' + esc(fmt(g.mean, 2) + ' ± ' + fmt(g.sd, 2)) + '</td>' : '') + '<td>' + esc(fmt(g.median, 2)) + '</td></tr>').join('') + '</tbody></table>';
      const stat = [['F', res.F], ['t', res.t], ['H', res.H], ['Chi-square', res.chi_square], ['U', res.u ?? res.U], ['df', res.df ?? (res.df_between !== undefined ? res.df_between + ', ' + res.df_within : undefined)]].filter(([, v]) => v !== undefined && v !== null);
      const line = stat.map(([k, v]) => k + ' = ' + (typeof v === 'number' ? fmt(v, 3) : v)).join('; ') + (res.p_value !== undefined ? (stat.length ? '; ' : '') + 'p ' + (Number(res.p_value) < 0.001 ? '< 0.001' : '= ' + formatP(res.p_value)) : '');
      if (line) tables += '<p>' + esc(humanKey(r.run_type) + ': ' + line + '.') + '</p>';
    }
    if (Array.isArray(res.pairwise) && res.pairwise.length) {
      tables += '<table><caption>Table 1 — ' + esc(r.title) + ': pairwise comparisons</caption><thead><tr><th>Comparison</th><th>Mean difference</th><th>p</th><th>p (Bonferroni)</th></tr></thead><tbody>' +
        res.pairwise.map(x => '<tr><td>' + esc(x.comparison) + '</td><td>' + esc(fmt(x.mean_difference, 2)) + '</td><td>' + esc(formatP(x.p_value)) + '</td><td>' + esc(formatP(x.p_adjusted)) + '</td></tr>').join('') + '</tbody></table>';
    }
    if (tables) {
      const interp = res.admin_interpretation;
      return tables + (interp ? '<p>' + esc(interp) + '</p>' : '') +
        '<p>' + esc('(Approved Statistical Analysis output' + (r.dataset_sha256 ? '; dataset fingerprint ' + r.dataset_sha256.slice(0, 12) : '') + '.)') + '</p>';
    }
    const rows = [];
    const walk = (obj, prefix) => Object.entries(obj || {}).forEach(([k, v]) => {
      if (k === 'admin_interpretation') return;
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) return walk(v, prefix + humanKey(k) + ' — ');
      if (Array.isArray(v)) { if (v.length && v.every(x => typeof x !== 'object')) rows.push([prefix + humanKey(k), v.join(', ')]); return; }
      rows.push([prefix + humanKey(k), String(v)]);
    });
    walk(r.results, '');
    const interp = r.results && r.results.admin_interpretation;
    return '<table><caption>Table 1 — ' + esc(r.title) + '</caption><thead><tr><th>Statistic</th><th>Value</th></tr></thead><tbody>' +
      rows.slice(0, 60).map(([k, v]) => '<tr><td>' + esc(k) + '</td><td>' + esc(v) + '</td></tr>').join('') + '</tbody></table>' +
      (interp ? '<p>' + esc(interp) + '</p>' : '') +
      '<p>' + esc('(Approved Statistical Analysis output: ' + humanKey(r.run_type) + (r.variables && r.variables.length ? ' of ' + r.variables.join(', ') : '') + (r.dataset_sha256 ? '; dataset fingerprint ' + r.dataset_sha256.slice(0, 12) : '') + '.)') + '</p>';
  }

  const api = { statisticsTableHtml, statisticsRunHtml, formatP, vancouverFromMetadata, citationLabel, numberCitations, bibliographyHtml, runQualityChecks, STATUS_LABEL, MISSPELLINGS };
  if (typeof window !== 'undefined') window.OcuEdManualThesisQuality = api;
  if (typeof document === 'undefined' || typeof client === 'undefined' || window.__OcuEdQualityTest) return;

  // ---------------------------------------------------------------- browser UI
  const state = { references: [], lastReport: null, lastVersions: null };
  // Used by the Thesis Studio reference finder (assets/js/thesis-studio.js).
  api.initials = initials; api.reloadReferences = () => loadReferences(); api.references = () => state.references.slice();
  const projectId = () => manualThesisState.projectId;
  const html = (s, ...v) => s.reduce((out, part, i) => out + part + (i < v.length ? v[i] : ''), '');
  const statusTag = s => '<span class="tag">' + esc(STATUS_LABEL[s] || s) + '</span>';

  async function loadReferences() {
    if (!projectId()) { state.references = []; renderReferences(); return []; }
    const { data, error } = await client.from('manual_thesis_references')
      .select('id,authors,title,journal,pub_year,volume,issue,pages,doi,pmid,url,vancouver_text,verification_status,verification_note,verified_at,created_at')
      .eq('project_id', projectId()).order('created_at', { ascending: true });
    if (error) { setStatus(byId('manualThesisRefStatus'), 'error', 'References are not available. Apply migration 027, then reload. ' + friendlyError(error)); state.references = []; renderReferences(); return []; }
    state.references = data || [];
    renderReferences();
    return state.references;
  }
  function renderReferences() {
    const list = byId('manualThesisRefList'); if (!list) return;
    list.innerHTML = state.references.length ? state.references.map(r => html`<div class="item"><div style="flex:1;min-width:0"><div>${esc(r.vancouver_text)}</div>
      <div class="muted">${statusTag(r.verification_status)} ${r.doi ? '· <a href="https://doi.org/' + esc(encodeURI(r.doi)) + '" target="_blank" rel="noopener noreferrer">DOI</a>' : ''} ${r.pmid ? '· <a href="https://pubmed.ncbi.nlm.nih.gov/' + esc(r.pmid) + '/" target="_blank" rel="noopener noreferrer">PubMed</a>' : ''} ${r.verification_note ? '· ' + esc(r.verification_note) : ''}</div></div>
      <button class="btn small ghost" type="button" data-manual-ref-verify="${esc(r.id)}">Record verification</button></div>`).join('')
      : '<div class="empty">No references yet. Search ORIE literature or add a reference by hand.</div>';
    const select = byId('manualThesisCiteSelect');
    if (select) {
      const keep = select.value;
      select.innerHTML = '<option value="">Choose a project reference…</option>' + state.references.filter(r => r.verification_status !== 'rejected')
        .map(r => '<option value="' + esc(r.id) + '">' + esc((r.vancouver_text || '').slice(0, 110)) + ' (' + esc(STATUS_LABEL[r.verification_status]) + ')</option>').join('');
      select.value = keep;
    }
  }
  function referenceFromForm(f) {
    const v = n => { const x = String(f.elements[n].value || '').trim(); return x || null; };
    const year = v('pub_year');
    const row = { authors: v('authors'), title: v('title'), journal: v('journal'), pub_year: year ? Number(year) : null, volume: v('volume'), issue: v('issue'),
      pages: v('pages'), doi: v('doi') ? v('doi').replace(/^(https?:\/\/)?(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '') : null, pmid: v('pmid'), url: v('url') };
    row.vancouver_text = v('vancouver_text') || vancouverFromMetadata({ title: row.title, journal: row.journal, year: row.pub_year, volume: row.volume, issue: row.issue, pages: row.pages, doi: row.doi,
      authors: (row.authors || '').split(/\s*[,;]\s*/).filter(Boolean).map(a => { const p = a.split(/\s+/); return { family: p[0], given: p.slice(1).join(' ') }; }) });
    return row;
  }
  async function addReference(row, statusEl) {
    if (!requireAdmin() || !projectId()) return;
    if (!row.title) return setStatus(statusEl, 'error', 'Enter the article title.');
    const { error } = await client.from('manual_thesis_references').insert({ ...row, project_id: projectId() });
    if (error) return setStatus(statusEl, 'error', (error.code === '23505' ? 'This DOI or PMID is already in the project library.' : 'Reference could not be saved. ' + friendlyError(error)));
    setStatus(statusEl, 'success', 'Reference saved as unverified. Verify it against the source before citing it in the final thesis.');
    await loadReferences();
  }
  async function searchOrie(form) {
    const out = byId('manualThesisRefResults'), statusEl = byId('manualThesisRefStatus');
    const kind = form.elements.kind.value, q = form.elements.q.value.trim();
    if (q.length < 2) return setStatus(statusEl, 'error', 'Type a DOI, PMID, title or topic.');
    setStatus(statusEl, 'info', 'Searching PubMed, Crossref and Europe PMC through ORIE…');
    const { data, error } = await client.functions.invoke('orie-literature', { body: { action: 'search', query: { kind, q, limit: 10 } } });
    if (error || data?.error) return setStatus(statusEl, 'error', 'ORIE literature search is not available: ' + (data?.error || friendlyError(error)) + '. You can still add references by hand.');
    const groups = data.groups || (data.search && data.search.groups) || [];
    if (!groups.length) { out.innerHTML = '<div class="empty">No publications found.' + (data.cached ? ' (cached result)' : '') + '</div>'; return setStatus(statusEl, 'info', 'Search finished. ' + (data.protocol_note || '')); }
    state.results = groups.map(g => {
      const best = g.records.find(r => r.provider === 'crossref') || g.records.find(r => r.provider === 'pubmed') || g.records[0];
      const m = { ...best.metadata };
      g.records.forEach(r => { for (const k of ['doi', 'pmid', 'journal', 'volume', 'issue', 'pages', 'year']) if (!m[k] && r.metadata[k]) m[k] = r.metadata[k]; });
      return { meta: m, providers: g.records.map(r => r.provider), conflicts: Object.keys(g.conflicts || {}) };
    });
    out.innerHTML = state.results.map((r, i) => html`<div class="item"><div style="flex:1;min-width:0"><div>${esc(vancouverFromMetadata(r.meta))}</div>
      <div class="muted">Found in: ${esc(r.providers.join(', '))}${r.conflicts.length ? ' · Sources disagree on: ' + esc(r.conflicts.join(', ')) : ''}</div></div>
      <button class="btn small" type="button" data-manual-ref-add="${i}">Add to project</button></div>`).join('');
    setStatus(statusEl, data.status === 'partial' ? 'error' : 'success', (data.status === 'partial' ? 'Some sources failed; results may be incomplete. ' : 'Search complete. ') + 'A search result is not verification (ORIE-RVP-001).');
  }
  function openVerification(id) {
    const ref = state.references.find(r => r.id === id); if (!ref) return;
    const item = document.querySelector('[data-manual-ref-verify="' + id + '"]')?.closest('.item'); if (!item) return;
    if (item.querySelector('form')) return;
    item.insertAdjacentHTML('beforeend', html`<form class="admin-form" data-manual-ref-form="${esc(id)}" style="flex-basis:100%"><div class="form-grid">
      <div class="field"><label>Result</label><select name="status">${Object.entries(STATUS_LABEL).map(([k, v]) => '<option value="' + k + '"' + (k === ref.verification_status ? ' selected' : '') + '>' + esc(v) + '</option>').join('')}</select></div>
      <div class="field"><label>How it was checked</label><input name="note" maxlength="1000" value="${esc(ref.verification_note || '')}" placeholder="e.g. Title, authors, year and journal match the Crossref record for the DOI"></div>
      </div><div class="row-actions"><button class="btn small" type="submit">Save verification</button><button class="btn small ghost" type="button" data-manual-ref-cancel>Cancel</button></div></form>`);
  }
  async function saveVerification(form) {
    const id = form.dataset.manualRefForm, status = form.elements.status.value, note = form.elements.note.value.trim();
    if (status !== 'unverified' && note.length < 5) return setStatus(byId('manualThesisRefStatus'), 'error', 'Record how the reference was checked (source, DOI or PubMed).');
    const { error } = await client.from('manual_thesis_references').update({ verification_status: status, verification_note: note || null }).eq('id', id);
    if (error) return setStatus(byId('manualThesisRefStatus'), 'error', 'Verification could not be saved. ' + (error.code === '22023' ? 'Record how the reference was checked.' : friendlyError(error)));
    setStatus(byId('manualThesisRefStatus'), 'success', 'Verification recorded.');
    await loadReferences();
  }

  // Approved statistics into the chapter editor.
  async function loadApprovedStatistics() {
    const select = byId('manualThesisStatsSelect'); if (!select) return;
    const [tables, runs] = await Promise.all([
      client.from('production_research_tables').select('id,title,columns_data,rows_data,footnotes,source_note,reviewed_at,project_id').eq('status', 'approved').order('reviewed_at', { ascending: false }).limit(100),
      client.from('production_statistics_runs').select('id,title,run_type,variables,results,dataset_sha256,reviewed_at,project_id').eq('review_status', 'approved').order('reviewed_at', { ascending: false }).limit(100)
    ]);
    state.stats = [...(tables.data || []).map(t => ({ kind: 'table', item: t })), ...(runs.data || []).map(r => ({ kind: 'run', item: r }))];
    select.innerHTML = '<option value="">' + (tables.error && runs.error ? 'Statistical Analysis is not available' : 'Choose an approved table or result…') + '</option>' +
      state.stats.map((x, i) => '<option value="' + i + '">' + esc((x.kind === 'table' ? 'Table: ' : 'Result: ') + x.item.title) + '</option>').join('');
  }
  function insertStatistics() {
    const pick = state.stats && state.stats[Number(byId('manualThesisStatsSelect').value)];
    if (!pick || byId('manualThesisStatsSelect').value === '') return manualThesisNotice('error', 'Choose an approved Statistical Analysis table or result.');
    manualThesisInsertAtCursor((pick.kind === 'table' ? statisticsTableHtml(pick.item, esc) : statisticsRunHtml(pick.item, esc)) + '<p></p>');
    manualThesisNotice('success', 'Approved statistics inserted exactly as approved. Save the chapter to keep it as a new revision.');
  }

  // Citations and figure placeholders in the chapter editor.
  function insertCitation() {
    const id = byId('manualThesisCiteSelect').value;
    const ref = state.references.find(r => r.id === id);
    if (!ref) return manualThesisNotice('error', 'Choose a project reference to cite.');
    manualThesisInsertAtCursor('<sup data-manual-cite="' + esc(id) + '">' + (state.references.indexOf(ref) + 1) + '</sup>');
    manualThesisNotice('success', 'Citation inserted. Numbers are assigned in order of first citation when FOT is assembled.');
  }
  function insertPlaceholder() {
    const what = String(byId('manualThesisPlaceholderText').value || '');
    if (!what.trim()) return manualThesisNotice('error', 'Describe the planned figure first, for example "Fundus photograph showing optic disc cupping".');
    byId('manualThesisPlaceholderText').value = '';
    manualThesisInsertAtCursor('<figure data-manual-placeholder="1"><p>[Figure placeholder: ' + esc(what.trim()) + ']</p><figcaption>Figure 1 — ' + esc(what.trim()) + '</figcaption></figure><p></p>');
    manualThesisNotice('success', 'Figure placeholder inserted. Place the cursor inside it and use "Insert figure at cursor" to attach the image.');
  }

  // Assembly hook (called by manualThesisAssembleFot): number citations and build the bibliography.
  async function prepareAssembly(doc) {
    const references = await loadReferences();
    const refsById = new Map(references.map(r => [r.id, r]));
    const citations = numberCitations(doc, refsById);
    const list = bibliographyHtml(citations.order, refsById, esc);
    if (list) {
      const sections = [...doc.querySelectorAll('section.manual-thesis-fot-chapter')];
      let target = sections.find(s => BIBLIOGRAPHY_CHAPTER.test(textOf(s.querySelector('h1') || s)));
      if (!target) {
        target = document.createElement('section');
        target.className = 'manual-thesis-fot-chapter';
        target.innerHTML = '<h1>BIBLIOGRAPHY</h1>';
        const annex = sections.find(s => /annexure|appendix|consent|proforma/i.test(textOf(s.querySelector('h1') || s)));
        if (annex) annex.parentNode.insertBefore(target, annex); else doc.querySelector('.manual-thesis-fot-chapters').appendChild(target);
        const toc = doc.querySelector('.manual-thesis-fot-toc ol');
        if (toc) { const li = document.createElement('li'); li.textContent = 'Bibliography'; toc.appendChild(li); }
      }
      target.insertAdjacentHTML('beforeend', list);
    }
    return { references, citations };
  }
  function renderReport(report) {
    const host = byId('manualThesisQcReport'); if (!host) return;
    const label = { blocking: 'Must fix', warning: 'Review', info: 'Note', pass: 'Passed', unavailable: 'Not available' };
    host.innerHTML = html`<div class="status-msg ${report.blocking ? 'is-error' : 'is-success'}" role="status">ORIE quality check: ${report.blocking} issue(s) must be fixed before approval · ${report.warnings} to review.</div>` +
      report.checks.map(c => html`<details class="item" ${c.severity === 'blocking' && c.count ? 'open' : ''}><summary><strong>${esc(c.title)}</strong> <span class="tag">${esc(label[c.severity])}${c.count ? ' · ' + c.count : ''}</span></summary>
        ${c.note ? '<p class="hint">' + esc(c.note) + '</p>' : ''}${c.items.length ? '<ul>' + c.items.map(i => '<li>' + esc(i) + '</li>').join('') + '</ul>' : ''}</details>`).join('');
    const approve = byId('manualThesisQcApprove');
    if (approve) { approve.disabled = report.blocking > 0; approve.title = report.blocking ? 'Fix the issues marked "Must fix" first' : ''; }
  }
  function afterAssembly({ doc, chapters, references, citations, numbering, unavailableImages }) {
    const report = runQualityChecks({ doc, chapters, references, citations, figures: numbering.figures, tables: numbering.tables, unavailableImages });
    state.lastReport = report;
    state.lastVersions = Object.fromEntries(chapters.map(c => [c.id, c.version_no]));
    renderReport(report);
    loadReviews();
    return report;
  }
  async function recordReview(decision) {
    if (!requireAdmin() || !projectId() || !state.lastReport) return setStatus(byId('manualThesisQcStatus'), 'error', 'Assemble the thesis first so the quality check can run.');
    const notes = byId('manualThesisQcNotes').value.trim() || null;
    if (decision === 'approved' && state.lastReport.blocking) return setStatus(byId('manualThesisQcStatus'), 'error', 'Approval needs every "Must fix" issue resolved.');
    if (decision === 'approved' && !confirm('Record that you have reviewed the complete thesis and approve it for finalisation?')) return;
    const { error } = await client.from('manual_thesis_qc_reviews').insert({ project_id: projectId(), decision, notes, chapter_versions: state.lastVersions,
      report: state.lastReport, blocking_issues: state.lastReport.blocking, reviewed_by: currentUser.id });
    if (error) return setStatus(byId('manualThesisQcStatus'), 'error', 'Review could not be saved. ' + friendlyError(error));
    byId('manualThesisQcNotes').value = '';
    setStatus(byId('manualThesisQcStatus'), 'success', decision === 'approved' ? 'Approval recorded for the chapter versions just checked.' : 'Change request recorded.');
    await loadReviews();
  }
  async function loadReviews() {
    const host = byId('manualThesisQcHistory'); if (!host || !projectId()) return;
    const { data, error } = await client.from('manual_thesis_qc_reviews').select('decision,notes,blocking_issues,reviewed_at').eq('project_id', projectId()).order('reviewed_at', { ascending: false }).limit(20);
    if (error) { host.innerHTML = '<div class="empty">Review history is not available: ' + esc(friendlyError(error)) + '</div>'; return; }
    host.innerHTML = (data || []).map(r => '<div class="item"><div><strong>' + esc(r.decision === 'approved' ? 'Approved' : 'Changes requested') + '</strong><div class="muted">' + esc(fmtDateTime(r.reviewed_at)) + ' · ' + r.blocking_issues + ' blocking issue(s) at the time' + (r.notes ? ' · ' + esc(r.notes) : '') + '</div></div></div>').join('') || '<div class="empty">No reviews recorded yet.</div>';
  }

  // ---------------------------------------------------------------- markup (existing classes only)
  function install() {
    const detail = byId('manualThesisProjectDetail');
    if (detail && !byId('manualThesisRefPanel')) {
      detail.insertAdjacentHTML('afterend', html`<section class="panel" id="manualThesisRefPanel" hidden>
        <div class="panel-head"><div><h3 class="subhead">References</h3><p class="hint">Project reference library. Citations are numbered in Vancouver style, in order of first citation, when the thesis is assembled. Nothing is verified automatically.</p></div></div>
        <form id="manualThesisRefSearch" class="admin-form"><div class="form-grid">
          <div class="field"><label for="manualThesisRefKind">Search ORIE literature by</label><select id="manualThesisRefKind" name="kind"><option value="doi">DOI</option><option value="pmid">PubMed ID</option><option value="title">Title</option><option value="topic">Topic</option><option value="author">Author</option></select></div>
          <div class="field"><label for="manualThesisRefQuery">Search for</label><input id="manualThesisRefQuery" name="q" maxlength="300" placeholder="10.xxxx/… , PMID, title or topic"></div>
        </div><button class="btn small" type="submit">Search PubMed, Crossref and Europe PMC</button></form>
        <div id="manualThesisRefResults" class="item-list"></div>
        <details><summary>Add a reference by hand</summary>
        <form id="manualThesisRefForm" class="admin-form"><div class="form-grid">
          <div class="field"><label for="mtRefAuthors">Authors (Surname Initials, separated by commas)</label><input id="mtRefAuthors" name="authors" maxlength="2000"></div>
          <div class="field"><label for="mtRefTitle">Article title *</label><input id="mtRefTitle" name="title" maxlength="1000" required></div>
          <div class="field"><label for="mtRefJournal">Journal</label><input id="mtRefJournal" name="journal" maxlength="500"></div>
          <div class="field"><label for="mtRefYear">Year</label><input id="mtRefYear" name="pub_year" type="number" min="1800" max="2100"></div>
          <div class="field"><label for="mtRefVolume">Volume</label><input id="mtRefVolume" name="volume" maxlength="50"></div>
          <div class="field"><label for="mtRefIssue">Issue</label><input id="mtRefIssue" name="issue" maxlength="50"></div>
          <div class="field"><label for="mtRefPages">Pages</label><input id="mtRefPages" name="pages" maxlength="50"></div>
          <div class="field"><label for="mtRefDoi">DOI</label><input id="mtRefDoi" name="doi" maxlength="300" placeholder="10.xxxx/…"></div>
          <div class="field"><label for="mtRefPmid">PubMed ID</label><input id="mtRefPmid" name="pmid" maxlength="9" inputmode="numeric"></div>
          <div class="field"><label for="mtRefUrl">URL</label><input id="mtRefUrl" name="url" type="url" maxlength="1000"></div>
          <div class="field full"><label for="mtRefVancouver">Vancouver citation (leave empty to build it from the fields above)</label><input id="mtRefVancouver" name="vancouver_text" maxlength="3000"></div>
        </div><button class="btn small" type="submit">Save reference (unverified)</button></form></details>
        <div id="manualThesisRefStatus" class="status-msg" role="status"></div>
        <div id="manualThesisRefList" class="item-list"><div class="empty">Open a project to see its references.</div></div>
      </section>`);
      byId('manualThesisRefSearch').addEventListener('submit', e => { e.preventDefault(); withBusy(e.submitter, 'Searching…', () => searchOrie(e.currentTarget)); });
      byId('manualThesisRefForm').addEventListener('submit', e => { e.preventDefault(); const f = e.currentTarget; withBusy(e.submitter, 'Saving…', async () => { await addReference(referenceFromForm(f), byId('manualThesisRefStatus')); if (byId('manualThesisRefStatus').classList.contains('is-success')) f.reset(); }); });
      byId('manualThesisRefResults').addEventListener('click', e => {
        const b = e.target.closest('[data-manual-ref-add]'); if (!b) return;
        const r = state.results[Number(b.dataset.manualRefAdd)]; const m = r.meta;
        withBusy(b, 'Adding…', () => addReference({ authors: (m.authors || []).map(a => (a.family + ' ' + initials(a.given)).trim()).join(', ') || null, title: m.title || null, journal: m.journal || null,
          pub_year: Number(m.year || m.online_year) || null, volume: m.volume || null, issue: m.issue || null, pages: m.pages || null, doi: m.doi || null, pmid: m.pmid || null,
          url: m.doi ? 'https://doi.org/' + m.doi : (m.pmid ? 'https://pubmed.ncbi.nlm.nih.gov/' + m.pmid + '/' : null), vancouver_text: vancouverFromMetadata(m) }, byId('manualThesisRefStatus')));
      });
      byId('manualThesisRefList').addEventListener('click', e => {
        const b = e.target.closest('[data-manual-ref-verify]'); if (b) return openVerification(b.dataset.manualRefVerify);
        const c = e.target.closest('[data-manual-ref-cancel]'); if (c) c.closest('form').remove();
      });
      byId('manualThesisRefList').addEventListener('submit', e => { e.preventDefault(); withBusy(e.submitter, 'Saving…', () => saveVerification(e.target)); });
    }
    const tools = document.querySelector('#admin-manual-thesis .manual-thesis-insert-tools');
    if (tools && !byId('manualThesisCiteSelect')) {
      tools.insertAdjacentHTML('beforeend', html`<div class="field"><label for="manualThesisCiteSelect">Cite a project reference</label><select id="manualThesisCiteSelect"><option value="">Choose a project reference…</option></select></div>
        <button class="btn small ghost" type="button" id="manualThesisInsertCitation">Insert citation at cursor</button>
        <div class="field"><label for="manualThesisPlaceholderText">Planned figure (placeholder)</label><input id="manualThesisPlaceholderText" maxlength="300" placeholder="Describe the figure to add later"></div>
        <button class="btn small ghost" type="button" id="manualThesisInsertPlaceholder">Insert figure placeholder</button>
        <div class="field"><label for="manualThesisStatsSelect">Insert approved statistics</label><select id="manualThesisStatsSelect"><option value="">Choose an approved table or result…</option></select></div>
        <button class="btn small ghost" type="button" id="manualThesisInsertStats">Insert statistics at cursor</button>`);
      byId('manualThesisInsertStats').addEventListener('mousedown', e => { if (typeof manualThesisRememberSelection === 'function') manualThesisRememberSelection(); e.preventDefault(); });
      byId('manualThesisInsertStats').addEventListener('click', insertStatistics);
      byId('manualThesisInsertCitation').addEventListener('mousedown', e => { if (typeof manualThesisRememberSelection === 'function') manualThesisRememberSelection(); e.preventDefault(); });
      byId('manualThesisInsertPlaceholder').addEventListener('mousedown', e => { if (typeof manualThesisRememberSelection === 'function') manualThesisRememberSelection(); e.preventDefault(); });
      byId('manualThesisInsertCitation').addEventListener('click', insertCitation);
      byId('manualThesisInsertPlaceholder').addEventListener('click', insertPlaceholder);
    }
    const checks = byId('manualThesisFotChecks');
    if (checks && !byId('manualThesisQcPanel')) {
      checks.insertAdjacentHTML('afterend', html`<section id="manualThesisQcPanel" class="panel">
        <div class="panel-head"><div><h3 class="subhead">ORIE final quality verification</h3><p class="hint">Runs on the assembled thesis in your browser. It reports; it never changes the text. A person reviews and approves.</p></div></div>
        <div id="manualThesisQcReport" class="item-list"><div class="empty">Assemble the thesis to run the quality check.</div></div>
        <div class="field"><label for="manualThesisQcNotes">Reviewer notes</label><input id="manualThesisQcNotes" maxlength="4000" placeholder="What was reviewed, what must change"></div>
        <div class="row-actions"><button class="btn" type="button" id="manualThesisQcApprove" disabled>Approve thesis</button><button class="btn ghost" type="button" id="manualThesisQcChanges">Request changes</button></div>
        <div id="manualThesisQcStatus" class="status-msg" role="status"></div>
        <details><summary>Review history</summary><div id="manualThesisQcHistory" class="item-list"></div></details>
      </section>`);
      byId('manualThesisQcApprove').addEventListener('click', e => withBusy(e.currentTarget, 'Saving…', () => recordReview('approved')));
      byId('manualThesisQcChanges').addEventListener('click', e => withBusy(e.currentTarget, 'Saving…', () => recordReview('changes_requested')));
    }
  }
  function onProjectChange() {
    const panel = byId('manualThesisRefPanel');
    if (panel) panel.hidden = !projectId() || byId('manualThesisProjectDetail').hidden;
    if (projectId()) { loadReferences(); loadApprovedStatistics(); }
  }

  Object.assign(api, { install, loadReferences, prepareAssembly, afterAssembly, onProjectChange, insertCitation, insertPlaceholder });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true }); else install();
})();
