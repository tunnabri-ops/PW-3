---
name: pw-3
description: Decide paywall and pricing A/B tests with the money attached. Use when the user asks whether to ship, hold, or roll back a paywall/pricing experiment, how large a paywall test must be, what a subscriber is worth (LTV/CAC/payback), how candidate prices compare, or wants a paywall audit checklist scored. Runs locally, zero dependencies, never touches a store or ad account.
---

# PW-3 — paywall decisions

PW-3 analyses paywall experiment numbers the user supplies and returns a
ship / hold / roll back / iterate verdict with reasons and the shipping
value in currency per 10,000 paywall views.

## When to use

- "Should we ship this paywall test?" / "Conversion is down but revenue is up"
- "How long / how many users does this pricing test need?"
- "What is a subscriber worth?" (LTV, LTV/CAC, payback)
- "What happens if we price at X instead of Y?"
- "Audit our paywall" against a concrete checklist

## How to run

From the PW-3 folder (Node.js 18+, no install step):

```sh
node bin/pw3.js analyze experiment.json     # or .csv; first variant = control
node bin/pw3.js sample-size --baseline 0.05 --mde 0.10
node bin/pw3.js ltv --price 49.99 --period-months 12 --churn 0.04 --cac 18
node bin/pw3.js scenarios --price 9.99 --conversion 0.05 --elasticity -0.8 --prices 7.99,9.99,12.99
node bin/pw3.js audit answers.json
node bin/pw3.js demo                        # bundled example
```

Or start the MCP server (`node bin/pw3.js mcp`) and call
`analyze_experiment`, `sample_size`, `audit_paywall`, `price_scenarios`,
or `project_ltv`.

## Input rules

- Per variant: `views` or `users`, plus `purchases` and `revenue` at
  minimum; `trials`, `refunds`, `refundRevenue`, `price` when known.
- Never invent experiment numbers, churn, CAC, or price elasticity. If the
  user has not supplied a figure, ask for it or state the assumption
  explicitly before using it.
- Revenue is net of `refundRevenue`. Say so when reporting.

## Reporting rules

- Lead with the verdict and the money: shipping value per 10,000 views
  with its interval.
- Repeat the decision reasons and every warning (short test, peeking,
  sample-ratio mismatch, approximated revenue spread). A sample-ratio
  mismatch means the test is invalid — say that first, whatever the
  revenue line shows.
- Conversion down + revenue up is a price/mix effect, not more buyers;
  flag trial starts and retention as the thing to watch.
- The verdict covers the test window only. Retention/LTV claims need the
  `ltv` model with the user's own churn, labelled as a model.
