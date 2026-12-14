const assert = require('node:assert/strict');
const { calculate, methods } = require('../../assets/js/sample-size.js');

function calc(method, fields = {}) {
  return calculate({ method, confidence: '95', power: '80', design_effect: '1', nonresponse: '0', ...fields });
}

assert.equal(Object.keys(methods).length, 6, 'six supported methods are registered');

const singleP = calc('single_proportion', { p: '50', precision: '5' });
assert.equal(singleP.total_n, 385);
assert.equal(singleP.unit, 'participants');

const singleM = calc('single_mean', { sd: '10', precision: '2' });
assert.equal(singleM.total_n, 97);

const twoP = calc('two_proportions', { p1: '30', p2: '50' });
assert.equal(twoP.n_per_group, 93);
assert.equal(twoP.total_n, 186);

const twoM = calc('two_means', { sd: '10', difference: '5' });
assert.equal(twoM.n_per_group, 63);
assert.equal(twoM.total_n, 126);

const paired = calc('paired_mean', { sd: '5', difference: '2' });
assert.equal(paired.total_n, 50);
assert.equal(paired.unit, 'complete pairs');

const correlation = calc('correlation', { correlation: '0.3' });
assert.equal(correlation.total_n, 85);

const adjusted = calc('single_proportion', { p: '50', precision: '5', design_effect: '1.5', nonresponse: '10' });
assert.equal(adjusted.total_n, 641);

assert.throws(() => calc('single_proportion', { p: '100', precision: '5' }), /expected proportion/i);
assert.throws(() => calc('two_proportions', { p1: '40', p2: '40' }), /two different/i);
assert.throws(() => calc('correlation', { correlation: '1' }), /correlation/i);
assert.throws(() => calc('unknown'), /valid calculation method/i);

console.log('RESULT sample-size: 12 passed, 0 failed');
