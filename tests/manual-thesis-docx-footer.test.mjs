import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../assets/js/manual-thesis-docx.js', import.meta.url), 'utf8');

test('DOCX package declares the footer content type', () => {
  assert.match(source, /PartName="\\/word\\/footer1\\.xml" ContentType="application\\/vnd\\.openxmlformats-officedocument\\.wordprocessingml\\.footer\\+xml"/);
});

test('document relationships connect the default footer part', () => {
  assert.match(source, /Id="rIdFooter1" Type="http:\\/\\/schemas\\.openxmlformats\\.org\\/officeDocument\\/2006\\/relationships\\/footer" Target="footer1\\.xml"/);
});

test('section properties reference the default footer', () => {
  assert.match(source, /<w:footerReference w:type="default" r:id="rIdFooter1"\\/>/);
});

test('footer contains a centered dynamic PAGE field, not a fixed page number', () => {
  assert.match(source, /<w:ftr[\\s\\S]*?<w:jc w:val="center"\\/>[\\s\\S]*?<w:instrText xml:space="preserve"> PAGE <\\/w:instrText>[\\s\\S]*?<w:fldChar w:fldCharType="end"\\/>[\\s\\S]*?<\\/w:ftr>/);
});
