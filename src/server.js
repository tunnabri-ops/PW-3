'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { analyzeExperiment, priceScenarios } = require('./analyze');
const { auditPaywall, CHECKLIST } = require('./audit');
const stats = require('./stats');

const MAX_BODY = 256 * 1024;

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error('request body too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function createServer() {
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const demo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'examples', 'experiment.json'), 'utf8'));
  const demoAudit = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'examples', 'audit.json'), 'utf8'));

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(indexHtml);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/demo') {
        sendJson(res, 200, { experiment: demo, audit: demoAudit, checklist: CHECKLIST });
        return;
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
        const body = JSON.parse(await readBody(req) || '{}');
        if (url.pathname === '/api/analyze') return sendJson(res, 200, analyzeExperiment(body.experiment || body));
        if (url.pathname === '/api/audit') return sendJson(res, 200, auditPaywall(body.answers || body));
        if (url.pathname === '/api/sample-size') return sendJson(res, 200, stats.sampleSize(body));
        if (url.pathname === '/api/scenarios') return sendJson(res, 200, priceScenarios(body));
        return sendJson(res, 404, { error: 'unknown endpoint' });
      }
      sendJson(res, 404, { error: 'not found' });
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
  });
}

function startStudio(port = 4173) {
  const server = createServer();
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

module.exports = { createServer, startStudio };
