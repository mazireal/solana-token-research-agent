/**
 * Tiny dashboard server — no dependencies, plain Node http.
 * Serves public/ and three JSON endpoints:
 *   GET  /api/watchlist  — latest agent run (data/watchlist.json)
 *   GET  /api/log        — last 60 reasoning-log lines
 *   POST /api/run        — run the agent now, then return the fresh watchlist
 */

import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('./', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const PORT = parseInt(process.env.PORT || '3000', 10);

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type });
  res.end(body);
}

function readWatchlist() {
  const p = join(ROOT, 'data', 'watchlist.json');
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
}

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (url.pathname === '/api/watchlist') {
    const data = readWatchlist();
    return data ? send(res, 200, JSON.stringify(data)) : send(res, 404, JSON.stringify({ error: 'No run yet — POST /api/run first.' }));
  }

  if (url.pathname === '/api/log') {
    const p = join(ROOT, 'data', 'log.jsonl');
    const lines = existsSync(p) ? readFileSync(p, 'utf8').trim().split('\n').slice(-60) : [];
    return send(res, 200, JSON.stringify({ lines }));
  }

  if (url.pathname === '/api/run' && req.method === 'POST') {
    const child = spawn(process.execPath, [join(ROOT, 'agent.mjs')], { env: process.env });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => {
      const data = readWatchlist();
      send(res, code === 0 ? 200 : 500, JSON.stringify({ ok: code === 0, log: out.slice(-4000), watchlist: data }));
    });
    return;
  }

  // Static files from public/
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const path = join(PUBLIC, file);
  if (!path.startsWith(PUBLIC) || !existsSync(path)) return send(res, 404, 'Not found', 'text/plain');
  send(res, 200, readFileSync(path), MIME[extname(path)] || 'application/octet-stream');
});

server.listen(PORT, () => {
  console.log(`Solana Token Research Agent dashboard: http://localhost:${PORT}`);
  console.log('POST /api/run to refresh the watchlist with live CoinGecko data.');
});
