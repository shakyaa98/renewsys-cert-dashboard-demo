// Local dev server: serves public/ and routes /api/* to the Vercel-style Web handlers.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
process.env.SESSION_SECRET ||= 'dev'; process.env.ALT_LOGIN_PASSWORD ||= 'old-shared-password'; process.env.HEALTH_TOKEN ||= 'h';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost:3000');
  try {
    if (url.pathname.startsWith('/api/')) {
      const mod = await import(path.resolve('.' + url.pathname + '.js'));
      const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b)); });
      const h = mod[req.method] || mod.default;
      const out = await h(new Request(url, { method: req.method, headers: req.headers, body }));
      const headers = {}; out.headers.forEach((v, k) => { if (k !== 'set-cookie') headers[k] = v; });
      const sc = out.headers.getSetCookie?.() || []; if (sc.length) headers['set-cookie'] = sc.map((c) => c.replace('; Secure', ''));
      res.writeHead(out.status, headers); res.end(Buffer.from(await out.arrayBuffer())); return;
    }
    let p = url.pathname === '/' ? '/index.html' : url.pathname;
    if (!path.extname(p)) p += '.html';
    const f = path.resolve('public' + p);
    if (!existsSync(f)) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(await readFile(f));
  } catch (e) { console.error(e); res.writeHead(500); res.end(String(e)); }
}).listen(3000, () => console.log('dev on :3000'));
