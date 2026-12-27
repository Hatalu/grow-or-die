// Serves the game on this computer only, and relays TikTok LIVE events to it.
import http from 'node:http';
import { exec } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { follow } from './live.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8123;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.glb': 'model/gltf-binary', '.json': 'application/json', '.woff2': 'font/woff2' };
const OPEN = /^\/(index\.html|tools\/viewer\.html|(src|lib|models|fonts)\/[\w./-]+)$/;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/live') return live(req, res, url.searchParams.get('user') ?? '');
  const file = url.pathname === '/' ? '/index.html' : url.pathname;
  try {
    if (!OPEN.test(file) || file.includes('..')) throw new Error('not served');
    const body = await readFile(path.join(ROOT, file));
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
});

function live(req, res, raw) {
  const user = raw.trim().replace(/^.*@/, '').replace(/\/.*$/, '');
  // Only the game page itself may open a connection, not some other website in the same browser.
  if ((req.headers['sec-fetch-site'] ?? 'same-origin') !== 'same-origin') return res.writeHead(403).end();
  if (!/^[\w.]{2,30}$/.test(user)) return res.writeHead(400).end('bad username');
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  const stop = follow(user, (e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
  const beat = setInterval(() => res.write(':\n\n'), 15000);
  req.on('close', () => { clearInterval(beat); stop(); });
}

const show = () => { if (process.argv.includes('--open')) exec(`start "" http://127.0.0.1:${PORT}`); };
server.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log(`Port ${PORT} is already in use. The game is probably open already.`);
  show();
});
server.listen(PORT, '127.0.0.1', () => { console.log(`Grow or Die: http://127.0.0.1:${PORT}  (close this window to stop)`); show(); });
