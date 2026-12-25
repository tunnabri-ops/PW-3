'use strict';

const stats = require('./stats');

const NUMERIC_FIELDS = ['users', 'views', 'trials', 'purchases', 'revenue', 'refunds', 'refundRevenue', 'price'];

function validateExperiment(exp) {
  const errors = [];
  const warnings = [];
  if (!exp || typeof exp !== 'object') return { errors: ['experiment must be a JSON object'], warnings };
  if (!Array.isArray(exp.variants) || exp.variants.length < 2) {
    errors.push('variants must contain at least two variants (control first)');
    return { errors, warnings };
  }
  const names = new Set();
  exp.variants.forEach((v, i) => {
    const label = v && v.name ? `"${v.name}"` : `variant ${i}`;
    if (!v || typeof v !== 'object') { errors.push(`${label} is not an object`); return; }
    if (!v.name) errors.push(`${label} has no name`);
    else if (names.has(v.name)) errors.push(`duplicate variant name "${v.name}"`);
    else names.add(v.name);
    for (const field of NUMERIC_FIELDS) {
      if (v[field] !== undefined && (!Number.isFinite(v[field]) || v[field] < 0)) {
        errors.push(`${label}.${field} must be a non-negative number`);
      }
    }
    if (!v.views && !v.users) errors.push(`${label} needs views or users as its denominator`);
    if (v.purchases !== undefined && v.views !== undefined && v.purchases > v.views) {
      warnings.push(`${label}: purchases (${v.purchases}) exceed views (${v.views}) — check the funnel definition`);
    }
    if (v.trials !== undefined && v.views !== undefined && v.trials > v.views) {
      warnings.push(`${label}: trials exceed views — check the funnel definition`);
    }
    if (v.refunds !== undefined && v.purchases !== undefined && v.refunds > v.purchases) {
      warnings.push(`${label}: refunds exceed purchases`);
    }
    if (v.revenue !== undefined && !v.purchases) {
      warnings.push(`${label}: revenue with zero purchases — revenue per payer will be undefined`);
    }
  });
  if (exp.days !== undefined && !(exp.days > 0)) errors.push('days must be positive when given');
  if (exp.split !== undefined) {
    if (!Array.isArray(exp.split) || exp.split.length !== exp.variants.length) {
      errors.push('split must have one share per variant');
    } else if (Math.abs(exp.split.reduce((s, v) => s + v, 0) - 1) > 0.001) {
      errors.push('split shares must add up to 1');
    }
  }
  return { errors, warnings };
}

function denominator(v) {
  return v.views || v.users || 0;
}

function variantMetrics(v) {
  const n = denominator(v);
  const purchases = v.purchases || 0;
  const revenue = v.revenue || 0;
  const refundRevenue = v.refundRevenue || 0;
  const netRevenue = revenue - refundRevenue;
  const conversion = stats.wilson(purchases, n);
  // Per-user revenue spread: supplied, or approximated from a Bernoulli
  // payer model (pay the average ticket with probability = conversion).
  let revenueSd = v.revenueStdDev;
  let revenueSdEstimated = false;
  if (!Number.isFinite(revenueSd)) {
    const mean = n > 0 ? netRevenue / n : 0;
    const ticket = purchases > 0 ? netRevenue / purchases : 0;
    const variance = Math.max(0, conversion.rate * ticket * ticket - mean * mean);
    revenueSd = Math.sqrt(variance);
    revenueSdEstimated = true;
  }
  return {
    name: v.name,
    denominator: n,
    denominatorKind: v.views ? 'views' : 'users',
    users: v.users || null,
    views: v.views || null,
    trials: v.trials || 0,
    purchases,
    price: v.price || null,
    conversion,
    trialRate: v.trials !== undefined ? stats.wilson(v.trials, n) : null,
    trialToPaid: v.trials ? stats.wilson(purchases, v.trials) : null,
    revenue,
    refundRevenue,
    netRevenue,
    revenuePerDenominator: n > 0 ? netRevenue / n : 0,
    revenueSd,
    revenueSdEstimated,
    revenuePerPayer: purchases > 0 ? netRevenue / purchases : null,
    refundRate: purchases > 0 ? stats.wilson(v.refunds || 0, purchases) : null,
    refunds: v.refunds || 0,
  };
}

// The decision rules are deliberately plain and ordered. Every rule that
// fires adds a human-readable reason, so the verdict can be argued with.
function decide({ comparison, srmResult, requiredPerVariant, currentPerVariant, daysNeeded, mde }) {
  const reasons = [];
  const { conversion, revenue, refunds } = comparison;

  if (srmResult.mismatch) {
    reasons.push(`Sample ratio mismatch (chi2=${srmResult.chi2.toFixed(1)}, p=${srmResult.pValue.toExponential(1)}): the split is not what was configured, so no result from this test can be trusted. Fix assignment/logging and rerun.`);
    return { verdict: 'hold', label: 'Hold — test is invalid', reasons };
  }

  const revenueUp = revenue.ciLow > 0;
  const revenueDown = revenue.ciHigh < 0;
  const conversionDown = conversion.ciHigh < 0;
  const refundGuardrail = refunds && refunds.significant && refunds.diff > 0.02;

  if (refundGuardrail) {
    reasons.push(`Refund rate rose by ${(refunds.diff * 100).toFixed(1)} points (p=${refunds.pValue.toFixed(3)}), past the 2-point guardrail. Whatever this variant earns, it is buying complaints.`);
  }
  if (revenueDown) {
    reasons.push(`Net revenue per ${comparison.denominatorKind} is down ${(Math.abs(revenue.relativeLift || 0) * 100).toFixed(1)}% and the 95% interval is entirely below zero. Keeping it costs money every day.`);
    return { verdict: 'rollback', label: 'Roll back', reasons };
  }
  if (revenueUp && !refundGuardrail) {
    reasons.push(`Net revenue per ${comparison.denominatorKind} is up ${((revenue.relativeLift || 0) * 100).toFixed(1)}% with the whole 95% interval above zero (p=${revenue.pValue.toFixed(3)}).`);
    if (conversion.diff < 0) {
      reasons.push(`Conversion ${conversionDown ? 'fell significantly' : 'pointed down'} while revenue rose — this is a price/mix effect, not more buyers. Ship it for revenue, but watch trial starts and retention before calling it a win.`);
    }
    return { verdict: 'ship', label: 'Ship it', reasons };
  }
  if (refundGuardrail && !revenueUp) {
    reasons.push('No proven revenue gain to offset the refund guardrail breach.');
    return { verdict: 'rollback', label: 'Roll back', reasons };
  }

  // Not proven either way: is more data the answer, or is the idea flat?
  const underpowered = currentPerVariant < requiredPerVariant;
  if (revenue.diff > 0 && underpowered) {
    reasons.push(`Revenue is pointing up ${((revenue.relativeLift || 0) * 100).toFixed(1)}% but the interval still crosses zero (p=${revenue.pValue.toFixed(3)}). At this traffic the test needs about ${requiredPerVariant.toLocaleString('en-US')} ${comparison.denominatorKind} per variant${daysNeeded ? ` — roughly ${daysNeeded} more day(s)` : ''} to detect a ${(mde * 100).toFixed(0)}% conversion lift.`);
    return { verdict: 'hold', label: 'Hold — keep running', reasons };
  }
  if (revenue.diff > 0 && !underpowered) {
    reasons.push(`The test already has enough sample to detect a ${(mde * 100).toFixed(0)}% lift and the revenue interval still crosses zero (p=${revenue.pValue.toFixed(3)}). The honest read is "no meaningful effect" — ship only if it is cheaper/simpler to run, otherwise iterate on the offer.`);
    return { verdict: 'iterate', label: 'Iterate — no proven effect', reasons };
  }
  if (underpowered) {
    reasons.push(`Revenue is flat-to-down and the test is underpowered (${currentPerVariant.toLocaleString('en-US')} of ~${requiredPerVariant.toLocaleString('en-US')} ${comparison.denominatorKind} per variant). One more planned look is defensible; open-ended peeking is not.`);
    return { verdict: 'hold', label: 'Hold — one planned look left', reasons };
  }
  reasons.push('Enough sample, no revenue gain, interval crosses or sits below zero. This variant has had its chance.');
  return { verdict: 'rollback', label: 'Roll back', reasons };
}

function analyzeExperiment(exp, options = {}) {
  const { errors, warnings } = validateExperiment(exp);
  if (errors.length) {
    const err = new Error(errors.join('; '));
    err.validationErrors = errors;
    throw err;
  }
  const mde = options.mdeRelative ?? exp.mdeRelative ?? 0.1;
  const metrics = exp.variants.map(variantMetrics);
  const control = metrics[0];
  const split = exp.split || exp.variants.map(() => 1 / exp.variants.length);
  const srmResult = stats.srm(metrics.map((m) => m.denominator), split);

  if (exp.days && exp.days < 7) {
    warnings.push(`Only ${exp.days} day(s) of data: weekday/weekend mix can move paywall conversion more than most variants do. Prefer at least one full week.`);
  }
  if (exp.looks && exp.looks > 3) {
    warnings.push(`This result has been looked at ${exp.looks} times. Repeated peeking inflates false positives; treat p-values near 0.05 as suggestive, not proof.`);
  }
  if (metrics.some((m) => m.revenueSdEstimated)) {
    warnings.push('Revenue intervals use an approximated per-user revenue spread (Bernoulli payer model). Supply revenueStdDev per variant for tighter intervals.');
  }

  const baseline = control.conversion.rate;
  const required = baseline > 0
    ? stats.sampleSize({ baseline, mdeRelative: mde }).perVariant
    : null;
  const dailyPerVariant = exp.days ? Math.min(...metrics.map((m) => m.denominator)) / exp.days : null;

  const comparisons = metrics.slice(1).map((treatment) => {
    const conversion = stats.twoProportions(control.purchases, control.denominator, treatment.purchases, treatment.denominator);
    const revenue = stats.meanDiff(
      { mean: control.revenuePerDenominator, sd: control.revenueSd, n: control.denominator },
      { mean: treatment.revenuePerDenominator, sd: treatment.revenueSd, n: treatment.denominator },
    );
    const refunds = control.purchases > 0 && treatment.purchases > 0
      ? stats.twoProportions(control.refunds, control.purchases, treatment.refunds, treatment.purchases)
      : null;
    const trialRate = control.trialRate && treatment.trialRate
      ? stats.twoProportions(control.trials, control.denominator, treatment.trials, treatment.denominator)
      : null;
    const currentPerVariant = Math.min(control.denominator, treatment.denominator);
    const daysNeeded = required && dailyPerVariant
      ? Math.max(0, Math.ceil((required - currentPerVariant) / dailyPerVariant))
      : null;
    const comparison = {
      variant: treatment.name,
      denominatorKind: control.denominatorKind,
      conversion,
      revenue,
      refunds,
      trialRate,
    };
    comparison.decision = decide({
      comparison,
      srmResult,
      requiredPerVariant: required || currentPerVariant,
      currentPerVariant,
      daysNeeded,
      mde,
    });
    comparison.daysNeeded = daysNeeded;
    // Money translation: what shipping would be worth per 10k denominators.
    comparison.valuePer10k = {
      point: revenue.diff * 10000,
      low: revenue.ciLow * 10000,
      high: revenue.ciHigh * 10000,
    };
    return comparison;
  });

  return {
    name: exp.name || 'Paywall experiment',
    currency: exp.currency || 'USD',
    days: exp.days || null,
    mdeRelative: mde,
    metrics,
    srm: srmResult,
    requiredPerVariant: required,
    detectableLiftNow: baseline > 0
      ? stats.minimumDetectableEffect({ baseline, perVariant: Math.min(...metrics.map((m) => m.denominator)) })
      : null,
    comparisons,
    warnings,
  };
}

// Lifetime value of one subscriber under constant monthly churn.
function projectLtv({ price, periodMonths = 1, churnMonthly, grossMargin = 0.85, cac = null, trialToPaid = null }) {
  if (!(price > 0)) throw new RangeError('price must be positive');
  if (!(churnMonthly > 0 && churnMonthly < 1)) throw new RangeError('churnMonthly must be between 0 and 1');
  if (!(periodMonths > 0)) throw new RangeError('periodMonths must be positive');
  const monthlyPrice = price / periodMonths;
  // Expected paid months for a geometric survival curve, capped at 5 years.
  let expectedMonths = 0;
  let survival = 1;
  for (let month = 0; month < 60; month++) {
    expectedMonths += survival;
    survival *= 1 - churnMonthly;
  }
  const ltvGross = monthlyPrice * expectedMonths;
  const ltvNet = ltvGross * grossMargin;
  let paybackMonths = null;
  if (cac !== null && cac !== undefined) {
    let cumulative = 0;
    survival = 1;
    for (let month = 1; month <= 60; month++) {
      cumulative += monthlyPrice * grossMargin * survival;
      if (cumulative >= cac) { paybackMonths = month; break; }
      survival *= 1 - churnMonthly;
    }
  }
  return {
    monthlyPrice,
    expectedPaidMonths: expectedMonths,
    ltvGross,
    ltvNet,
    cac,
    ltvToCac: cac ? ltvNet / cac : null,
    paybackMonths,
    valuePerTrial: trialToPaid !== null && trialToPaid !== undefined ? ltvNet * trialToPaid : null,
  };
}

// Price points under a constant-elasticity demand assumption. The elasticity
// is the caller's assumption, never invented here, and is echoed back.
function priceScenarios({ basePrice, baseConversion, prices, elasticity }) {
  if (!(basePrice > 0)) throw new RangeError('basePrice must be positive');
  if (!(baseConversion > 0 && baseConversion < 1)) throw new RangeError('baseConversion must be a rate');
  if (!Array.isArray(prices) || prices.length === 0) throw new RangeError('prices must be a non-empty array');
  if (!Number.isFinite(elasticity)) throw new RangeError('elasticity must be a number (typically negative, e.g. -0.8)');
  const rows = prices.map((price) => {
    const conversion = Math.min(0.999, baseConversion * Math.pow(price / basePrice, elasticity));
    return { price, conversion, revenuePerView: price * conversion };
  });
  const base = basePrice * baseConversion;
  rows.forEach((r) => { r.vsBase = base === 0 ? null : r.revenuePerView / base - 1; });
  const best = rows.reduce((a, b) => (b.revenuePerView > a.revenuePerView ? b : a), rows[0]);
  return { elasticity, baseRevenuePerView: base, rows, bestPrice: best.price };
}

// Minimal CSV reader for variant tables (header row + one row per variant).
function parseVariantsCsv(text) {
  const lines = text.trim().split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 3) throw new Error('CSV needs a header row and at least two variant rows');
  const splitRow = (line) => {
    const cells = [];
    let current = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted && ch === '"' && line[i + 1] === '"') { current += '"'; i++; }
      else if (ch === '"') quoted = !quoted;
      else if (ch === ',' && !quoted) { cells.push(current.trim()); current = ''; }
      else current += ch;
    }
    cells.push(current.trim());
    return cells;
  };
  const headers = splitRow(lines[0]);
  const variants = lines.slice(1).map((line) => {
    const cells = splitRow(line);
    const variant = {};
    headers.forEach((h, i) => {
      const raw = cells[i] === undefined ? '' : cells[i];
      if (raw === '') return;
      variant[h] = h === 'name' ? raw : Number(raw);
    });
    return variant;
  });
  return { variants };
}

module.exports = { validateExperiment, variantMetrics, analyzeExperiment, projectLtv, priceScenarios, parseVariantsCsv };
