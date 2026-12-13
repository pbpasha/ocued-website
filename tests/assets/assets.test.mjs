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
  check(logos.length === 3 && logos.every(i => /alt="OcuEd — Ocular Education &amp; Research"/.test(i)), 'homepage, admin sidebar and student header logos have descriptive alt text', logos.length);
  check(/<img class="lp-logo" src="assets\/brand\/ocued-logo-stacked-web\.png"/.test(html), 'homepage shows the stacked approved logo');
}
const expect = {
  'assets/brand/ocued-logo-horizontal.png': [726, 241], 'assets/brand/ocued-logo-horizontal-reversed.png': [726, 241],
  'assets/brand/ocued-logo-horizontal-web.png': [506, 168], 'assets/brand/ocued-logo-horizontal-reversed-web.png': [506, 168],
  'assets/brand/ocued-symbol.png': [261, 215], 'assets/brand/ocued-symbol-reversed.png': [261, 215],
  'assets/brand/ocued-symbol-web.png': [261, 215], 'assets/brand/ocued-symbol-reversed-web.png': [261, 215],
  'assets/brand/ocued-logo-stacked-web.png': [504, 345],
  'assets/icons/icon-master.png': [1024, 1024], 'assets/icons/icon-192.png': [192, 192], 'assets/icons/icon-512.png': [512, 512],
  'assets/icons/icon-maskable-512.png': [512, 512], 'assets/icons/apple-touch-icon.png': [180, 180]
};
check(existsSync(resolve(ROOT, 'assets/brand/source/ocued-logo-reference.png')), 'the approved reference image is kept unchanged in assets/brand/source/');
check(!existsSync(resolve(ROOT, 'assets/brand/ocued-logo-primary.png')), 'earlier (superseded) logo samples are not shipped');
for (const [f, [w, h]] of Object.entries(expect)) {
  const d = existsSync(resolve(ROOT, f)) && png(resolve(ROOT, f));
  check(d && d.w === w && d.h === h, `${f} is a ${w}×${h} PNG`, d ? `${d.w}×${d.h}` : 'missing or not PNG');
}
for (const f of ['assets/brand/ocued-logo-horizontal-web.png', 'assets/brand/ocued-logo-horizontal-reversed-web.png', 'assets/brand/ocued-symbol-reversed-web.png', 'assets/brand/ocued-symbol-web.png', 'assets/brand/ocued-logo-stacked-web.png']) {
  const kb = statSync(resolve(ROOT, f)).size / 1024;
  check(kb < 60, `${f} is light enough for phones (${kb.toFixed(0)} KB)`);
}
// Pixel checks against the approved reference (assets/brand/source/ocued-logo-reference.png).
const { inflateSync } = await import('node:zlib');
function rgba(file) {   // minimal PNG decoder (8-bit RGB, RGBA or palette, non-interlaced) for pixel checks
  const b = readFileSync(file); let i = 8, w, h, bpp, data = [], pal = null, trns = null;
  while (i < b.length) { const len = b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8), body = b.subarray(i + 8, i + 8 + len);
    if (type === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); if (body[8] !== 8 || ![2, 3, 6].includes(body[9]) || body[12]) return null; bpp = { 6: 4, 2: 3, 3: 1 }[body[9]]; }
    if (type === 'PLTE') pal = body; if (type === 'tRNS') trns = body;
    if (type === 'IDAT') data.push(body); i += 12 + len; }
  const raw = inflateSync(Buffer.concat(data)), stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) { const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) { const a = x >= bpp ? out[y * stride + x - bpp] : 0, up = y ? out[(y - 1) * stride + x] : 0, c = (x >= bpp && y) ? out[(y - 1) * stride + x - bpp] : 0;
      const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
      out[y * stride + x] = (row[x] + [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f]) & 255; } }
  if (bpp === 1) return { w, h, at: (x, y) => { const k = out[y * w + x]; return [pal[3 * k], pal[3 * k + 1], pal[3 * k + 2], trns && k < trns.length ? trns[k] : 255]; } };
  return { w, h, at: (x, y) => { const o = (y * w + x) * bpp; return bpp === 4 ? [...out.subarray(o, o + 4)] : [...out.subarray(o, o + 3), 255]; } };
}
const ref = rgba(resolve(ROOT, 'assets/brand/source/ocued-logo-reference.png'));
const light = rgba(resolve(ROOT, 'assets/brand/ocued-logo-horizontal.png'));
const rev = rgba(resolve(ROOT, 'assets/brand/ocued-logo-horizontal-reversed.png'));
const OX = 78, OY = 782, WHITE = 254;   // where the logo crop sits on the reference canvas
{ // light logo over the canvas white reproduces the reference pixel for pixel (nothing redrawn)
  let worst = 0;
  for (let y = 0; y < light.h; y++) for (let x = 0; x < light.w; x++) {
    const [r, g, b, a] = light.at(x, y), q = ref.at(x + OX, y + OY), k = a / 255;
    worst = Math.max(worst, ...[r, g, b].map((v, c) => Math.abs(v * k + WHITE * (1 - k) - q[c])));
  }
  check(worst <= 16, 'header logo over white matches the approved reference (no redrawing)', `largest difference ${worst.toFixed(0)}`);
}
{ // complete artwork: transparent margin on every side, so nothing (tagline included) is clipped
  let edge = 0;
  for (let x = 0; x < light.w; x++) for (const y of [0, 1, 2, light.h - 3, light.h - 2, light.h - 1]) if (light.at(x, y)[3] > 20) edge++;
  for (let y = 0; y < light.h; y++) for (const x of [0, 1, 2, light.w - 3, light.w - 2, light.w - 1]) if (light.at(x, y)[3] > 20) edge++;
  let tag = 0; for (let y = light.h - 50; y < light.h - 3; y++) for (let x = 0; x < light.w; x++) { const [r, g, , a] = light.at(x, y); if (a > 200 && g > r + 80) tag++; }
  check(edge === 0 && tag > 1500, 'logo is complete: tagline fully inside the image, nothing touches the edges', `edge pixels ${edge}, tagline pixels ${tag}`);
}
for (const [name, im] of [['header', light], ['reversed', rev]]) { // divider: one continuous straight line
  let best = 0, bestX = 0;
  for (let x = 240; x < 270; x++) { let run = 0, top = 0; for (let y = 0; y < im.h; y++) { run = im.at(x, y)[3] > 128 ? run + 1 : 0; top = Math.max(top, run); } if (top > best) { best = top; bestX = x; } }
  check(best > 0.45 * im.h, `${name} logo: divider is one continuous line`, `longest run ${best}px at x=${bestX}`);
}
{ // reversed: same shape (alpha) everywhere; teal and blue parts unchanged; navy parts now light
  let shape = 0, colour = 0, navyLeft = 0;
  for (let y = 0; y < rev.h; y++) for (let x = 0; x < rev.w; x++) {
    const l = light.at(x, y), r = rev.at(x, y);
    if (l[3] !== r[3]) shape++;
    if (l[3] > 200 && l[1] >= 140 && (l[0] !== r[0] || l[1] !== r[1] || l[2] !== r[2])) colour++;
    if (r[3] > 200 && x > 270 && r[1] < 80) navyLeft++;
  }
  check(shape === 0 && colour === 0 && navyLeft === 0, 'reversed logo: same artwork, teal/blue unchanged, navy lettering shown in white', `shape ${shape}, teal/blue changed ${colour}, navy left ${navyLeft}`);
}
{ // stacked homepage logo: the approved symbol, placed unscaled at the top centre (only the web palette applied)
  const st = rgba(resolve(ROOT, 'assets/brand/ocued-logo-stacked-web.png')), sym = rgba(resolve(ROOT, 'assets/brand/ocued-symbol.png'));
  let x0 = sym.w, y0 = sym.h, x1 = 0, y1 = 0;
  for (let y = 0; y < sym.h; y++) for (let x = 0; x < sym.w; x++) if (sym.at(x, y)[3] > 12) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const sw = x1 - x0 + 1, ox = Math.floor((st.w - sw) / 2) - x0, oy = 8 - y0;
  // Limits come from the approved ocued-symbol-web.png, which has the same 256-colour web palette: against
  // ocued-symbol.png it differs by up to 32 at anti-aliased edges, mean alpha 1.0, mean colour 4.1.
  let alpha = 0, colour = 0, sumA = 0, sumC = 0, n = 0, nc = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const a = sym.at(x, y), b = st.at(x + ox, y + oy), da = Math.abs(a[3] - b[3]);
    alpha = Math.max(alpha, da); sumA += da; n++;
    if (a[3] > 200) { const dc = Math.max(...[0, 1, 2].map(c => Math.abs(a[c] - b[c]))); colour = Math.max(colour, dc); sumC += dc; nc++; }
  }
  const mA = sumA / n, mC = sumC / nc;
  check(alpha <= 64 && colour <= 48 && mA < 2 && mC < 6, 'stacked logo: symbol is the approved artwork (same shape and colours)',
    `worst alpha ${alpha}, worst colour ${colour}, mean alpha ${mA.toFixed(2)}, mean colour ${mC.toFixed(2)}`);
  let ink = 0; for (let y = y1 + oy + 1; y < st.h; y++) for (let x = 0; x < st.w; x++) if (st.at(x, y)[3] > 200) ink++;
  check(ink > 8000, 'stacked logo: wordmark, descriptor and tagline below the symbol', `${ink} px`);
}
check(/class="hero-art"><img src="assets\/brand\/ocued-symbol-web\.png"/.test(html) && !/class="hero-art">👁/.test(html), 'student welcome card shows the OcuEd symbol, not an emoji eye');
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
