// ORIE Presentation Studio PPTX writer (assets/js/orie-pptx.js): builds a real deck in Node, checks the package,
// then (when available) opens it with python-pptx and renders it with LibreOffice.
// Run: node tests/orie/orie_pptx.test.mjs [output-dir]
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = process.argv[2] || path.join(process.env.TMPDIR || '/tmp', 'ocued-pptx');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (ok, name, detail) => { ok ? pass++ : fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ' — ' + detail : ''}`); };

const ctx = { TextEncoder, Uint8Array, Uint32Array, Date, Math, String, Array, Error, JSON };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/js/orie-pptx.js'), 'utf8'), ctx);
const P = ctx.OcuPptx;

// A small real PNG (chart-like) made without any library.
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; const bar = x % 40 < 28 && y > h - ((x / 40 | 0) + 1) * (h / 8); raw[o] = bar ? rgb[0] : 255; raw[o + 1] = bar ? rgb[1] : 255; raw[o + 2] = bar ? rgb[2] : 255; } }
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(P.crc32(new Uint8Array(b.subarray(4, 8 + d.length))), 8 + d.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
const logo = new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/brand/ocued-logo-horizontal-web.png')));
const logoRev = new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/brand/ocued-logo-horizontal-reversed-web.png')));
const deck = {
  title: 'Diabetic Retinopathy Screening: What Residents Must Know', subtitle: 'Teaching session for ophthalmology residents', byline: 'OcuEd · Prepared with ORIE',
  references: [{ id: 'S1', citation: 'Wong TY, et al. Diabetic retinopathy. Nat Rev Dis Primers. 2016;2:16012.' }, { id: 'S2', citation: 'ETDRS Research Group. Grading diabetic retinopathy from stereoscopic color fundus photographs. Ophthalmology. 1991;98:786-806.' }],
  slides: [
    { layout: 'title', title: 'Diabetic Retinopathy Screening: What Residents Must Know', notes: 'Welcome everyone.' },
    { layout: 'section', title: 'Why screening matters', bullets: ['A preventable cause of vision loss'] },
    { layout: 'bullets', title: 'Key points', bullets: ['Diabetic retinopathy is a leading cause of preventable blindness [S1]', 'Grading follows ETDRS principles [S2]', 'Refer sight-threatening disease promptly', 'Special characters: <tag> & "quotes" — résumé, ≥, µm'], notes: 'Explain each point.\nThen pause for questions.', sources: ['S1', 'S2'] },
    { layout: 'two_column', title: 'NPDR vs PDR', left: ['Microaneurysms', 'Dot-blot haemorrhages', 'Venous beading'], right: ['Neovascularisation', 'Vitreous haemorrhage', 'Tractional detachment'], sources: ['S2'] },
    { layout: 'bullets', title: 'Chart from your own data', bullets: ['Entered by the presenter; not AI-generated'], image: { data: png(400, 260, [0, 167, 157]), alt: 'Bar chart', caption: 'Figure 1. Example chart' } },
    { layout: 'image', title: 'Full-width figure', image: { data: png(600, 300, [11, 45, 77]), alt: 'Figure' } },
    { layout: 'summary', title: 'Summary', bullets: ['Screen every person with diabetes', 'Grade consistently', 'Refer early'] },
    { layout: 'references', title: 'References' },
  ],
};
const bytes = P.build(deck, { logo, logoReversed: logoRev });
const file = path.join(OUT, 'orie-test-deck.pptx');
fs.writeFileSync(file, bytes);
check(bytes[0] === 0x50 && bytes[1] === 0x4b && bytes.length > 30000, 'a ZIP package is produced', bytes.length);

// unzip listing with Python (stdlib) to check the parts and that every XML part parses
const py = (code, ...args) => execFileSync('python3', ['-I', '-c', code, ...args], { encoding: 'utf8' });
const listing = JSON.parse(py(`import zipfile,json,sys
from xml.dom import minidom
z=zipfile.ZipFile(sys.argv[1]); bad=[]
for n in z.namelist():
  if n.endswith('.xml') or n.endswith('.rels'):
    try: minidom.parseString(z.read(n))
    except Exception as e: bad.append(n+': '+str(e))
print(json.dumps({'names':z.namelist(),'bad':bad,'crc':z.testzip()}))`, file));
check(listing.crc === null, 'ZIP CRCs are valid');
check(listing.bad.length === 0, 'every XML part is well-formed', listing.bad.join('; '));
check(['[Content_Types].xml', 'ppt/presentation.xml', 'ppt/slides/slide8.xml', 'ppt/notesSlides/notesSlide3.xml', 'ppt/theme/theme1.xml', 'ppt/media/image1.png'].every(n => listing.names.includes(n)), 'all package parts present');

let havePptx = true;
try { py('import pptx'); } catch { havePptx = false; }
if (havePptx) {
  const info = JSON.parse(py(`import json,sys
from pptx import Presentation
p=Presentation(sys.argv[1]); out=[]
for s in p.slides:
  texts=[sh.text_frame.text for sh in s.shapes if sh.has_text_frame]
  pics=sum(1 for sh in s.shapes if sh.shape_type==13)
  out.append({'title': s.shapes.title.text if s.shapes.title is not None else None,'texts':texts,'pics':pics,'notes': s.notes_slide.notes_text_frame.text if s.has_notes_slide else ''})
print(json.dumps({'w':p.slide_width,'h':p.slide_height,'slides':out}))`, file));
  check(info.slides.length === 8 && info.w === 12192000 && info.h === 6858000, 'python-pptx opens it: 8 widescreen slides');
  check(info.slides.every(s => s.title && s.title.length > 2), 'every slide has a real title placeholder');
  check(info.slides[2].texts.some(t => t.includes('Special characters: <tag> & "quotes" — résumé, ≥, µm')), 'text is editable and special characters survive');
  check(/Explain each point\.\nThen pause/.test(info.slides[2].notes), 'speaker notes are kept');
  check(info.slides[4].pics >= 2 && info.slides[0].pics === 1, 'images and logo embedded');
  check(info.slides[7].texts.some(t => t.includes('[S2] ETDRS Research Group')), 'references slide lists the sources');
} else console.log('  SKIP python-pptx checks (python-pptx not installed)');

let soffice = null;
for (const c of ['soffice', 'libreoffice']) { try { execFileSync('which', [c]); soffice = c; break; } catch { /* next */ } }
if (soffice) {
  try {
    execFileSync(soffice, ['--headless', '--convert-to', 'pdf', '--outdir', OUT, file], { stdio: 'ignore', timeout: 120000 });
    const pdf = path.join(OUT, 'orie-test-deck.pdf');
    const pages = fs.existsSync(pdf) ? (fs.readFileSync(pdf, 'latin1').match(/\/Type\s*\/Page[^s]/g) || []).length : 0;
    check(pages === 8, 'LibreOffice renders all 8 slides', pages);
  } catch (e) { check(false, 'LibreOffice renders the deck', e.message); }
} else console.log('  SKIP LibreOffice render (not installed)');

let threw = false; try { P.build({ slides: [] }); } catch { threw = true; }
check(threw, 'an empty deck is refused');
check(P.imageInfo({ data: new Uint8Array([1, 2, 3]) }) === null && P.imageInfo({ data: png(10, 7, [0, 0, 0]) }).w === 10, 'only real PNG/JPEG images are embedded; size read from the file');

console.log(`RESULT orie pptx: ${pass} passed, ${fail} failed (deck: ${file})`);
process.exit(fail ? 1 : 0);
