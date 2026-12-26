// Local preview of the Netlify build: serves public/ and routes /api/* to the Netlify function,
// with a local Netlify Blobs server. Usage: PORT=8899 node scripts/netlify-local.mjs [fake-sharepoint-dir]
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BlobsServer } from '@netlify/blobs/server';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const spDir = process.argv[2];
const blobsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blobs-'));
const blobs = new BlobsServer({ directory: blobsDir, token: 'local', port: 0 });
const { port: bport } = await blobs.start();
process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({ siteID: 'local', token: 'local', edgeURL: `http://127.0.0.1:${bport}`, uncachedEdgeURL: `http://127.0.0.1:${bport}` })).toString('base64');
process.env.ALLOW_TEST_LINKS = '1';
globalThis.Netlify = { env: { get: (k) => process.env[k] } };
const api = (await import('../netlify/functions/api.mjs')).default;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${req.headers.host}`);
  if (spDir && u.pathname.startsWith('/sp/')) { // fake SharePoint "Anyone" link host
    const f = path.join(spDir, path.basename(u.pathname));
    if (fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return fs.createReadStream(f).pipe(res); }
    res.writeHead(404); return res.end();
  }
  if (u.pathname.startsWith('/api/')) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
    const r = await api(new Request(`https://local.test${u.pathname}${u.search}`, { method: req.method, headers: req.headers, body }), {});
    const h = {}; r.headers.forEach((v, k) => { if (k !== 'set-cookie') h[k] = v; });
    const sc = r.headers.getSetCookie?.() || []; if (sc.length) h['set-cookie'] = sc.map((c) => c.replace('; Secure', ''));
    res.writeHead(r.status, h); return res.end(Buffer.from(await r.arrayBuffer()));
  }
  let p = u.pathname === '/' ? '/index.html' : u.pathname === '/dashboard' ? '/dashboard.html' : u.pathname;
  const f = path.join(root, 'public', p);
  if (!f.startsWith(path.join(root, 'public')) || !fs.existsSync(f)) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(Number(process.env.PORT || 8899), () => console.log(`Local preview on http://localhost:${process.env.PORT || 8899}`));
