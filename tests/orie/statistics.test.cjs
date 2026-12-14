const assert = require('node:assert/strict');
const stats = require('../../assets/js/statistics.js');
const close = (actual, expected, tolerance = 0.002) => assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' not within ' + tolerance + ' of ' + expected);
close(stats.tCdf(0, 10), 0.5, 1e-10);
close(stats.tQuantile(0.975, 10), 2.22813885, 0.0001);

const welch = stats.welchTTest([1,2,3,4,5], [2,3,4,5,6]);
close(welch.mean_difference_a_minus_b, -1);
close(welch.statistic_t, -1);
close(welch.degrees_of_freedom, 8);
close(welch.p_value_two_sided, 0.3465935, 0.0002);
assert.ok(welch.ci_lower < -1 && welch.ci_upper > -1);
assert.equal(welch.group_a_n, 5);

const paired = stats.pairedTTest([1,2,3,4,5], [2,2,4,4,6]);
close(paired.mean_difference_before_minus_after, -0.6);
close(paired.statistic_t, -2.4494897, 0.0002);
close(paired.degrees_of_freedom, 4);
close(paired.p_value_two_sided, 0.07048399, 0.0003);
assert.equal(paired.complete_pairs, 5);

const correlation = stats.pearsonCorrelation([1,2,3,4,5,6], [2,1,4,3,6,5]);
close(correlation.correlation_r, 0.8285714286, 0.0001);
assert.ok(correlation.p_value_two_sided > 0 && correlation.p_value_two_sided < 0.05);
assert.ok(correlation.ci_lower < correlation.correlation_r && correlation.ci_upper > correlation.correlation_r);

assert.throws(() => stats.welchTTest([1], [2,3]), /at least two/i);
assert.throws(() => stats.pairedTTest([1,2], [1]), /equal-length/i);
assert.throws(() => stats.pairedTTest([1,1,1], [2,2,2]), /zero variability/i);
assert.throws(() => stats.pearsonCorrelation([1,2,3], [2,3,4]), /at least four/i);
assert.throws(() => stats.pearsonCorrelation([1,1,1,1], [2,3,4,5]), /non-zero variability/i);
assert.throws(() => stats.welchTTest([1,2], [3,4], 80), /confidence/i);
console.log('RESULT inferential-statistics: 23 assertions passed, 0 failed');
