# PW-3

**Paywall experiment decisions with the money attached: ship it, hold it, roll it back, or iterate — and what each choice is worth.**

Most paywall tests end in an argument: conversion is down but revenue is up, the p-value is 0.07, someone peeked eleven times, and the split was supposed to be 50/50 but landed 70/30. PW-3 takes the numbers you already have (views, trials, purchases, revenue, refunds per variant), does the statistics honestly, and returns one verdict with the reasons spelled out and the shipping value in currency per 10,000 paywall views.

Zero dependencies. Node.js 18+. Everything runs locally; your revenue numbers never leave the machine.

Inspired by [adaptyteam/paywall-expert](https://github.com/adaptyteam/paywall-expert), a Claude Code skill for paywall and pricing decisions. PW-3 is an original implementation of the same idea as a standalone tool — no code, text, or assets are shared.

## Quick start

```sh
git clone https://github.com/tunnabri-ops/PW-3.git
cd PW-3
node bin/pw3.js demo          # analyse the bundled example
node --test                   # 22 tests
```

The demo is the classic trap: the annual-first variant converts **fewer** viewers (5.00% → 4.76%) but earns **25% more net revenue per view**. PW-3 ships it, says plainly that it is a price/mix effect rather than more buyers, and puts the value at about USD 1,442 per 10,000 views (95% CI 1,077–1,807).

## Analyse your own test

JSON (first variant is the control):

```json
{
  "name": "Annual-first vs monthly-first",
  "currency": "USD",
  "days": 14,
  "looks": 2,
  "split": [0.5, 0.5],
  "variants": [
    { "name": "control",      "views": 48210, "trials": 3910, "purchases": 2412, "revenue": 28944, "refunds": 96,  "refundRevenue": 1152 },
    { "name": "annual-first", "views": 48155, "trials": 3688, "purchases": 2290, "revenue": 36640, "refunds": 121, "refundRevenue": 1936 }
  ]
}
```

```sh
node bin/pw3.js analyze experiment.json          # Markdown report
node bin/pw3.js analyze experiment.csv --json    # CSV works too
```

Fields per variant: `views` or `users` (the denominator), `trials`, `purchases`, `revenue`, `refunds`, `refundRevenue`, `price`, and optionally `revenueStdDev` for tighter revenue intervals. Revenue is treated as net of `refundRevenue`.

### What the verdict means

- **Ship it** — net revenue per view is up and the whole 95% interval sits above zero, with no refund-guardrail breach.
- **Roll back** — the revenue interval is entirely below zero, or refunds breached the guardrail (+2 points, significant) with no proven gain to offset them.
- **Hold — keep running** — revenue points up but is not proven yet; the report says how many more days the current traffic needs.
- **Hold — test is invalid** — the sample split does not match the configured split (sample-ratio mismatch). No result from a broken split can be trusted, however good it looks.
- **Iterate — no proven effect** — the test already had enough sample and the interval still crosses zero. The honest read is "flat", not "almost".

Every verdict lists the rules that fired, so you can argue with it. Warnings cover short tests (under one full week), repeated peeking, funnel inconsistencies, and approximated revenue spread.

## The other tools

```sh
# How big does the test need to be?
node bin/pw3.js sample-size --baseline 0.05 --mde 0.10
# -> 31,234 per variant to detect a +10% relative lift at 80% power

# What is a subscriber worth?
node bin/pw3.js ltv --price 49.99 --period-months 12 --churn 0.04 --cac 18

# Price points under an elasticity YOU supply (echoed back as an assumption)
node bin/pw3.js scenarios --price 9.99 --conversion 0.05 --elasticity -0.8 --prices 7.99,9.99,12.99

# Score the paywall itself against an 18-item checklist
node bin/pw3.js audit examples/audit.json

# Local web studio (127.0.0.1 only): paste JSON, tick the checklist
node bin/pw3.js studio
```

The audit covers value, pricing, clarity, compliance, UX, and measurement — highlighted plan, per-month equivalent, trial terms on the paywall, restore purchases, no fake countdowns, store-localised prices, variant-tagged analytics, and more — and returns fixes ranked by impact.

## For AI agents

- `SKILL.md` — drop-in skill instructions for coding agents.
- MCP stdio server with five read/compute tools (`analyze_experiment`, `sample_size`, `audit_paywall`, `price_scenarios`, `project_ltv`):

```sh
node bin/pw3.js mcp
```

The MCP server only analyses numbers the caller supplies. It never touches a store, an ad account, or a paywall configuration.

## Honest limits

- Statistics are normal/chi-square approximations — right for a ship/hold decision, not a substitute for a stats review of a bet-the-company test.
- Revenue intervals use an approximated per-user revenue spread (Bernoulli payer model) unless you supply `revenueStdDev` per variant. The report says when it did this.
- The verdict is about the test window. Retention, trial-to-paid lag, and long-term LTV are not in the verdict; model them with the `ltv` command and your own churn numbers.
- Price scenarios are only as true as the elasticity you feed them. PW-3 never invents one.
- The audit scores your own answers. It cannot see your paywall.

## Layout

```
bin/pw3.js          CLI
src/stats.js        proportions, Wilson intervals, SRM, sample size
src/analyze.js      experiment analysis, decision rules, LTV, scenarios, CSV
src/audit.js        18-item paywall checklist
src/report.js       Markdown reports
src/server.js       local studio server (127.0.0.1)
src/mcp.js          MCP stdio server
public/index.html   studio page
examples/           demo experiment (JSON + CSV) and audit answers
test/               22 tests (node --test)
```

## Licence

MIT — see [LICENSE](LICENSE).
