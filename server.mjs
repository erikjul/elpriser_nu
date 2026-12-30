// node server.mjs  ->  http://localhost:8080   (kræver kun Node 18+, ingen pakker)
import http from 'node:http'; import { readFileSync } from 'node:fs'; import os from 'node:os';
const PORT = process.env.PORT || 8080, ALLOW = new Set(['DayAheadPrices', 'DatahubPricelist']), cache = new Map();
async function eds(path) {
  const hit = cache.get(path); if (hit && Date.now() - hit.at < 12e4) return hit.body;
  const r = await fetch('https://api.energidataservice.dk/dataset/' + path, { signal: AbortSignal.timeout(40000) }), body = await r.text();
  if (!r.ok || !body) throw new Error('kilde svarede ' + r.status);
  if (cache.size > 40) cache.clear(); cache.set(path, { at: Date.now(), body }); return body;
}
http.createServer(async (q, a) => {
  const u = new URL(q.url, 'http://x');
  if (q.method !== 'GET') return a.writeHead(405).end();
  if (u.pathname === '/') return a.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }).end(readFileSync(new URL('web/index.html', import.meta.url)));
  const f = { '/sw.js': 'text/javascript', '/manifest.webmanifest': 'application/manifest+json', '/data.json': 'application/json', '/icon-180.png': 'image/png', '/icon-192.png': 'image/png', '/icon-512.png': 'image/png' }[u.pathname];
  if (f) return a.writeHead(200, { 'content-type': f, 'cache-control': 'no-cache' }).end(readFileSync(new URL('web' + u.pathname, import.meta.url)));
  const m = u.pathname.match(/^\/eds\/(\w+)$/);
  if (!m || !ALLOW.has(m[1])) return a.writeHead(404).end();
  try { a.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(await eds(m[1] + u.search)); } catch (e) { console.error(e.message); a.writeHead(502).end(); }
}).listen(PORT, () => {
  console.log(`Elpris kører på http://localhost:${PORT}`);
  for (const n of Object.values(os.networkInterfaces()).flat()) if (n.family === 'IPv4' && !n.internal) console.log(`På telefonen (samme wifi): http://${n.address}:${PORT}`);
});
