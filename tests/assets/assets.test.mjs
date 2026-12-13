// Brand asset checks (files only, no browser): every image, icon and manifest the page refers to exists,
// is a real PNG/ICO of the stated size, and the web logos are small enough for phones.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
let pass = 0, fail = 0;
const check = (ok, name, detail) => { ok ? pass++ : fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ' — ' + detail : ''}`); };
const png = p => { const b = readFileSync(p); return b.slice(1, 4).toString() === 'PNG' ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20), alpha: b[25] === 6 } : null; };

const refs = [...new Set([...html.matchAll(/(?:src|href)="((?:assets\/|favicon|site\.)[^"]+)"/g)].map(m => m[1]))];
check(refs.length >= 6, 'index.html refers to the logo, icon and manifest files', refs.join(', '));
for (const r of refs) check(existsSync(resolve(ROOT, r)), `referenced file exists: ${r}`);
for (const [tag, attr] of [['img', 'alt']]) {
  const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map(m => m[0]);
  check(imgs.every(i => /\swidth="\d+"/.test(i) && /\sheight="\d+"/.test(i)), 'every <img> has width and height (no layout jump)');
  const logos = imgs.filter(i => /ocued-logo/.test(i) && !/intro-logo/.test(i));
  check(logos.length === 3 && logos.every(i => /alt="OcuEd — Ocular Education &amp; Research"/.test(i)), 'header, sidebar and footer logos have descriptive alt text', logos.length);
}
const expect = {
  'assets/brand/ocued-logo-horizontal.png': [2005, 589], 'assets/brand/ocued-logo-horizontal-reversed.png': [2005, 589],
  'assets/brand/ocued-logo-primary.png': [1312, 1168], 'assets/brand/ocued-logo-primary-reversed.png': [1312, 1168],
  'assets/brand/ocued-logo-horizontal-web.png': [572, 168], 'assets/brand/ocued-logo-horizontal-reversed-web.png': [572, 168],
  'assets/brand/ocued-symbol-reversed.png': [713, 588], 'assets/brand/ocued-symbol-reversed-web.png': [320, 264],
  'assets/icons/icon-master.png': [658, 658], 'assets/icons/icon-192.png': [192, 192], 'assets/icons/icon-512.png': [512, 512],
  'assets/icons/icon-maskable-512.png': [512, 512], 'assets/icons/apple-touch-icon.png': [180, 180]
};
for (const [f, [w, h]] of Object.entries(expect)) {
  const d = existsSync(resolve(ROOT, f)) && png(resolve(ROOT, f));
  check(d && d.w === w && d.h === h, `${f} is a ${w}×${h} PNG`, d ? `${d.w}×${d.h}` : 'missing or not PNG');
}
for (const f of ['assets/brand/ocued-logo-horizontal-web.png', 'assets/brand/ocued-logo-horizontal-reversed-web.png', 'assets/brand/ocued-symbol-reversed-web.png']) {
  const kb = statSync(resolve(ROOT, f)).size / 1024;
  check(kb < 60, `${f} is light enough for phones (${kb.toFixed(0)} KB)`);
}
// Divider between symbol and wordmark: one continuous line from y=100 to y=475 (2005×589 masters).
const { inflateSync } = await import('node:zlib');
function rgba(file) {   // minimal PNG decoder (8-bit RGBA, non-interlaced) for pixel checks
  const b = readFileSync(file); let i = 8, w, h, data = [];
  while (i < b.length) { const len = b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8), body = b.subarray(i + 8, i + 8 + len);
    if (type === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); if (body[8] !== 8 || body[9] !== 6) return null; }
    if (type === 'IDAT') data.push(body); i += 12 + len; }
  const raw = inflateSync(Buffer.concat(data)), out = Buffer.alloc(w * h * 4), bpp = 4, stride = w * 4;
  for (let y = 0; y < h; y++) { const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) { const a = x >= bpp ? out[y * stride + x - bpp] : 0, up = y ? out[(y - 1) * stride + x] : 0, c = (x >= bpp && y) ? out[(y - 1) * stride + x - bpp] : 0;
      const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
      out[y * stride + x] = (row[x] + [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f]) & 255; } }
  return { w, h, at: (x, y) => out.subarray((y * w + x) * 4, (y * w + x) * 4 + 4) };
}
for (const f of ['assets/brand/ocued-logo-horizontal.png', 'assets/brand/ocued-logo-horizontal-reversed.png']) {
  const im = rgba(resolve(ROOT, f));
  const widths = []; for (let y = 100; y <= 475; y++) { let n = 0; for (let x = 686; x < 708; x++) if (im.at(x, y)[3] > 128) n++; widths.push(n); }
  check(im && widths.every(n => n >= 7 && n <= 9), `${f}: divider is one continuous, even line`, `widths ${Math.min(...widths)}–${Math.max(...widths)}`);
}
{
  const im = rgba(resolve(ROOT, 'assets/brand/ocued-logo-horizontal-reversed.png')); let teal = 0, dark = 0;
  for (let y = 545; y < im.h; y++) for (let x = 760; x < 1880; x++) { const [r, g, b, a] = im.at(x, y); if (a === 255 && g > r + 30) { if (g > 150) teal++; else dark++; } }
  check(teal > 1000 && dark === 0, 'reversed logo: tagline in brand teal (readable on navy)', `teal ${teal}, dark ${dark}`);
}
check(/class="hero-art"><img src="assets\/brand\/ocued-symbol-reversed-web\.png"/.test(html) && !/class="hero-art">👁/.test(html), 'dashboard hero shows the OcuEd symbol, not an emoji eye');
const ico = readFileSync(resolve(ROOT, 'favicon.ico'));
const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, k) => ico[6 + 16 * k] || 256).join(',');
check(ico.readUInt16LE(2) === 1 && sizes === '16,32,48', 'favicon.ico holds 16, 32 and 48 px', sizes);
const man = JSON.parse(readFileSync(resolve(ROOT, 'site.webmanifest'), 'utf8'));
check(man.short_name === 'OcuEd' && man.theme_color === '#0B2D4D' && man.start_url === '/' && man.display === 'standalone', 'manifest: name, navy theme colour, start page, standalone');
for (const ic of man.icons) {
  const d = png(resolve(ROOT, ic.src.replace(/^\//, '')));
  check(d && `${d.w}x${d.h}` === ic.sizes, `manifest icon ${ic.src} matches ${ic.sizes}${ic.purpose ? ' (' + ic.purpose + ')' : ''}`);
}
check(/name="theme-color" content="#0B2D4D"/.test(html), 'page theme colour is navy #0B2D4D');
check(/--navy:#0B2D4D;--teal:#00A79D;--blue:#08A0E9;/.test(html), 'approved brand colours defined');
check(!/#102b3f|#159b91/i.test(html), 'old navy/teal values fully replaced');
check(/\.btn\{[^}]*background:var\(--teal\);color:var\(--navy\)/.test(html) && /\.lp-btn\.primary\{background:var\(--teal\);color:var\(--navy\)/.test(html), 'teal buttons use navy text (Option A)');
check(!/[{;]color:var\(--(teal|blue)\)/.test(html.replace(/\.lp-trust li:before\{[^}]*\}/, '')), 'teal and blue never used as text colour (decorative check mark only)');
console.log(`RESULT assets: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
