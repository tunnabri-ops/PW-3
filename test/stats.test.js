'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const stats = require('../src/stats');

test('normCdf and normInv round-trip', () => {
  assert.ok(Math.abs(stats.normCdf(0) - 0.5) < 1e-6);
  assert.ok(Math.abs(stats.normCdf(1.959964) - 0.975) < 1e-4);
  assert.ok(Math.abs(stats.normInv(0.975) - 1.959964) < 1e-4);
  assert.ok(Math.abs(stats.normInv(stats.normCdf(-1.3)) + 1.3) < 1e-4);
});

test('wilson interval contains the rate and shrinks with n', () => {
  const small = stats.wilson(50, 1000);
  const big = stats.wilson(5000, 100000);
  assert.equal(small.rate, 0.05);
  assert.ok(small.low < 0.05 && small.high > 0.05);
  assert.ok(big.high - big.low < small.high - small.low);
  assert.deepEqual(stats.wilson(0, 0), { rate: 0, low: 0, high: 0 });
});

test('twoProportions detects a clear lift and ignores noise', () => {
  const clear = stats.twoProportions(500, 10000, 650, 10000);
  assert.ok(clear.significant && clear.pValue < 0.001);
  assert.ok(Math.abs(clear.relativeLift - 0.3) < 1e-9);
  const noise = stats.twoProportions(500, 10000, 510, 10000);
  assert.ok(!noise.significant && noise.ciLow < 0 && noise.ciHigh > 0);
});

test('srm flags a broken split only', () => {
  assert.ok(!stats.srm([5010, 4990], [0.5, 0.5]).mismatch);
  const broken = stats.srm([7000, 3000], [0.5, 0.5]);
  assert.ok(broken.mismatch && broken.pValue < 0.01);
  assert.ok(!stats.srm([9000, 1000], [0.9, 0.1]).mismatch);
});

test('sampleSize matches the textbook ballpark and scales with MDE', () => {
  // 5% baseline, +10% relative, alpha .05, power .8 -> roughly 31k per variant.
  const n = stats.sampleSize({ baseline: 0.05, mdeRelative: 0.1 });
  assert.ok(n.perVariant > 28000 && n.perVariant < 35000, String(n.perVariant));
  const bigger = stats.sampleSize({ baseline: 0.05, mdeRelative: 0.2 });
  assert.ok(bigger.perVariant < n.perVariant / 3);
  assert.throws(() => stats.sampleSize({ baseline: 0, mdeRelative: 0.1 }), RangeError);
});

test('minimumDetectableEffect inverts sampleSize', () => {
  const n = stats.sampleSize({ baseline: 0.05, mdeRelative: 0.1 }).perVariant;
  const mde = stats.minimumDetectableEffect({ baseline: 0.05, perVariant: n });
  assert.ok(Math.abs(mde - 0.1) < 0.005, String(mde));
});

test('meanDiff interval and significance', () => {
  const r = stats.meanDiff({ mean: 1, sd: 4, n: 50000 }, { mean: 1.2, sd: 4.5, n: 50000 });
  assert.ok(r.significant && r.ciLow > 0);
  assert.ok(Math.abs(r.relativeLift - 0.2) < 1e-9);
});
