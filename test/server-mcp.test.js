'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startStudio } = require('../src/server');
const { handle, TOOLS } = require('../src/mcp');

let server;
let base;

before(async () => {
  server = await startStudio(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('studio serves the page and demo data', async () => {
  const page = await (await fetch(base + '/')).text();
  assert.ok(page.includes('PW-3'));
  const demo = await (await fetch(base + '/api/demo')).json();
  assert.equal(demo.experiment.variants.length, 2);
  assert.equal(demo.checklist.length, 18);
});

test('studio analyse/audit/sample-size endpoints', async () => {
  const demo = await (await fetch(base + '/api/demo')).json();
  const analysed = await (await fetch(base + '/api/analyze', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ experiment: demo.experiment }),
  })).json();
  assert.equal(analysed.comparisons[0].decision.verdict, 'ship');

  const audit = await (await fetch(base + '/api/audit', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ answers: demo.audit }),
  })).json();
  assert.ok(audit.score > 0 && audit.score < 100);

  const size = await (await fetch(base + '/api/sample-size', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ baseline: 0.05, mdeRelative: 0.1 }),
  })).json();
  assert.ok(size.perVariant > 10000);
});

test('studio rejects bad input with an error, not a crash', async () => {
  const res = await fetch(base + '/api/analyze', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ experiment: { variants: [] } }),
  });
  assert.equal(res.status, 400);
  assert.ok((await res.json()).error.includes('at least two'));
});

test('mcp lists five tools and answers calls', () => {
  assert.equal(TOOLS.length, 5);
  const list = handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal(list.result.tools.length, 5);
  const call = handle({
    jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'sample_size', arguments: { baseline: 0.05, mdeRelative: 0.1 } },
  });
  assert.ok(call.result.content[0].text.includes('perVariant'));
  const bad = handle({
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'nope', arguments: {} },
  });
  assert.equal(bad.result.isError, true);
});
