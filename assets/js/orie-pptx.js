/* OcuEd ORIE Presentation Studio — dependency-free PowerPoint (.pptx) writer.
 * Builds an editable Office Open XML presentation in the browser: real text boxes (not pictures of text),
 * a title placeholder on every slide, speaker notes, slide transitions, images and the OcuEd brand
 * (Navy #0B2D4D, Teal #00A79D, Blue #08A0E9; docs/BRAND.md). No library, no outside service.
 * Element-by-element animations are shown in ORIE's preview and the video export; the PPTX keeps a
 * fade transition between slides.
 * Used by assets/js/orie-studio.js; tested in Node (tests/orie/orie_pptx.test.mjs, opened by python-pptx
 * and rendered by LibreOffice).
 */
(function (global) {
  'use strict';
  let encoder = null;   // created on first use (old test DOMs have no TextEncoder at load time)
  const enc = { encode: s => (encoder || (encoder = new TextEncoder())).encode(s) };
  const xml = v => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // ---------- ZIP (stored, CRC-32) ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const u16 = n => [n & 255, (n >>> 8) & 255];
  const u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  function zip(files) {
    const parts = [], central = []; let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
      const head = [0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)];
      parts.push(new Uint8Array(head), name, data);
      central.push(new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), name);
      offset += head.length + name.length + data.length;
    }
    const cdSize = central.reduce((s, p) => s + p.length, 0);
    const end = new Uint8Array([0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), ...u16(0)]);
    const all = [...parts, ...central, end]; const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0)); let o = 0;
    for (const p of all) { out.set(p, o); o += p.length; }
    return out;
  }

  // ---------- geometry (EMU), brand ----------
  const W = 12192000, H = 6858000, IN = 914400;
  const C = { navy: '0B2D4D', teal: '00A79D', blue: '08A0E9', ink: '203443', muted: '687B88', white: 'FFFFFF', line: 'E1E8EC', bg: 'F4F7F9' };
  const FONT = 'Arial';
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  function run(text, o) {
    o = o || {};
    return `<a:r><a:rPr lang="en-IN" sz="${Math.round((o.size || 20) * 100)}"${o.bold ? ' b="1"' : ''}${o.italic ? ' i="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${o.color || C.ink}"/></a:solidFill><a:latin typeface="${FONT}"/><a:cs typeface="${FONT}"/></a:rPr><a:t>${xml(text)}</a:t></a:r>`;
  }
  function para(text, o) {
    o = o || {};
    const bullet = o.bullet ? `<a:buClr><a:srgbClr val="${C.teal}"/></a:buClr><a:buFont typeface="${FONT}"/><a:buChar char="•"/>` : (o.number ? `<a:buClr><a:srgbClr val="${C.teal}"/></a:buClr><a:buFont typeface="${FONT}"/><a:buAutoNum type="arabicPeriod"/>` : '<a:buNone/>');
    const ind = (o.bullet || o.number) ? ' marL="342900" indent="-342900"' : '';
    return `<a:p><a:pPr${ind} algn="${o.align || 'l'}"><a:lnSpc><a:spcPct val="${o.line || 100000}"/></a:lnSpc><a:spcBef><a:spcPts val="${o.before ?? 600}"/></a:spcBef>${bullet}</a:pPr>${run(text, o)}</a:p>`;
  }
  let shapeId = 10;
  const xfrm = (x, y, w, h) => `<a:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.round(w)}" cy="${Math.round(h)}"/></a:xfrm>`;
  function textBox(name, x, y, w, h, paras, o) {
    o = o || {};
    const id = ++shapeId;
    const ph = o.title ? '<p:nvPr><p:ph type="title"/></p:nvPr>' : '<p:nvPr/>';
    const lock = o.title ? '<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>' : '<p:cNvSpPr txBox="1"/>';
    return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xml(name)} ${id}"/>${lock}${ph}</p:nvSpPr><p:spPr>${xfrm(x, y, w, h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
      `<p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="${o.anchor || 't'}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paras.join('') || '<a:p><a:endParaRPr lang="en-IN"/></a:p>'}</p:txBody></p:sp>`;
  }
  function rect(name, x, y, w, h, color) {
    const id = ++shapeId;
    return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xml(name)} ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(x, y, w, h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-IN"/></a:p></p:txBody></p:sp>`;
  }
  function picture(name, rid, x, y, w, h, descr) {
    const id = ++shapeId;
    return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${xml(name)} ${id}" descr="${xml(descr || name)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(x, y, w, h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
  }
  // Fit an image of (iw, ih) pixels inside a box, centred.
  function fit(iw, ih, x, y, w, h) {
    const r = Math.min(w / (iw || 1), h / (ih || 1)); const cw = (iw || 1) * r, ch = (ih || 1) * r;
    return [x + (w - cw) / 2, y + (h - ch) / 2, cw, ch];
  }
  // Smaller text when there is more of it, so slides stay readable without overflowing.
  function bodySize(lines, base) {
    const chars = lines.reduce((s, l) => s + String(l).length, 0), n = lines.length;
    let s = base || 22;
    if (n > 5 || chars > 420) s -= 2; if (n > 7 || chars > 620) s -= 2; if (chars > 850) s -= 2;
    return Math.max(14, s);
  }

  // ---------- one slide ----------
  function slideXml(s, i, total, ctx) {
    shapeId = 10;
    const rels = [`<Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`, `<Relationship Id="rId2" Type="${REL}/notesSlide" Target="../notesSlides/notesSlide${i + 1}.xml"/>`];
    const shapes = [];
    const dark = s.layout === 'title' || s.layout === 'section';
    let bg = dark ? C.navy : C.white;
    const addImage = (img) => { const rid = 'rId' + (rels.length + 1); rels.push(`<Relationship Id="${rid}" Type="${REL}/image" Target="../media/${img.file}"/>`); return rid; };
    const M = 0.6 * IN;
    if (s.layout === 'title') {
      if (ctx.logoReversed) shapes.push(picture('OcuEd logo', addImage(ctx.logoReversed), M, 0.5 * IN, ...fit(ctx.logoReversed.w, ctx.logoReversed.h, 0, 0, 3.2 * IN, 1.06 * IN).slice(2)));
      shapes.push(textBox('Title', M, 2.3 * IN, W - 2 * M, 1.9 * IN, [para(s.title, { size: s.title.length > 70 ? 34 : 42, bold: true, color: C.white, before: 0, line: 90000 })], { title: true, anchor: 'b' }));
      shapes.push(rect('Accent', M + 91440, 4.35 * IN, 1.6 * IN, 0.07 * IN, C.teal));
      const sub = [s.subtitle || ctx.subtitle, ctx.byline].filter(Boolean);
      shapes.push(textBox('Subtitle', M, 4.55 * IN, W - 2 * M, 1.6 * IN, sub.map((t, k) => para(t, { size: k ? 16 : 22, color: k ? C.white : C.teal, before: k ? 600 : 0 }))));
      shapes.push(rect('Bar', 0, H - 0.18 * IN, W, 0.18 * IN, C.teal));
    } else if (s.layout === 'section') {
      shapes.push(rect('Bar', M + 91440, 3.1 * IN, 1.2 * IN, 0.07 * IN, C.teal));
      shapes.push(textBox('Title', M, 3.3 * IN, W - 2 * M, 1.6 * IN, [para(s.title, { size: 38, bold: true, color: C.white, before: 0 })], { title: true }));
      if (s.bullets && s.bullets.length) shapes.push(textBox('Lead', M, 4.9 * IN, W - 2 * M, 1.4 * IN, s.bullets.slice(0, 2).map(b => para(b, { size: 18, color: C.teal }))));
    } else {
      shapes.push(textBox('Title', M, 0.35 * IN, W - 2 * M - 1.0 * IN, 1.0 * IN, [para(s.title, { size: s.title.length > 60 ? 26 : 30, bold: true, color: C.navy, before: 0 })], { title: true, anchor: 'b' }));
      shapes.push(rect('Accent', M + 91440, 1.38 * IN, 1.1 * IN, 0.06 * IN, C.teal));
      const top = 1.65 * IN, bottom = H - 0.85 * IN, bh = bottom - top;
      const img = s.image && s.image.file ? s.image : null;
      if (s.layout === 'references') {
        const refs = (ctx.references || []).slice(0, 25);
        const size = refs.length > 12 ? 11 : refs.length > 7 ? 13 : 15;
        shapes.push(textBox('References', M, top, W - 2 * M, bh, refs.length ? refs.map(r => para(`[${r.id}] ${r.citation}`, { size, before: 300 })) : [para('No sources were used.', { size: 16, color: C.muted })]));
      } else if (s.layout === 'two_column' && !img) {
        const colW = (W - 2 * M - 0.4 * IN) / 2;
        const L = s.left && s.left.length ? s.left : s.bullets || [], R = s.right || [];
        const size = bodySize(L.length > R.length ? L : R, 20);
        shapes.push(textBox('Left', M, top, colW, bh, L.map(b => para(b, { bullet: true, size }))));
        shapes.push(rect('Divider', M + colW + 0.18 * IN, top + 0.1 * IN, 0.03 * IN, bh - 0.2 * IN, C.line));
        shapes.push(textBox('Right', M + colW + 0.4 * IN, top, colW, bh, R.map(b => para(b, { bullet: true, size }))));
      } else {
        const lines = s.bullets || [];
        const textW = img ? (W - 2 * M) * (lines.length ? 0.48 : 0) : W - 2 * M;
        if (lines.length) shapes.push(textBox('Body', M, top, textW || W - 2 * M, bh, lines.map(b => para(b, { bullet: true, size: bodySize(lines, img ? 20 : 22) }))));
        if (img) {
          const ix = lines.length ? M + textW + 0.3 * IN : M, iw = lines.length ? W - 2 * M - textW - 0.3 * IN : W - 2 * M;
          shapes.push(picture(s.image.alt || 'Figure', addImage(img), ...fit(img.w, img.h, ix, top, iw, bh - (s.image.caption ? 0.35 * IN : 0)), s.image.alt));
          if (s.image.caption) shapes.push(textBox('Caption', ix, bottom - 0.4 * IN, iw, 0.4 * IN, [para(s.image.caption, { size: 11, color: C.muted, italic: true, before: 0, align: 'ctr' })]));
        }
      }
      // footer: sources, logo, slide number
      const src = (s.sources || []).length ? 'Sources: ' + s.sources.join(', ') : '';
      if (src) shapes.push(textBox('Sources', M, H - 0.62 * IN, W * 0.6, 0.4 * IN, [para(src, { size: 10, color: C.muted, before: 0 })]));
      if (ctx.logo) shapes.push(picture('OcuEd logo', addImage(ctx.logo), ...fit(ctx.logo.w, ctx.logo.h, W - M - 1.35 * IN, H - 0.66 * IN, 1.35 * IN, 0.45 * IN)));
      shapes.push(textBox('Slide number', W - M - 2.35 * IN, H - 0.62 * IN, 0.9 * IN, 0.4 * IN, [para(`${i + 1} / ${total}`, { size: 10, color: C.muted, before: 0, align: 'r' })]));
      bg = C.white;
    }
    const body = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${shapes.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr><p:transition spd="med"><p:fade/></p:transition></p:sld>`;
    return { body, rels: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>` };
  }

  function notesXml(text, i) {
    const paras = String(text || '').split(/\n+/).map(t => t.trim()).filter(Boolean);
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>` +
      `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>` +
      `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${paras.length ? paras.map(t => `<a:p><a:r><a:rPr lang="en-IN" dirty="0"/><a:t>${xml(t)}</a:t></a:r></a:p>`).join('') : '<a:p><a:endParaRPr lang="en-IN"/></a:p>'}</p:txBody></p:sp>` +
      `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
  }

  // ---------- fixed package parts ----------
  const THEME = name => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${name}"><a:themeElements><a:clrScheme name="OcuEd"><a:dk1><a:srgbClr val="${C.ink}"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="${C.navy}"/></a:dk2><a:lt2><a:srgbClr val="${C.bg}"/></a:lt2><a:accent1><a:srgbClr val="${C.teal}"/></a:accent1><a:accent2><a:srgbClr val="${C.blue}"/></a:accent2><a:accent3><a:srgbClr val="${C.navy}"/></a:accent3><a:accent4><a:srgbClr val="E07A1F"/></a:accent4><a:accent5><a:srgbClr val="7D4EA1"/></a:accent5><a:accent6><a:srgbClr val="5A8F29"/></a:accent6><a:hlink><a:srgbClr val="${C.navy}"/></a:hlink><a:folHlink><a:srgbClr val="${C.muted}"/></a:folHlink></a:clrScheme>` +
    `<a:fontScheme name="OcuEd"><a:majorFont><a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>` +
    `<a:fmtScheme name="OcuEd"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>` +
    `<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="28575"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>` +
    `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>` +
    `<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
  const EMPTY_TREE = '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
  const titlePh = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(0.6 * IN, 0.35 * IN, W - 2.2 * IN, 1.0 * IN)}</p:spPr><p:txBody><a:bodyPr anchor="b"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-IN"/><a:t>Title</a:t></a:r></a:p></p:txBody></p:sp>`;
  const MASTER = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>${EMPTY_TREE}${titlePh}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>` +
    `<p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="3000" b="1"><a:solidFill><a:srgbClr val="${C.navy}"/></a:solidFill><a:latin typeface="${FONT}"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="2200"><a:solidFill><a:srgbClr val="${C.ink}"/></a:solidFill><a:latin typeface="${FONT}"/></a:defRPr></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"><a:latin typeface="${FONT}"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
  const LAYOUT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout ${NS} type="titleOnly" preserve="1"><p:cSld name="Title Only">${EMPTY_TREE}${titlePh}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
  const NOTES_MASTER = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notesMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>${EMPTY_TREE}` +
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(381000, 685800, 6096000, 3429000)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln></p:spPr></p:sp>` +
    `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(685800, 4343400, 5486400, 4114800)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-IN"/></a:p></p:txBody></p:sp>` +
    `</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:notesStyle><a:lvl1pPr><a:defRPr sz="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="${FONT}"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`;
  const relsDoc = items => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join('')}</Relationships>`;

  function imageInfo(img) {
    if (!img || !(img.data instanceof Uint8Array) || img.data.length < 24) return null;
    const d = img.data;
    const png = d[0] === 0x89 && d[1] === 0x50 && d[2] === 0x4e && d[3] === 0x47;
    const jpg = d[0] === 0xff && d[1] === 0xd8;
    if (!png && !jpg) return null;
    let w = img.w, h = img.h;
    if (png && !(w && h)) { w = (d[16] << 24 | d[17] << 16 | d[18] << 8 | d[19]) >>> 0; h = (d[20] << 24 | d[21] << 16 | d[22] << 8 | d[23]) >>> 0; }
    if (jpg && !(w && h)) {
      for (let i = 2; i < d.length - 9;) {
        if (d[i] !== 0xff) { i++; continue; }
        const m = d[i + 1], len = d[i + 2] << 8 | d[i + 3];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = d[i + 5] << 8 | d[i + 6]; w = d[i + 7] << 8 | d[i + 8]; break; }
        i += 2 + len;
      }
    }
    return { data: d, ext: png ? 'png' : 'jpeg', w: w || 800, h: h || 600, alt: img.alt || '', caption: img.caption || '' };
  }

  // deck: { title, subtitle, byline, slides: [{ layout, title, bullets, left, right, notes, sources, image }], references: [{ id, citation }] }
  // brand: { logo: Uint8Array PNG (light), logoReversed: Uint8Array PNG (for navy slides) } — optional
  function build(deck, brand) {
    deck = deck || {}; brand = brand || {};
    const slides = (Array.isArray(deck.slides) ? deck.slides : []).slice(0, 60);
    if (!slides.length) throw new Error('The presentation has no slides.');
    const media = []; let mediaNo = 0;
    const addMedia = info => { if (!info) return null; info.file = `image${++mediaNo}.${info.ext === 'jpeg' ? 'jpg' : 'png'}`; media.push(info); return info; };
    const ctx = {
      subtitle: deck.subtitle || '', byline: deck.byline || '', references: deck.references || [],
      logo: addMedia(imageInfo({ data: brand.logo })), logoReversed: addMedia(imageInfo({ data: brand.logoReversed })),
    };
    const files = [];
    const n = slides.length;
    const built = slides.map((s, i) => {
      const clean = {
        layout: ['title', 'section', 'bullets', 'two_column', 'summary', 'references', 'image'].includes(s.layout) ? s.layout : 'bullets',
        title: String(s.title || '').slice(0, 300) || `Slide ${i + 1}`, subtitle: s.subtitle || '',
        bullets: (s.bullets || []).map(String).filter(Boolean).slice(0, 12), left: (s.left || []).map(String).filter(Boolean).slice(0, 12),
        right: (s.right || []).map(String).filter(Boolean).slice(0, 12), sources: (s.sources || []).map(String).slice(0, 12),
        image: s.image ? addMedia(imageInfo(s.image)) : null,
      };
      if (clean.image && s.image) { clean.image.alt = String(s.image.alt || clean.title); clean.image.caption = String(s.image.caption || ''); }
      return { x: slideXml(clean, i, n, ctx), notes: String(s.notes || '') };
    });
    const ct = ['<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>', '<Default Extension="xml" ContentType="application/xml"/>',
      '<Default Extension="png" ContentType="image/png"/>', '<Default Extension="jpg" ContentType="image/jpeg"/>',
      '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>',
      '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>',
      '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>',
      '<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>',
      '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>',
      '<Override PartName="/ppt/theme/theme2.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>',
      '<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>',
      '<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>',
      '<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>',
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'];
    built.forEach((_, i) => {
      ct.push(`<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`);
      ct.push(`<Override PartName="/ppt/notesSlides/notesSlide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`);
    });
    files.push({ name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${ct.join('')}</Types>` });
    files.push({ name: '_rels/.rels', data: relsDoc([`<Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/>`,
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
      `<Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/>`]) });
    const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    files.push({ name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(deck.title || 'Presentation')}</dc:title><dc:creator>OcuEd ORIE Presentation Studio</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>` });
    files.push({ name: 'docProps/app.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>OcuEd ORIE</Application><Slides>${n}</Slides><Notes>${n}</Notes><PresentationFormat>Widescreen</PresentationFormat></Properties>` });
    const presRels = [`<Relationship Id="rId1" Type="${REL}/slideMaster" Target="slideMasters/slideMaster1.xml"/>`, `<Relationship Id="rId2" Type="${REL}/theme" Target="theme/theme1.xml"/>`,
      `<Relationship Id="rId3" Type="${REL}/notesMaster" Target="notesMasters/notesMaster1.xml"/>`, `<Relationship Id="rId4" Type="${REL}/presProps" Target="presProps.xml"/>`,
      `<Relationship Id="rId5" Type="${REL}/viewProps" Target="viewProps.xml"/>`, `<Relationship Id="rId6" Type="${REL}/tableStyles" Target="tableStyles.xml"/>`];
    built.forEach((_, i) => presRels.push(`<Relationship Id="rId${7 + i}" Type="${REL}/slide" Target="slides/slide${i + 1}.xml"/>`));
    files.push({ name: 'ppt/_rels/presentation.xml.rels', data: relsDoc(presRels) });
    files.push({ name: 'ppt/presentation.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId3"/></p:notesMasterIdLst><p:sldIdLst>${built.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${7 + i}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:lvl1pPr><a:defRPr sz="1800"><a:latin typeface="${FONT}"/></a:defRPr></a:lvl1pPr></p:defaultTextStyle></p:presentation>` });
    files.push({ name: 'ppt/presProps.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentationPr ${NS}/>` });
    files.push({ name: 'ppt/viewProps.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:viewPr ${NS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>` });
    files.push({ name: 'ppt/tableStyles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>' });
    files.push({ name: 'ppt/theme/theme1.xml', data: THEME('OcuEd') });
    files.push({ name: 'ppt/theme/theme2.xml', data: THEME('OcuEd Notes') });
    files.push({ name: 'ppt/slideMasters/slideMaster1.xml', data: MASTER });
    files.push({ name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: relsDoc([`<Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`, `<Relationship Id="rId2" Type="${REL}/theme" Target="../theme/theme1.xml"/>`]) });
    files.push({ name: 'ppt/slideLayouts/slideLayout1.xml', data: LAYOUT });
    files.push({ name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: relsDoc([`<Relationship Id="rId1" Type="${REL}/slideMaster" Target="../slideMasters/slideMaster1.xml"/>`]) });
    files.push({ name: 'ppt/notesMasters/notesMaster1.xml', data: NOTES_MASTER });
    files.push({ name: 'ppt/notesMasters/_rels/notesMaster1.xml.rels', data: relsDoc([`<Relationship Id="rId1" Type="${REL}/theme" Target="../theme/theme2.xml"/>`]) });
    built.forEach((b, i) => {
      files.push({ name: `ppt/slides/slide${i + 1}.xml`, data: b.x.body });
      files.push({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: b.x.rels });
      files.push({ name: `ppt/notesSlides/notesSlide${i + 1}.xml`, data: notesXml(b.notes, i) });
      files.push({ name: `ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`, data: relsDoc([`<Relationship Id="rId1" Type="${REL}/notesMaster" Target="../notesMasters/notesMaster1.xml"/>`, `<Relationship Id="rId2" Type="${REL}/slide" Target="../slides/slide${i + 1}.xml"/>`]) });
    });
    for (const m of media) files.push({ name: `ppt/media/${m.file}`, data: m.data });
    return zip(files);
  }

  global.OcuPptx = { build, crc32, imageInfo, COLORS: C };
})(typeof window !== 'undefined' ? window : globalThis);
