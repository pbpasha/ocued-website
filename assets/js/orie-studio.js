/* OcuEd ORIE — AI Council and Presentation Studio (admin workspace sections).
 *
 * Give a topic or a PDF; several free-tier AIs draft independently, one merges, a different one reviews;
 * the administrator edits, previews and downloads an editable PowerPoint (.pptx) or a narrated video.
 * Owner decision 2026-12-17: free tiers only; AI does the work, rules guard the truth (docs/orie/AI_COUNCIL.md).
 *
 * Safety rules for this file (tested in tests/orie/orie_studio_ui.test.js):
 *   - All AI, PDF and stored text is rendered with textContent through the h() helper; no innerHTML.
 *   - AI calls go only through the orie-ai Edge Function with the admin's own session; no keys live here.
 *   - A short note on each section says that the text goes to free external AI services (owner decision 2026-12-18: no tick boxes).
 *   - Numbers in charts come only from data the administrator types; the AI never supplies chart values.
 *   - Drafts are kept in this browser (IndexedDB); nothing is published.
 */
(function (global) {
  'use strict';

  const AUDIENCES = [['residents_teaching', 'Teaching session for residents'], ['case_presentation', 'Clinical case presentation'], ['journal_club', 'Journal club'],
    ['conference_talk', 'Conference talk'], ['thesis_defence', 'Thesis / dissertation defence'], ['patient_education', 'Patient education (plain language)']];
  const LAYOUTS = [['title', 'Title'], ['section', 'Section divider'], ['bullets', 'Bullet points'], ['two_column', 'Two columns'], ['summary', 'Summary'], ['references', 'References']];
  // Two free AIs only (owner decision 2026-12-18): Gemini for public material, Cloudflare Workers AI for private.
  const ORDER = ['gemini', 'workers_ai'];
  const NAME = { gemini: 'Gemini', workers_ai: 'Cloudflare AI' };
  const PRIVATE_AUDIENCES = ['thesis_defence', 'case_presentation'];
  const isPrivate = (task, input) => task === 'presentation' && ((input.source_text || '').trim().length > 0 || PRIVATE_AUDIENCES.includes(input.audience));
  const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/legacy/build/';
  const BRAND = { navy: '#0B2D4D', teal: '#00A79D', blue: '#08A0E9', ink: '#203443', muted: '#687B88', line: '#E1E8EC', white: '#FFFFFF' };
  const CHART_COLOURS = ['#00A79D', '#0B2D4D', '#08A0E9', '#E07A1F', '#7D4EA1', '#5A8F29', '#C0392B', '#6B7B8C'];
  const VW = 1280, VH = 720;

  const uid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const words = s => String(s || '').trim().split(/\s+/).filter(Boolean);
  const lines = s => String(s || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const safeName = s => (String(s || 'presentation').replace(/[^A-Za-z0-9 _.-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'presentation');

  // ---------- drafts in this browser (IndexedDB) ----------
  const DB_NAME = 'ocued-orie-studio', STORE = 'projects';
  function idb() {
    return new Promise((res, rej) => {
      if (!global.indexedDB) { rej(new Error('This browser cannot keep drafts (IndexedDB is unavailable). Download the PPTX to keep your work.')); return; }
      const r = global.indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id' }); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error || new Error('Could not open the draft store.'));
    });
  }
  async function tx(mode, work) {
    const db = await idb();
    return new Promise((res, rej) => {
      const t = db.transaction(STORE, mode), req = work(t.objectStore(STORE));
      t.oncomplete = () => { db.close(); res(req ? req.result : undefined); };
      t.onerror = () => { db.close(); rej(t.error); }; t.onabort = () => { db.close(); rej(t.error || new Error('Saving was cancelled (storage may be full).')); };
    });
  }
  const Projects = {
    list: () => tx('readonly', s => s.getAll()).then(a => (a || []).sort((x, y) => String(y.updated_at).localeCompare(String(x.updated_at)))),
    get: id => tx('readonly', s => s.get(id)),
    put: p => { p.updated_at = new Date().toISOString(); return tx('readwrite', s => s.put(p)); },
    del: id => tx('readwrite', s => s.delete(id)),
  };

  // ---------- helpers that need a browser ----------
  function downloadBlob(name, blob) {
    const a = global.document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    global.document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function readFile(file, as) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error || new Error('Could not read the file.')); as === 'url' ? r.readAsDataURL(file) : r.readAsArrayBuffer(file); });
  }
  const b64ToBytes = b => { const s = atob(b); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; };
  const bytesToB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const dataUrlBytes = u => b64ToBytes(String(u).split(',')[1] || '');
  function loadImage(src) { return new Promise((res, rej) => { const im = new global.Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Image could not be loaded.')); im.src = src; }); }

  // PDF text, read in this browser with PDF.js (pinned version, loaded only when a PDF is chosen).
  let pdfjs = null;
  async function pdfText(file, onPage) {
    if (!pdfjs) {
      // The site's CSP allows no blob: or cross-origin workers, so PDF.js runs on the page itself: load its worker
      // module here and hand it over (PDF.js then never tries to start a Worker).
      const worker = await import(/* webpackIgnore: true */ PDFJS + 'pdf.worker.min.mjs');
      if (!global.pdfjsWorker && worker && worker.WorkerMessageHandler) global.pdfjsWorker = { WorkerMessageHandler: worker.WorkerMessageHandler };
      pdfjs = await import(/* webpackIgnore: true */ PDFJS + 'pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
    }
    const data = new Uint8Array(await readFile(file));
    const doc = await pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true, useSystemFonts: false }).promise;
    const out = []; const pages = Math.min(doc.numPages, 150);
    for (let i = 1; i <= pages; i++) {
      const page = await doc.getPage(i); const tc = await page.getTextContent();
      out.push(tc.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').trim());
      if (onPage) onPage(i, pages);
      if (out.join('\n').length > 60000) break;
    }
    return { text: out.join('\n\n').slice(0, 60000), pages: doc.numPages };
  }

  // ---------- charts from the presenter's own data (never from AI) ----------
  function parseChartRows(text) {
    const rows = [], bad = [];
    for (const l of lines(text)) {
      const m = l.match(/^(.+?)[,\t:;]\s*(-?\d+(?:\.\d+)?)\s*$/);
      if (m) rows.push([m[1].trim().slice(0, 40), Number(m[2])]); else bad.push(l);
    }
    return { rows: rows.slice(0, 20), bad };
  }
  function chartPng(chart) {
    const W = 1200, H = 720, cv = global.document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d'); if (!c) throw new Error('This browser cannot draw charts.');
    c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
    c.fillStyle = BRAND.navy; c.font = 'bold 34px Arial, sans-serif'; c.textAlign = 'center'; c.fillText(chart.title || '', W / 2, 52, W - 80);
    const rows = chart.rows || []; const vals = rows.map(r => r[1]);
    if (chart.type === 'pie') {
      const total = vals.reduce((s, v) => s + Math.max(0, v), 0) || 1; let a = -Math.PI / 2; const cx = 420, cy = 390, r = 260;
      rows.forEach(([lab, v], i) => {
        const sweep = Math.max(0, v) / total * Math.PI * 2; c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, r, a, a + sweep); c.closePath();
        c.fillStyle = CHART_COLOURS[i % CHART_COLOURS.length]; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 3; c.stroke(); a += sweep;
        c.fillRect(760, 150 + i * 46, 28, 28); c.fillStyle = BRAND.ink; c.font = '24px Arial, sans-serif'; c.textAlign = 'left';
        c.fillText(`${lab} — ${v} (${(Math.max(0, v) / total * 100).toFixed(1)}%)`, 800, 172 + i * 46, 380);
      });
    } else {
      const L = 110, R = W - 50, T = 100, B = H - 110; const max = Math.max(0, ...vals), min = Math.min(0, ...vals); const span = (max - min) || 1;
      const y = v => B - (v - min) / span * (B - T);
      c.strokeStyle = BRAND.line; c.lineWidth = 1; c.fillStyle = BRAND.muted; c.font = '20px Arial, sans-serif'; c.textAlign = 'right';
      for (let k = 0; k <= 5; k++) { const v = min + span * k / 5; c.beginPath(); c.moveTo(L, y(v)); c.lineTo(R, y(v)); c.stroke(); c.fillText(String(+v.toPrecision(4)), L - 12, y(v) + 7); }
      c.strokeStyle = BRAND.ink; c.lineWidth = 2; c.beginPath(); c.moveTo(L, T); c.lineTo(L, B); c.lineTo(R, B); c.stroke();
      const step = (R - L) / Math.max(rows.length, 1);
      c.textAlign = 'center';
      rows.forEach(([lab, v], i) => {
        const x = L + step * i + step / 2;
        c.fillStyle = BRAND.ink; c.font = '20px Arial, sans-serif'; c.fillText(lab, x, B + 32, step - 6);
        if (chart.type !== 'line') { c.fillStyle = CHART_COLOURS[0]; const top = y(Math.max(v, 0)), bot = y(Math.min(v, 0)); c.fillRect(x - step * 0.32, top, step * 0.64, Math.max(1, bot - top)); }
        c.fillStyle = BRAND.navy; c.font = 'bold 20px Arial, sans-serif'; c.fillText(String(v), x, y(v) - 10);
      });
      if (chart.type === 'line') {
        c.strokeStyle = CHART_COLOURS[0]; c.lineWidth = 5; c.beginPath();
        rows.forEach(([, v], i) => { const x = L + step * i + step / 2; i ? c.lineTo(x, y(v)) : c.moveTo(x, y(v)); }); c.stroke();
        rows.forEach(([, v], i) => { const x = L + step * i + step / 2; c.beginPath(); c.arc(x, y(v), 8, 0, Math.PI * 2); c.fillStyle = BRAND.navy; c.fill(); });
      }
      if (chart.yLabel) { c.save(); c.translate(32, (T + B) / 2); c.rotate(-Math.PI / 2); c.fillStyle = BRAND.muted; c.font = '22px Arial, sans-serif'; c.fillText(chart.yLabel, 0, 0); c.restore(); }
    }
    c.fillStyle = BRAND.muted; c.font = 'italic 18px Arial, sans-serif'; c.textAlign = 'left'; c.fillText('Data entered by the presenter', 30, H - 24);
    return { dataUrl: cv.toDataURL('image/png'), w: W, h: H };
  }

  // ---------- slide renderer (preview and video share it) ----------
  function wrap(c, text, maxW) {
    const out = []; let line = '';
    for (const w of words(text)) { const t = line ? line + ' ' + w : w; if (c.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
    if (line) out.push(line); return out;
  }
  const ease = t => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(1 - t, 3));
  // t = seconds into this slide; dur = slide length. Elements build in one after another (the "animation").
  function drawSlide(c, s, deck, i, total, t, dur, assets, caption) {
    const dark = s.layout === 'title' || s.layout === 'section';
    c.globalAlpha = 1; c.fillStyle = dark ? BRAND.navy : BRAND.white; c.fillRect(0, 0, VW, VH);
    const M = 64, build = Math.min(dur * 0.55, 1.2 + 0.9 * 8);
    const items = s.layout === 'two_column' ? [...(s.left && s.left.length ? s.left : s.bullets || []), ...(s.right || [])] : s.layout === 'references' ? (deck.references || []).map(r => `[${r.id}] ${r.citation}`) : (s.bullets || []);
    const per = items.length ? Math.min(0.9, (build - 0.6) / items.length) : 0;
    const appear = k => ease((t - 0.6 - k * per) / 0.5);
    const titleA = ease(t / 0.5);
    c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    if (dark) {
      if (s.layout === 'title' && assets.logoRev) { c.globalAlpha = titleA; const lw = 300, lh = lw * assets.logoRev.height / assets.logoRev.width; c.drawImage(assets.logoRev, M, 46, lw, lh); }
      c.globalAlpha = titleA; c.fillStyle = BRAND.white; c.font = `bold ${s.layout === 'title' ? 50 : 44}px Arial, sans-serif`;
      const tl = wrap(c, s.title, VW - 2 * M); const baseY = s.layout === 'title' ? 390 - (tl.length - 1) * 58 : 330;
      tl.slice(0, 3).forEach((l, k) => c.fillText(l, M, baseY + k * 58 + (1 - titleA) * 20));
      c.fillStyle = BRAND.teal; c.fillRect(M + 2, baseY + Math.min(tl.length, 3) * 58 - 30, 150 * ease((t - 0.3) / 0.6), 6);
      const sub = s.layout === 'title' ? [s.subtitle || deck.subtitle, deck.byline].filter(Boolean) : (s.bullets || []).slice(0, 2);
      sub.forEach((l, k) => { c.globalAlpha = ease((t - 0.7 - k * 0.3) / 0.5); c.fillStyle = k && s.layout === 'title' ? BRAND.white : BRAND.teal; c.font = `${k && s.layout === 'title' ? 20 : 26}px Arial, sans-serif`; c.fillText(l, M, baseY + Math.min(tl.length, 3) * 58 + 22 + k * 38, VW - 2 * M); });
      c.globalAlpha = 1; if (s.layout === 'title') { c.fillStyle = BRAND.teal; c.fillRect(0, VH - 16, VW, 16); }
    } else {
      c.globalAlpha = titleA; c.fillStyle = BRAND.navy; c.font = `bold ${s.title.length > 60 ? 32 : 38}px Arial, sans-serif`;
      wrap(c, s.title, VW - 2 * M - 120).slice(0, 2).forEach((l, k, arr) => c.fillText(l, M, 96 - (arr.length - 1 - k) * 42));
      c.fillStyle = BRAND.teal; c.fillRect(M + 2, 118, 110 * ease((t - 0.2) / 0.5), 5);
      const top = 168, img = assets.images[i];
      const colW = s.layout === 'two_column' && !img ? (VW - 2 * M - 40) / 2 : img && items.length ? (VW - 2 * M) * 0.48 : VW - 2 * M;
      const size = s.layout === 'references' ? (items.length > 10 ? 15 : 18) : items.join(' ').length > 500 || items.length > 6 ? 22 : 26;
      c.font = `${size}px Arial, sans-serif`;
      let y = top, x = M; const nLeft = s.layout === 'two_column' ? ((s.left && s.left.length ? s.left : s.bullets || []).length) : items.length;
      items.forEach((b, k) => {
        if (s.layout === 'two_column' && k === nLeft) { x = M + colW + 40; y = top; }
        const a = appear(k); c.globalAlpha = a;
        const dx = (1 - a) * 24; const ls = wrap(c, b, colW - 34);
        if (s.layout !== 'references') { c.fillStyle = BRAND.teal; c.beginPath(); c.arc(x + 8 + dx, y - size * 0.32, 5, 0, Math.PI * 2); c.fill(); }
        c.fillStyle = BRAND.ink; ls.forEach((l, j) => c.fillText(l, x + (s.layout === 'references' ? 0 : 26) + dx, y + j * size * 1.3));
        y += ls.length * size * 1.3 + size * 0.55;
      });
      if (s.layout === 'two_column' && !img) { c.globalAlpha = 1; c.fillStyle = BRAND.line; c.fillRect(M + colW + 18, top - 20, 2, VH - top - 80); }
      if (img) {
        c.globalAlpha = ease((t - 0.5) / 0.7);
        const bx = items.length ? M + colW + 30 : M, bw = items.length ? VW - 2 * M - colW - 30 : VW - 2 * M, bh = VH - top - 100;
        const r = Math.min(bw / img.width, bh / img.height), w = img.width * r, h = img.height * r;
        c.drawImage(img, bx + (bw - w) / 2, top - 20 + (bh - h) / 2, w, h);
      }
      c.globalAlpha = 1; c.fillStyle = BRAND.muted; c.font = '14px Arial, sans-serif';
      if ((s.sources || []).length) c.fillText('Sources: ' + s.sources.join(', '), M, VH - 30);
      c.textAlign = 'right'; c.fillText(`${i + 1} / ${total}`, VW - M - 150, VH - 30); c.textAlign = 'left';
      if (assets.logo) { const lw = 120, lh = lw * assets.logo.height / assets.logo.width; c.drawImage(assets.logo, VW - M - lw, VH - 26 - lh, lw, lh); }
    }
    if (caption) {
      c.globalAlpha = 0.88; c.fillStyle = BRAND.navy; c.font = '26px Arial, sans-serif';
      const cl = wrap(c, caption, VW - 200).slice(0, 2); const bh = 22 + cl.length * 34;
      c.fillRect(80, VH - 70 - bh, VW - 160, bh); c.globalAlpha = 1; c.fillStyle = BRAND.white; c.textAlign = 'center';
      cl.forEach((l, k) => c.fillText(l, VW / 2, VH - 70 - bh + 40 + k * 34)); c.textAlign = 'left';
    }
    c.globalAlpha = 1;
  }

  // Timings: narration length, otherwise reading speed of the notes (about 150 words a minute).
  function plan(deck, audio) {
    let at = 0;
    return deck.slides.map((s, i) => {
      const a = audio && audio[i];
      const said = s.notes || [s.title, ...(s.bullets || [])].join('. ');
      const dur = a ? a.duration + 0.9 : Math.max(5, Math.min(45, words(said).length / 2.5 + 1.5));
      const chunks = []; const ws = words(s.notes || '');
      for (let k = 0; k < ws.length; k += 12) chunks.push(ws.slice(k, k + 12).join(' '));
      const seg = { start: at, dur, captions: chunks.map((text, k) => ({ text, start: at + 0.4 + (dur - 0.8) * k / Math.max(chunks.length, 1), end: at + 0.4 + (dur - 0.8) * (k + 1) / Math.max(chunks.length, 1) })) };
      at += dur; return seg;
    });
  }
  const vttTime = s => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = (s % 60).toFixed(3); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${sec.padStart(6, '0')}`; };
  function vtt(segments) {
    return 'WEBVTT\n\n' + segments.flatMap(s => s.captions).map((c, k) => `${k + 1}\n${vttTime(c.start)} --> ${vttTime(c.end)}\n${c.text}\n`).join('\n');
  }
  function pickMime() {
    const MR = global.MediaRecorder; if (!MR) return null;
    for (const m of ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']) {
      try { if (MR.isTypeSupported(m)) return m; } catch (_) { /* next */ }
    }
    return null;
  }
  async function loadAssets(project) {
    const logo = await loadImage('assets/brand/ocued-logo-horizontal-web.png').catch(() => null);
    const logoRev = await loadImage('assets/brand/ocued-logo-horizontal-reversed-web.png').catch(() => null);
    const images = await Promise.all(project.deck.slides.map(s => (s.image && s.image.dataUrl ? loadImage(s.image.dataUrl).catch(() => null) : null)));
    return { logo, logoRev, images };
  }

  // ---------- the council, run step by step from the page ----------
  async function councilStatus(kit) { return kit.fn('orie-ai', { action: 'status' }); }
  function readyProviders(st) {
    return ORDER.filter(id => { const p = (st.providers || []).find(x => x.id === id); return p && p.configured && ((st.used_today || {})[id] || 0) < st.daily_limit; });
  }
  async function runCouncil(kit, task, input, onStep) {
    const st = await councilStatus(kit);
    if (!st.enabled) throw new Error('The AI Council is switched off. See "How to switch it on" in the AI Council section.');
    const priv = isPrivate(task, input);
    const permitted = priv ? 'workers_ai' : 'gemini';
    const ready = readyProviders(st).filter(p => p === permitted);
    if (!ready.length) throw new Error(priv ? 'This uses private material (an attached PDF, or a thesis-defence or case presentation), so only Cloudflare AI may be used, and it is not available right now (not set up, or today\'s free limit is used). Nothing was sent.' : 'No free AI is available right now (no keys added, or today\'s free limits are used). Try again tomorrow.');
    const call = (provider, stage, extra) => kit.fn('orie-ai', { action: 'run', ai_opt_in: true, task, stage, provider, input: Object.assign({}, input, extra || {}) });
    const drafts = [];
    // Each data class has one permitted AI, so that AI drafts twice from two different angles; then it merges them.
    const members = ready.length === 1 ? [[ready[0], 0], [ready[0], 1]] : ready.map((p, i) => [p, i]);
    await Promise.all(members.map(async ([p, i]) => {
      onStep(p, 'draft', 'working', null, i);
      try { const r = await call(p, 'draft', { member: i }); drafts.push(Object.assign({ provider: p, member: i }, r)); onStep(p, 'draft', 'ok', r, i); }
      catch (e) { onStep(p, 'draft', 'error', e, i); }
    }));
    if (!drafts.length) throw new Error('None of the AIs could draft this time (free limits or errors, listed above). Nothing was changed.');
    drafts.sort((a, b) => ORDER.indexOf(a.provider) - ORDER.indexOf(b.provider));
    let final = null;
    if (drafts.length === 1) { final = drafts[0]; onStep(final.provider, 'synthesize', 'skipped'); }
    else {
      for (const p of ready) {
        onStep(p, 'synthesize', 'working');
        try {
          const label = d => NAME[d.provider] + (members.length > ready.length ? ' (angle ' + (d.member + 1) + ')' : '');
          const payload = task === 'presentation' ? { drafts: drafts.map(d => ({ provider: label(d), deck: d.deck })) } : { drafts: drafts.map(d => ({ provider: label(d), ideas: d.ideas })) };
          final = Object.assign({ provider: p }, await call(p, 'synthesize', payload)); onStep(p, 'synthesize', 'ok', final); break;
        } catch (e) { onStep(p, 'synthesize', 'error', e); }
      }
      if (!final) { final = drafts[0]; onStep(final.provider, 'synthesize', 'fallback'); }
    }
    let review = null, reviewer = null;
    if (task === 'presentation') {
      for (const p of [...ready.filter(x => x !== final.provider), final.provider]) {
        onStep(p, 'review', 'working');
        try { const r = await call(p, 'review', { deck: final.deck }); review = r.review; reviewer = p; onStep(p, 'review', 'ok', r); break; }
        catch (e) { onStep(p, 'review', 'error', e); }
      }
    }
    return { drafts, final, review, reviewer, contributors: [...new Set(drafts.map(d => d.provider))] };
  }

  // Real records from ORIE's literature search (PubMed / Europe PMC); a search result is not verification.
  async function findSources(kit, topic) {
    const data = await kit.fn('orie-literature', { action: 'search', query: { kind: 'topic', q: topic.slice(0, 300), limit: 10 }, providers: ['pubmed', 'europepmc'] });
    const ids = data.cached ? ((data.search && data.search.publication_ids) || []) : [...new Set((data.groups || []).flatMap(g => g.publication_ids || []))];
    const abstracts = new Map();
    for (const g of data.groups || []) for (const r of g.records || []) { const m = r.metadata || {}; const id = (g.publication_ids || [])[0]; if (id && m.abstract && !abstracts.has(id)) abstracts.set(id, m.abstract); }
    if (!ids.length) return [];
    const pubs = await kit.q(kit.client.from('orie_publications').select('id,doi,pmid,title,first_author,journal,year').in('id', ids.slice(0, 20)));
    const order = new Map(ids.map((id, i) => [id, i])); pubs.sort((a, b) => order.get(a.id) - order.get(b.id));
    return pubs.filter(p => p.title).slice(0, 12).map(p => ({
      citation: [p.first_author ? p.first_author + ' et al' : null, p.title, p.journal, p.year].filter(Boolean).join('. ') + '.',
      doi: p.doi || null, pmid: p.pmid || null,
      url: p.doi ? 'https://doi.org/' + p.doi : p.pmid ? 'https://pubmed.ncbi.nlm.nih.gov/' + p.pmid + '/' : null,
      abstract: (abstracts.get(p.id) || '').slice(0, 900) || null, publication_id: p.id,
    }));
  }

  // ---------- AI Council section ----------
  async function renderCouncil(kit) {
    const { h, panel, field, status, setMsg, table, badge } = kit;
    let st = null, stErr = null;
    try { st = await councilStatus(kit); } catch (e) { stErr = e; }
    const statusPanel = stErr
      ? panel('AI Council status', h('p', { class: 'notice' }, /not deployed/.test(stErr.message) ? 'The orie-ai function is not deployed yet. Follow docs/orie/AI_COUNCIL.md (staging first).' : stErr.message))
      : panel('AI Council status',
        h('p', null, st.enabled ? badge('Switched on', 'ok') : badge('Switched off (default)', 'none'), ' ', `Daily ORIE ceiling per AI: ${st.daily_limit} calls (on top of each provider's own free limit).`),
        table(['AI (free tier)', 'Model', 'Ready', 'Used today'], (st.providers || []).map(p => h('tr', null, h('td', null, p.label), h('td', null, p.model || '—'),
          h('td', null, p.configured ? badge('Ready', 'ok') : badge(p.problem || 'Not set up', 'none')), h('td', null, `${(st.used_today || {})[p.id] || 0} / ${st.daily_limit}`)))),
        h('p', { class: 'hint' }, st.rules || ''));
    const msg = status(), out = h('div', { class: 'item-list' }), steps = h('ul', { class: 'hint' });
    const topic = h('input', { name: 'topic', maxlength: 300, placeholder: 'e.g. myopia progression control in Indian schoolchildren' });
    const useLit = h('input', { type: 'checkbox', name: 'lit', checked: true });
    const go = h('button', { type: 'button', class: 'btn' }, 'Ask the AI Council for research ideas');
    go.addEventListener('click', kit.action(go, msg, async () => {
      const t = topic.value.trim(); if (t.length < 3) throw new Error('Type a research area in the box above first, e.g. "myopia in schoolchildren".');
      kit.clear(out); kit.clear(steps);
      const step = (label) => { const li = h('li', null, label); steps.appendChild(li); return li; };
      let sources = [];
      if (useLit.checked) { const s = step('ORIE literature search (PubMed, Europe PMC)…'); try { sources = await findSources(kit, t); s.textContent = `ORIE literature search: ${sources.length} records found.`; } catch (e) { s.textContent = 'Literature search failed: ' + e.message + ' (continuing without sources).'; } }
      const lis = {};
      const res = await runCouncil(kit, 'ideas', { topic: t, sources }, (p, stage, state, r, m) => {
        const key = p + stage + (m == null ? '' : m); if (!lis[key]) lis[key] = step('');
        lis[key].textContent = `${NAME[p]}${m != null && m > 0 ? ' (second angle)' : ''} — ${stage === 'draft' ? 'ideas' : 'merging'}: ${state === 'working' ? 'working…' : state === 'ok' ? 'done' : state === 'error' ? 'not available (' + (r && r.message) + ')' : state}`;
      });
      const ideas = res.final.ideas || [];
      ideas.forEach(x => out.appendChild(h('article', { class: 'item' }, h('div', null,
        h('strong', null, x.title), x.question ? h('p', null, x.question) : null,
        h('div', { class: 'muted' }, [x.design, x.feasibility].filter(Boolean).join(' · ')),
        x.why ? h('p', { class: 'hint' }, x.why) : null,
        x.sources && x.sources.length ? h('p', { class: 'hint' }, 'Supporting records: ', x.sources.map(id => { const s = sources[Number(id.slice(1)) - 1]; return s ? h('span', null, `[${id}] `, kit.link(s.url, s.citation), ' ') : null; })) : null))));
      out.appendChild(h('details', null, h('summary', null, `Each AI's own ideas (${res.drafts.length} AIs)`),
        res.drafts.map(d => h('div', null, h('h5', null, NAME[d.provider]), h('ul', null, (d.ideas || []).map(x => h('li', null, x.title)))))));
      return `${ideas.length} ideas from ${res.contributors.map(p => NAME[p]).join(', ')}. These are AI suggestions: check novelty and feasibility before using one.`;
    }));
    return h('div', null, statusPanel,
      panel('Research ideas from several AIs',
        h('p', { class: 'muted' }, 'Every available free AI suggests ideas on its own, from a different angle; then one AI merges them and notes where they agreed. ORIE gives them real literature records so they do not invent references.'),
        h('div', { class: 'form-grid' }, field('Research area', topic)),
        h('label', { class: 'check' }, useLit, ' Use ORIE literature search for real references'),
        h('p', { class: 'hint' }, 'The topic and published literature records go only to Gemini. Do not type student names, unpublished work or patient details.'),
        h('div', { class: 'row-actions' }, go), msg, steps, out),
      panel('How to switch it on (zero cost)',
        h('ol', null,
          h('li', null, 'Create two free keys (no payment method): Google AI Studio (Gemini, used for public material only) and a Cloudflare API token with Workers AI permission (used for everything private: thesis text, statistics, PDFs).'),
          h('li', null, 'In Supabase (staging first) → Edge Functions → Secrets, add ORIE_GEMINI_API_KEY, ORIE_CLOUDFLARE_AI_TOKEN and ORIE_CLOUDFLARE_ACCOUNT_ID.'),
          h('li', null, 'Set ORIE_AI_ENABLED=on. Never paste keys into this website, chat or GitHub.'),
          h('li', null, 'Never add billing to these accounts. Without billing, a used-up free limit simply pauses that AI until the next day.')),
        h('p', { class: 'hint' }, 'Rules: AI drafts; people verify, approve and publish. Statistics are calculated by code, never by AI. References are verified only under ORIE-RVP-001.')));
  }

  // ---------- Presentation Studio section ----------
  async function renderStudio(kit) {
    const { h, clear, panel, field, select, status, setMsg, badge } = kit;
    const S = kit.state.studio || (kit.state.studio = { project: null });
    const root = h('div');
    const msg = status();
    let saveTimer = null;
    const save = () => { if (!S.project) return; clearTimeout(saveTimer); saveTimer = setTimeout(() => Projects.put(S.project).catch(e => setMsg(msg, 'error', e.message)), 500); };

    function newProject(input, deck, extra) {
      return Object.assign({ id: uid(), name: (deck && deck.title) || input.topic || 'Untitled presentation', created_at: new Date().toISOString(), input,
        deck: deck || { title: input.topic || 'Untitled presentation', subtitle: '', byline: 'OcuEd', slides: [] }, sources: [], review: null, warnings: [], contributors: [] }, extra || {});
    }

    // 1. start: topic or PDF
    function startPanel() {
      const f = {
        topic: h('input', { name: 'topic', maxlength: 300, placeholder: 'e.g. Management of primary angle-closure glaucoma' }),
        pdf: h('input', { type: 'file', name: 'pdf', accept: 'application/pdf,.pdf' }),
        audience: select('audience', AUDIENCES, 'residents_teaching'),
        count: h('input', { type: 'number', name: 'count', min: 5, max: 25, value: '12' }),
        instructions: h('textarea', { name: 'instructions', rows: 2, maxlength: 1000, placeholder: 'Optional: what to emphasise, what to leave out, the time available…' }),
        lit: h('input', { type: 'checkbox', name: 'lit', checked: true }),
      };
      const pmsg = status(), steps = h('ul', { class: 'hint' });
      const go = h('button', { type: 'button', class: 'btn' }, 'Create with the AI Council');
      const blank = h('button', { type: 'button', class: 'btn ghost' }, 'Start a blank presentation (no AI)');
      blank.addEventListener('click', kit.action(blank, pmsg, async () => {
        const t = f.topic.value.trim() || 'Untitled presentation';
        S.project = newProject({ topic: t, audience: f.audience.value }, { title: t, subtitle: AUDIENCES.find(a => a[0] === f.audience.value)[1], byline: 'OcuEd', slides: [
          { layout: 'title', title: t, bullets: [], notes: '' }, { layout: 'bullets', title: 'Introduction', bullets: ['First point'], notes: '' }, { layout: 'summary', title: 'Summary', bullets: ['Key message'], notes: '' }] });
        await Projects.put(S.project).catch(() => {}); draw(); return 'Blank presentation created. Edit the slides below.';
      }));
      go.addEventListener('click', kit.action(go, pmsg, async () => {
        const topic = f.topic.value.trim(); const file = f.pdf.files && f.pdf.files[0];
        if (topic.length < 3 && !file) throw new Error('Type a topic or choose a PDF.');
        clear(steps); const step = t => { const li = h('li', null, t); steps.appendChild(li); return li; };
        const logOf = () => [...steps.children].map(li => li.textContent);
        let text = '', pdfInfo = null;
        if (file) {
          if (file.size > 40 * 1024 * 1024) throw new Error('The PDF is larger than 40 MB.');
          const s = step('Reading the PDF in this browser…');
          try { pdfInfo = await pdfText(file, (i, n) => { s.textContent = `Reading the PDF in this browser: page ${i} of ${n}…`; }); text = pdfInfo.text; }
          catch (e) { throw new Error('The PDF could not be read here (' + e.message + '). Try another PDF, or type the topic instead.'); }
          if (text.replace(/\s/g, '').length < 200) throw new Error('This PDF has almost no selectable text (it may be scanned images). Type the topic instead.');
          s.textContent = `PDF read: ${pdfInfo.pages} pages, ${text.length.toLocaleString()} characters (personal e-mails and phone numbers are removed before sending).`;
        }
        let sources = [];
        const litTopic = topic || (text.match(/^.{20,200}$/m) || [''])[0];
        if (f.lit.checked && litTopic) { const s = step('ORIE literature search (PubMed, Europe PMC)…'); try { sources = await findSources(kit, litTopic); s.textContent = `ORIE literature search: ${sources.length} real records to cite.`; } catch (e) { s.textContent = 'Literature search failed: ' + e.message + ' (continuing without sources).'; } }
        const input = { topic: topic || (file ? file.name.replace(/\.pdf$/i, '') : ''), audience: f.audience.value, slide_count: Number(f.count.value) || 12,
          instructions: f.instructions.value.trim(), source_text: text.slice(0, 30000), sources: sources.map(s => ({ citation: s.citation, doi: s.doi, pmid: s.pmid, url: s.url, abstract: s.abstract })) };
        const lis = {};
        const res = await runCouncil(kit, 'presentation', input, (p, stage, state, r, m) => {
          const key = p + stage + (m == null ? '' : m); if (!lis[key]) lis[key] = step('');
          lis[key].textContent = `${NAME[p]}${m != null && m > 0 ? ' (second angle)' : ''} — ${{ draft: 'drafting', synthesize: 'merging the drafts', review: 'checking facts' }[stage]}: ${state === 'working' ? 'working…' : state === 'ok' ? 'done' : state === 'error' ? 'not available (' + (r && r.message) + ')' : state === 'skipped' ? 'only one draft, nothing to merge' : 'used the first draft'}`;
        });
        const deck = res.final.deck;
        deck.byline = 'OcuEd · prepared with the ORIE AI Council';
        if (!deck.slides.some(s => s.layout === 'references') && sources.length) deck.slides.push({ layout: 'references', title: 'References', bullets: [], notes: '', sources: [] });
        S.project = newProject({ topic: input.topic, audience: input.audience, slideCount: input.slide_count, instructions: input.instructions, fromPdf: file ? file.name : null }, deck, {
          sources: sources.map((s, i) => Object.assign({ id: 'S' + (i + 1) }, s)), review: res.review, reviewer: res.reviewer, warnings: res.final.warnings || [], contributors: res.contributors, merger: res.final.provider, log: logOf() });
        await Projects.put(S.project).catch(e => setMsg(msg, 'error', 'Not saved in this browser: ' + e.message));
        draw();
        return `Draft ready: ${deck.slides.length} slides from ${res.contributors.map(p => NAME[p]).join(', ')}${res.reviewer ? '; checked by ' + NAME[res.reviewer] : ''}. Review every slide before presenting.`;
      }));
      return panel('New presentation',
        h('p', { class: 'muted' }, 'Give a topic or a PDF (a paper, guideline or your own notes). Each free AI drafts the deck from its own angle, one merges the drafts, and a different one checks the facts. You then edit, preview and download a PowerPoint or a video.'),
        h('div', { class: 'form-grid' }, field('Topic', f.topic), field('Or a PDF (read in this browser)', f.pdf), field('Audience', f.audience), field('Number of slides', f.count), field('Instructions (optional)', f.instructions)),
        h('label', { class: 'check' }, f.lit, ' Find real references with ORIE literature search'),
        h('p', { class: 'hint' }, 'A topic alone goes to Gemini and Cloudflare AI. An attached PDF, a thesis defence or a case presentation goes only to Cloudflare AI. Do not use files with patient details.'),
        h('div', { class: 'row-actions' }, go, blank), pmsg, steps);
    }

    // 2. saved drafts
    async function draftsPanel() {
      let list = [];
      try { list = await Projects.list(); } catch (e) { return panel('Saved drafts (this browser)', h('p', { class: 'muted' }, e.message)); }
      const dmsg = status();
      return panel('Saved drafts (this browser)', list.length ? h('div', { class: 'item-list' }, list.slice(0, 30).map(p => {
        const open = h('button', { type: 'button', class: 'btn small' }, 'Open'), del = h('button', { type: 'button', class: 'btn small ghost' }, 'Delete');
        open.addEventListener('click', kit.action(open, dmsg, async () => { S.project = await Projects.get(p.id); draw(); return 'Opened.'; }));
        del.addEventListener('click', kit.action(del, dmsg, async () => { if (!kit.confirm(`Delete the draft "${p.name}" from this browser? This cannot be undone.`)) return false; await Projects.del(p.id); if (S.project && S.project.id === p.id) S.project = null; draw(); return 'Deleted.'; }));
        return h('article', { class: 'item' }, h('div', null, h('strong', null, p.name), h('div', { class: 'muted' }, `${(p.deck && p.deck.slides || []).length} slides · saved ${kit.fmt(p.updated_at)}`)), h('div', { class: 'row-actions' }, open, del));
      })) : h('div', { class: 'empty' }, 'No drafts yet. Drafts stay in this browser only; download the PPTX to keep a copy.'), dmsg);
    }

    // 3. editor
    function slideCard(s, i) {
      const P = S.project, n = P.deck.slides.length;
      const issues = (P.review && P.review.issues || []).filter(x => x.slide === i + 1);
      const title = h('input', { value: s.title, maxlength: 300 });
      const layout = select('layout', LAYOUTS, s.layout);
      const bullets = h('textarea', { rows: 4, maxlength: 3000 }, (s.layout === 'two_column' && s.left && s.left.length ? s.left : s.bullets || []).join('\n'));
      const right = h('textarea', { rows: 3, maxlength: 2000 }, (s.right || []).join('\n'));
      const notes = h('textarea', { rows: 3, maxlength: 3000 }, s.notes || '');
      const sync = () => {
        s.title = title.value.trim() || `Slide ${i + 1}`; s.layout = layout.value;
        if (s.layout === 'two_column') { s.left = lines(bullets.value); s.right = lines(right.value); s.bullets = []; } else { s.bullets = lines(bullets.value); }
        s.notes = notes.value.trim(); save();
      };
      [title, bullets, right, notes].forEach(el => el.addEventListener('input', sync));
      layout.addEventListener('change', () => { sync(); draw(); });
      const cmsg = status();
      const btn = (label, fnc, ghost) => { const b = h('button', { type: 'button', class: 'btn small' + (ghost === false ? '' : ' ghost') }, label); b.addEventListener('click', kit.action(b, cmsg, fnc)); return b; };
      const img = h('input', { type: 'file', accept: 'image/png,image/jpeg' });
      img.addEventListener('change', kit.action(null, cmsg, async () => {
        const file = img.files && img.files[0]; if (!file) return false;
        if (file.size > 8 * 1024 * 1024) throw new Error('Images up to 8 MB.');
        const url = await readFile(file, 'url'); if (!/^data:image\/(png|jpeg);base64,/.test(url)) throw new Error('Only PNG or JPEG images.');
        const im = await loadImage(url); s.image = { dataUrl: url, w: im.width, h: im.height, alt: file.name.replace(/\.[a-z]+$/i, ''), caption: '' }; save(); draw(); return 'Image added.';
      }));
      const chartBox = h('div', { class: 'stack', style: 'display:none' });
      const chartType = select('chart_type', [['bar', 'Bar chart'], ['line', 'Line chart'], ['pie', 'Pie chart']], 'bar');
      const chartTitle = h('input', { maxlength: 120, placeholder: 'Chart title' });
      const chartY = h('input', { maxlength: 60, placeholder: 'Y-axis label (optional)' });
      const chartData = h('textarea', { rows: 4, placeholder: 'One row per line: label, value\nControl, 12.4\nTreated, 18.9' });
      chartBox.append(h('div', { class: 'form-grid' }, field('Type', chartType), field('Title', chartTitle), field('Y-axis label', chartY), field('Your data (label, number)', chartData)),
        h('div', { class: 'row-actions' }, btn('Make chart from this data', async () => {
          const { rows, bad } = parseChartRows(chartData.value);
          if (rows.length < 2) throw new Error('Enter at least two rows as "label, number".');
          if (bad.length) throw new Error(`These lines are not "label, number": ${bad.slice(0, 3).join(' | ')}`);
          const chart = { type: chartType.value, title: chartTitle.value.trim(), yLabel: chartY.value.trim(), rows };
          const png = chartPng(chart);
          s.chart = chart; s.image = { dataUrl: png.dataUrl, w: png.w, h: png.h, alt: chart.title || 'Chart', caption: 'Data entered by the presenter' }; save(); draw(); return 'Chart added to the slide.';
        }, false)), h('p', { class: 'hint' }, 'Charts use only the numbers you type. The AI never supplies chart values.'));
      const audio = h('input', { type: 'file', accept: 'audio/*' });
      audio.addEventListener('change', kit.action(null, cmsg, async () => {
        const file = audio.files && audio.files[0]; if (!file) return false;
        if (file.size > 15 * 1024 * 1024) throw new Error('Narration files up to 15 MB per slide.');
        s.narration = { b64: bytesToB64(new Uint8Array(await readFile(file))), mime: file.type || 'audio/mpeg', name: file.name, source: 'upload' }; save(); draw(); return 'Narration attached to this slide.';
      }));
      return h('article', { class: 'item', dataset: { slide: String(i + 1) } },
        h('div', { class: 'stack' },
          h('div', { class: 'form-grid' }, field(`Slide ${i + 1} title`, title), field('Layout', layout)),
          s.layout === 'references' ? h('p', { class: 'hint' }, 'Lists the sources below automatically.')
            : field(s.layout === 'two_column' ? 'Left column (one point per line)' : 'Points (one per line)', bullets),
          s.layout === 'two_column' ? field('Right column (one point per line)', right) : null,
          field('Speaker notes / narration', notes),
          (s.sources || []).length ? h('p', { class: 'hint' }, 'Cites: ' + s.sources.join(', ')) : null,
          s.visual ? h('p', { class: 'hint' }, 'AI suggestion for a visual: ' + s.visual) : null,
          issues.length ? h('ul', { class: 'notice' }, issues.map(x => h('li', null, `${x.severity.toUpperCase()}: ${x.issue}${x.suggestion ? ' — ' + x.suggestion : ''}`))) : null,
          s.image ? h('p', { class: 'muted' }, `${s.chart ? 'Chart' : 'Image'}: ${s.image.alt || 'figure'} `, btn('Remove', async () => { delete s.image; delete s.chart; save(); draw(); return 'Removed.'; })) : null,
          s.narration ? h('p', { class: 'muted' }, `Narration: ${s.narration.source === 'ai' ? 'AI voice' : s.narration.name} `, btn('Remove', async () => { delete s.narration; save(); draw(); return 'Removed.'; })) : null,
          h('div', { class: 'form-grid' }, field('Add an image (PNG/JPEG)', img), field('Narration audio (optional)', audio)),
          chartBox,
          h('div', { class: 'row-actions' },
            btn('Chart from my data', async () => { chartBox.style.display = chartBox.style.display === 'none' ? '' : 'none'; return false; }),
            btn('Move up', async () => { if (i === 0) return false; P.deck.slides.splice(i - 1, 0, P.deck.slides.splice(i, 1)[0]); save(); draw(); return 'Moved.'; }),
            btn('Move down', async () => { if (i >= n - 1) return false; P.deck.slides.splice(i + 1, 0, P.deck.slides.splice(i, 1)[0]); save(); draw(); return 'Moved.'; }),
            btn('Add slide after', async () => { P.deck.slides.splice(i + 1, 0, { layout: 'bullets', title: 'New slide', bullets: [], notes: '' }); save(); draw(); return 'Slide added.'; }),
            btn('Delete slide', async () => { if (n <= 1) throw new Error('A presentation needs at least one slide.'); if (!kit.confirm(`Delete slide ${i + 1}?`)) return false; P.deck.slides.splice(i, 1); save(); draw(); return 'Deleted.'; })),
          cmsg));
    }

    function exportPanel() {
      const P = S.project, emsg = status();
      const pptx = h('button', { type: 'button', class: 'btn' }, 'Download PowerPoint (.pptx)');
      pptx.addEventListener('click', kit.action(pptx, emsg, async () => {
        if (!global.OcuPptx) throw new Error('The PowerPoint writer did not load. Reload the page.');
        const get = async u => { try { const r = await fetch(u); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; } catch (_) { return null; } };
        const [logo, logoReversed] = await Promise.all([get('assets/brand/ocued-logo-horizontal-web.png'), get('assets/brand/ocued-logo-horizontal-reversed-web.png')]);
        const deck = { title: P.deck.title, subtitle: P.deck.subtitle, byline: P.deck.byline, references: P.sources.map(s => ({ id: s.id, citation: s.citation + (s.doi ? ' doi:' + s.doi : s.pmid ? ' PMID: ' + s.pmid : '') })),
          slides: P.deck.slides.map(s => Object.assign({}, s, { image: s.image && s.image.dataUrl ? { data: dataUrlBytes(s.image.dataUrl), w: s.image.w, h: s.image.h, alt: s.image.alt, caption: s.image.caption } : null })) };
        const bytes = global.OcuPptx.build(deck, { logo, logoReversed });
        downloadBlob(safeName(P.deck.title) + '.pptx', new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }));
        return 'PowerPoint downloaded. Text, notes and images are editable in PowerPoint, Google Slides or Keynote.';
      }));
      const preview = h('button', { type: 'button', class: 'btn ghost' }, 'Preview full screen');
      preview.addEventListener('click', kit.action(preview, emsg, async () => { await openPreview(P); return false; }));
      const voiceMode = select('voice', [['captions', 'No voice: timed captions from the notes'], ['ai', 'Free AI voice (Workers AI) for slides without narration'], ['uploaded', 'Only my uploaded narration']], 'captions');
      const showCaptions = h('input', { type: 'checkbox', checked: true });
      const video = h('button', { type: 'button', class: 'btn' }, 'Record video');
      const vtext = h('p', { class: 'hint' });
      video.addEventListener('click', kit.action(video, emsg, async () => {
        const mime = pickMime(); if (!mime) throw new Error('This browser cannot record video. Use Chrome or Edge on a computer or Android, or Safari 14.1+.');
        if (voiceMode.value === 'ai') {
          const todo = P.deck.slides.map((s, i) => [s, i]).filter(([s]) => !s.narration && s.notes);
          for (let k = 0; k < todo.length; k++) {
            const [s, i] = todo[k]; setMsg(emsg, 'info', `Making the AI voice: slide ${i + 1} (${k + 1} of ${todo.length})…`);
            try { const r = await kit.fn('orie-ai', { action: 'speak', ai_opt_in: true, text: s.notes }); s.narration = { b64: r.audio_base64, mime: r.mime, source: 'ai', name: 'AI voice' }; save(); }
            catch (e) { setMsg(emsg, 'error', `AI voice stopped at slide ${i + 1}: ${e.message}. Slides without a voice will use captions.`); await sleep(1500); break; }
          }
        }
        const blob = await recordVideo(P, { mime, captions: showCaptions.checked, useAudio: voiceMode.value !== 'captions', onProgress: (txt) => { vtext.textContent = txt; } });
        const ext = /mp4/.test(mime) ? 'mp4' : 'webm';
        downloadBlob(safeName(P.deck.title) + '.' + ext, blob);
        downloadBlob(safeName(P.deck.title) + '.vtt', new Blob([vtt(plan(P.deck, null))], { type: 'text/vtt' }));
        return `Video downloaded (${ext.toUpperCase()}, ${(blob.size / 1048576).toFixed(1)} MB) with a captions file (.vtt).${ext === 'webm' ? ' WebM plays in Chrome, Edge, Firefox, VLC and YouTube; this browser could not record MP4.' : ''}`;
      }));
      return panel('Preview and download',
        h('div', { class: 'row-actions' }, preview, pptx), emsg,
        h('h5', null, 'Video'),
        h('p', { class: 'muted' }, 'The video plays your slides with animations and records them in this browser, in real time: a 10-minute talk takes about 10 minutes. Keep this tab open and visible until it finishes.'),
        h('div', { class: 'form-grid' }, field('Voice', voiceMode)),
        h('label', { class: 'check' }, showCaptions, ' Show captions on the video'),

        h('div', { class: 'row-actions' }, video), vtext);
    }

    function editorPanels() {
      const P = S.project;
      const deckTitle = h('input', { value: P.deck.title, maxlength: 300 }), sub = h('input', { value: P.deck.subtitle || '', maxlength: 300 }), by = h('input', { value: P.deck.byline || '', maxlength: 200 });
      [deckTitle, sub, by].forEach(el => el.addEventListener('input', () => { P.deck.title = deckTitle.value.trim(); P.deck.subtitle = sub.value.trim(); P.deck.byline = by.value.trim(); P.name = P.deck.title || P.name; save(); }));
      const close = h('button', { type: 'button', class: 'btn small ghost' }, 'Close this presentation');
      close.addEventListener('click', () => { S.project = null; draw(); });
      const warn = [...(P.warnings || [])];
      return [
        panel('Presentation',
          h('p', null, P.contributors && P.contributors.length ? ['Drafted by ', P.contributors.map(p => badge(NAME[p] || p, 'ok')), P.merger ? ` · merged by ${NAME[P.merger]}` : '', P.reviewer ? ` · checked by ${NAME[P.reviewer]}` : ''] : badge('Written by hand', 'none')),
          h('div', { class: 'form-grid' }, field('Title', deckTitle), field('Subtitle', sub), field('Presenter / byline', by)),
          P.review && P.review.overall ? h('p', { class: 'notice' }, 'Reviewer: ' + P.review.overall) : null,
          warn.length ? h('details', null, h('summary', null, `Automatic checks (${warn.length})`), h('ul', { class: 'hint' }, warn.map(w => h('li', null, w)))) : null,
          (P.log || []).length ? h('details', null, h('summary', null, 'How the AI Council worked on this draft'), h('ul', { class: 'hint' }, P.log.map(w => h('li', null, w)))) : null,
          h('p', { class: 'hint' }, 'AI-assisted draft. Check every fact, number and citation before presenting. References come from ORIE literature search and are not verified until checked under ORIE-RVP-001.'),
          h('div', { class: 'row-actions' }, close)),
        P.sources.length ? panel(`Sources (${P.sources.length})`, h('ol', { class: 'hint' }, P.sources.map(s => h('li', null, `[${s.id}] `, kit.link(s.url, s.citation))))) : null,
        exportPanel(),
        panel(`Slides (${P.deck.slides.length})`, h('div', { class: 'item-list' }, P.deck.slides.map(slideCard)), msg),
      ];
    }

    async function draw() {
      clear(root);
      if (S.project) { root.append(...editorPanels().filter(Boolean)); return; }
      root.append(startPanel(), await draftsPanel());
    }
    await draw();
    return root;
  }

  // ---------- full-screen preview ----------
  async function openPreview(P) {
    const d = global.document;
    const assets = await loadAssets(P);
    const audio = null;
    const segs = plan(P.deck, audio);
    const wrapEl = d.createElement('div'); wrapEl.className = 'orie-preview'; wrapEl.setAttribute('role', 'dialog'); wrapEl.setAttribute('aria-label', 'Presentation preview');
    const cv = d.createElement('canvas'); cv.width = VW; cv.height = VH; cv.className = 'orie-preview-canvas';
    const bar = d.createElement('div'); bar.className = 'orie-preview-bar';
    const mk = (t, f) => { const b = d.createElement('button'); b.type = 'button'; b.className = 'btn small'; b.textContent = t; b.addEventListener('click', f); bar.appendChild(b); return b; };
    let i = 0, start = performance.now(), raf = 0, open = true;
    const close = () => { open = false; cancelAnimationFrame(raf); d.removeEventListener('keydown', key); if (d.fullscreenElement) d.exitFullscreen().catch(() => {}); wrapEl.remove(); };
    const go = k => { i = Math.max(0, Math.min(P.deck.slides.length - 1, k)); start = performance.now(); };
    mk('‹ Previous', () => go(i - 1)); mk('Next ›', () => go(i + 1)); mk('Close (Esc)', close);
    const key = e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') go(i + 1); else if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(i - 1); };
    d.addEventListener('keydown', key);
    wrapEl.append(cv, bar); d.body.appendChild(wrapEl);
    if (wrapEl.requestFullscreen) wrapEl.requestFullscreen().catch(() => {});
    const c = cv.getContext('2d');
    const frame = () => { if (!open) return; const t = (performance.now() - start) / 1000; drawSlide(c, P.deck.slides[i], deckFor(P), i, P.deck.slides.length, t, segs[i].dur, assets, null); raf = requestAnimationFrame(frame); };
    frame();
  }
  const deckFor = P => ({ title: P.deck.title, subtitle: P.deck.subtitle, byline: P.deck.byline, references: P.sources.map(s => ({ id: s.id, citation: s.citation })) });

  // ---------- video recording (canvas + optional narration, MediaRecorder) ----------
  async function recordVideo(P, opts) {
    const d = global.document;
    const assets = await loadAssets(P);
    const AC = global.AudioContext || global.webkitAudioContext;
    const ac = opts.useAudio && AC ? new AC() : null;
    const buffers = [];
    if (ac) for (const s of P.deck.slides) {
      if (s.narration && s.narration.b64) { try { buffers.push(await ac.decodeAudioData(b64ToBytes(s.narration.b64).buffer)); } catch (_) { buffers.push(null); } } else buffers.push(null);
    }
    const segs = plan(P.deck, ac ? buffers : null);
    const total = segs.reduce((s, x) => s + x.dur, 0);
    const cv = d.createElement('canvas'); cv.width = VW; cv.height = VH;
    const c = cv.getContext('2d');
    const stream = cv.captureStream(30);
    let dest = null;
    if (ac) { dest = ac.createMediaStreamDestination(); dest.stream.getAudioTracks().forEach(t => stream.addTrack(t)); if (ac.state === 'suspended') await ac.resume(); }
    const rec = new global.MediaRecorder(stream, { mimeType: opts.mime, videoBitsPerSecond: 3_500_000 });
    const chunks = []; rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const done = new Promise(res => { rec.onstop = res; });
    const deck = deckFor(P);
    const t0 = performance.now();
    rec.start(1000);
    if (ac) { const base = ac.currentTime + 0.05; segs.forEach((sg, k) => { const b = buffers[k]; if (!b) return; const src = ac.createBufferSource(); src.buffer = b; src.connect(dest); src.start(base + sg.start + 0.3); }); }
    await new Promise(resolve => {
      const tick = () => {
        const t = (performance.now() - t0) / 1000;
        if (t >= total) { resolve(); return; }
        let k = segs.findIndex(sg => t < sg.start + sg.dur); if (k < 0) k = segs.length - 1;
        const cap = opts.captions ? (segs[k].captions.find(x => t >= x.start && t < x.end) || {}).text : null;
        drawSlide(c, P.deck.slides[k], deck, k, P.deck.slides.length, t - segs[k].start, segs[k].dur, assets, cap);
        if (opts.onProgress) opts.onProgress(`Recording: slide ${k + 1} of ${segs.length} · ${Math.floor(t)} s of ${Math.ceil(total)} s. Keep this tab visible.`);
        setTimeout(tick, 1000 / 30);
      };
      tick();
    });
    rec.stop(); await done;
    stream.getTracks().forEach(t => t.stop()); if (ac) ac.close().catch(() => {});
    if (opts.onProgress) opts.onProgress('Recording finished.');
    return new Blob(chunks, { type: opts.mime.split(';')[0] });
  }

  global.OcuOrieStudio = { renderCouncil, renderStudio, runCouncil, findSources, parseChartRows, plan, vtt, drawSlide, chartPng, pickMime, readyProviders, Projects, PDFJS };
})(typeof window !== 'undefined' ? window : globalThis);
