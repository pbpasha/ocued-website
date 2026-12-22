// End-to-end check of the Manual Thesis Word export (assets/js/manual-thesis-docx.js).
// Runs the real exporter on an assembled FOT sample in a tiny DOM, then unpacks the .docx
// and checks what Word will see: headings, formatting, lists, captions, merged table cells,
// table footers, embedded figure, contents page numbers and the page-number footer.
// No dependencies. If python-docx is installed, the file is also opened with it.
// Usage: node tests/production/manual_thesis_docx_export.test.mjs [--keep out.docx]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { createDocument, Node } from '../lib/mini-dom.mjs';

const source = readFileSync(new URL('../../assets/js/manual-thesis-docx.js', import.meta.url), 'utf8');
// 1×1 PNG used as the "authorized project image".
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));

export const SAMPLE_FOT = `
<div class="manual-thesis-fot-inner">
  <header class="manual-thesis-fot-cover"><h1>Central corneal thickness in primary open angle glaucoma</h1><p>Dr Sample · Demo University · MS Ophthalmology</p></header>
  <nav class="manual-thesis-fot-toc"><h1>TABLE OF CONTENTS</h1><ol><li data-manual-bookmark-id="1">Introduction</li><li data-manual-bookmark-id="2">Results</li></ol></nav>
  <div class="manual-thesis-fot-chapters">
    <section class="manual-thesis-fot-list"><h1>LIST OF FIGURES</h1><ol><li>Figure 1 — Optic disc</li></ol></section>
    <section class="manual-thesis-fot-chapter" data-manual-bookmark-id="1"><h1>INTRODUCTION</h1>
      <p>Glaucoma is a <strong>leading</strong> cause of <em>irreversible</em> blindness &amp; <u>visual loss</u>.</p>
      <ol><li>First aim</li><li>Second aim</li></ol>
      <figure><img src="https://signed.example/fig1.png" alt="Optic disc"><figcaption>Figure 1 — Optic disc · Source: OPD</figcaption></figure>
    </section>
    <section class="manual-thesis-fot-chapter" data-manual-bookmark-id="2"><h1>RESULTS</h1>
      <table><caption>Table 1 — Age distribution</caption>
        <thead><tr><th>Age group</th><th colspan="2">Eyes (n, %)</th></tr></thead>
        <tbody><tr><td rowspan="2">40–50</td><td>12</td><td><strong>30%</strong> of eyes</td></tr><tr><td>8</td><td>20%</td></tr></tbody>
        <tfoot><tr><td>Total</td><td>20</td><td>50%</td></tr></tfoot>
      </table>
    </section>
  </div>
</div>`;

export async function exportSample(html = SAMPLE_FOT) {
  const doc = createDocument('<button id="manualThesisDocxExport"></button><div id="manualThesisFotStatus"></div><div id="manualThesisFotDocument"></div>');
  doc.getElementById('manualThesisFotDocument').innerHTML = html;
  const baseCreate = doc.createElement;
  doc.createElement = tag => {
    const el = baseCreate(tag);
    if (tag === 'canvas') {
      el.getContext = () => ({ drawImage() {} });
      el.toBlob = cb => cb(new Blob([PNG], { type: 'image/png' }));
    }
    return el;
  };
  let downloaded = null, filename = null;
  const ctx = {
    window: {}, document: doc, Node, Blob, TextEncoder, console: { ...console, warn() {} }, setTimeout,
    URL: { createObjectURL: blob => { downloaded = blob; return 'blob:test'; }, revokeObjectURL() {} },
    fetch: async () => new Response(new Blob([PNG], { type: 'image/png' })),
    createImageBitmap: async () => ({ width: 800, height: 600, close() {} })
  };
  ctx.window = ctx;
  vm.runInNewContext(source, ctx);
  const button = doc.getElementById('manualThesisDocxExport');
  const origAppend = doc.body.appendChild.bind(doc.body);
  doc.body.appendChild = n => { if (n.tagName === 'A') filename = n.getAttribute('download') || n.download; return origAppend(n); };
  await Promise.all((button.listeners.click || []).map(fn => fn({ target: button })));
  const status = doc.getElementById('manualThesisFotStatus').textContent;
  assert.ok(downloaded, 'a .docx blob was produced; status: ' + status);
  return { bytes: new Uint8Array(await downloaded.arrayBuffer()), status, filename };
}

// Read a ZIP written with "stored" entries (what the exporter writes).
export function unzipStored(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = {};
  let p = 0; const dec = new TextDecoder();
  while (dv.getUint32(p, true) === 0x04034b50) {
    const method = dv.getUint16(p + 8, true), size = dv.getUint32(p + 18, true), nlen = dv.getUint16(p + 26, true), xlen = dv.getUint16(p + 28, true);
    assert.equal(method, 0, 'entries are stored');
    const name = dec.decode(bytes.subarray(p + 30, p + 30 + nlen)), start = p + 30 + nlen + xlen;
    files[name] = bytes.subarray(start, start + size); p = start + size;
  }
  return files;
}
// Tag balance check: every opened element is closed in order (catches broken XML).
export function assertWellFormed(xmlText, name) {
  const stack = []; const re = /<(\/?)([A-Za-z_][\w:.-]*)[^>]*?(\/?)>/g; let m;
  const body = xmlText.replace(/<\?[^?]*\?>/g, '');
  while ((m = re.exec(body))) {
    if (m[3] === '/') continue;
    if (m[1] === '/') { const open = stack.pop(); assert.equal(open, m[2], name + ': </' + m[2] + '> closes <' + open + '>'); }
    else stack.push(m[2]);
  }
  assert.deepEqual(stack, [], name + ': unclosed elements');
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
  let passed = 0; const check = async (name, fn) => { await fn(); passed++; console.log('PASS', name); };
  const { bytes, status, filename } = await exportSample();
  const files = unzipStored(bytes);
  const docXml = new TextDecoder().decode(files['word/document.xml']);
  const footer = new TextDecoder().decode(files['word/footer1.xml'] || new Uint8Array());

  await check('export finishes and reports the embedded image', () => {
    assert.match(status, /Editable DOCX exported with 1 embedded image/);
    assert.equal(filename, 'Central_corneal_thickness_in_primary_open_angle_glaucoma.docx');
  });
  await check('every table has the grid Word requires', () => {
    for (const tbl of docXml.match(/<w:tbl>[^]*?<\/w:tbl>/g)) assert.match(tbl, /<\/w:tblPr><w:tblGrid>(<w:gridCol w:w="\d+"\/>){3}<\/w:tblGrid><w:tr>/);
  });
  await check('styles part is linked, so fonts, spacing and headings apply', () => {
    const rels = new TextDecoder().decode(files['word/_rels/document.xml.rels']);
    assert.match(rels, /relationships\/styles" Target="styles.xml"/);
    const styles = new TextDecoder().decode(files['word/styles.xml']);
    assert.doesNotMatch(styles, /<\/w:rPr><w:pPr>/, 'paragraph settings must come before text settings in a style');
    assert.doesNotMatch(styles, /<w:jc [^>]*\/><w:keepNext\/>/, 'keepNext must come before jc');
  });
  await check('package has the parts Word needs, all well-formed', () => {
    for (const part of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml', 'word/footer1.xml', 'word/media/image1.png'])
      assert.ok(files[part], 'missing ' + part);
    for (const [name, data] of Object.entries(files)) if (name.endsWith('.xml') || name.endsWith('.rels')) assertWellFormed(new TextDecoder().decode(data), name);
  });
  await check('chapter headings become Word headings', () => {
    assert.match(docXml, /<w:pStyle w:val="Heading1"\/><\/w:pPr><w:r><w:t xml:space="preserve">INTRODUCTION</);
  });
  await check('bold, italic and underline keep their words and spaces', () => {
    assert.match(docXml, /<w:b\/><\/w:rPr><w:t xml:space="preserve">leading<\/w:t>/);
    assert.match(docXml, /<w:i\/><\/w:rPr><w:t xml:space="preserve">irreversible<\/w:t>/);
    assert.match(docXml, /<w:u w:val="single"\/><\/w:rPr><w:t xml:space="preserve">visual loss<\/w:t>/);
    assert.match(docXml, /Glaucoma is a <\/w:t>/);
    assert.match(docXml, /blindness &amp; <\/w:t>/);
  });
  await check('numbered lists keep their numbers', () => {
    assert.match(docXml, />1\. First aim</); assert.match(docXml, />2\. Second aim</);
  });
  await check('figure is embedded with its caption', () => {
    assert.match(docXml, /<w:drawing>/); assert.match(docXml, /r:embed="rIdImage1"/);
    assert.match(docXml, /<w:pStyle w:val="Caption"\/><\/w:pPr><w:r><w:t xml:space="preserve">Figure 1 — Optic disc · Source: OPD/);
  });
  await check('table keeps caption, merged cells, header shading, footer row and rich cells', () => {
    assert.match(docXml, /<w:pStyle w:val="Caption"\/><\/w:pPr><w:r><w:t xml:space="preserve">Table 1 — Age distribution/);
    assert.match(docXml, /<w:gridSpan w:val="2"\/>/);
    assert.match(docXml, /<w:vMerge w:val="restart"\/>/);
    assert.match(docXml, /<w:vMerge w:val="continue"\/>/);
    assert.match(docXml, /<w:shd w:val="clear" w:color="auto" w:fill="E8EEF3"\/>/);
    assert.match(docXml, />Total</);
    assert.match(docXml, /<w:tc><w:tcPr>[^]*?<w:p><w:r><w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">30%<\/w:t><\/w:r><w:r><w:t xml:space="preserve"> of eyes<\/w:t>/);
    // Every table row has the same 3 grid columns (merged cells counted by span).
    for (const row of docXml.match(/<w:tr>[^]*?<\/w:tr>/g)) {
      const cols = [...row.matchAll(/<w:tc>(?:<w:tcPr>.*?<\/w:tcPr>)?/g)].reduce((n, c) => n + Number((/w:gridSpan w:val="(\d+)"/.exec(c[0]) || [0, 1])[1]), 0);
      assert.equal(cols, 3, 'row spans 3 columns: ' + row.slice(0, 120));
    }
    // Word requires at least one paragraph in every cell.
    for (const cell of docXml.match(/<w:tc>[^]*?<\/w:tc>/g)) assert.match(cell, /<w:p>|<w:p /);
  });
  await check('contents entries link to chapter bookmarks with page numbers', () => {
    assert.match(docXml, /PAGEREF _TocChapter1 \\h/); assert.match(docXml, /<w:bookmarkStart w:id="1" w:name="_TocChapter1"\/>/);
    assert.match(docXml, /PAGEREF _TocChapter2 \\h/); assert.match(docXml, /<w:bookmarkStart w:id="2" w:name="_TocChapter2"\/>/);
  });
  await check('footer carries an automatic page number and the reference page setup', () => {
    assert.match(footer, /<w:instrText xml:space="preserve"> PAGE <\/w:instrText>/);
    assert.match(docXml, /<w:pgSz w:w="12240" w:h="15840"\/>/);
    assert.match(docXml, /w:left="2160"/);
  });
  const keepAt = process.argv.indexOf('--keep');
  const out = keepAt > 0 ? process.argv[keepAt + 1] : join(mkdtempSync(join(tmpdir(), 'ocued-docx-')), 'sample.docx');
  writeFileSync(out, bytes);
  const py = spawnSync('python3', ['-c', `
import sys
try:
    import docx
except ImportError:
    print('SKIP'); sys.exit(0)
d = docx.Document(sys.argv[1])
t = d.tables[0]
print('OK', len(d.paragraphs), len(t.rows), len(t.columns), len(d.inline_shapes))
`, out], { encoding: 'utf8' });
  if (py.stdout?.startsWith('OK')) {
    await check('python-docx opens the file (' + py.stdout.trim() + ')', () => {
      const [, , rows, cols, shapes] = py.stdout.trim().split(' ').map(Number);
      assert.equal(rows, 4); assert.equal(cols, 3); assert.equal(shapes, 1);
    });
  } else if (py.stdout?.startsWith('SKIP')) console.log('SKIP python-docx not installed');
  else assert.fail('python-docx could not open the exported file: ' + (py.stderr || py.stdout).trim().split('\n').pop());
  console.log(`RESULT manual_thesis_docx_export: ${passed} passed, 0 failed`);
}
