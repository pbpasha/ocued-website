/* OcuEd data backup: an administrator downloads every important table as
 *   1) an Excel workbook (.xlsx, one sheet per table) for reading, and
 *   2) a complete JSON file (exact data, nothing shortened) for safe keeping / restoring.
 * Runs entirely in the browser with the administrator's own login: row-level security decides what can be read
 * (only an administrator can read everyone's data). No server, no cost, nothing is sent anywhere else.
 * Uploaded files (PDFs, images) are not inside the backup; their names and storage paths are. */
(function (global) {
  'use strict';

  // [table, sheet name] in the order a person would want to read them.
  const TABLES = [
    ['profiles', 'Students'],
    ['thesis_requests', 'Thesis requests'],
    ['thesis_request_details', 'Request details'],
    ['thesis_updates', 'Thesis updates'],
    ['thesis_messages', 'Messages'],
    ['payments', 'Payments'],
    ['thesis_selection_cases', 'Thesis selection'],
    ['manual_thesis_projects', 'Manual thesis projects'],
    ['manual_thesis_chapters', 'Manual thesis chapters'],
    ['manual_thesis_chapter_versions', 'Chapter versions'],
    ['manual_thesis_references', 'Manual thesis references'],
    ['manual_thesis_documents', 'Manual thesis documents'],
    ['manual_thesis_qc_reviews', 'Manual thesis QC'],
    ['production_projects', 'Production projects'],
    ['production_stages', 'Production stages'],
    ['production_versions', 'Production versions'],
    ['production_reviews', 'Production reviews'],
    ['production_references', 'Production references'],
    ['production_knowledge', 'Knowledge base'],
    ['production_publications', 'Publications'],
    ['production_research_tables', 'Research tables'],
    ['production_statistics_runs', 'Statistics runs'],
    ['production_datasets', 'Datasets'],
    ['production_dataset_variables', 'Dataset variables'],
    ['production_illustrations', 'Illustrations'],
    ['production_illustration_versions', 'Illustration versions'],
    ['university_guidelines', 'University guidelines'],
    ['quiz_questions', 'Quiz questions'],
    ['quiz_attempts', 'Quiz attempts'],
    ['digest_posts', 'Daily digest'],
    ['conferences', 'Conferences'],
    ['thesis_compass_topics', 'Compass topics'],
    ['thesis_compass_refs', 'Compass references'],
    ['ocued_audit_log', 'Audit log'],
    ['orie_research_projects', 'ORIE projects'],
    ['orie_references', 'ORIE references'],
    ['orie_publications', 'ORIE publications'],
    ['orie_verification_attempts', 'ORIE verification attempts'],
    ['orie_verification_decisions', 'ORIE verification decisions'],
    ['orie_project_references', 'ORIE project references'],
    ['orie_evidence_entries', 'ORIE evidence'],
    ['orie_statements', 'ORIE statements'],
    ['orie_statement_sources', 'ORIE statement sources'],
    ['orie_matrix_rows', 'ORIE matrix'],
    ['orie_quality_appraisals', 'ORIE appraisals'],
    ['orie_research_notes', 'ORIE notes'],
    ['orie_topics', 'ORIE topics'],
    ['orie_integrity_notices', 'ORIE integrity notices'],
    ['orie_conferences', 'ORIE conferences'],
    ['orie_conference_sources', 'ORIE conference sources'],
    ['orie_conference_change_logs', 'ORIE conference changes'],
    ['orie_journal_items', 'ORIE journal items'],
    ['orie_journal_settings', 'ORIE journal settings'],
    ['orie_conference_settings', 'ORIE conference settings']
  ];
  const PAGE = 1000, CELL_MAX = 32000;

  async function fetchTable(client, table) {
    const rows = [];
    for (let from = 0; from < 200000; from += PAGE) {
      const { data, error } = await client.from(table).select('*').range(from, from + PAGE - 1);
      if (error) return { rows, error };
      rows.push(...(data || []));
      if (!data || data.length < PAGE) break;
    }
    return { rows, error: null };
  }

  // ---------- XLSX writer (Office Open XML in an uncompressed ZIP) ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(files) {   // files: [{ name, data: Uint8Array }]
    const enc = new TextEncoder(), parts = [], central = []; let offset = 0;
    const u16 = n => [n & 0xFF, (n >>> 8) & 0xFF], u32 = n => [n & 0xFF, (n >>> 8) & 0xFF, (n >>> 16) & 0xFF, (n >>> 24) & 0xFF];
    for (const f of files) {
      const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
      const local = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0)]);
      parts.push(local, name, f.data);
      central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), name);
      offset += local.length + name.length + size;
    }
    const cdSize = central.reduce((n, p) => n + p.length, 0);
    const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), ...u16(0)]);
    return new Blob([...parts, ...central, end], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const xmlEsc = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function cellText(v) {
    if (v === null || v === undefined) return '';
    let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (s.length > CELL_MAX) s = s.slice(0, CELL_MAX) + ' … [shortened for Excel — full text is in the JSON backup]';
    return s;
  }
  function colName(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function sheetXml(rows) {
    const cols = [...rows.reduce((set, r) => { Object.keys(r).forEach(k => set.add(k)); return set; }, new Set())];
    const line = (vals, r) => '<row r="' + r + '">' + vals.map((v, c) => {
      const ref = colName(c) + r;
      if (typeof v === 'number' && Number.isFinite(v)) return '<c r="' + ref + '"><v>' + v + '</v></c>';
      const t = cellText(v);
      return t === '' ? '' : '<c r="' + ref + '" t="inlineStr"' + (r === 1 ? ' s="1"' : '') + '><is><t xml:space="preserve">' + xmlEsc(t) + '</t></is></c>';
    }).join('') + '</row>';
    const body = [line(cols.length ? cols : ['(no rows)'], 1)].concat(rows.map((row, i) => line(cols.map(k => row[k]), i + 2))).join('');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>' + body + '</sheetData></worksheet>';
  }
  function workbook(sheets) {   // sheets: [{ name, rows }]
    const enc = new TextEncoder(), f = (name, s) => ({ name, data: enc.encode(s) });
    const used = new Set(), names = sheets.map(s => {
      let n = s.name.replace(/[\\\/?*\[\]:]/g, ' ').slice(0, 31) || 'Sheet', k = 2;
      while (used.has(n.toLowerCase())) n = n.slice(0, 28) + ' ' + k++;
      used.add(n.toLowerCase()); return n;
    });
    const files = [
      f('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        + sheets.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>'),
      f('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
      f('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
        + names.map((n, i) => '<sheet name="' + xmlEsc(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>'),
      f('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + names.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('')
        + '<Relationship Id="rId' + (names.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
      f('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>')
    ];
    sheets.forEach((s, i) => files.push(f('xl/worksheets/sheet' + (i + 1) + '.xml', sheetXml(s.rows))));
    return zip(files);
  }

  function save(blob, filename) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  let cache = null;   // { at, result, sheets, summary, tag } — reused for ~10 minutes so the second file is instant
  async function collect(client, progress) {
    if (cache && Date.now() - cache.at < 10 * 60 * 1000) return cache;
    const stamp = new Date(), tag = stamp.toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
    const result = { exported_at: stamp.toISOString(), note: 'OcuEd data backup. Uploaded files are not included; their names and storage paths are.', tables: {}, skipped: {} };
    const sheets = [], summary = [];
    for (let i = 0; i < TABLES.length; i++) {
      const [table, sheet] = TABLES[i];
      progress('Reading ' + sheet + ' (' + (i + 1) + ' of ' + TABLES.length + ')…');
      const { rows, error } = await fetchTable(client, table);
      if (error) {
        const missing = ['42P01', 'PGRST205', 'PGRST106'].includes(error.code);
        result.skipped[table] = missing ? 'table not present' : (error.message || 'could not be read');
        summary.push({ sheet, table, rows: rows.length, status: missing ? 'not present' : 'NOT READ: ' + (error.message || error.code) });
        if (!rows.length) continue;
      } else summary.push({ sheet, table, rows: rows.length, status: 'ok' });
      result.tables[table] = rows;
      sheets.push({ name: sheet, rows });
    }
    sheets.unshift({ name: 'About this backup', rows: [{ item: 'Exported at', value: stamp.toLocaleString() }, { item: 'Contents', value: 'One sheet per table. Very long texts are shortened in Excel only; the JSON file has everything.' }, { item: 'Files', value: 'Uploaded documents and images are not inside this backup — only their names and storage paths.' }, { item: 'Privacy', value: 'Contains personal data of students. Store it privately and do not share it.' }]
      .concat(summary.map(s => ({ item: s.sheet + ' (' + s.table + ')', value: s.rows + ' rows — ' + s.status }))) });
    cache = { at: Date.now(), result, sheets, summary, tag };
    return cache;
  }
  // kind: 'xlsx' (readable Excel workbook) or 'json' (complete backup). progress(text) reports what is happening.
  async function run(client, progress, kind) {
    const c = await collect(client, progress);
    if (kind === 'json') {
      progress('Building the complete backup file…');
      save(new Blob([JSON.stringify(c.result, null, 1)], { type: 'application/json' }), 'OcuEd-backup-' + c.tag + '.json');
    } else {
      progress('Building the Excel file…');
      save(workbook(c.sheets), 'OcuEd-backup-' + c.tag + '.xlsx');
    }
    return c.summary;
  }
  function clearCache() { cache = null; }

  global.OcuBackup = { run, clearCache, TABLES, workbook, _zip: zip, _crc32: crc32 };
})(typeof window !== 'undefined' ? window : globalThis);
