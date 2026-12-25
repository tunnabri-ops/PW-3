'use strict';

const pct = (x, digits = 2) => (x === null || x === undefined ? '—' : `${(x * 100).toFixed(digits)}%`);
const money = (x, currency = 'USD') => (x === null || x === undefined ? '—' : `${currency} ${x.toFixed(2)}`);
const signedPct = (x) => (x === null || x === undefined ? '—' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`);

function analysisMarkdown(result) {
  const lines = [];
  lines.push(`# ${result.name} — paywall decision report`);
  lines.push('');
  if (result.days) lines.push(`Ran for ${result.days} day(s). Currency: ${result.currency}.`);
  lines.push('');
  lines.push('| Variant | Denominator | Conversion | Trial rate | Net revenue | Revenue / denominator | Refund rate |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|');
  for (const m of result.metrics) {
    lines.push(`| ${m.name} | ${m.denominator.toLocaleString('en-US')} ${m.denominatorKind} | ${pct(m.conversion.rate)} (${pct(m.conversion.low)}–${pct(m.conversion.high)}) | ${m.trialRate ? pct(m.trialRate.rate) : '—'} | ${money(m.netRevenue, result.currency)} | ${money(m.revenuePerDenominator, result.currency)} | ${m.refundRate ? pct(m.refundRate.rate, 1) : '—'} |`);
  }
  lines.push('');
  lines.push(`Sample ratio check: chi2=${result.srm.chi2.toFixed(2)}, p=${result.srm.pValue.toFixed(3)}${result.srm.mismatch ? ' — **MISMATCH**' : ' — split looks as configured'}.`);
  if (result.requiredPerVariant) {
    lines.push(`To detect a ${(result.mdeRelative * 100).toFixed(0)}% relative conversion lift at 80% power you need ~${result.requiredPerVariant.toLocaleString('en-US')} per variant; at the current sample the detectable lift is ~${pct(result.detectableLiftNow, 1)}.`);
  }
  for (const c of result.comparisons) {
    lines.push('');
    lines.push(`## ${c.variant} vs control — ${c.decision.label}`);
    lines.push('');
    lines.push(`- Conversion: ${pct(c.conversion.controlRate)} → ${pct(c.conversion.treatmentRate)} (${signedPct(c.conversion.relativeLift)}, p=${c.conversion.pValue.toFixed(3)})`);
    lines.push(`- Net revenue per ${c.denominatorKind}: ${money(c.revenue.controlMean, result.currency)} → ${money(c.revenue.treatmentMean, result.currency)} (${signedPct(c.revenue.relativeLift)}, 95% CI ${money(c.revenue.ciLow, result.currency)} to ${money(c.revenue.ciHigh, result.currency)} per ${c.denominatorKind}, p=${c.revenue.pValue.toFixed(3)})`);
    lines.push(`- Shipping value per 10,000 ${c.denominatorKind}: ${money(c.valuePer10k.point, result.currency)} (95% CI ${money(c.valuePer10k.low, result.currency)} to ${money(c.valuePer10k.high, result.currency)})`);
    if (c.refunds) lines.push(`- Refund rate: ${pct(c.refunds.controlRate, 1)} → ${pct(c.refunds.treatmentRate, 1)} (p=${c.refunds.pValue.toFixed(3)})`);
    if (c.trialRate) lines.push(`- Trial rate: ${pct(c.trialRate.controlRate)} → ${pct(c.trialRate.treatmentRate)} (${signedPct(c.trialRate.relativeLift)}, p=${c.trialRate.pValue.toFixed(3)})`);
    lines.push('');
    for (const reason of c.decision.reasons) lines.push(`> ${reason}`);
  }
  if (result.warnings.length) {
    lines.push('');
    lines.push('## Warnings');
    for (const w of result.warnings) lines.push(`- ${w}`);
  }
  lines.push('');
  lines.push('_Normal-approximation statistics. Revenue is net of refunds as supplied; retention and long-term LTV are not in this report unless you model them separately._');
  return lines.join('\n') + '\n';
}

function auditMarkdown(audit) {
  const lines = [`# Paywall audit — ${audit.score}/100`, ''];
  for (const [name, c] of Object.entries(audit.categories)) {
    lines.push(`- ${name}: ${c.score}/100`);
  }
  if (audit.fixes.length) {
    lines.push('', '## Fixes, highest impact first');
    audit.fixes.forEach((f, i) => {
      lines.push(`${i + 1}. **[${f.category}]** ${f.label} (${f.state}) — ${f.fix}`);
    });
  } else {
    lines.push('', 'Every checklist item is done. The next lever is a priced experiment, not more polish.');
  }
  return lines.join('\n') + '\n';
}

module.exports = { analysisMarkdown, auditMarkdown, pct, money, signedPct };
