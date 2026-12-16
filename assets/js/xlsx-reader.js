/* OcuEd Excel reader: reads .xlsx master charts in the browser, with no outside service and no library.
   An .xlsx file is a ZIP of XML parts; this reads the ZIP directory, inflates parts with the browser's
   DecompressionStream, and turns each worksheet into rows of text (cached formula values, shared strings,
   inline strings, booleans and dates, which are written as YYYY-MM-DD). Old binary .xls files are not supported. */
(() => {
  'use strict';
  const MAX_PART = 200 * 1024 * 1024;   // inflated size limit for one XML part

  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

  function zipEntries(bytes) {
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('This file is not a valid .xlsx workbook. Save it from Excel as "Excel Workbook (.xlsx)" or as CSV.');
    const count = u16(bytes, eocd + 10), dirOffset = u32(bytes, eocd + 16);
    const out = new Map();
    let p = dirOffset;
    const dec = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (u32(bytes, p) !== 0x02014b50) throw new Error('The workbook\'s file directory is damaged.');
      const method = u16(bytes, p + 10), csize = u32(bytes, p + 20), usize = u32(bytes, p + 24);
      const nameLen = u16(bytes, p + 28), extraLen = u16(bytes, p + 30), commentLen = u16(bytes, p + 32);
      const local = u32(bytes, p + 42);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      out.set(name.replace(/^\/+/, ''), { method, csize, usize, local });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }

  async function readPart(bytes, entries, name) {
    const e = entries.get(name);
    if (!e) return null;
    if (u32(bytes, e.local) !== 0x04034b50) throw new Error('The workbook is damaged (' + name + ').');
    const start = e.local + 30 + u16(bytes, e.local + 26) + u16(bytes, e.local + 28);
    const raw = bytes.subarray(start, start + e.csize);
    if (e.usize > MAX_PART) throw new Error('A worksheet in this workbook is too large.');
    let data;
    if (e.method === 0) data = raw;
    else if (e.method === 8) {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open Excel files. Update the browser, or save the sheet as CSV and upload that.');
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      data = new Uint8Array(await new Response(stream).arrayBuffer());
    } else throw new Error('This workbook uses an unsupported compression method. Save it again from Excel as .xlsx.');
    return new TextDecoder('utf-8').decode(data);
  }

  const xml = text => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('The workbook contains unreadable XML.');
    return doc;
  };
  const kids = (el, name) => Array.from(el.getElementsByTagNameNS('*', name));
  const child = (el, name) => Array.from(el.children).find(c => c.localName === name) || null;
  const relAttr = (el, name) => el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', name)
    || el.getAttribute('r:' + name);

  function resolveTarget(target) {
    if (target.startsWith('/')) return target.slice(1);
    const parts = ('xl/' + target).split('/'), out = [];
    for (const s of parts) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); }
    return out.join('/');
  }

  // Built-in date formats (ECMA-376 18.8.30) and custom formats that contain date or time codes.
  const DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
  function isDateFormat(code) {
    const c = String(code || '').replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '');
    return /[dmyhs]/i.test(c) && !/^general$/i.test(c.trim());
  }

  function colIndex(ref) {
    const m = /^([A-Z]+)/i.exec(ref || '');
    if (!m) return -1;
    let n = 0;
    for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }
  const pad = n => String(n).padStart(2, '0');
  function excelDate(serial, date1904) {
    const ms = Math.round(((date1904 ? serial + 1462 : serial) - 25569) * 86400000);
    const d = new Date(ms);
    if (!Number.isFinite(d.getTime())) return String(serial);
    const day = d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
    const secs = d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
    if (serial < 1) return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());          // time only
    return secs ? day + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) : day;
  }
  function cleanNumber(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return String(v);
    return String(parseFloat(n.toPrecision(15)));   // 0.30000000000000004 -> 0.3, as Excel shows it
  }
  const textOf = el => kids(el, 't').filter(t => !t.closest || !Array.from(ancestors(t)).some(a => a.localName === 'rPh')).map(t => t.textContent).join('');
  function* ancestors(el) { for (let p = el.parentElement; p; p = p.parentElement) yield p; }

  async function readWorkbook(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 0xD0 && bytes[1] === 0xCF) throw new Error('This is an old Excel 97-2003 (.xls) file. Open it in Excel and use Save As → "Excel Workbook (.xlsx)", or save it as CSV.');
    if (!(bytes[0] === 0x50 && bytes[1] === 0x4B)) throw new Error('This file is not an Excel .xlsx workbook.');
    const entries = zipEntries(bytes);
    const wbText = await readPart(bytes, entries, 'xl/workbook.xml');
    if (!wbText) throw new Error('This file does not contain an Excel workbook.');
    const wb = xml(wbText);
    const pr = kids(wb, 'workbookPr')[0];
    const date1904 = pr && /^(1|true)$/i.test(pr.getAttribute('date1904') || '');
    const rels = new Map();
    const relText = await readPart(bytes, entries, 'xl/_rels/workbook.xml.rels');
    if (relText) for (const r of kids(xml(relText), 'Relationship')) rels.set(r.getAttribute('Id'), resolveTarget(r.getAttribute('Target') || ''));

    const shared = [];
    const ssText = await readPart(bytes, entries, 'xl/sharedStrings.xml');
    if (ssText) for (const si of kids(xml(ssText), 'si')) shared.push(textOf(si));

    const dateStyle = [];
    const stText = await readPart(bytes, entries, 'xl/styles.xml');
    if (stText) {
      const st = xml(stText), custom = new Map();
      for (const f of kids(st, 'numFmt')) custom.set(Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode'));
      const xfs = kids(st, 'cellXfs')[0];
      if (xfs) for (const xf of Array.from(xfs.children).filter(c => c.localName === 'xf')) {
        const id = Number(xf.getAttribute('numFmtId') || 0);
        dateStyle.push(DATE_IDS.has(id) || (custom.has(id) && isDateFormat(custom.get(id))));
      }
    }

    const sheets = [];
    for (const s of kids(wb, 'sheet')) {
      if (/^(hidden|veryHidden)$/.test(s.getAttribute('state') || '')) continue;
      const path = rels.get(relAttr(s, 'id'));
      const text = path && await readPart(bytes, entries, path);
      if (!text) continue;
      const doc = xml(text), grid = [];
      for (const row of kids(doc, 'row')) {
        const r = Number(row.getAttribute('r') || grid.length + 1) - 1;
        const cells = grid[r] || (grid[r] = []);
        let next = 0;
        for (const c of Array.from(row.children).filter(x => x.localName === 'c')) {
          const ci = c.getAttribute('r') ? colIndex(c.getAttribute('r')) : next;
          next = ci + 1;
          const t = c.getAttribute('t') || 'n', v = child(c, 'v'), raw = v ? v.textContent : '';
          let value = '';
          if (t === 's') value = shared[Number(raw)] ?? '';
          else if (t === 'inlineStr') { const is = child(c, 'is'); value = is ? textOf(is) : ''; }
          else if (t === 'str') value = raw;
          else if (t === 'b') value = raw === '1' ? 'TRUE' : raw === '0' ? 'FALSE' : raw;
          else if (t === 'e') value = '';                                   // #N/A, #DIV/0! … read as missing
          else if (raw !== '') value = dateStyle[Number(c.getAttribute('s') || 0)] ? excelDate(Number(raw), date1904) : cleanNumber(raw);
          cells[ci] = value;
        }
      }
      // Dense rows, trailing empty rows and columns removed.
      let width = 0;
      const rows = [];
      for (let i = 0; i < grid.length; i++) rows.push(Array.from(grid[i] || [], x => (x == null ? '' : String(x))));
      while (rows.length && rows[rows.length - 1].every(x => !x.trim())) rows.pop();
      while (rows.length && rows[0].every(x => !x.trim())) rows.shift();
      for (const r of rows) for (let i = r.length - 1; i >= 0; i--) if (r[i].trim()) { width = Math.max(width, i + 1); break; }
      sheets.push({ name: s.getAttribute('name') || 'Sheet', rows: rows.map(r => Array.from({ length: width }, (_, i) => (r[i] || '').trim())) });
    }
    if (!sheets.length) throw new Error('No visible worksheet was found in this workbook.');
    return { sheets };
  }

  window.OcuXlsx = { readWorkbook };
})();
