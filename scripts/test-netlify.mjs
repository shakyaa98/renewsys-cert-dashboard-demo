// Local test of the Netlify build: auth/data/chat routes, workbook upload + "Anyone" link flows,
// newest-workbook selection, permissions, scheduled sync and the shared Blobs cache.
// Usage: node scripts/test-netlify.mjs <older.xlsx> <newer.xlsx> <wrong.xlsx>
//   (older/newer = the BIS BOM workbook saved at two different times; wrong = any other spreadsheet)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BlobsServer } from '@netlify/blobs/server';

const [older, newer, wrong] = process.argv.slice(2);
let pass = 0, fail = 0;
const ok = (cond, label, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); };

// Fake SharePoint host
const files = { '/ok.xlsx': older, '/new.xlsx': newer };
const sp = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (files[u.pathname]) { res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="PV_Module_BIS_BOM_Dynamic_Dashboard.xlsx"` }); return fs.createReadStream(files[u.pathname]).pipe(res); }
  if (u.pathname === '/login') { res.writeHead(302, { location: 'https://login.microsoftonline.com/tenant/oauth2/authorize' }); return res.end(); }
  if (u.pathname === '/page') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<html><body>Sign in</body></html>'); }
  if (u.pathname === '/hop') { res.writeHead(302, { location: '/ok.xlsx?download=1' }); return res.end(); }
  if (u.pathname === '/share') { res.writeHead(302, { location: '/dl', 'set-cookie': 'FedAuth=abc123; path=/; secure; HttpOnly' }); return res.end(); }
  if (u.pathname === '/dl') { if (!/FedAuth=abc123/.test(req.headers.cookie || '')) { res.writeHead(403); return res.end(); } res.writeHead(200, { 'content-type': 'application/octet-stream' }); return fs.createReadStream(older).pipe(res); }
  if (u.pathname === '/viewer') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(`<html><script>var c={"downloadUrl":"http:\\/\\/127.0.0.1:${sp.address().port}\\/ok.xlsx"};</script></html>`); }
  res.writeHead(404); res.end();
});
await new Promise((r) => sp.listen(0, '127.0.0.1', r));
const SP = `http://127.0.0.1:${sp.address().port}`;
const blobsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blobs-'));
const blobs = new BlobsServer({ directory: blobsDir, token: 't', port: 0 });
const { port } = await blobs.start();

delete process.env.SESSION_SECRET; delete process.env.CRON_SECRET; delete process.env.SHAREPOINT_DOWNLOAD_URL; delete process.env.DATA_MANAGERS;
// The 14 people exactly as given (some written "exmple.com"), plus test-only users.
const THE_14 = 'demo.viewer1@example.com,demo.viewer2@exmple.com,demo.admin3@example.com,demo.viewer3@example.com,demo.admin4@exmple.com,demo.certification@exmple.com,demo.viewer4@exmple.com,demo.viewer5@exmple.com,demo.viewer6@exmple.com,demo.admin@exmple.com,demo.viewer7@exmple.com,demo.viewer8@exmple.com,demo.viewer9@exmple.com,demo.admin5@exmple.com';
process.env.SSO_ALLOWED_EMAILS = [THE_14, 'demo.admin2@example.com', 'test.user@example.com,someone@example.com,boss@example.com,log.tester@example.com', ...Array.from({ length: 8 }, (_, i) => `burst${i}@example.com`)].join(',');
process.env.ALLOW_TEST_LINKS = '1';
process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({ siteID: 'test-site', token: 't', edgeURL: `http://127.0.0.1:${port}`, uncachedEdgeURL: `http://127.0.0.1:${port}` })).toString('base64');
globalThis.Netlify = { env: { get: (k) => process.env[k] } };

const api = (await import('../netlify/functions/api.mjs')).default;
const base = 'https://your-site.netlify.app';
const call = (method, p, { body, cookie, headers = {}, raw } = {}) => {
  const h = new Headers(headers);
  if (body && !raw) h.set('content-type', 'application/json');
  if (cookie) h.set('cookie', cookie);
  return api(new Request(base + p, { method, headers: h, body: raw ?? (body ? JSON.stringify(body) : undefined) }), {});
};
const pwOf = async (email) => ((await (await import('../lib/auth.js')).listPasswords()).find((u) => u.email === String(email).toLowerCase()) || {}).password || 'no-such-password';
const login = async (email) => { const r = await call('POST', '/api/auth/login', { body: { email, password: await pwOf(email) } }); return (r.headers.get('set-cookie') || '').split(';')[0]; };
const up = (cookie, file, name = path.basename(file)) => call('POST', '/api/workbook/upload', { cookie, raw: fs.readFileSync(file), headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name), 'x-file-modified': '1' } });
const src = async (cookie) => (await (await call('GET', '/api/data', { cookie })).json()).meta;

// ---- A. base routes ----
let r = await call('GET', '/api/health'); let j = await r.json();
ok(r.status === 200 && j.platform === 'netlify' && j.data.source === 'snapshot' && j.checks.uploadsEnabled === true, 'health ok, built-in copy, uploads enabled');
ok(r.headers.get('x-frame-options') === 'DENY' && r.headers.get('cache-control') === 'no-store', 'security + no-store headers');
r = await call('POST', '/api/auth/login', { body: { email: 'x@gmail.com', password: 'old-shared-password' } }); ok(r.status === 401, 'login rejects other domains');
r = await call('POST', '/api/auth/login', { body: { email: 'a@example.com', password: 'nope' } }); ok(r.status === 401, 'login rejects wrong password');
const cookie = await login('Demo.Admin@example.com'); // an admin: uploads and link changes are admin-only
ok(/^rs_session=/.test(cookie), 'login with a personal password');
j = await (await call('GET', '/api/auth/me', { cookie })).json();
ok(j.user.email === 'demo.admin@example.com' && j.user.canManageData === true, '/me: admin signed in, can manage data');
r = await call('GET', '/api/workbook/status'); ok(r.status === 401, 'status needs sign-in');
j = await (await call('GET', '/api/workbook/status', { cookie })).json();
ok(j.current.source === 'snapshot' && j.link === null && j.canManage && j.storage && j.schedule.includes('09:40'), 'status: built-in copy, no link, schedule shown');
j = await (await call('GET', '/api/data', { cookie })).json();
ok(j.boms.length === 27 && j.sheetsUsed.bom === 'Master_BOM' && j.sheetsUsed.cells === 'Unique_Cells' && j.sheetsUsed.certifications === 'Certifications_&_BEE', 'data: 27 BOMs from the three sheets');
r = await call('POST', '/api/chat', { cookie, body: { messages: [{ role: 'user', content: 'Which SolB G12R BOMs use POE on both sides?' }] } }); j = await r.json();
ok(r.status === 200 && j.mode === 'offline' && /\|/.test(j.reply), 'Ask Agent offline fallback answers with a table');

// ---- B. uploads ----
r = await call('POST', '/api/workbook/upload', { cookie, raw: Buffer.from('hello world'), headers: { 'content-type': 'application/octet-stream' } });
ok(r.status === 415, 'upload rejects a non-Excel file');
r = await up(cookie, wrong); j = await r.json();
ok(r.status === 422 && /does not look like the BIS BOM workbook/.test(j.error), 'upload rejects an unrelated spreadsheet', j.error?.slice(0, 70));
r = await call('POST', '/api/workbook/upload', { raw: fs.readFileSync(older), headers: { 'content-type': 'application/octet-stream' } });
ok(r.status === 401, 'upload needs sign-in');
r = await up(cookie, older, 'BOM_older.xlsx'); j = await r.json();
ok(r.status === 200 && j.shown && j.summary.boms === 27 && j.upload.workbookModified === '2026-12-03T12:00:00.000Z', 'upload accepted and shown; saved time read from the workbook', j.upload?.workbookModified);
let m = await src(cookie);
ok(m.source === 'upload' && m.uploadedBy === 'demo.admin@example.com' && m.fileName === 'BOM_older.xlsx', 'dashboard now serves the uploaded workbook');
r = await up(cookie, newer, 'BOM_newer.xlsx'); j = await r.json();
ok(j.shown && (await src(cookie)).fileName === 'BOM_newer.xlsx', 'second upload replaces the first');
j = await (await call('GET', '/api/workbook/status', { cookie })).json();
ok(j.upload.current.fileName === 'BOM_newer.xlsx' && j.upload.previous.fileName === 'BOM_older.xlsx', 'previous upload kept for undo');
r = await call('POST', '/api/workbook/revert', { cookie }); j = await r.json();
ok(r.status === 200 && (await src(cookie)).fileName === 'BOM_older.xlsx', 'undo goes back to the previous upload');
r = await call('POST', '/api/workbook/revert', { cookie }); // back to newer
r = await call('DELETE', '/api/workbook/upload', { cookie });
ok(r.status === 200 && (await src(cookie)).source === 'snapshot', 'remove upload -> built-in copy again');
r = await call('POST', '/api/workbook/revert', { cookie });
ok(r.status === 200 && (await src(cookie)).fileName === 'BOM_newer.xlsx', 'restore last upload after removing it');

// ---- C. "Anyone" link ----
r = await call('POST', '/api/workbook/link', { cookie, body: { url: `${SP}/login` } }); j = await r.json();
ok(r.status === 422 && /Microsoft sign-in/.test(j.error), 'org-only link is refused with a clear reason', j.error?.slice(0, 60));
r = await call('POST', '/api/workbook/link', { cookie, body: { url: `${SP}/page` } }); j = await r.json();
ok(r.status === 422 && /web page/.test(j.error), 'link returning a web page is refused');
r = await call('POST', '/api/workbook/link', { cookie, body: { url: 'not a link' } }); ok(r.status === 422, 'malformed link is refused');
const srcMod = await import('../lib/source.js');
let f = await srcMod.fetchViaLink(`${SP}/share`).catch((e) => ({ err: e.message }));
ok(f.buffer && f.buffer[0] === 0x50, 'share link that needs its session cookie on the next hop downloads', f.err);
f = await srcMod.fetchViaLink(`${SP}/viewer`).catch((e) => ({ err: e.message }));
ok(f.buffer && f.buffer[0] === 0x50, 'share link that opens the Excel viewer page first still downloads the file', f.err);
delete process.env.ALLOW_TEST_LINKS;
r = await call('POST', '/api/workbook/link', { cookie, body: { url: 'https://evil.example.com/x.xlsx' } }); j = await r.json();
ok(r.status === 422 && /SharePoint/.test(j.error), 'non-Microsoft hosts are refused');
process.env.ALLOW_TEST_LINKS = '1';
j = await (await call('GET', '/api/workbook/status', { cookie })).json();
ok(j.link === null && j.current.fileName === 'BOM_newer.xlsx', 'failed link attempts change nothing');
r = await call('POST', '/api/workbook/link', { cookie, body: { url: `${SP}/hop` } }); j = await r.json();
ok(r.status === 200 && j.summary.boms === 27, 'good "Anyone" link (with redirect) connects');
m = await src(cookie);
ok(m.source === 'live' && m.changedAt, 'connecting the link shows the OneDrive copy (connecting counts as the latest change)');
r = await up(cookie, newer, 'BOM_after_link.xlsx'); j = await r.json();
{ const mm = await src(cookie); ok(j.shown && mm.fileName === 'BOM_after_link.xlsx', 'an upload made after that is shown (most recent action wins)'); }
r = await call('POST', '/api/workbook/sync', { cookie }); j = await r.json();
ok(r.status === 200 && j.ok, 'Sync now fetches the link');
ok((await src(cookie)).source === 'upload', 'unchanged OneDrive file does not replace the newer upload');
r = await call('POST', '/api/workbook/sync', { cookie }); j = await r.json();
ok(r.status === 429 && /Try again/.test(j.error), 'Sync now is limited to once per 2 minutes');
r = await call('POST', '/api/workbook/link', { cookie, body: { url: `${SP}/new.xlsx` } });
m = await src(cookie);
ok(r.status === 200 && m.source === 'live' && m.linkOrigin === 'dashboard', 'replacing the link with the newer file -> live copy shown (tie goes to live)');
j = await (await call('GET', '/api/workbook/status', { cookie })).json();
ok(j.link.origin === 'dashboard' && j.link.setBy === 'demo.admin@example.com' && j.link.masked.includes('…') && !j.link.masked.includes('new.xlsx?'), 'status shows masked link and who connected it', j.link.masked);
j = await (await call('GET', '/api/health')).json();
ok(j.checks.liveSyncConfigured && j.checks.liveSyncMethod === 'link (dashboard)' && j.data.source === 'live', 'health: live via dashboard link');
const sched = await import('../netlify/functions/scheduled-sync.mjs');
const logs = []; const orig = console.log; console.log = (...a) => logs.push(a.join(' '));
await sched.default(new Request('https://x/', { method: 'POST', body: JSON.stringify({ next_run: '2026-12-04T08:10:00Z' }) }));
console.log = orig;
const res = JSON.parse((logs.find((l) => l.startsWith('[scheduled-sync]')) || '{}').replace('[scheduled-sync] ', '') || '{}');
ok(res.ok && res.liveSource === 'link (dashboard)' && res.sharedCache === 'netlify-blobs', 'scheduled sync uses the link saved in the dashboard', `${res.ms}ms`);
ok(sched.config.schedule === '10 4,8 * * 1-6', 'cron = Mon–Sat 09:40 & 13:40 IST');
r = await up(cookie, older, 'BOM_upload_2.xlsx');
ok((await src(cookie)).fileName === 'BOM_upload_2.xlsx', 'new upload shown again');
files['/new.xlsx'] = older; // someone edits the OneDrive file (contents change)
await sched.default(new Request('https://x/', { method: 'POST', body: '{}' }));
m = await src(cookie);
ok(m.source === 'live', 'an edit in OneDrive (new contents at the next sync) replaces the earlier upload', m.changedAt);
await sched.default(new Request('https://x/', { method: 'POST', body: '{}' }));
const before = m.changedAt; m = await src(cookie);
ok(m.source === 'live' && m.changedAt === before, 'unchanged contents keep the same OneDrive change time');
r = await call('DELETE', '/api/workbook/link', { cookie });
m = await src(cookie);
ok(r.status === 200 && m.source === 'upload', 'disconnect -> back to the uploaded workbook');

// ---- D. only admins change the data ----
const other = await login('someone@example.com');
{
  const me = await (await call('GET', '/api/auth/me', { cookie: other })).json();
  ok(me.user.canManageData === false, 'non-admins cannot manage data');
  ok((await up(other, newer)).status === 403, 'upload refused for non-admins');
  ok((await call('POST', '/api/workbook/link', { cookie: other, body: { url: `${SP}/ok.xlsx` } })).status === 403, 'link change refused for non-admins');
  ok((await call('DELETE', '/api/workbook/link', { cookie: other })).status === 403, 'disconnecting the link refused for non-admins');
  ok((await call('DELETE', '/api/workbook/upload', { cookie: other })).status === 403, 'removing an upload refused for non-admins');
  ok((await call('POST', '/api/workbook/revert', { cookie: other })).status === 403, 'restoring an upload refused for non-admins');
  const sy = await call('POST', '/api/workbook/sync', { cookie: other });
  ok(sy.status !== 403 && sy.status !== 401, 'Sync now stays open to everyone signed in', `(status ${sy.status})`);
  const st2 = await (await call('GET', '/api/workbook/status', { cookie: other })).json();
  ok(st2.canManage === false && st2.restricted === true && !!st2.current, 'data source status still viewable by everyone');
  const cert = await login('demo.certification@example.com');
  ok((await (await call('GET', '/api/auth/me', { cookie: cert })).json()).user.canManageData === true, 'admin demo.certification can manage data');
  ok((await up(cert, newer)).status === 200, 'admin demo.certification can upload');
}
process.env.DATA_MANAGERS = 'boss@example.com';
j = await (await call('GET', '/api/auth/me', { cookie: other })).json();
ok(j.user.canManageData === false, 'DATA_MANAGERS set: other users cannot manage data');
r = await up(other, newer); ok(r.status === 403, 'upload refused for non-managers');
r = await call('POST', '/api/workbook/link', { cookie: other, body: { url: `${SP}/ok.xlsx` } }); ok(r.status === 403, 'link change refused for non-managers');
j = await (await call('GET', '/api/workbook/status', { cookie: other })).json();
ok(j.canManage === false && j.restricted === true, 'status still viewable by everyone');
const boss = await login('boss@example.com');
r = await up(boss, newer); ok(r.status === 200, 'listed data manager can upload');
delete process.env.DATA_MANAGERS;

// ---- E. default link in Netlify settings; admins can paste a new one over it (file moved / link expired) ----
process.env.SHAREPOINT_DOWNLOAD_URL = `${SP}/ok.xlsx`;
j = await (await call('GET', '/api/workbook/status', { cookie })).json();
ok(j.link.origin === 'netlify-env' && j.link.hasDefault === true && !JSON.stringify(j).includes(`${SP}/ok.xlsx`), 'status reports the default link (never the full link)');
r = await call('POST', '/api/workbook/link', { cookie, body: { url: `${SP}/new.xlsx` } }); j = await r.json();
ok(r.status === 200, 'admin can paste a new link over the default link');
j = await (await call('GET', '/api/workbook/status', { cookie })).json();
ok(j.link.origin === 'dashboard' && j.link.hasDefault === true && j.link.setBy === 'demo.admin@example.com', 'the pasted link takes over from the default link');
m = await src(cookie);
ok(m.source === 'live' && m.linkOrigin === 'dashboard', 'the dashboard shows the workbook from the pasted link');
r = await call('POST', '/api/workbook/link', { cookie, body: { url: `${SP}/missing.xlsx` } });
ok(r.status === 422 && (await (await call('GET', '/api/workbook/status', { cookie })).json()).link.origin === 'dashboard', 'a broken or expired link is refused and the working link stays');
ok((await call('POST', '/api/workbook/link', { cookie: other, body: { url: `${SP}/ok.xlsx` } })).status === 403, 'non-admins cannot change the link');
r = await call('DELETE', '/api/workbook/link', { cookie }); j = await r.json();
ok(r.status === 200 && j.fallback === 'default' && !j.warning, 'removing the pasted link goes straight back to the default link');
j = await (await call('GET', '/api/workbook/status', { cookie })).json();
ok(j.link.origin === 'netlify-env' && (await src(cookie)).source === 'live', 'default link in use again and its workbook shown');
r = await call('DELETE', '/api/workbook/link', { cookie });
ok(r.status === 409, 'nothing to remove while the default link is in use');
// SSO credentials must not hijack the live sync (Graph needs an IT-granted permission)
process.env.AZURE_AD_CLIENT_ID = '11111111-2222-3333-4444-555555555555';
process.env.AZURE_AD_CLIENT_SECRET = 'test-secret';
process.env.AZURE_AD_TENANT_ID = '00000000-0000-4000-8000-0000000000aa';
process.env.APP_BASE_URL = 'https://your-site.netlify.app';
j = await (await call('GET', '/api/workbook/status', { cookie })).json();
ok(j.link.origin === 'netlify-env', 'adding SSO credentials keeps live sync on the "Anyone" link');
j = await (await call('GET', '/api/auth/config')).json();
ok(j.ssoEnabled === true && j.altEnabled === true, 'SSO button switches on once the two SSO settings exist');
r = await call('GET', '/api/auth/sso');
const loc = new URL(r.headers.get('location') || 'http://x');
ok(r.status === 302 && loc.host === 'login.microsoftonline.com' && loc.pathname.startsWith('/00000000-0000-4000-8000-0000000000aa/') && loc.searchParams.get('redirect_uri') === 'https://your-site.netlify.app/api/auth/callback' && loc.searchParams.get('scope') === 'openid profile email' && loc.searchParams.get('code_challenge_method') === 'S256', 'SSO sends users to Example Solar Microsoft sign-in with the Netlify callback and sign-in-only scopes');
process.env.GRAPH_SYNC = 'true';
j = await (await call('GET', '/api/workbook/status', { cookie })).json();
ok(j.link.origin === 'it-app', 'Graph sync only when GRAPH_SYNC=true (after IT grants file access)');
for (const k of ['AZURE_AD_CLIENT_ID', 'AZURE_AD_CLIENT_SECRET', 'GRAPH_SYNC', 'SHAREPOINT_DOWNLOAD_URL']) delete process.env[k];

// SSO is limited to the 14 listed people; email sign-in is unchanged
const auth = await import('../lib/auth.js');
const ssoCookie = async (email) => (await auth.createSessionCookie({ email, name: email, method: 'sso' })).split(';')[0];
ok((await call('GET', '/api/auth/me', { cookie: await ssoCookie('demo.admin@example.com') })).status === 200, 'SSO: listed person (demo.admin) gets in');
ok((await call('GET', '/api/auth/me', { cookie: await ssoCookie('demo.admin5@example.com') })).status === 200, 'SSO: listed person written as "exmple.com" in the list still gets in');
ok((await call('GET', '/api/auth/me', { cookie: await ssoCookie('someone.else@example.com') })).status === 401, 'SSO: person not on the list is refused, even with an existing session');
ok((await call('GET', '/api/auth/me', { cookie: other })).status === 200, 'email sign-in unchanged for any @example.com address');
{ const keep = process.env.SSO_ALLOWED_EMAILS; delete process.env.SSO_ALLOWED_EMAILS; ok(auth.ssoAllowList().length === 15 && auth.ssoAllowList().includes('demo.admin2@example.com'), 'built-in SSO list has 15 people (the 14 plus demo.admin2)'); process.env.SSO_ALLOWED_EMAILS = keep; }

// Personal passwords: one random 8-character password per person; admins see them only after Microsoft sign-in
{
  const users = await auth.listPasswords();
  const pws = users.map((u) => u.password);
  ok(users.length === auth.ssoAllowList().length && new Set(pws).size === pws.length, 'every person has their own password (no two alike)', `(${users.length} people)`);
  ok(pws.every((p) => /^[A-HJ-NP-Za-km-z2-9]{8}$/.test(p) && /[A-Z]/.test(p) && /[a-z]/.test(p) && /[2-9]/.test(p)), 'passwords are 8 random characters mixing capitals, small letters and digits');
  const a = 'demo.viewer3@example.com', b = 'demo.viewer7@example.com';
  let r1 = await call('POST', '/api/auth/login', { body: { email: a, password: await pwOf(a) } });
  ok(r1.status === 200, 'a listed person signs in with their own password');
  r1 = await call('POST', '/api/auth/login', { body: { email: a, password: await pwOf(b) } });
  ok(r1.status === 401, "someone else's password does not work");
  r1 = await call('POST', '/api/auth/login', { body: { email: a, password: 'old-shared-password' } });
  ok(r1.status === 401, 'the old shared password no longer works');
  const r2 = await call('POST', '/api/auth/login', { body: { email: 'not.listed@example.com', password: await pwOf(a) } });
  const m1 = (await r1.json()).error, m2 = (await r2.json()).error;
  ok(r2.status === 401 && m1 === m2, 'an address without access gets the same message as a wrong password');
  const shakSso = await ssoCookie('demo.admin@example.com'), certSso = await ssoCookie('demo.certification@example.com');
  let g = await call('GET', '/api/admin/passwords', { cookie: shakSso }); let gj = await g.json();
  ok(g.status === 200 && gj.users.length === users.length && gj.users.every((u) => u.password), 'admin (demo.admin, Microsoft) sees every password');
  ok(gj.users.find((u) => u.email === 'demo.certification@example.com')?.admin === true, 'admins are marked in the list');
  ok((await call('GET', '/api/admin/passwords', { cookie: certSso })).status === 200, 'admin (demo.certification, Microsoft) sees the list');
  g = await call('GET', '/api/admin/passwords', { cookie: await login('demo.admin@example.com') });
  ok(g.status === 403 && (await g.json()).needSso, 'admin signed in with a password is asked to use Microsoft sign-in');
  ok((await call('GET', '/api/admin/passwords', { cookie: await ssoCookie('demo.viewer1@example.com') })).status === 404, 'non-admins cannot see the list');
  ok((await call('GET', '/api/admin/passwords', { cookie: await login(a) })).status === 404, 'non-admins signed in with a password cannot see the list');
  ok((await call('GET', '/api/admin/passwords')).status === 401, 'the list needs a signed-in user');
  // the six admins: the original two plus demo.admin4, demo.admin2, demo.admin5, demo.admin3 (9 Dec 2026)
  { const keep = process.env.ADMINS; delete process.env.ADMINS;
    const six = ['demo.certification', 'demo.admin', 'demo.admin4', 'demo.admin2', 'demo.admin5', 'demo.admin3'].map((u) => `${u}@example.com`);
    ok(auth.admins().length === 6 && six.every((e) => auth.admins().includes(e)), 'built-in admin list has the six admins');
    for (const e of ['demo.admin4', 'demo.admin2', 'demo.admin5', 'demo.admin3'].map((u) => `${u}@example.com`)) {
      const sc = await ssoCookie(e), mj = await (await call('GET', '/api/auth/me', { cookie: sc })).json();
      ok(mj.user?.isAdmin && mj.user.canViewPasswords && mj.user.canManageData && (await call('GET', '/api/admin/passwords', { cookie: sc })).status === 200, `new admin ${e.split('@')[0]} signs in with Microsoft and gets admin rights`);
    }
    ok(gj.users.find((u) => u.email === 'demo.admin2@example.com')?.password, 'demo.admin2 has a personal password too');
    ok(!(await (await call('GET', '/api/auth/me', { cookie: await ssoCookie('demo.viewer1@example.com') })).json()).user.isAdmin, 'other listed people are still not admins');
    if (keep !== undefined) process.env.ADMINS = keep; }
  const me1 = await (await call('GET', '/api/auth/me', { cookie: shakSso })).json(), me2 = await (await call('GET', '/api/auth/me', { cookie: await login(a) })).json();
  ok(me1.user.isAdmin && me1.user.canViewPasswords && !me2.user.isAdmin, 'only admins get the User passwords card');
  // reset: new password, old one stops working, their open email session ends
  const sessA = await login(a), old = await pwOf(a);
  ok((await call('GET', '/api/auth/me', { cookie: sessA })).status === 200, 'session works before a reset');
  const rs = await call('POST', '/api/admin/passwords', { cookie: shakSso, body: { email: a } }); const rj = await rs.json();
  ok(rs.status === 200 && rj.user.password && rj.user.password !== old && rj.user.changedBy === 'demo.admin@example.com', 'admin can reset a password');
  ok((await call('POST', '/api/auth/login', { body: { email: a, password: old } })).status === 401, 'the old password stops working after a reset');
  ok((await call('GET', '/api/auth/me', { cookie: sessA })).status === 401, "the person's open email sign-in ends after a reset");
  ok((await call('POST', '/api/auth/login', { body: { email: a, password: rj.user.password } })).status === 200, 'the new password works');
  ok((await call('POST', '/api/admin/passwords', { cookie: await ssoCookie('demo.viewer1@example.com'), body: { email: a } })).status === 404, 'non-admins cannot reset passwords');
  ok((await call('POST', '/api/admin/passwords', { cookie: shakSso, body: { email: 'not.listed@example.com' } })).status === 400, 'reset refuses an address without access');
}

// Sign-in log: every sign-in is recorded; only demo.admin, signed in with Microsoft, can read it
const shakyaSso = await ssoCookie('demo.admin@example.com');
await login('Log.Tester@example.com');
await call('POST', '/api/auth/login', { body: { email: 'guess.er@example.com', password: 'wrong' } });
await (await import('../lib/accesslog.js')).recordSignIn(new Request('https://x/', { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537' } }), { email: 'outsider@example.com', method: 'sso', result: 'refused', reason: 'Not on the SSO list' });
r = await call('GET', '/api/admin/signins', { cookie: shakyaSso }); j = await r.json();
ok(r.status === 200 && j.events.some((e) => e.email === 'log.tester@example.com' && e.result === 'signed-in' && e.method === 'password'), 'sign-in log records an email sign-in', `(${j.events?.length} events)`);
ok(j.events.some((e) => e.email === 'guess.er@example.com' && e.result === 'refused' && e.reason === 'Not on the access list'), 'sign-in log records an attempt by an address without access');
ok(j.events.some((e) => e.email === 'demo.viewer3@example.com' && e.result === 'refused' && e.reason === 'Wrong password'), 'sign-in log records a wrong-password attempt');
ok(j.events.some((e) => e.email === 'outsider@example.com' && e.result === 'refused' && e.device === 'Chrome · Windows'), 'sign-in log records a refused Microsoft attempt with a coarse device label');
ok(!!j.startedDay && j.from === j.today, 'sign-in log defaults to today and knows when recording started');
ok((await call('GET', '/api/admin/signins', { cookie: await login('demo.admin@example.com') })).status === 404, 'sign-in log hidden if demo.admin is typed into the email sign-in (identity not verified)');
ok((await call('GET', '/api/admin/signins', { cookie: await ssoCookie('demo.viewer1@example.com') })).status === 404, 'sign-in log hidden from other Microsoft users');
ok((await call('GET', '/api/admin/signins')).status === 401, 'sign-in log needs a signed-in user');
j = await (await call('GET', '/api/auth/me', { cookie: shakyaSso })).json();
const j2 = await (await call('GET', '/api/auth/me', { cookie: other })).json();
ok(j.user.canViewLog === true && j2.user.canViewLog === false, 'only demo.admin (Microsoft sign-in) gets the Sign-in log button');
await Promise.all(Array.from({ length: 8 }, (_, i) => login(`burst${i}@example.com`)));
j = await (await call('GET', '/api/admin/signins', { cookie: shakyaSso })).json();
ok(Array.from({ length: 8 }, (_, i) => `burst${i}@example.com`).every((e) => j.events.some((x) => x.email === e)), 'simultaneous sign-ins are all recorded (none lost)');
await (await import('../lib/accesslog.js')).recordSignIn(new Request('https://x/'), { email: 'a'.repeat(70) + '@example.com', name: 'है'.repeat(60), method: 'sso', result: 'signed-in' });
j = await (await call('GET', '/api/admin/signins', { cookie: shakyaSso })).json();
ok(j.events.some((e) => e.email.startsWith('aaaa') && e.name.startsWith('है')), 'very long names are shortened to fit and still recorded');
{ // screenshot shield reports land in the sign-in log (non-admins only, at most one per 15 s)
  const u = await login('demo.viewer7@example.com');
  ok((await call('POST', '/api/activity/screenshot', { cookie: u, body: { how: 'printscreen' } })).status === 200, 'screenshot attempt reported');
  await call('POST', '/api/activity/screenshot', { cookie: u, body: { how: 'printscreen' } });
  await call('POST', '/api/activity/screenshot', { cookie: shakyaSso, body: { how: 'shortcut' } });
  const lg = await (await call('GET', '/api/admin/signins', { cookie: shakyaSso })).json();
  const mine = lg.events.filter((e) => e.method === 'screenshot');
  ok(mine.length === 1 && mine[0].email === 'demo.viewer7@example.com' && mine[0].result === 'blocked' && mine[0].reason === 'Print Screen key', 'screenshot attempt logged once (repeats within 15 s and admins are not logged)');
  ok((await call('POST', '/api/activity/screenshot', { body: { how: 'printscreen' } })).status === 401, 'screenshot report needs a signed-in user');
}
r = await call('GET', '/api/admin/signins?from=2026-01-01&to=bad', { cookie: shakyaSso });
ok(r.status === 400, 'bad dates are rejected');

const key = await (await import('@netlify/blobs')).getStore({ name: 'app-secrets' }).get('session-secret');
ok(typeof key === 'string' && key.length >= 60, 'session key auto-generated in Blobs');

console.log(`\n${pass} passed, ${fail} failed`);
await blobs.stop(); sp.close(); fs.rmSync(blobsDir, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
