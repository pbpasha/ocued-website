/* OcuEd thesis charts: draws publication-style graphs from the validated private master chart, in the browser.
   No chart library and no outside service. Data values never leave the browser; only the finished PNG is
   stored, privately, when the administrator saves it to Figures (production_illustrations, migration 012). */
(() => {
  'use strict';
  const W = 1800, H = 1200, FONT = '"Times New Roman", Times, serif';
  const COLOUR = ['#0b7a75', '#e07a1f', '#3b5ba9', '#c0392b', '#7d4ea1', '#5a8f29', '#b8860b', '#6b7b8c', '#d1495b', '#00798c'];
  const GREY = ['#2b2b2b', '#8a8a8a', '#c8c8c8', '#5a5a5a', '#a8a8a8', '#e0e0e0', '#444444', '#6e6e6e', '#b5b5b5', '#d6d6d6'];

  const natural = (a, b) => {
    const x = Number(a), y = Number(b);
    if (Number.isFinite(x) && Number.isFinite(y) && String(a).trim() !== '' && String(b).trim() !== '') return x - y;
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  };
  function niceScale(lo, hi, ticks = 6, whole = false) {
    if (!(hi > lo)) { const pad = Math.abs(lo) * 0.1 || 1; lo -= pad; hi += pad; }
    const raw = (hi - lo) / ticks, mag = 10 ** Math.floor(Math.log10(raw));
    let step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || 10 * mag;
    if (whole) step = Math.max(1, Math.ceil(step));      // counts: whole numbers only
    const min = Math.floor(lo / step) * step, max = Math.ceil(hi / step) * step, out = [];
    for (let v = min; v <= max + step / 2; v += step) out.push(+v.toPrecision(12));
    return { min, max, ticks: out, step };
  }
  const tick = v => String(+v.toFixed(4));
  const fmt = (v, dp) => (dp === undefined ? (Math.abs(v) >= 100 || Number.isInteger(v) ? String(Math.round(v * 100) / 100) : v.toFixed(2)) : v.toFixed(dp));

  function frame(ctx, title, subtitle) {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#111'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 46px ' + FONT; ctx.fillText(title, W / 2, 78, W - 120);
    if (subtitle) { ctx.font = '32px ' + FONT; ctx.fillStyle = '#444'; ctx.fillText(subtitle, W / 2, 124, W - 120); }
  }
  // Axes with a numeric y scale; returns a function mapping a value to a y pixel.
  function axes(ctx, box, yScale, yLabel, xLabel) {
    const { l, t, r, b } = box, y = v => b - (v - yScale.min) / (yScale.max - yScale.min) * (b - t);
    ctx.strokeStyle = '#ddd'; ctx.lineWidth = 2; ctx.font = '30px ' + FONT; ctx.fillStyle = '#222'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (const v of yScale.ticks) { const py = y(v); ctx.beginPath(); ctx.moveTo(l, py); ctx.lineTo(r, py); ctx.stroke(); ctx.fillText(tick(v), l - 16, py); }
    ctx.strokeStyle = '#111'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(l, t); ctx.lineTo(l, b); ctx.lineTo(r, b); ctx.stroke();
    ctx.save(); ctx.translate(48, (t + b) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.font = 'bold 34px ' + FONT; ctx.fillText(yLabel, 0, 0, b - t); ctx.restore();
    if (xLabel) { ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.font = 'bold 34px ' + FONT; ctx.fillText(xLabel, (l + r) / 2, Math.min(H - 30, b + (box.xGap || 110)), r - l); }
    return y;
  }
  function xLabels(ctx, labels, centres, b, slot) {
    ctx.fillStyle = '#222'; ctx.font = '30px ' + FONT; ctx.textBaseline = 'top';
    const rotate = labels.some(s => ctx.measureText(s).width > slot * 0.95);
    labels.forEach((s, i) => {
      if (rotate) { ctx.save(); ctx.translate(centres[i], b + 14); ctx.rotate(-Math.PI / 5); ctx.textAlign = 'right'; ctx.fillText(s, 0, 0, 320); ctx.restore(); }
      else { ctx.textAlign = 'center'; ctx.fillText(s, centres[i], b + 14, slot); }
    });
  }
  function legend(ctx, names, colours, x, y) {
    ctx.font = '30px ' + FONT; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    names.forEach((n, i) => { ctx.fillStyle = colours[i % colours.length]; ctx.fillRect(x, y + i * 48 - 14, 30, 30); ctx.strokeStyle = '#333'; ctx.lineWidth = 1.5; ctx.strokeRect(x, y + i * 48 - 14, 30, 30); ctx.fillStyle = '#222'; ctx.fillText(n, x + 44, y + i * 48, 300); });
  }

  // ---------- data preparation (spec from raw columns) ----------
  function categoriesOf(values, missing) {
    const counts = new Map();
    for (const v of values) { if (missing(v)) continue; const k = String(v).trim(); counts.set(k, (counts.get(k) || 0) + 1); }
    return [...counts.keys()].sort(natural).map(k => [k, counts.get(k)]);
  }
  function quantile(a, q) { const x = [...a].sort((p, n) => p - n), pos = (x.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos); return x[lo] + (x[hi] - x[lo]) * (pos - lo); }
  const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
  const sd = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };

  function build(spec, cols, h) {
    const { missing, num } = h, out = { ...spec };
    if (spec.type === 'bar' || spec.type === 'pie') {
      const cats = categoriesOf(cols.x, missing), n = cats.reduce((s, c) => s + c[1], 0);
      if (!cats.length) throw new Error('The chosen variable has no non-missing values.');
      if (cats.length > 30) throw new Error('This variable has ' + cats.length + ' categories; choose one with 30 or fewer for a chart.');
      return { ...out, cats, n, missing: cols.x.length - n };
    }
    if (spec.type === 'cluster') {
      const pairs = [];
      for (let i = 0; i < cols.x.length; i++) if (!missing(cols.x[i]) && !missing(cols.g[i])) pairs.push([String(cols.x[i]).trim(), String(cols.g[i]).trim()]);
      const xs = [...new Set(pairs.map(p => p[0]))].sort(natural), gs = [...new Set(pairs.map(p => p[1]))].sort(natural);
      if (!pairs.length) throw new Error('No rows have both variables filled in.');
      if (xs.length > 20 || gs.length > 8) throw new Error('Too many categories for a clustered bar chart (at most 20 bars and 8 groups).');
      const counts = gs.map(g => xs.map(x => pairs.filter(p => p[0] === x && p[1] === g).length));
      const totals = gs.map((g, j) => counts[j].reduce((s, c) => s + c, 0));
      return { ...out, xs, gs, counts, totals, n: pairs.length };
    }
    const numeric = arr => arr.map(num);
    if (spec.type === 'hist') {
      const v = numeric(cols.y).filter(x => x !== null);
      if (v.length < 2) throw new Error('A histogram needs at least two numeric values.');
      return { ...out, values: v, n: v.length, missing: cols.y.length - v.length };
    }
    if (spec.type === 'box' || spec.type === 'meansd') {
      const groups = new Map(), y = numeric(cols.y);
      for (let i = 0; i < y.length; i++) {
        if (y[i] === null) continue;
        const key = cols.g ? (missing(cols.g[i]) ? null : String(cols.g[i]).trim()) : 'All';
        if (key === null) continue;
        if (!groups.has(key)) groups.set(key, []); groups.get(key).push(y[i]);
      }
      const keys = [...groups.keys()].sort(natural);
      if (!keys.length) throw new Error('No numeric values to plot.');
      if (keys.length > 12) throw new Error('Too many groups (' + keys.length + '); choose a grouping variable with at most 12 groups.');
      return { ...out, groups: keys.map(k => [k, groups.get(k)]), n: keys.reduce((s, k) => s + groups.get(k).length, 0) };
    }
    if (spec.type === 'scatter') {
      const x = numeric(cols.x), y = numeric(cols.y), pts = [];
      for (let i = 0; i < x.length; i++) if (x[i] !== null && y[i] !== null) pts.push([x[i], y[i]]);
      if (pts.length < 3) throw new Error('A scatter plot needs at least three rows with both values.');
      return { ...out, pts, n: pts.length };
    }
    throw new Error('Choose a chart type.');
  }

  // ---------- drawing ----------
  function draw(canvas, d) {
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d'), pal = d.mono ? GREY : COLOUR;
    frame(ctx, d.title, d.subtitle);
    const box = { l: 190, t: 170, r: W - 70, b: H - 200 };
    // Rotated category labels need more room under the axis.
    const longLabels = list => { ctx.font = '30px ' + FONT; return list.some(s => ctx.measureText(String(s)).width > (box.r - box.l) / list.length * 0.95); };
    if (d.type === 'bar' && longLabels(d.cats.map(c => c[0]))) { box.b = H - 300; box.xGap = 280; }
    if (d.type === 'cluster' && longLabels(d.xs)) { box.b = H - 300; box.xGap = 280; }
    if ((d.type === 'box' || d.type === 'meansd') && longLabels(d.groups.map(([k, a]) => k + ' (n = ' + a.length + ')'))) { box.b = H - 300; box.xGap = 280; }
    if (d.type === 'pie') {
      const total = d.n, cx = 620, cy = 660, rad = 400; let a = -Math.PI / 2;
      d.cats.forEach(([, c], i) => {
        const s = c / total * Math.PI * 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, rad, a, a + s); ctx.closePath();
        ctx.fillStyle = pal[i % pal.length]; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.stroke();
        if (s > 0.25) { const m = a + s / 2; ctx.fillStyle = d.mono && i % 3 === 2 ? '#111' : '#fff'; ctx.font = 'bold 34px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText((100 * c / total).toFixed(1) + '%', cx + Math.cos(m) * rad * 0.62, cy + Math.sin(m) * rad * 0.62); }
        a += s;
      });
      legend(ctx, d.cats.map(([k, c]) => k + ': ' + c + ' (' + (100 * c / total).toFixed(1) + '%)'), pal, 1120, 360);
      return;
    }
    if (d.type === 'bar') {
      const vals = d.cats.map(([, c]) => d.percent ? 100 * c / d.n : c), sc = niceScale(0, Math.max(...vals) * 1.12, 6, !d.percent);
      const y = axes(ctx, box, sc, d.percent ? 'Percentage (%)' : 'Number of participants', d.xLabel);
      const slot = (box.r - box.l) / vals.length, bw = Math.min(slot * 0.62, 220), centres = vals.map((_, i) => box.l + slot * (i + 0.5));
      vals.forEach((v, i) => {
        ctx.fillStyle = pal[d.oneColour ? 0 : i % pal.length]; ctx.fillRect(centres[i] - bw / 2, y(v), bw, box.b - y(v));
        ctx.fillStyle = '#111'; ctx.font = '28px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        const c = d.cats[i][1]; ctx.fillText(c + ' (' + (100 * c / d.n).toFixed(1) + '%)', centres[i], y(v) - 8);
      });
      xLabels(ctx, d.cats.map(c => c[0]), centres, box.b, slot); return;
    }
    if (d.type === 'line') { // one measurement over several visits: mean with SD bars
      const lo = Math.min(...d.points.map(p => p.mean - p.sd)), hi = Math.max(...d.points.map(p => p.mean + p.sd)), room = (hi - lo || Math.abs(hi) || 1) * 0.12;
      const y = axes(ctx, box, niceScale(lo - room, hi + room * 1.6), d.yLabel, 'Visit');
      const slot = (box.r - box.l) / d.points.length, xs = d.points.map((_, i) => box.l + slot * (i + 0.5));
      ctx.strokeStyle = '#555'; ctx.lineWidth = 3;
      d.points.forEach((p, i) => { ctx.beginPath(); ctx.moveTo(xs[i], y(p.mean - p.sd)); ctx.lineTo(xs[i], y(p.mean + p.sd)); for (const e of [-1, 1]) { ctx.moveTo(xs[i] - 20, y(p.mean + e * p.sd)); ctx.lineTo(xs[i] + 20, y(p.mean + e * p.sd)); } ctx.stroke(); });
      ctx.strokeStyle = pal[0]; ctx.lineWidth = 7; ctx.beginPath(); d.points.forEach((p, i) => i ? ctx.lineTo(xs[i], y(p.mean)) : ctx.moveTo(xs[i], y(p.mean))); ctx.stroke();
      d.points.forEach((p, i) => { ctx.fillStyle = pal[0]; ctx.beginPath(); ctx.arc(xs[i], y(p.mean), 13, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#111'; ctx.font = 'bold 30px ' + FONT; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(fmt(p.mean), xs[i] + 20, y(p.mean) - 8); });
      xLabels(ctx, d.points.map(p => p.label), xs, box.b, slot); return;
    }
    if (d.type === 'cluster') {
      const val = (j, i) => d.percent ? (d.totals[j] ? 100 * d.counts[j][i] / d.totals[j] : 0) : d.counts[j][i];
      let max = 0; d.gs.forEach((_, j) => d.xs.forEach((_, i) => { max = Math.max(max, val(j, i)); }));
      const legendW = 360; box.r -= legendW;
      const sc = niceScale(0, max * 1.12, 6, !d.percent), y = axes(ctx, box, sc, d.percent ? 'Percentage within group (%)' : 'Number of participants', d.xLabel);
      const slot = (box.r - box.l) / d.xs.length, bw = Math.min(slot * 0.8 / d.gs.length, 120), centres = d.xs.map((_, i) => box.l + slot * (i + 0.5));
      d.xs.forEach((_, i) => d.gs.forEach((__, j) => {
        const v = val(j, i), x0 = centres[i] - bw * d.gs.length / 2 + j * bw;
        ctx.fillStyle = pal[j % pal.length]; ctx.fillRect(x0, y(v), bw - 4, box.b - y(v));
        ctx.fillStyle = '#111'; ctx.font = '24px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText(d.percent ? v.toFixed(1) : String(v), x0 + bw / 2 - 2, y(v) - 6);
      }));
      xLabels(ctx, d.xs, centres, box.b, slot);
      ctx.fillStyle = '#111'; ctx.font = 'bold 30px ' + FONT; ctx.textAlign = 'left'; ctx.fillText(d.gLabel, box.r + 50, box.t + 10, legendW - 60);
      legend(ctx, d.gs.map((g, j) => g + ' (n = ' + d.totals[j] + ')'), pal, box.r + 50, box.t + 70); return;
    }
    if (d.type === 'hist') {
      const v = d.values, lo = Math.min(...v), hi = Math.max(...v), k = Math.max(5, Math.min(20, Math.ceil(Math.log2(v.length) + 1)));
      const xs = niceScale(lo, hi, k), edges = []; for (let e = xs.min; e <= xs.max + xs.step / 2; e += xs.step) edges.push(+e.toPrecision(12));
      const counts = edges.slice(0, -1).map((e, i) => v.filter(x => x >= e && (i === edges.length - 2 ? x <= edges[i + 1] : x < edges[i + 1])).length);
      const sc = niceScale(0, Math.max(...counts) * 1.1, 6, true), y = axes(ctx, box, sc, 'Frequency', d.xLabel);
      const px = e => box.l + (e - edges[0]) / (edges[edges.length - 1] - edges[0]) * (box.r - box.l);
      counts.forEach((c, i) => { ctx.fillStyle = pal[0]; ctx.fillRect(px(edges[i]), y(c), px(edges[i + 1]) - px(edges[i]), box.b - y(c)); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.strokeRect(px(edges[i]), y(c), px(edges[i + 1]) - px(edges[i]), box.b - y(c)); });
      ctx.fillStyle = '#222'; ctx.font = '28px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const every = Math.ceil(edges.length / 12); edges.forEach((e, i) => { if (i % every === 0) ctx.fillText(tick(e), px(e), box.b + 14); });
      ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.font = '30px ' + FONT;
      ctx.fillText('Mean ' + fmt(mean(v)) + ' ± SD ' + fmt(sd(v)) + '; median ' + fmt(quantile(v, 0.5)), box.r, box.t + 4); return;
    }
    if (d.type === 'box' || d.type === 'meansd') {
      const all = d.groups.flatMap(g => g[1]);
      const tops = d.type === 'meansd' ? d.groups.map(([, a]) => mean(a) + sd(a)) : [Math.max(...all)];
      const bottoms = d.type === 'meansd' ? [0, ...d.groups.map(([, a]) => mean(a) - sd(a))] : [Math.min(...all)];
      const sc = niceScale(Math.min(...bottoms), Math.max(...tops) * (d.type === 'meansd' ? 1.1 : 1.02)), y = axes(ctx, box, sc, d.yLabel, d.gLabel || '');
      const slot = (box.r - box.l) / d.groups.length, bw = Math.min(slot * 0.5, 200), centres = d.groups.map((_, i) => box.l + slot * (i + 0.5));
      d.groups.forEach(([, a], i) => {
        const c = centres[i]; ctx.strokeStyle = '#111'; ctx.lineWidth = 3;
        if (d.type === 'meansd') {
          const m = mean(a), s = sd(a); ctx.fillStyle = pal[i % pal.length]; ctx.fillRect(c - bw / 2, y(m), bw, y(Math.max(sc.min, 0)) - y(m));
          ctx.beginPath(); ctx.moveTo(c, y(m - s)); ctx.lineTo(c, y(m + s)); ctx.moveTo(c - 26, y(m + s)); ctx.lineTo(c + 26, y(m + s)); ctx.moveTo(c - 26, y(m - s)); ctx.lineTo(c + 26, y(m - s)); ctx.stroke();
          ctx.fillStyle = '#111'; ctx.font = '28px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(fmt(m) + ' ± ' + fmt(s), c, y(m + s) - 10);
        } else {
          const q1 = quantile(a, 0.25), md = quantile(a, 0.5), q3 = quantile(a, 0.75), iqr = q3 - q1;
          const inside = a.filter(x => x >= q1 - 1.5 * iqr && x <= q3 + 1.5 * iqr), lo = Math.min(...inside), hi = Math.max(...inside);
          ctx.beginPath(); ctx.moveTo(c, y(lo)); ctx.lineTo(c, y(q1)); ctx.moveTo(c, y(q3)); ctx.lineTo(c, y(hi)); ctx.moveTo(c - bw / 4, y(lo)); ctx.lineTo(c + bw / 4, y(lo)); ctx.moveTo(c - bw / 4, y(hi)); ctx.lineTo(c + bw / 4, y(hi)); ctx.stroke();
          ctx.fillStyle = pal[i % pal.length]; ctx.globalAlpha = d.mono ? 1 : 0.85; ctx.fillRect(c - bw / 2, y(q3), bw, y(q1) - y(q3)); ctx.globalAlpha = 1; ctx.strokeRect(c - bw / 2, y(q3), bw, y(q1) - y(q3));
          ctx.lineWidth = 5; ctx.strokeStyle = d.mono ? '#fff' : '#111'; ctx.beginPath(); ctx.moveTo(c - bw / 2, y(md)); ctx.lineTo(c + bw / 2, y(md)); ctx.stroke();
          ctx.fillStyle = '#111'; a.filter(x => !inside.includes(x)).forEach(x => { ctx.beginPath(); ctx.arc(c, y(x), 8, 0, Math.PI * 2); ctx.fill(); });
        }
      });
      xLabels(ctx, d.groups.map(([k, a]) => k + ' (n = ' + a.length + ')'), centres, box.b, slot);
      if (d.type === 'box') { ctx.fillStyle = '#444'; ctx.font = '26px ' + FONT; ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.fillText('Box: median and IQR; whiskers 1.5 × IQR; dots: outliers', box.r, box.t - 2); }
      return;
    }
    if (d.type === 'scatter') {
      const xs = d.pts.map(p => p[0]), ys = d.pts.map(p => p[1]), sx = niceScale(Math.min(...xs), Math.max(...xs)), sy = niceScale(Math.min(...ys), Math.max(...ys));
      const y = axes(ctx, box, sy, d.yLabel, d.xLabel), px = v => box.l + (v - sx.min) / (sx.max - sx.min) * (box.r - box.l);
      ctx.fillStyle = '#222'; ctx.font = '28px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; sx.ticks.forEach(v => ctx.fillText(tick(v), px(v), box.b + 14));
      ctx.fillStyle = pal[0]; ctx.globalAlpha = 0.8; d.pts.forEach(([a, b]) => { ctx.beginPath(); ctx.arc(px(a), y(b), 11, 0, Math.PI * 2); ctx.fill(); }); ctx.globalAlpha = 1;
      if (d.fit) {
        const mx = mean(xs), my = mean(ys), sxx = xs.reduce((s, v) => s + (v - mx) ** 2, 0), sxy = xs.reduce((s, v, i) => s + (v - mx) * (ys[i] - my), 0), syy = ys.reduce((s, v) => s + (v - my) ** 2, 0);
        if (sxx > 0 && syy > 0) {
          const slope = sxy / sxx, icpt = my - slope * mx, r = sxy / Math.sqrt(sxx * syy), x0 = Math.min(...xs), x1 = Math.max(...xs);
          ctx.strokeStyle = d.mono ? '#111' : '#c0392b'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(px(x0), y(icpt + slope * x0)); ctx.lineTo(px(x1), y(icpt + slope * x1)); ctx.stroke();
          ctx.fillStyle = '#111'; ctx.font = '30px ' + FONT; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
          ctx.fillText('y = ' + fmt(icpt) + (slope < 0 ? ' − ' : ' + ') + fmt(Math.abs(slope)) + 'x;  r = ' + r.toFixed(2) + ';  R² = ' + (r * r).toFixed(2), box.r, box.t + 4);
        }
      }
    }
  }

  window.OcuCharts = { build, draw, W, H };
})();
