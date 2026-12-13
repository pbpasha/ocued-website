// Builds the OcuEd logo and icon files from the APPROVED master artwork. It only scales, converts
// and (for app icons, where Android/iOS require it) places the unchanged icon on a navy square.
// It never redraws or recolours the artwork.
//
//   node tools/brand/build_assets.mjs <source-dir> [output-root]
//
// <source-dir> holds the approved masters (SVG preferred; PNG at least 1024 px accepted):
//   horizontal.(svg|png)            header logo for light backgrounds        (required)
//   horizontal-reversed.(svg|png)   header logo for the navy sidebar/footer  (optional)
//   primary.(svg|png)               certificates, presentations              (required)
//   primary-reversed.(svg|png)      the same for dark backgrounds            (optional)
//   icon.(svg|png)                  square symbol for app icons / favicon    (required)
// Output (default: the repository root): assets/brand/*, assets/icons/*, favicon.ico, site.webmanifest,
// plus assets/brand/_preview.html (contact sheet, not for publishing).
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const NAVY = '#0B2D4D', TEAL = '#00A79D', BLUE = '#08A0E9';
const [src, outRoot = resolve(new URL('../..', import.meta.url).pathname)] = process.argv.slice(2);
if (!src) { console.error('usage: node tools/brand/build_assets.mjs <source-dir> [output-root]'); process.exit(2); }
const brand = join(outRoot, 'assets/brand'), icons = join(outRoot, 'assets/icons');
mkdirSync(brand, { recursive: true }); mkdirSync(icons, { recursive: true });

const report = [];
function find(name, required) {
  for (const ext of ['svg', 'png']) { const p = join(src, `${name}.${ext}`); if (existsSync(p)) return { path: p, ext }; }
  if (required) { console.error(`missing required master: ${name}.svg or ${name}.png in ${src}`); process.exit(1); }
  return null;
}
// SVGs are published as files and shown with <img>: they must be self-contained and safe.
function checkSvg(p) {
  const s = readFileSync(p, 'utf8'), issues = [];
  if (/<script|on[a-z]+\s*=/i.test(s)) issues.push('contains script or event handlers (not allowed)');
  if (/(xlink:)?href\s*=\s*["'](?!#|data:)/i.test(s)) issues.push('references an external file (will not load under the site security policy)');
  if (/<text[\s>]/i.test(s)) issues.push('uses live text: fonts may differ on other devices; convert text to outlines');
  if (!/viewBox=/i.test(s)) issues.push('has no viewBox (cannot scale cleanly)');
  if (/<foreignObject/i.test(s)) issues.push('contains foreignObject');
  return issues;
}
const dataUrl = f => `data:${f.ext === 'svg' ? 'image/svg+xml' : 'image/png'};base64,${readFileSync(f.path).toString('base64')}`;

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
async function natural(f) {
  await page.setContent(`<img id=i src="${dataUrl(f)}">`);
  await page.waitForFunction(() => document.getElementById('i').complete);
  return page.evaluate(() => { const i = document.getElementById('i'); return { w: i.naturalWidth, h: i.naturalHeight }; });
}
// Render the artwork into a w×h canvas: contained, centred, optional background and inner padding ratio.
async function render(f, w, h, out, { bg = null, pad = 0 } = {}) {
  const inner = 1 - 2 * pad;
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<html><body style="margin:0;width:${w}px;height:${h}px;display:grid;place-items:center;background:${bg || 'transparent'}">
    <img id=i src="${dataUrl(f)}" style="max-width:${w * inner}px;max-height:${h * inner}px;width:${w * inner}px;height:${h * inner}px;object-fit:contain"></body></html>`);
  await page.waitForFunction(() => document.getElementById('i').complete);
  await page.screenshot({ path: out, omitBackground: !bg, clip: { x: 0, y: 0, width: w, height: h } });
}
async function pdf(f, out) {
  const { w, h } = await natural(f);
  const W = 1000, H = Math.round(1000 * h / w);
  await page.setContent(`<html><body style="margin:0"><img id=i src="${dataUrl(f)}" style="width:${W}px;height:${H}px;display:block"></body></html>`);
  await page.waitForFunction(() => document.getElementById('i').complete);
  await page.pdf({ path: out, width: `${W}px`, height: `${H}px`, printBackground: true, pageRanges: '1' });
}
// ICO with embedded PNGs (supported by every current browser).
function ico(pngs, out) {
  const head = Buffer.alloc(6 + 16 * pngs.length); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = head.length; const bodies = [];
  pngs.forEach(({ size, buf }, k) => {
    const e = 6 + 16 * k; head.writeUInt8(size >= 256 ? 0 : size, e); head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6); head.writeUInt32LE(buf.length, e + 8); head.writeUInt32LE(off, e + 12);
    off += buf.length; bodies.push(buf);
  });
  writeFileSync(out, Buffer.concat([head, ...bodies]));
}

const M = {
  horizontal: find('horizontal', true), horizontalRev: find('horizontal-reversed', false),
  primary: find('primary', true), primaryRev: find('primary-reversed', false), icon: find('icon', true)
};
for (const [k, f] of Object.entries(M)) {
  if (!f) { report.push(`- ${k}: not supplied`); continue; }
  const n = await natural(f);
  const issues = f.ext === 'svg' ? checkSvg(f.path) : (Math.max(n.w, n.h) < 1024 ? ['PNG smaller than 1024 px: icons and print output may be soft'] : []);
  report.push(`- ${k}: ${f.ext.toUpperCase()} ${n.w}×${n.h}${issues.length ? ' — CHECK: ' + issues.join('; ') : ' — OK'}`);
}

async function logo(f, base) {
  if (!f) return;
  if (f.ext === 'svg') copyFileSync(f.path, join(brand, `${base}.svg`));
  const { w, h } = await natural(f);
  const W = 3000, H = Math.round(3000 * h / w);
  await render(f, W, H, join(brand, `${base}.png`));
  // Web-size PNG fallback at 2× the 42 px header height.
  await render(f, Math.round(84 * w / h), 84, join(brand, `${base}@2x.png`));
}
await logo(M.horizontal, 'ocued-logo-horizontal');
await logo(M.horizontalRev, 'ocued-logo-horizontal-reversed');
await logo(M.primary, 'ocued-logo-primary');
await logo(M.primaryRev, 'ocued-logo-primary-reversed');
await pdf(M.primary, join(brand, 'ocued-logo-primary.pdf'));

const I = M.icon;
if (I.ext === 'svg') { copyFileSync(I.path, join(icons, 'icon.svg')); copyFileSync(I.path, join(icons, 'favicon.svg')); }
await render(I, 192, 192, join(icons, 'icon-192.png'));
await render(I, 512, 512, join(icons, 'icon-512.png'));
// Android "maskable" icon: artwork kept inside the central safe zone on a solid navy square.
await render(I, 512, 512, join(icons, 'icon-maskable-512.png'), { bg: NAVY, pad: 0.12 });
// iOS ignores transparency: solid background required.
await render(I, 180, 180, join(icons, 'apple-touch-icon.png'), { bg: NAVY, pad: 0.08 });
const tmp = [];
for (const s of [16, 32, 48]) { const p = join(icons, `favicon-${s}.png`); await render(I, s, s, p); tmp.push({ size: s, buf: readFileSync(p) }); }
ico(tmp, join(outRoot, 'favicon.ico'));

writeFileSync(join(outRoot, 'site.webmanifest'), JSON.stringify({
  name: 'OcuEd — Ocular Education & Research', short_name: 'OcuEd', start_url: '/', scope: '/', display: 'standalone',
  background_color: '#FFFFFF', theme_color: NAVY,
  icons: [
    { src: '/assets/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/assets/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/assets/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
  ]
}, null, 2) + '\n');

// Contact sheet for review (light and navy backgrounds, real sizes).
const rel = p => p.replace(outRoot + '/', '../../');
const tile = (file, bg, h) => `<div style="background:${bg};padding:16px;border-radius:12px;display:inline-block;margin:6px"><img src="${file}" style="height:${h}px"></div>`;
const has = n => existsSync(join(brand, n));
writeFileSync(join(brand, '_preview.html'), `<!doctype html><meta charset=utf-8><title>OcuEd assets</title>
<body style="font:14px system-ui;margin:24px;color:${NAVY}"><h1>OcuEd brand assets</h1>
<p>Colours: <b style="color:${NAVY}">Navy ${NAVY}</b> · <b style="color:${TEAL}">Teal ${TEAL}</b> · <b style="color:${BLUE}">Blue ${BLUE}</b></p>
<h2>Header logo (42 px, as on the site)</h2>${tile('ocued-logo-horizontal@2x.png', '#fff', 42)}${has('ocued-logo-horizontal-reversed@2x.png') ? tile('ocued-logo-horizontal-reversed@2x.png', NAVY, 42) : ''}
<h2>Primary logo</h2>${tile('ocued-logo-primary.png', '#fff', 220)}${has('ocued-logo-primary-reversed.png') ? tile('ocued-logo-primary-reversed.png', NAVY, 220) : ''}
<h2>App icons</h2>${tile('../icons/icon-512.png', '#eef2f5', 128)}${tile('../icons/icon-maskable-512.png', '#eef2f5', 128)}
<div style="display:inline-block;margin:6px;padding:16px;background:#eef2f5;border-radius:12px"><img src="../icons/icon-maskable-512.png" style="height:128px;border-radius:50%"><br><small>maskable, circle crop</small></div>
${tile('../icons/apple-touch-icon.png', '#eef2f5', 90)}
<h2>Favicon (actual sizes)</h2>${['16', '32', '48'].map(s => tile(`../icons/favicon-${s}.png`, '#fff', +s)).join('')}
<h2>Source check</h2><pre>${report.join('\n').replace(/</g, '&lt;')}</pre></body>`);
await browser.close();
console.log('Source check:\n' + report.join('\n'));
console.log('Built into', outRoot);
