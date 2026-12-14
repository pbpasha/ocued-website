// OcuEd Statistics — transparent preliminary inferential methods.
// All computations run in the administrator's browser. Only aggregate results should be persisted.
// This module does not choose a test for the researcher or validate clinical/statistical assumptions.
(function (root) {
  const VERSION = 'ocued-statistics-0.1.0';
  function finiteArray(values, label) {
    if (!Array.isArray(values)) throw new Error(label + ' must be an array.');
    const out = values.map(Number).filter(Number.isFinite);
    if (out.length < 2) throw new Error(label + ' requires at least two numeric observations.');
    return out;
  }
  function mean(a) { return a.reduce((s, x) => s + x, 0) / a.length; }
  function variance(a) {
    const m = mean(a);
    return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1);
  }
  function logGamma(z) {
    const p = [676.5203681218851,-1259.1392167224028,771.3234287776531,-176.6150291621406,12.507343278686905,-0.13857109526572012,9.984369578019572e-6,1.5056327351493116e-7];
    if (z < 0.5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * z)) - logGamma(1 - z);
    z -= 1;
    let x = 0.99999999999980993;
    for (let i = 0; i < p.length; i++) x += p[i] / (z + i + 1);
    const t = z + p.length - 0.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
  }
  function betaFraction(a, b, x) {
    const max = 250, eps = 3e-14, fpmin = 1e-300;
    const qab = a + b, qap = a + 1, qam = a - 1;
    let c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < fpmin) d = fpmin;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= max; m++) {
      const m2 = 2 * m;
      let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < fpmin) d = fpmin;
      c = 1 + aa / c; if (Math.abs(c) < fpmin) c = fpmin;
      d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < fpmin) d = fpmin;
      c = 1 + aa / c; if (Math.abs(c) < fpmin) c = fpmin;
      d = 1 / d; const delta = d * c; h *= delta;
      if (Math.abs(delta - 1) < eps) break;
    }
    return h;
  }
  function regularizedBeta(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
    return x < (a + 1) / (a + b + 2)
      ? bt * betaFraction(a, b, x) / a
      : 1 - bt * betaFraction(b, a, 1 - x) / b;
  }
  function tCdf(t, df) {
    const x = df / (df + t * t);
    const tail = 0.5 * regularizedBeta(x, df / 2, 0.5);
    return t >= 0 ? 1 - tail : tail;
  }
  function tQuantile(prob, df) {
    if (!(prob > 0 && prob < 1 && df > 0)) throw new Error('Invalid t-distribution quantile inputs.');
    if (prob === 0.5) return 0;
    if (prob < 0.5) return -tQuantile(1 - prob, df);
    let lo = 0, hi = 100;
    for (let i = 0; i < 100; i++) {
      const mid = (lo + hi) / 2;
      if (tCdf(mid, df) < prob) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }
  function resultBase(method, n, warnings) {
    return { method, software: 'OcuEd Statistics ' + VERSION, n, warnings, computed_at: new Date().toISOString() };
  }
  function welchTTest(groupA, groupB, confidence = 95) {
    const a = finiteArray(groupA, 'Group A'), b = finiteArray(groupB, 'Group B');
    if (![90,95,99].includes(Number(confidence))) throw new Error('Choose 90%, 95% or 99% confidence.');
    const ma = mean(a), mb = mean(b), va = variance(a), vb = variance(b);
    const se2 = va / a.length + vb / b.length, se = Math.sqrt(se2);
    if (!(se > 0)) throw new Error('Both groups have zero variability; the t statistic is undefined.');
    const df = se2 ** 2 / ((va / a.length) ** 2 / (a.length - 1) + (vb / b.length) ** 2 / (b.length - 1));
    const difference = ma - mb, t = difference / se, p = Math.min(1, 2 * (1 - tCdf(Math.abs(t), df)));
    const critical = tQuantile(0.5 + Number(confidence) / 200, df);
    const pooled = Math.sqrt(((a.length - 1) * va + (b.length - 1) * vb) / (a.length + b.length - 2));
    return {
      ...resultBase('Welch independent-samples t-test', a.length + b.length, [
        'Requires independent observations and an approximately normal outcome within each group, or sufficiently large samples.',
        'Welch method does not assume equal population variances; inspect distributions and study design before interpretation.',
        'Complete-case analysis: non-numeric or blank values must be excluded and reported by the analyst.'
      ]),
      group_a_n: a.length, group_b_n: b.length, group_a_mean: ma, group_b_mean: mb,
      group_a_sd: Math.sqrt(va), group_b_sd: Math.sqrt(vb), mean_difference_a_minus_b: difference,
      standard_error: se, degrees_of_freedom: df, statistic_t: t, p_value_two_sided: p,
      confidence_level: Number(confidence), ci_lower: difference - critical * se, ci_upper: difference + critical * se,
      standardized_mean_difference: pooled > 0 ? difference / pooled : null,
      effect_size_label: 'Cohen d (pooled-SD standardization; descriptive)'
    };
  }
  function pairedTTest(before, after, confidence = 95) {
    if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length) throw new Error('Paired measurements must have equal-length arrays with matching rows.');
    if (![90,95,99].includes(Number(confidence))) throw new Error('Choose 90%, 95% or 99% confidence.');
    const pairs = before.map((x, i) => [Number(x), Number(after[i])]).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (pairs.length < 2) throw new Error('At least two complete pairs are required.');
    const diffs = pairs.map(p => p[0] - p[1]), md = mean(diffs), sd = Math.sqrt(variance(diffs));
    if (!(sd > 0)) throw new Error('Paired differences have zero variability; the t statistic is undefined.');
    const se = sd / Math.sqrt(diffs.length), df = diffs.length - 1, t = md / se;
    const p = Math.min(1, 2 * (1 - tCdf(Math.abs(t), df)));
    const critical = tQuantile(0.5 + Number(confidence) / 200, df);
    return {
      ...resultBase('Paired-samples t-test', pairs.length, [
        'Rows must represent correctly matched pairs from the same participant/unit.',
        'The distribution of within-pair differences should be approximately normal, especially for small samples.',
        'Complete-pair analysis: any pair with a missing/non-numeric value is excluded.'
      ]),
      complete_pairs: pairs.length, mean_difference_before_minus_after: md, sd_of_differences: sd,
      standard_error: se, degrees_of_freedom: df, statistic_t: t, p_value_two_sided: p,
      confidence_level: Number(confidence), ci_lower: md - critical * se, ci_upper: md + critical * se,
      effect_size_dz: md / sd, effect_size_label: 'Paired Cohen dz'
    };
  }
  function pearsonCorrelation(xValues, yValues, confidence = 95) {
    if (!Array.isArray(xValues) || !Array.isArray(yValues) || xValues.length !== yValues.length) throw new Error('Correlation variables must have equal-length row arrays.');
    if (![90,95,99].includes(Number(confidence))) throw new Error('Choose 90%, 95% or 99% confidence.');
    const pairs = xValues.map((x, i) => [Number(x), Number(yValues[i])]).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (pairs.length < 4) throw new Error('Pearson correlation requires at least four complete pairs for this implementation.');
    const xs = pairs.map(p => p[0]), ys = pairs.map(p => p[1]), mx = mean(xs), my = mean(ys);
    const sx = Math.sqrt(variance(xs)), sy = Math.sqrt(variance(ys));
    if (!(sx > 0 && sy > 0)) throw new Error('Both variables must have non-zero variability.');
    const covariance = pairs.reduce((sum, p) => sum + (p[0] - mx) * (p[1] - my), 0) / (pairs.length - 1);
    const r = covariance / (sx * sy);
    if (!(Math.abs(r) < 1)) throw new Error('Perfect correlation prevents a finite Fisher-z confidence interval; review the data.');
    const df = pairs.length - 2, t = r * Math.sqrt(df / (1 - r * r));
    const p = Math.min(1, 2 * (1 - tCdf(Math.abs(t), df)));
    const z = 0.5 * Math.log((1 + r) / (1 - r)), seZ = 1 / Math.sqrt(pairs.length - 3);
    const zCrit = ({90:1.6448536269514722,95:1.959963984540054,99:2.5758293035489004})[Number(confidence)];
    const lo = Math.tanh(z - zCrit * seZ), hi = Math.tanh(z + zCrit * seZ);
    return {
      ...resultBase('Pearson product-moment correlation', pairs.length, [
        'Assumes independent paired observations and an approximately linear relationship without influential outliers.',
        'The usual t-test p-value assumes bivariate normality; inspect a scatterplot and marginal distributions.',
        'Complete-pair analysis: rows with a missing/non-numeric value in either variable are excluded.'
      ]),
      correlation_r: r, degrees_of_freedom: df, statistic_t: t, p_value_two_sided: p,
      confidence_level: Number(confidence), ci_lower: lo, ci_upper: hi
    };
  }
  const api = { version: VERSION, welchTTest, pairedTTest, pearsonCorrelation, tCdf, tQuantile };
  root.OcuStatistics = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
