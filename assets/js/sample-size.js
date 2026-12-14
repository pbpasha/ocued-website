// OcuEd Research Toolbox — transparent preliminary sample-size formulas.
// These calculations are planning estimates. They do not replace a statistician's review
// or design-specific methods (finite population, clustering, continuity correction, etc.).
(function (root) {
  const SS_Z = { 90: 1.6448536269514722, 95: 1.959963984540054, 99: 2.5758293035489004 };
  const SS_Z_POWER = { 80: 0.8416212335729143, 90: 1.2815515655446004 };
  const SS_METHODS = {
    single_proportion: 'Single population proportion',
    single_mean: 'Single population mean',
    two_proportions: 'Two independent proportions',
    two_means: 'Two independent means',
    paired_mean: 'Paired mean difference',
    correlation: 'Correlation coefficient'
  };
  function calculateProjectSampleSizeValues(v) {
    const method = v.method;
    const confidence = Number(v.confidence || 95);
    const power = Number(v.power || 80);
    const za = SS_Z[confidence], zb = SS_Z_POWER[power];
    const designEffect = Number(v.design_effect || 1);
    const nonresponse = Number(v.nonresponse || 0);
    if (!SS_METHODS[method] || !za) throw new Error('Choose a valid calculation method and confidence level.');
    if (!(designEffect > 0 && designEffect <= 20)) throw new Error('Design effect must be greater than 0 and no more than 20.');
    if (!(nonresponse >= 0 && nonresponse < 100)) throw new Error('Non-response allowance must be from 0% to less than 100%.');
    let raw, formula, assumptions = [];
    const num = key => Number(v[key]);
    if (method === 'single_proportion') {
      const p = num('p') / 100, d = num('precision') / 100;
      if (!(p > 0 && p < 1 && d > 0 && d < 1)) throw new Error('Enter expected proportion and absolute precision between 0% and 100%.');
      raw = za * za * p * (1 - p) / (d * d);
      formula = 'n = Z² × p × (1 − p) / d²';
      assumptions.push('One population proportion; normal approximation; absolute precision; no finite-population correction.');
    } else if (method === 'single_mean') {
      const sd = num('sd'), d = num('precision');
      if (!(sd > 0 && d > 0)) throw new Error('Standard deviation and absolute precision must both be greater than zero.');
      raw = Math.pow(za * sd / d, 2);
      formula = 'n = (Z × SD / d)²';
      assumptions.push('One population mean; known/planning SD; normal approximation; no finite-population correction.');
    } else if (method === 'two_means') {
      const sd = num('sd'), delta = num('difference');
      if (!(sd > 0 && delta > 0 && zb)) throw new Error('Enter a positive common SD and clinically meaningful mean difference.');
      raw = 2 * Math.pow(za + zb, 2) * sd * sd / (delta * delta);
      formula = 'n per group = 2 × (Zα/2 + Zβ)² × SD² / Δ²';
      assumptions.push('Two equal-sized independent groups; common SD; two-sided test; normal approximation.');
    } else if (method === 'two_proportions') {
      const p1 = num('p1') / 100, p2 = num('p2') / 100;
      if (!(p1 > 0 && p1 < 1 && p2 > 0 && p2 < 1 && p1 !== p2 && zb)) throw new Error('Enter two different expected proportions, each between 0% and 100%.');
      const mean = (p1 + p2) / 2;
      raw = Math.pow(za * Math.sqrt(2 * mean * (1 - mean)) + zb * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2)), 2) / Math.pow(p1 - p2, 2);
      formula = 'n per group = [Zα/2√(2p̄(1−p̄)) + Zβ√(p1(1−p1)+p2(1−p2))]² / (p1−p2)²';
      assumptions.push('Two equal-sized independent groups; two-sided comparison; normal approximation; no continuity correction.');
    } else if (method === 'paired_mean') {
      const sd = num('sd'), delta = num('difference');
      if (!(sd > 0 && delta > 0 && zb)) throw new Error('Enter a positive SD of paired differences and a positive target mean difference.');
      raw = Math.pow((za + zb) * sd / delta, 2);
      formula = 'n pairs = [(Zα/2 + Zβ) × SD of paired differences / Δ]²';
      assumptions.push('Paired observations; SD refers to within-pair differences; two-sided test; normal approximation.');
    } else if (method === 'correlation') {
      const r = num('correlation');
      if (!(r > 0 && r < 1 && zb)) throw new Error('Enter an anticipated absolute correlation greater than 0 and less than 1.');
      raw = Math.pow((za + zb) / (0.5 * Math.log((1 + r) / (1 - r))), 2) + 3;
      formula = 'n = [(Zα/2 + Zβ) / atanh(r)]² + 3';
      assumptions.push('Testing a non-zero Pearson correlation against zero; Fisher z approximation; independent observations.');
    }
    if (!Number.isFinite(raw) || raw <= 0) throw new Error('The calculation did not produce a valid sample size. Check the assumptions and inputs.');
    const adjusted = Math.ceil(raw * designEffect / (1 - nonresponse / 100));
    const grouped = ['two_means', 'two_proportions'].includes(method);
    return {
      method, method_label: SS_METHODS[method], confidence, power: grouped || method === 'paired_mean' || method === 'correlation' ? power : null,
      inputs: Object.fromEntries(Object.entries(v).filter(([k]) => k !== '')),
      formula, raw_n: Number(raw.toFixed(3)), design_effect: designEffect, nonresponse_percent: nonresponse,
      n_per_group: grouped ? adjusted : null, total_n: grouped ? adjusted * 2 : adjusted,
      unit: grouped ? 'participants per group' : method === 'paired_mean' ? 'complete pairs' : 'participants',
      assumptions, calculated_at: new Date().toISOString()
    };
  }
  
  const api = {
    methods: SS_METHODS,
    calculate: calculateProjectSampleSizeValues
  };
  root.OcuSampleSize = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
