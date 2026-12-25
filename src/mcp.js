'use strict';

// Minimal MCP stdio server (newline-delimited JSON-RPC 2.0). Read/compute
// only: it analyses numbers the caller supplies and never touches a store,
// an ad account, or a paywall configuration.

const readline = require('node:readline');
const { analyzeExperiment, projectLtv, priceScenarios } = require('./analyze');
const { auditPaywall } = require('./audit');
const stats = require('./stats');
const { analysisMarkdown, auditMarkdown } = require('./report');

const TOOLS = [
  {
    name: 'analyze_experiment',
    description: 'Analyse a paywall A/B test: per-variant conversion/revenue/refunds, significance, sample-ratio check, and a ship/hold/rollback/iterate verdict with reasons. First variant is the control.',
    inputSchema: {
      type: 'object',
      required: ['variants'],
      properties: {
        name: { type: 'string' },
        currency: { type: 'string' },
        days: { type: 'number' },
        split: { type: 'array', items: { type: 'number' } },
        variants: {
          type: 'array',
          items: {
            type: 'object',
            required: ['name'],
            properties: {
              name: { type: 'string' }, views: { type: 'number' }, users: { type: 'number' },
              trials: { type: 'number' }, purchases: { type: 'number' }, revenue: { type: 'number' },
              refunds: { type: 'number' }, refundRevenue: { type: 'number' }, price: { type: 'number' },
            },
          },
        },
      },
    },
  },
  {
    name: 'sample_size',
    description: 'Per-variant sample size to detect a relative conversion lift at given alpha/power.',
    inputSchema: {
      type: 'object', required: ['baseline', 'mdeRelative'],
      properties: { baseline: { type: 'number' }, mdeRelative: { type: 'number' }, alpha: { type: 'number' }, power: { type: 'number' } },
    },
  },
  {
    name: 'audit_paywall',
    description: 'Score a paywall against an 18-item checklist (answers: item id -> true, "partial", or false) and return fixes ranked by impact.',
    inputSchema: { type: 'object', properties: { answers: { type: 'object' } } },
  },
  {
    name: 'price_scenarios',
    description: 'Revenue per view at candidate prices under a caller-supplied constant price elasticity. The elasticity is an assumption, echoed back, never invented.',
    inputSchema: {
      type: 'object', required: ['basePrice', 'baseConversion', 'prices', 'elasticity'],
      properties: {
        basePrice: { type: 'number' }, baseConversion: { type: 'number' },
        prices: { type: 'array', items: { type: 'number' } }, elasticity: { type: 'number' },
      },
    },
  },
  {
    name: 'project_ltv',
    description: 'Subscriber LTV under constant monthly churn, with LTV/CAC and payback when CAC is supplied.',
    inputSchema: {
      type: 'object', required: ['price', 'churnMonthly'],
      properties: {
        price: { type: 'number' }, periodMonths: { type: 'number' }, churnMonthly: { type: 'number' },
        grossMargin: { type: 'number' }, cac: { type: 'number' }, trialToPaid: { type: 'number' },
      },
    },
  },
];

function callTool(name, args = {}) {
  switch (name) {
    case 'analyze_experiment': return analysisMarkdown(analyzeExperiment(args));
    case 'sample_size': return JSON.stringify(stats.sampleSize(args), null, 2);
    case 'audit_paywall': return auditMarkdown(auditPaywall(args.answers || args));
    case 'price_scenarios': return JSON.stringify(priceScenarios(args), null, 2);
    case 'project_ltv': return JSON.stringify(projectLtv(args), null, 2);
    default: throw new Error(`unknown tool: ${name}`);
  }
}

function handle(message) {
  const { id, method, params } = message;
  if (method === 'initialize') {
    return { jsonrpc: '2.0', id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'pw-3', version: '1.0.0' } } };
  }
  if (method === 'notifications/initialized') return null;
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  if (method === 'tools/call') {
    try {
      const text = callTool(params.name, params.arguments || {});
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } };
    } catch (err) {
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true } };
    }
  }
  if (id === undefined) return null;
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method}` } };
}

function startMcp(input = process.stdin, output = process.stdout) {
  const rl = readline.createInterface({ input });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); } catch { return; }
    const response = handle(message);
    if (response) output.write(JSON.stringify(response) + '\n');
  });
  return rl;
}

module.exports = { TOOLS, callTool, handle, startMcp };
