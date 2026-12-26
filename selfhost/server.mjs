// Self-hosted runner for the dashboard: run it on any Windows or Linux machine with Node.js 22 and publish it with
// Microsoft Dev Tunnels (or IIS / nginx as a reverse proxy). It is the same code as the Netlify site:
//   - serves public/ and sends /api/* to the same handler the Netlify function uses (netlify/functions/api.mjs);
//   - keeps the Netlify Blobs data (synced workbook, uploads, session key, personal passwords, sign-in log)
//     in DATA_DIR on this machine, so it survives restarts — back that folder up;
//   - runs the Mon–Sat 09:40 & 13:40 IST workbook sync itself (Netlify did this with a scheduled function).
// Start:  npm start          (or: node selfhost/server.mjs)
// Settings come from selfhost/.env (copy selfhost/.env.example) or the environment. See README.md.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, 'selfhost', '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
const env = (k, d = '') => (process.env[k] ?? d).trim();

const PORT = Number(env('PORT', '8899'));
const HOST = env('HOST', '127.0.0.1'); // the dev tunnel connects locally; use 0.0.0.0 only behind your own proxy/firewall
const BASE = env('APP_BASE_URL').replace(/\/+$/, ''); // the public address, e.g. https://abcd1234-8899.inc1.devtunnels.ms
const DATA_DIR = path.resolve(root, env('DATA_DIR', 'data'));
const MAX_BODY = 8 * 1024 * 1024; // workbook uploads are capped at 5 MB by the app

// Local, file-backed Netlify Blobs server (same API the code uses on Netlify).
const { BlobsServer } = await import('@netlify/blobs/server');
fs.mkdirSync(DATA_DIR, { recursive: true });
const token = crypto.randomBytes(24).toString('hex');
const blobs = new BlobsServer({ directory: DATA_DIR, token, port: 0 });
const { port: bport } = await blobs.start();
process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({ siteID: 'renewsys-selfhost', token, edgeURL: `http://127.0.0.1:${bport}`, uncachedEdgeURL: `http://127.0.0.1:${bport}` })).toString('base64');
process.env.RS_SELFHOST = '1';
delete process.env.ALLOW_TEST_LINKS;
// Behave as on Netlify: without SESSION_SECRET a random session key is generated once and kept in DATA_DIR.
globalThis.Netlify = { env: { get: (k) => process.env[k] } };

const api = (await import('../netlify/functions/api.mjs')).default;
const scheduledSync = (await import('../netlify/functions/scheduled-sync.mjs')).default;

const PUBLIC = path.join(root, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const SECURITY = { 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' };

// The address people use (dev tunnel URL). APP_BASE_URL wins; otherwise the forwarded headers from the tunnel/proxy.
function publicOrigin(req) {
  if (BASE) return BASE;
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
  return `${proto}://${host}`;
}

async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > MAX_BODY) throw Object.assign(new Error('Request too large'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}

const server = http.createServer(async (req, res) => {
  try {
    const origin = publicOrigin(req), https = origin.startsWith('https://');
    const u = new URL(req.url, origin);
    if (u.pathname.startsWith('/api/')) {
      const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
      const r = await api(new Request(`${origin}${u.pathname}${u.search}`, { method: req.method, headers, body }), {});
      const h = {}; r.headers.forEach((v, k) => { if (k !== 'set-cookie') h[k] = v; });
      const sc = r.headers.getSetCookie?.() || [];
      if (sc.length) h['set-cookie'] = https ? sc : sc.map((c) => c.replace('; Secure', '')); // plain http only when testing on localhost
      res.writeHead(r.status, h);
      return res.end(req.method === 'HEAD' ? undefined : Buffer.from(await r.arrayBuffer()));
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, SECURITY); return res.end(); }
    const p = u.pathname === '/' ? '/index.html' : u.pathname === '/dashboard' ? '/dashboard.html' : decodeURIComponent(u.pathname);
    const f = path.resolve(PUBLIC, '.' + p);
    if (!f.startsWith(PUBLIC + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404, { ...SECURITY, 'content-type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { ...SECURITY, 'content-type': TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': f.endsWith('.html') ? 'no-cache' : 'public, max-age=300' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(f).pipe(res);
  } catch (e) {
    console.error('[server]', e);
    if (!res.headersSent) res.writeHead(e.status || 500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: e.status === 413 ? 'Request too large' : 'Server error' }));
  }
});

// Mon–Sat 04:10 and 08:10 UTC = 09:40 and 13:40 IST, as on Netlify (cron "10 4,8 * * 1-6").
let lastSlot = '';
setInterval(async () => {
  const n = new Date(), slot = `${n.toISOString().slice(0, 10)} ${n.getUTCHours()}:${n.getUTCMinutes()}`;
  if (n.getUTCDay() === 0 || n.getUTCMinutes() !== 10 || ![4, 8].includes(n.getUTCHours()) || slot === lastSlot) return;
  lastSlot = slot;
  try { await scheduledSync(new Request('http://localhost/sync', { method: 'POST', body: '{}' })); } catch (e) { console.error('[scheduled-sync] failed:', e.message); }
}, 20_000).unref?.();

server.listen(PORT, HOST, () => {
  console.log(`Example Solar certification dashboard on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Public address: ${BASE || '(APP_BASE_URL not set: taken from the tunnel/proxy headers)'}`);
  console.log(`Data folder: ${DATA_DIR}`);
});
const stop = () => { server.close(); blobs.stop?.(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
