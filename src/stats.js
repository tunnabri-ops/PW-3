'use strict';

// Small, dependency-free statistics used by the decision engine.
// Everything here is a textbook normal / chi-square approximation and is
// labelled as such in the reports: it is good enough to decide whether a
// paywall test has earned a ship, not a substitute for a stats review.

function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}

function normCdf(x) {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

// Acklam's rational approximation of the inverse normal CDF, polished with
// one Newton step against normCdf.
function normInv(p) {
  const x = normInvApprox(p);
  const pdf = Math.exp(-(x * x) / 2) / Math.sqrt(2 * Math.PI);
  return pdf === 0 ? x : x - (normCdf(x) - p) / pdf;
}

function normInvApprox(p) {
  if (p <= 0 || p >= 1) throw new RangeError('p must be between 0 and 1');
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285984469534e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  const plow = 0.02425;
  const phigh = 1 - plow;
  let q, r;
  if (p < plow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > phigh) {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  q = p - 0.5;
  r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

function zFor(confidence) {
  return normInv(0.5 + confidence / 2);
}

// Wilson score interval for a proportion.
function wilson(successes, n, confidence = 0.95) {
  if (n <= 0) return { rate: 0, low: 0, high: 0 };
  const z = zFor(confidence);
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { rate: p, low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

// Two-proportion z-test (pooled for the p-value, unpooled for the CI).
function twoProportions(aSuccess, aN, bSuccess, bN, confidence = 0.95) {
  const a = aN > 0 ? aSuccess / aN : 0;
  const b = bN > 0 ? bSuccess / bN : 0;
  const pooled = (aSuccess + bSuccess) / Math.max(1, aN + bN);
  const sePooled = Math.sqrt(pooled * (1 - pooled) * (1 / Math.max(1, aN) + 1 / Math.max(1, bN)));
  const diff = b - a;
  const z = sePooled === 0 ? 0 : diff / sePooled;
  const pValue = 2 * (1 - normCdf(Math.abs(z)));
  const seDiff = Math.sqrt((a * (1 - a)) / Math.max(1, aN) + (b * (1 - b)) / Math.max(1, bN));
  const margin = zFor(confidence) * seDiff;
  return {
    controlRate: a,
    treatmentRate: b,
    diff,
    relativeLift: a === 0 ? null : diff / a,
    ciLow: diff - margin,
    ciHigh: diff + margin,
    z,
    pValue,
    significant: pValue < 1 - confidence,
  };
}

// Difference of means from aggregate revenue. When the caller does not supply
// a per-user revenue standard deviation we approximate one from the purchase
// rate and average ticket (a Bernoulli payer model) and say so in the report.
function meanDiff(control, treatment, confidence = 0.95) {
  const diff = treatment.mean - control.mean;
  const se = Math.sqrt((control.sd ** 2) / Math.max(1, control.n) + (treatment.sd ** 2) / Math.max(1, treatment.n));
  const z = se === 0 ? 0 : diff / se;
  const pValue = 2 * (1 - normCdf(Math.abs(z)));
  const margin = zFor(confidence) * se;
  return {
    controlMean: control.mean,
    treatmentMean: treatment.mean,
    diff,
    relativeLift: control.mean === 0 ? null : diff / control.mean,
    ciLow: diff - margin,
    ciHigh: diff + margin,
    z,
    pValue,
    significant: pValue < 1 - confidence,
  };
}

// Sample-ratio-mismatch check: observed split vs the intended split.
function srm(observed, expectedShares) {
  const total = observed.reduce((s, v) => s + v, 0);
  let chi2 = 0;
  observed.forEach((o, i) => {
    const e = total * expectedShares[i];
    if (e > 0) chi2 += ((o - e) ** 2) / e;
  });
  const df = observed.length - 1;
  // Wilson-Hilferty approximation of the chi-square survival function.
  const x = Math.pow(chi2 / df, 1 / 3);
  const mean = 1 - 2 / (9 * df);
  const sd = Math.sqrt(2 / (9 * df));
  const pValue = df === 0 ? 1 : 1 - normCdf((x - mean) / sd);
  return { chi2, df, pValue, mismatch: pValue < 0.01 };
}

// Per-variant sample size for a two-proportion test.
function sampleSize({ baseline, mdeRelative, alpha = 0.05, power = 0.8 }) {
  if (!(baseline > 0 && baseline < 1)) throw new RangeError('baseline must be a rate between 0 and 1');
  if (!(mdeRelative > 0)) throw new RangeError('mdeRelative must be positive');
  const p1 = baseline;
  const p2 = Math.min(0.999999, baseline * (1 + mdeRelative));
  const pBar = (p1 + p2) / 2;
  const za = normInv(1 - alpha / 2);
  const zb = normInv(power);
  const n = ((za * Math.sqrt(2 * pBar * (1 - pBar)) + zb * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2) /
    ((p2 - p1) ** 2);
  return {
    perVariant: Math.ceil(n),
    total: Math.ceil(n) * 2,
    baseline: p1,
    target: p2,
    alpha,
    power,
    mdeRelative,
  };
}

// Smallest relative lift detectable at the current per-variant n.
function minimumDetectableEffect({ baseline, perVariant, alpha = 0.05, power = 0.8 }) {
  let lo = 0.0001;
  let hi = 5;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const needed = sampleSize({ baseline, mdeRelative: mid, alpha, power }).perVariant;
    if (needed > perVariant) lo = mid;
    else hi = mid;
  }
  return hi;
}

module.exports = { erf, normCdf, normInv, wilson, twoProportions, meanDiff, srm, sampleSize, minimumDetectableEffect };
