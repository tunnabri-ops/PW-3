'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { analyzeExperiment, projectLtv, priceScenarios, parseVariantsCsv, validateExperiment } = require('../src/analyze');
const { auditPaywall, CHECKLIST } = require('../src/audit');
const { analysisMarkdown, auditMarkdown } = require('../src/report');

const example = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'examples', 'experiment.json'), 'utf8'));

test('bundled example: fewer buyers, more money, verdict ships with a warning', () => {
  const result = analyzeExperiment(example);
  const [comparison] = result.comparisons;
  assert.ok(comparison.conversion.diff < 0, 'annual-first converts fewer viewers');
  assert.ok(comparison.revenue.diff > 0, 'but earns more per view');
  assert.equal(comparison.decision.verdict, 'ship');
  assert.ok(comparison.decision.reasons.some((r) => r.includes('price/mix effect')));
  assert.ok(comparison.valuePer10k.point > 0);
  assert.ok(!result.srm.mismatch);
});

test('a clear loser rolls back', () => {
  const result = analyzeExperiment({
    name: 'worse price', days: 14,
    variants: [
      { name: 'control', views: 40000, purchases: 2000, revenue: 20000, refunds: 40, refundRevenue: 400 },
      { name: 'treatment', views: 40000, purchases: 1500, revenue: 15000, refunds: 40, refundRevenue: 400 },
    ],
  });
  assert.equal(result.comparisons[0].decision.verdict, 'rollback');
});

test('promising but underpowered holds with a days estimate', () => {
  const result = analyzeExperiment({
    name: 'small test', days: 3,
    variants: [
      { name: 'control', views: 3000, purchases: 150, revenue: 1500 },
      { name: 'treatment', views: 3000, purchases: 175, revenue: 1750 },
    ],
  });
  const decision = result.comparisons[0].decision;
  assert.equal(decision.verdict, 'hold');
  assert.ok(result.comparisons[0].daysNeeded > 0);
  assert.ok(result.warnings.some((w) => w.includes('full week')));
});

test('sample ratio mismatch invalidates the test', () => {
  const result = analyzeExperiment({
    variants: [
      { name: 'control', views: 70000, purchases: 3500, revenue: 35000 },
      { name: 'treatment', views: 30000, purchases: 2100, revenue: 21000 },
    ],
  });
  assert.equal(result.comparisons[0].decision.verdict, 'hold');
  assert.ok(result.comparisons[0].decision.reasons[0].includes('Sample ratio mismatch'));
});

test('refund guardrail blocks a ship', () => {
  const result = analyzeExperiment({
    days: 21,
    variants: [
      { name: 'control', views: 50000, purchases: 2500, revenue: 25000, refunds: 50, refundRevenue: 500 },
      { name: 'treatment', views: 50000, purchases: 2600, revenue: 28600, refunds: 260, refundRevenue: 2860 },
    ],
  });
  assert.notEqual(result.comparisons[0].decision.verdict, 'ship');
  assert.ok(result.comparisons[0].decision.reasons.some((r) => r.includes('Refund rate')));
});

test('validation rejects broken experiments', () => {
  assert.throws(() => analyzeExperiment({ variants: [{ name: 'only' }] }), /at least two/);
  assert.throws(() => analyzeExperiment({
    variants: [
      { name: 'a', views: 100, purchases: -1 },
      { name: 'b', views: 100, purchases: 5 },
    ],
  }), /non-negative/);
  const { warnings } = validateExperiment({
    variants: [
      { name: 'a', views: 100, purchases: 200 },
      { name: 'b', views: 100, purchases: 5 },
    ],
  });
  assert.ok(warnings.some((w) => w.includes('exceed views')));
});

test('CSV input parses to the same verdict as JSON', () => {
  const csv = fs.readFileSync(path.join(__dirname, '..', 'examples', 'experiment.csv'), 'utf8');
  const fromCsv = analyzeExperiment(parseVariantsCsv(csv));
  assert.equal(fromCsv.comparisons[0].decision.verdict, 'ship');
  assert.equal(fromCsv.metrics[0].purchases, 2412);
});

test('LTV maths: churn, margin, CAC payback', () => {
  const ltv = projectLtv({ price: 10, churnMonthly: 0.1, grossMargin: 1, cac: 30 });
  assert.ok(Math.abs(ltv.expectedPaidMonths - 10) < 0.05);
  assert.ok(Math.abs(ltv.ltvNet - 100) < 1);
  assert.equal(ltv.paybackMonths, 4); // 10 + 9 + 8.1 + 7.29 crosses 30 in month 4
  assert.ok(Math.abs(ltv.ltvToCac - 100 / 30) < 0.1);
  const annual = projectLtv({ price: 120, periodMonths: 12, churnMonthly: 0.1, grossMargin: 0.85 });
  assert.equal(annual.monthlyPrice, 10);
  assert.throws(() => projectLtv({ price: 10, churnMonthly: 1 }), RangeError);
});

test('price scenarios respect the supplied elasticity', () => {
  const inelastic = priceScenarios({ basePrice: 10, baseConversion: 0.05, prices: [10, 15], elasticity: -0.5 });
  assert.ok(inelastic.rows[1].revenuePerView > inelastic.rows[0].revenuePerView);
  assert.equal(inelastic.bestPrice, 15);
  const elastic = priceScenarios({ basePrice: 10, baseConversion: 0.05, prices: [10, 15], elasticity: -2 });
  assert.equal(elastic.bestPrice, 10);
  assert.equal(elastic.elasticity, -2);
});

test('audit scoring, ranking and unknown answers', () => {
  const perfect = Object.fromEntries(CHECKLIST.map((i) => [i.id, true]));
  assert.equal(auditPaywall(perfect).score, 100);
  assert.equal(auditPaywall({}).score, 0);
  const partial = auditPaywall({ 'value-before-price': 'partial', bogus: true });
  assert.ok(partial.score > 0 && partial.score < 20);
  assert.deepEqual(partial.unknownAnswers, ['bogus']);
  assert.ok(partial.fixes[0].fix.length > 10);
});

test('markdown reports carry the verdict and the money', () => {
  const md = analysisMarkdown(analyzeExperiment(example));
  assert.ok(md.includes('Ship it'));
  assert.ok(md.includes('per 10,000'));
  const auditMd = auditMarkdown(auditPaywall({}));
  assert.ok(auditMd.includes('0/100'));
});
