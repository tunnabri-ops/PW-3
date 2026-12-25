'use strict';

// A paywall checklist scored from the caller's own answers. Each item is
// true (done), "partial", or false/absent. Weights reflect how directly the
// item moves conversion or refund risk; the fix text is the next action.

const CHECKLIST = [
  { id: 'value-before-price', category: 'Value', weight: 3, label: 'The main benefit is stated in one line before any price appears', fix: 'Lead with the outcome the user came for; move feature lists below the plans.' },
  { id: 'personalised-hook', category: 'Value', weight: 2, label: 'The headline reflects what the user just did (onboarding answer, feature tapped)', fix: 'Pass one onboarding answer or the tapped feature into the headline.' },
  { id: 'social-proof', category: 'Value', weight: 1, label: 'Real social proof (rating, user count) with a source you can defend', fix: 'Add your real store rating or subscriber count — never an invented number.' },
  { id: 'one-highlighted-plan', category: 'Pricing', weight: 3, label: 'One plan is visually highlighted as the recommended choice', fix: 'Highlight the plan most users should pick; three equal plans is a decision tax.' },
  { id: 'per-month-equivalent', category: 'Pricing', weight: 2, label: 'Annual plan shows its per-month equivalent next to the total', fix: 'Show "$4.17/mo, billed $49.99/year" — both numbers, always.' },
  { id: 'price-anchor-honest', category: 'Pricing', weight: 2, label: 'Any strikethrough/discount anchor is a price you actually charged', fix: 'Remove fake anchors; they convert once and refund later, and stores reject them.' },
  { id: 'trial-terms-clear', category: 'Clarity', weight: 3, label: 'Trial length, price after trial, and first charge date are on the paywall itself', fix: 'Put "7 days free, then $X/year, first charge on <date>" above the button.' },
  { id: 'cancel-anytime', category: 'Clarity', weight: 2, label: '"Cancel anytime" (or the true equivalent) is visible without scrolling', fix: 'Add the cancellation line next to the CTA, not in a footer link.' },
  { id: 'restore-purchase', category: 'Clarity', weight: 2, label: 'Restore purchases is reachable from the paywall', fix: 'Add a Restore button; returning users who cannot restore churn and refund.' },
  { id: 'terms-privacy-links', category: 'Compliance', weight: 2, label: 'Terms and privacy links open and name the subscription terms', fix: 'Link working terms/privacy pages that state price, period and cancellation.' },
  { id: 'no-dark-patterns', category: 'Compliance', weight: 3, label: 'Close button is visible immediately; no fake countdowns or confirm-shaming', fix: 'Show the close control at once and delete timers that reset — stores and regulators treat both as violations.' },
  { id: 'localised-price', category: 'Pricing', weight: 2, label: 'Prices come from the store in local currency, not hard-coded USD', fix: 'Render store-localised prices; hard-coded currency quietly kills non-US conversion.' },
  { id: 'fast-load', category: 'UX', weight: 2, label: 'Paywall renders from local data; prices appear even on a slow network', fix: 'Cache product data at app start so the paywall never shows a spinner instead of a price.' },
  { id: 'error-state', category: 'UX', weight: 1, label: 'A failed purchase shows a plain-language retry, not a raw store error', fix: 'Map store errors to one sentence plus a retry button.' },
  { id: 'exit-offer', category: 'Value', weight: 1, label: 'Closing the paywall can show one honest downsell (cheaper plan or longer trial)', fix: 'Test one exit offer; keep it a real alternative, not the same price in a costume.' },
  { id: 'winback-path', category: 'Value', weight: 1, label: 'Lapsed subscribers get a win-back offer instead of the new-user paywall', fix: 'Detect lapsed entitlement and show a return offer with the reason they left addressed.' },
  { id: 'analytics-events', category: 'Measurement', weight: 3, label: 'View, trial start, purchase, refund and cancel events fire with variant id', fix: 'Instrument the five events with the experiment variant attached before the next test.' },
  { id: 'refund-reason', category: 'Measurement', weight: 1, label: 'Refund/cancel reasons are collected somewhere a human reads weekly', fix: 'Add a one-tap cancel survey and read it weekly; it is the cheapest roadmap you own.' },
];

function auditPaywall(answers = {}) {
  const known = new Set(CHECKLIST.map((i) => i.id));
  const unknown = Object.keys(answers).filter((k) => !known.has(k));
  let earned = 0;
  let possible = 0;
  const items = CHECKLIST.map((item) => {
    const raw = answers[item.id];
    const state = raw === true ? 'done' : raw === 'partial' ? 'partial' : 'missing';
    possible += item.weight;
    earned += state === 'done' ? item.weight : state === 'partial' ? item.weight / 2 : 0;
    return { ...item, state };
  });
  const score = Math.round((earned / possible) * 100);
  const categories = {};
  for (const item of items) {
    categories[item.category] = categories[item.category] || { earned: 0, possible: 0 };
    categories[item.category].possible += item.weight;
    categories[item.category].earned += item.state === 'done' ? item.weight : item.state === 'partial' ? item.weight / 2 : 0;
  }
  Object.values(categories).forEach((c) => { c.score = Math.round((c.earned / c.possible) * 100); });
  const fixes = items
    .filter((i) => i.state !== 'done')
    .sort((a, b) => b.weight - a.weight)
    .map((i) => ({ id: i.id, category: i.category, state: i.state, label: i.label, fix: i.fix }));
  return { score, categories, fixes, unknownAnswers: unknown, checklistSize: CHECKLIST.length };
}

module.exports = { CHECKLIST, auditPaywall };
