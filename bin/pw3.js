#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { analyzeExperiment, projectLtv, priceScenarios, parseVariantsCsv } = require('../src/analyze');
const { auditPaywall } = require('../src/audit');
const stats = require('../src/stats');
const { analysisMarkdown, auditMarkdown } = require('../src/report');
const { startStudio } = require('../src/server');
const { startMcp } = require('../src/mcp');

const HELP = `PW-3 — paywall experiment decisions with the money attached

Usage:
  pw3 demo                          Analyse the bundled example experiment
  pw3 analyze <file.json|.csv>     Ship / hold / roll back / iterate verdict
      [--md] [--json] [--mde 0.10]  (default: Markdown report)
  pw3 sample-size --baseline 0.05 --mde 0.10 [--alpha 0.05] [--power 0.8]
  pw3 ltv --price 49.99 --period-months 12 --churn 0.04 [--cac 18] [--margin 0.85]
  pw3 scenarios --price 9.99 --conversion 0.05 --elasticity -0.8 --prices 7.99,9.99,12.99
  pw3 audit <answers.json> [--md]   Score a paywall against the 18-item checklist
  pw3 studio [--port 4173]          Local web studio on 127.0.0.1
  pw3 mcp                           MCP stdio server (5 read/compute tools)
`;

function flags(args) {
  const out = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('--')) { out[key] = next; i++; }
      else out[key] = true;
    } else out._.push(arg);
  }
  return out;
}

function readExperiment(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (file.endsWith('.csv')) return parseVariantsCsv(text);
  return JSON.parse(text);
}

async function main(argv) {
  const [command, ...rest] = argv;
  const opts = flags(rest);
  switch (command) {
    case undefined:
    case 'help':
    case '--help':
      process.stdout.write(HELP);
      return;
    case 'demo': {
      const exp = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'examples', 'experiment.json'), 'utf8'));
      process.stdout.write(analysisMarkdown(analyzeExperiment(exp)));
      return;
    }
    case 'analyze': {
      if (!opts._[0]) throw new Error('analyze needs a .json or .csv experiment file');
      const result = analyzeExperiment(readExperiment(opts._[0]), {
        mdeRelative: opts.mde ? Number(opts.mde) : undefined,
      });
      process.stdout.write(opts.json ? JSON.stringify(result, null, 2) + '\n' : analysisMarkdown(result));
      return;
    }
    case 'sample-size': {
      const result = stats.sampleSize({
        baseline: Number(opts.baseline),
        mdeRelative: Number(opts.mde),
        alpha: opts.alpha ? Number(opts.alpha) : undefined,
        power: opts.power ? Number(opts.power) : undefined,
      });
      console.log(`Baseline ${(result.baseline * 100).toFixed(2)}% -> target ${(result.target * 100).toFixed(2)}% (+${(result.mdeRelative * 100).toFixed(0)}% relative)`);
      console.log(`Need ${result.perVariant.toLocaleString('en-US')} per variant (${result.total.toLocaleString('en-US')} total) at alpha=${result.alpha}, power=${result.power}.`);
      return;
    }
    case 'ltv': {
      const result = projectLtv({
        price: Number(opts.price),
        periodMonths: opts['period-months'] ? Number(opts['period-months']) : 1,
        churnMonthly: Number(opts.churn),
        grossMargin: opts.margin ? Number(opts.margin) : undefined,
        cac: opts.cac ? Number(opts.cac) : null,
        trialToPaid: opts['trial-to-paid'] ? Number(opts['trial-to-paid']) : null,
      });
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    case 'scenarios': {
      const result = priceScenarios({
        basePrice: Number(opts.price),
        baseConversion: Number(opts.conversion),
        elasticity: Number(opts.elasticity),
        prices: String(opts.prices || '').split(',').map(Number).filter((n) => n > 0),
      });
      for (const row of result.rows) {
        console.log(`price ${row.price.toFixed(2)}  conversion ${(row.conversion * 100).toFixed(2)}%  revenue/view ${row.revenuePerView.toFixed(4)}  vs base ${row.vsBase >= 0 ? '+' : ''}${(row.vsBase * 100).toFixed(1)}%`);
      }
      console.log(`Best of these prices under elasticity ${result.elasticity}: ${result.bestPrice.toFixed(2)} (an assumption, not a measurement — test it).`);
      return;
    }
    case 'audit': {
      if (!opts._[0]) throw new Error('audit needs an answers .json file');
      const audit = auditPaywall(JSON.parse(fs.readFileSync(opts._[0], 'utf8')));
      process.stdout.write(opts.json ? JSON.stringify(audit, null, 2) + '\n' : auditMarkdown(audit));
      return;
    }
    case 'studio': {
      const port = opts.port ? Number(opts.port) : 4173;
      await startStudio(port);
      console.log(`PW-3 studio on http://127.0.0.1:${port} (local only, Ctrl+C to stop)`);
      return;
    }
    case 'mcp':
      startMcp();
      return;
    default:
      throw new Error(`unknown command: ${command}\n\n${HELP}`);
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(`pw3: ${err.message}`);
    process.exitCode = 1;
  });
}

module.exports = { main, flags };
