// Source-text checks; behaviour is covered end to end by tests/production/manual_thesis_docx_export.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../assets/js/manual-thesis-docx.js', import.meta.url), 'utf8');
const indexSource = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('DOCX package declares the footer content type', () => {
  assert.ok(source.includes('PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"'));
});

test('document relationships connect the default footer part', () => {
  assert.ok(source.includes('Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"'));
});

test('section properties reference the default footer', () => {
  assert.ok(source.includes('<w:footerReference w:type="default" r:id="rIdFooter1"/>'));
});

test('footer contains a centered dynamic PAGE field, not a fixed page number', () => {
  assert.ok(source.includes('<w:instrText xml:space="preserve"> PAGE </w:instrText>'));
  assert.ok(source.includes('<w:fldChar w:fldCharType="begin"/>'));
  assert.ok(source.includes('<w:fldChar w:fldCharType="end"/>'));
});

test('DOCX preserves explicit page breaks for contents, lists and chapters', () => {
  assert.ok(source.includes("'manual-thesis-fot-toc','manual-thesis-fot-list','manual-thesis-fot-chapter'"));
  assert.ok(source.includes('<w:br w:type="page"/>'));
});

test('FOT strips existing figure and table labels before renumbering', () => {
  assert.ok(indexSource.includes(String.raw`replace(/^Figure\s+\d+\s*[—–:-]\s*/i`));
  assert.ok(indexSource.includes(String.raw`replace(/^Table\s+\d+\s*[—–:-]\s*/i`));
  assert.ok(!indexSource.includes(String.raw`replace(/^Figure\\s+`));
  assert.ok(!indexSource.includes(String.raw`replace(/^Table\\s+`));
});

test('Manual Thesis sanitizer removes executable embedded markup and sanitizes descendants before unwrapping', () => {
  assert.ok(indexSource.includes("['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','TEMPLATE','SVG','MATH'].includes(child.tagName)"));
  assert.ok(indexSource.includes('walk(child);\n        child.replaceWith(...child.childNodes);'));
  assert.ok(indexSource.includes("const safeHtml=html?manualThesisSanitizeHtml(html,true):'';"));
  assert.ok(indexSource.includes("clipboard?.getData('text/html')"));
});

test('Manual Thesis editor remembers and restores the insertion range', () => {
  assert.ok(indexSource.includes('savedRange: null'));
  assert.ok(indexSource.includes('function manualThesisRememberSelection()'));
  assert.ok(indexSource.includes('function manualThesisRestoreSelection()'));
  assert.ok(indexSource.includes('selection.getRangeAt(0).cloneRange()'));
  assert.ok(indexSource.includes('selection.addRange(saved)'));
});

test('formatting and insertion controls preserve the editor selection', () => {
  assert.ok(indexSource.includes('if(!manualThesisRestoreSelection()) byId(\'manualThesisChapterBody\').focus();'));
  assert.ok(indexSource.includes('btn.addEventListener(\'mousedown\',e=>{manualThesisRememberSelection();e.preventDefault();});'));
  assert.ok(indexSource.includes('byId(\'manualThesisFigureSelect\').addEventListener(\'focus\',manualThesisRememberSelection)'));
  assert.ok(indexSource.includes('manualThesisRememberSelection();manualThesisUpdatePreview();'));
});

test('DOCX exporter retains table captions and rich cell content', () => {
  assert.ok(source.includes("const caption=node.querySelector(':scope > caption')"));
  assert.ok(source.includes("const captionXml=caption ? paragraph(caption.innerText||caption.textContent,'Caption') : ''"));
  assert.ok(source.includes(":scope > tfoot > tr"));
  assert.ok(source.includes("[...(cell?.childNodes||[])].forEach(child=>{"));
  assert.ok(source.includes("cell?.tagName==='TH'"));
});

test('DOCX text serialization preserves spaces around inline formatting nodes', () => {
  assert.ok(source.includes("if (!raw.trim()) return '';"));
  assert.ok(source.includes("return run(raw.replace(/\\s+/g,' '),style);"));
  assert.ok(!source.includes("node.nodeValue.replace(/\\s+/g,' ').trim()"));
});

test('DOCX exporter preserves bold italic and underline run properties', () => {
  assert.ok(source.includes("style.bold?'<w:b/>'"));
  assert.ok(source.includes("style.italic?'<w:i/>'"));
  assert.ok(source.includes("style.underline?'<w:u w:val=\"single\"/>'"));
  assert.ok(source.includes("nodeXml(child,imageMap,nextStyle)"));
  assert.ok(source.includes("tag==='u'"));
});

test('DOCX table cells wrap direct inline content in Word paragraphs', () => {
  assert.ok(source.includes("const flushInline=()=>{if(inlineRuns){cellParts.push('<w:p>'+inlineRuns+'</w:p>');inlineRuns='';}};"));
  assert.ok(source.includes("child.nodeType===Node.TEXT_NODE || (child.nodeType===Node.ELEMENT_NODE"));
  assert.ok(source.includes("const cellContent=cellParts.join('') || (cell?paragraph(cell.innerText||cell.textContent):paragraph(''))"));
});

test('DOCX exporter keeps ordered list numbering instead of converting every item to bullets', () => {
  assert.ok(source.includes("const ordered=list?.tagName?.toLowerCase()==='ol'"));
  assert.ok(source.includes("const marker=ordered?(itemNumber+'. '):'• '"));
  assert.ok(source.includes("filter(child=>child.tagName==='LI').indexOf(node)+1"));
});
