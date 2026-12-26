// Data source for the dashboard. Three possible copies of PV_Module_BIS_BOM_Dynamic_Dashboard.xlsx:
//   1. live   — fetched automatically Mon–Sat 09:40 & 13:40 IST, via Microsoft Graph (IT app) or an
//               "Anyone with the link" SharePoint link (set in Netlify or pasted in the dashboard)
//   2. upload — the latest workbook uploaded from the dashboard's Data source panel
//   3. snapshot — the copy bundled with the code (fallback)
// When both a live copy and an uploaded copy exist, the most recent action wins: a change detected in the
// OneDrive file replaces an earlier upload, and an upload replaces an earlier OneDrive version.
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { readXlsx } from './xlsx.js';
import { parseWorkbook } from './parse.js';
import { SNAPSHOT } from './snapshot.js';

const IST_MIN = 330;
export const SLOTS = [{ h: 9, m: 40 }, { h: 13, m: 40 }];
const DEFAULT_SHARE_URL = 'https://example-my.sharepoint.com/:x:/r/personal/certification_example_com/_layouts/15/Doc.aspx?sourcedoc=%7B00000000-0000-4000-8000-000000000001%7D&file=PV_Module_BIS_BOM_Dynamic_Dashboard.xlsx&fromShare=true&action=default&mobileredirect=true';
const DEFAULT_DRIVE = 'b!EXAMPLE-DRIVE';
const DEFAULT_ITEM = '01EXAMPLEITEM';
const MAX_BYTES = 5 * 1024 * 1024;

const env = (k, d = '') => (process.env[k] ?? d).trim();
export const graphConfig = () => ({
  tenant: env('GRAPH_TENANT_ID') || env('AZURE_AD_TENANT_ID') || 'example.com',
  clientId: env('GRAPH_CLIENT_ID') || env('AZURE_AD_CLIENT_ID'),
  clientSecret: env('GRAPH_CLIENT_SECRET') || env('AZURE_AD_CLIENT_SECRET'),
  driveId: env('GRAPH_DRIVE_ID', DEFAULT_DRIVE),
  itemId: env('GRAPH_ITEM_ID', DEFAULT_ITEM),
  shareUrl: env('SHAREPOINT_SHARE_URL', DEFAULT_SHARE_URL),
});
// Graph (app-only) sync needs a Files permission that only IT can grant, so it is used only when asked for:
// GRAPH_CLIENT_ID + GRAPH_CLIENT_SECRET, or the SSO app's AZURE_AD_* credentials plus GRAPH_SYNC=true.
// Adding SSO credentials alone therefore never switches the live sync away from the "Anyone" link.
const hasGraphCreds = () => {
  const c = graphConfig();
  const explicit = env('GRAPH_CLIENT_ID') && env('GRAPH_CLIENT_SECRET');
  return !!(c.clientId && c.clientSecret && (explicit || /^(1|true|yes|on)$/i.test(env('GRAPH_SYNC'))));
};

// ---- Netlify Blobs (shared across all function instances; absent elsewhere) ----
const store = (name) => { try { return getStore({ name, consistency: 'strong' }); } catch { return null; } };
export const storageAvailable = () => !!store('workbook-cache');

// ---- the "Anyone" link saved from the dashboard ----
const LINK_KEY = 'live-link';
let linkCache = { at: 0, value: null };
export async function getLinkSetting({ fresh = false } = {}) {
  if (!fresh && Date.now() - linkCache.at < 30000) return linkCache.value;
  const s = store('dashboard-settings');
  let value = null;
  if (s) { try { value = await s.get(LINK_KEY, { type: 'json' }); } catch (e) { console.warn('[settings] read failed:', e.message); } }
  linkCache = { at: Date.now(), value };
  return value;
}
export async function saveLinkSetting(value) {
  const s = store('dashboard-settings');
  if (!s) throw new Error('Saving settings needs Netlify Blobs (not available on this host).');
  if (value) await s.setJSON(LINK_KEY, value); else await s.delete(LINK_KEY);
  linkCache = { at: Date.now(), value: value || null };
}

// Which live source is used: IT app (Graph) > link an admin pasted in the dashboard > default link (SHAREPOINT_DOWNLOAD_URL).
// A pasted link wins, so when the OneDrive file moves or its link expires an admin can switch to a new link from the
// Data source panel without a redeploy; removing the pasted link goes back to the default link.
export const defaultLink = () => env('SHAREPOINT_DOWNLOAD_URL') || null;
export async function liveSource() {
  if (hasGraphCreds()) return { method: 'graph', origin: 'it-app' };
  const s = await getLinkSetting();
  if (s?.url) return { method: 'link', origin: 'dashboard', url: s.url, setBy: s.setBy, setAt: s.setAt };
  if (defaultLink()) return { method: 'link', origin: 'netlify-env', url: defaultLink() };
  return null;
}
// Synchronous view (uses the last-read dashboard setting) for older callers.
export const liveMethod = () => (hasGraphCreds() ? 'graph' : env('SHAREPOINT_DOWNLOAD_URL') || linkCache.value?.url ? 'link' : null);
export const liveConfigured = () => !!liveMethod();
export const graphConfigured = liveConfigured;
export const maskLink = (u) => { try { const x = new URL(u); return `${x.host}${x.pathname.slice(0, 22)}…`; } catch { return 'link'; } };

// ---- schedule (IST wall clock, Sunday off) ----
const istParts = (d) => { const t = new Date(d.getTime() + IST_MIN * 60000); return { y: t.getUTCFullYear(), mo: t.getUTCMonth(), day: t.getUTCDate(), dow: t.getUTCDay() }; };
const istDate = (y, mo, day, h, m) => new Date(Date.UTC(y, mo, day, h, m) - IST_MIN * 60000);
function slotsAround(now) {
  const out = [];
  for (let back = -8; back <= 8; back++) {
    const p = istParts(new Date(now.getTime() + back * 86400000));
    if (p.dow === 0) continue;
    for (const s of SLOTS) out.push(istDate(p.y, p.mo, p.day, s.h, s.m));
  }
  return [...new Set(out.map((d) => d.getTime()))].sort((a, b) => a - b).map((t) => new Date(t));
}
export const latestSlot = (now = new Date()) => slotsAround(now).filter((d) => d <= now).pop();
export const nextSlot = (now = new Date()) => slotsAround(now).find((d) => d > now);
export const fmtIST = (d) => d ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d)) + ' IST' : null;

// ---- fetching ----
async function graphToken(c) {
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(c.tenant)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Graph token request failed (${res.status}): ${j.error_description?.split('\n')[0] || j.error || 'unknown error'}`);
  return j.access_token;
}
const shareId = (url) => 'u!' + Buffer.from(url).toString('base64').replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');

async function fetchViaGraph() {
  const c = graphConfig();
  const token = await graphToken(c);
  const urls = [];
  if (c.driveId && c.itemId) urls.push(`https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(c.driveId)}/items/${encodeURIComponent(c.itemId)}`);
  if (c.shareUrl) urls.push(`https://graph.microsoft.com/v1.0/shares/${shareId(c.shareUrl)}/driveItem`);
  let lastErr;
  for (const base of urls) {
    try {
      const metaRes = await fetch(`${base}?$select=name,lastModifiedDateTime,size,eTag`, { headers: { authorization: `Bearer ${token}` } });
      const meta = await metaRes.json().catch(() => ({}));
      if (!metaRes.ok) throw new Error(`Graph item lookup failed (${metaRes.status}): ${meta.error?.message || meta.error?.code || 'unknown'}`);
      const fileRes = await fetch(`${base}/content`, { headers: { authorization: `Bearer ${token}` } });
      if (!fileRes.ok) throw new Error(`Graph download failed (${fileRes.status})`);
      return { buffer: new Uint8Array(await fileRes.arrayBuffer()), name: meta.name, lastModified: meta.lastModifiedDateTime };
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('No Graph location configured');
}

// Only Microsoft file hosts may be fetched (redirects are followed one hop at a time and checked).
const ALLOWED_HOSTS = [/(^|\.)sharepoint\.com$/i, /^onedrive\.live\.com$/i, /^1drv\.ms$/i, /(^|\.)1drv\.com$/i, /(^|\.)livefilestore\.com$/i, /(^|\.)sharepoint\.cn$/i];
const LOGIN_HOSTS = /(^|\.)(login\.microsoftonline\.com|login\.live\.com|login\.windows\.net)$/i;
const allowedHost = (u) => ALLOWED_HOSTS.some((re) => re.test(u.hostname));
const testMode = () => !!process.env.ALLOW_TEST_LINKS; // local tests only
const hostOk = (u) => (u.protocol === 'https:' && allowedHost(u)) || testMode();
export function checkLinkFormat(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { throw new Error('That is not a valid link. Copy it again from the Share dialog.'); }
  if (!hostOk(u)) throw new Error('Use a SharePoint / OneDrive link (…sharepoint.com).');
  return u;
}

export async function fetchViaLink(url) {
  let u = checkLinkFormat(url);
  if (!u.searchParams.has('download')) u.searchParams.set('download', '1');
  // SharePoint share links set session cookies on the first response and expect them on the next hop.
  const jar = new Map();
  for (let hop = 0; hop < 8; hop++) {
    const headers = { 'user-agent': 'Mozilla/5.0 (compatible; Example Solar-Cert-Dashboard/1.0)', accept: '*/*' };
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(u, { redirect: 'manual', headers });
    for (const c of res.headers.getSetCookie?.() || []) {
      const pair = c.split(';')[0]; const i = pair.indexOf('=');
      if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const next = new URL(res.headers.get('location') || '', u);
      if (LOGIN_HOSTS.test(next.hostname)) throw new Error('This link asks for a Microsoft sign-in, so it is not an "Anyone with the link" link. In Share → link settings choose "Anyone", "Can view", and keep "Block download" off.');
      if (!hostOk(next)) throw new Error(`The link redirected to an unexpected site (${next.hostname}).`);
      u = next;
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new Error(`SharePoint refused the download (${res.status}). The link may have expired, been removed, or have "Block download" switched on.`);
    if (res.status === 404) throw new Error('SharePoint could not find the file (404). The file may have moved or been deleted, or the link was replaced; copy a fresh "Anyone" link from the Share dialog.');
    if (!res.ok) throw new Error(`SharePoint link download failed (${res.status}).`);
    // Some share links answer with the Excel web viewer page first; ask SharePoint for the file itself.
    if (/text\/html/i.test(res.headers.get('content-type') || '') && !u.pathname.includes('/download.aspx') && hop < 7) {
      const html = await res.text();
      const m = /"downloadUrl"\s*:\s*"([^"]+)"|href="([^"]*download\.aspx[^"]*)"/i.exec(html);
      let raw = m ? (m[1] || m[2]).replace(/&amp;/g, '&') : null;
      if (raw) { try { raw = JSON.parse(`"${raw}"`); } catch { /* already a plain URL */ } }
      let next = null;
      try { next = raw ? new URL(raw, u) : null; } catch { next = null; }
      if (next && hostOk(next)) { u = next; continue; }
      throw new Error('The link returned a web page instead of the .xlsx file. Make sure it is an "Anyone with the link" link with downloads allowed.');
    }
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_BYTES) throw new Error('The workbook is larger than 5 MB.');
    const buffer = new Uint8Array(await res.arrayBuffer());
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) throw new Error('The link returned a web page instead of the .xlsx file. Make sure it is an "Anyone with the link" link with downloads allowed.');
    const lm = res.headers.get('last-modified');
    const cd = /filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(res.headers.get('content-disposition') || '');
    return { buffer, name: cd ? decodeURIComponent(cd[1]) : SNAPSHOT.file, lastModified: lm ? new Date(lm).toISOString() : null };
  }
  throw new Error('Too many redirects while downloading the workbook.');
}

async function fetchLive(src) {
  const f = src.method === 'graph' ? await fetchViaGraph() : await fetchViaLink(src.url);
  return { ...f, book: readXlsx(f.buffer) };
}

// Checks that a workbook contains what the dashboard needs. Returns the parsed data or throws a readable error.
export function validateBook(book) {
  const parsed = parseWorkbook(book);
  const problems = [];
  if (!parsed.sheetsUsed.bom || !parsed.boms.length) problems.push('no BOM sheet with component rows (Encapsulant, Junction Box, Frame…)');
  if (!parsed.sheetsUsed.certifications || !parsed.certifications.rows.length) problems.push('no certification sheet with a "Standard" column and plant columns (SolA, SolB…)');
  if (problems.length) throw new Error(`This file does not look like the BIS BOM workbook: ${problems.join('; ')}.`);
  return parsed;
}

// ---- building the data the dashboard serves ----
export const status = { lastAttemptAt: null, lastSuccessAt: null, lastError: null, lastSource: null, attempts: 0 };
function snapshotBook() { return JSON.parse(gunzipSync(Buffer.from(SNAPSHOT.gz, 'base64')).toString('utf8')); }
function build(book, source, extra = {}, parsed = null) {
  return { ...(parsed || parseWorkbook(book)), meta: { source, fileName: SNAPSHOT.file, ...extra, parsedAt: new Date().toISOString(), schedule: 'Mon–Sat · 09:40 & 13:40 IST', nextSync: fmtIST(nextSlot()), nextSyncAt: nextSlot()?.toISOString() } };
}
// Time of the last action behind each copy: when the OneDrive file last changed, or when the upload was made.
const actionAt = (d) => Date.parse(d?.meta?.source === 'live' ? d.meta.changedAt : d?.meta?.uploadedAt) || 0;
const linkKey = (src) => `${src.origin}|${src.url ? createHash('sha1').update(src.url).digest('hex').slice(0, 12) : 'graph'}`;
// When did the OneDrive file last change? Same contents as the previous fetch -> unchanged. New contents ->
// SharePoint's Last-Modified time, or now. First fetch of a newly connected link counts as a change now.
function liveMeta(f, src, slot, prevMeta, { connect = false } = {}) {
  const hash = createHash('sha1').update(f.buffer).digest('hex');
  const now = new Date().toISOString();
  const key = linkKey(src);
  const sameLink = prevMeta && prevMeta.linkKey === key;
  // A real change happened after the previous fetch, so only trust Last-Modified if it is later than that fetch.
  const lm = f.lastModified && sameLink && Date.parse(f.lastModified) > Date.parse(prevMeta.fetchedAt || 0) ? f.lastModified : null;
  const changedAt = connect || !sameLink ? now : prevMeta.hash === hash ? prevMeta.changedAt : (lm || now);
  return { method: src.method, linkOrigin: src.origin, linkKey: key, hash, changedAt, fileName: f.name, lastModified: f.lastModified, workbookModified: f.book.modified || f.lastModified, slot: slot.toISOString(), slotLabel: fmtIST(slot), fetchedAt: now };
}

// Live copy (Blobs key "live-workbook"): written by the scheduled sync, read by every request.
const CACHE_V = 5; // bump when the parsed data shape changes
const LIVE_KEY = 'live-workbook';
export const sharedCache = { backend: null, slot: null, fetchedAt: null };
async function liveCacheGet() {
  const s = store('workbook-cache');
  if (!s) return null;
  try { const b = await s.get(LIVE_KEY, { type: 'json' }); return b && b.v === CACHE_V && b.data?.meta?.source === 'live' ? b : null; }
  catch (e) { console.warn('[cache] read failed:', e.message); return null; }
}
async function liveCacheSet(entry) {
  const s = store('workbook-cache');
  if (!s) return false;
  try { await s.setJSON(LIVE_KEY, { v: CACHE_V, ...entry }); return true; }
  catch (e) { console.warn('[cache] write failed:', e.message); return false; }
}
let memLive = null; // last live copy held by this instance (used when Blobs is unavailable)
let failMemo = { slot: null, at: 0, msg: null };

async function liveData(slot, force, src) {
  if (!src) return null;
  const b = await liveCacheGet();
  sharedCache.backend = storageAvailable() ? 'netlify-blobs' : 'memory';
  const prev = b || memLive;
  if (prev) { sharedCache.slot = prev.data.meta.slotLabel; sharedCache.fetchedAt = prev.data.meta.fetchedAt; }
  if (!force && prev && prev.slot === slot.getTime() && prev.data.meta.linkKey === linkKey(src)) {
    status.lastSource = 'live'; status.lastError = null; status.lastSuccessAt ||= prev.data.meta.fetchedAt;
    return prev.data;
  }
  // After a failed fetch, wait 10 minutes before trying again (unless forced by the schedule or "Sync now").
  if (!force && failMemo.slot === slot.getTime() && Date.now() - failMemo.at < 10 * 60000) {
    return prev ? { ...prev.data, meta: { ...prev.data.meta, stale: true, lastError: failMemo.msg } } : null;
  }
  status.lastAttemptAt = new Date().toISOString(); status.attempts++;
  try {
    const f = await fetchLive(src);
    const data = build(f.book, 'live', liveMeta(f, src, slot, prev?.data?.meta));
    status.lastSuccessAt = new Date().toISOString(); status.lastError = null; status.lastSource = 'live';
    memLive = { slot: slot.getTime(), data };
    if (await liveCacheSet(memLive)) { sharedCache.slot = data.meta.slotLabel; sharedCache.fetchedAt = data.meta.fetchedAt; }
    return data;
  } catch (e) {
    status.lastError = e.message;
    failMemo = { slot: slot.getTime(), at: Date.now(), msg: e.message };
    console.warn('[sync] live fetch failed:', e.message);
    if (prev) return { ...prev.data, meta: { ...prev.data.meta, stale: true, lastError: e.message } };
    return null;
  }
}

// Uploaded copy (Blobs key "uploaded-workbook", raw .xlsx bytes + metadata). Parsed once per version.
const UP_KEY = 'uploaded-workbook';
const UP_PREV = 'uploaded-workbook-previous';
let upMemo = { etag: null, data: null };
async function uploadedData() {
  const s = store('workbook-cache');
  if (!s) return null;
  try {
    const m = await s.getMetadata(UP_KEY);
    if (!m) { upMemo = { etag: null, data: null }; return null; }
    // Same bytes can be uploaded twice, so the cache key includes the upload time, not just the content tag.
    const memoKey = `${m.etag}|${m.metadata?.uploadedAt || ''}`;
    if (upMemo.etag && upMemo.etag === memoKey) return upMemo.data;
    const r = await s.getWithMetadata(UP_KEY, { type: 'arrayBuffer' });
    if (!r) return null;
    const book = readXlsx(new Uint8Array(r.data));
    const md = r.metadata || {};
    const data = build(book, 'upload', { fileName: md.fileName || SNAPSHOT.file, uploadedBy: md.uploadedBy, uploadedAt: md.uploadedAt, workbookModified: md.workbookModified || book.modified || md.uploadedAt, lastModified: md.workbookModified || md.uploadedAt });
    upMemo = { etag: `${r.etag}|${md.uploadedAt || ''}`, data };
    return data;
  } catch (e) { console.warn('[upload] read failed:', e.message); return null; }
}
export async function uploadInfo() {
  const s = store('workbook-cache');
  if (!s) return { current: null, previous: null };
  const [c, p] = await Promise.all([s.getMetadata(UP_KEY).catch(() => null), s.getMetadata(UP_PREV).catch(() => null)]);
  return { current: c?.metadata || null, previous: p?.metadata || null };
}
export async function saveUpload(buffer, meta) {
  const s = store('workbook-cache');
  if (!s) throw new Error('Uploads need Netlify Blobs (not available on this host).');
  const cur = await s.getWithMetadata(UP_KEY, { type: 'arrayBuffer' }).catch(() => null);
  if (cur) await s.set(UP_PREV, cur.data, { metadata: cur.metadata });
  await s.set(UP_KEY, buffer, { metadata: meta });
  invalidate();
}
export async function revertUpload() {
  const s = store('workbook-cache');
  if (!s) throw new Error('Uploads need Netlify Blobs.');
  const prev = await s.getWithMetadata(UP_PREV, { type: 'arrayBuffer' });
  if (!prev) throw new Error('There is no previous upload to go back to.');
  const cur = await s.getWithMetadata(UP_KEY, { type: 'arrayBuffer' }).catch(() => null);
  await s.set(UP_KEY, prev.data, { metadata: prev.metadata });
  if (cur) await s.set(UP_PREV, cur.data, { metadata: cur.metadata }); else await s.delete(UP_PREV);
  invalidate();
  return prev.metadata;
}
export async function removeUpload() {
  const s = store('workbook-cache');
  if (!s) throw new Error('Uploads need Netlify Blobs.');
  const cur = await s.getWithMetadata(UP_KEY, { type: 'arrayBuffer' });
  if (!cur) throw new Error('No uploaded workbook to remove.');
  await s.set(UP_PREV, cur.data, { metadata: cur.metadata });
  await s.delete(UP_KEY);
  invalidate();
}
// Stores a freshly fetched live copy (used when a link is tested and saved from the dashboard).
export async function storeLive(f, src) {
  const slot = latestSlot();
  const data = build(f.book, 'live', liveMeta(f, src, slot, null, { connect: true }));
  memLive = { slot: slot.getTime(), data };
  failMemo = { slot: null, at: 0, msg: null };
  await liveCacheSet(memLive);
  status.lastSuccessAt = data.meta.fetchedAt; status.lastError = null; status.lastSource = 'live';
  invalidate();
  return data;
}
export async function clearLive() {
  memLive = null;
  failMemo = { slot: null, at: 0, msg: null };
  const s = store('workbook-cache');
  if (s) await s.delete(LIVE_KEY).catch(() => {});
  invalidate();
}
export { fetchLive };

let snapMemo = null;
function snapshotData(slot) {
  if (!snapMemo) snapMemo = build(snapshotBook(), 'snapshot', { lastModified: SNAPSHOT.lastModified, workbookModified: SNAPSHOT.lastModified, fetchedAt: null });
  return { ...snapMemo, meta: { ...snapMemo.meta, slot: slot.toISOString(), slotLabel: fmtIST(slot), nextSync: fmtIST(nextSlot()), nextSyncAt: nextSlot()?.toISOString(), lastError: status.lastError } };
}

async function resolve(slot, force) {
  const src = await liveSource();
  if (!src) status.lastError = 'Live sync not configured (no "Anyone" link and no IT app yet) — using the uploaded or built-in workbook.';
  const [live, up] = await Promise.all([liveData(slot, force, src), uploadedData()]);
  let data;
  if (live && up) data = actionAt(up) > actionAt(live) ? up : live;
  else data = live || up || snapshotData(slot);
  if (data.meta.source !== 'live' && src && !live) data = { ...data, meta: { ...data.meta, lastError: status.lastError } };
  data.meta.alternatives = { live: live ? { changedAt: live.meta.changedAt, fileModified: live.meta.lastModified || null, workbookSaved: live.meta.workbookModified || null, slotLabel: live.meta.slotLabel, stale: !!live.meta.stale } : null, upload: up ? { uploadedAt: up.meta.uploadedAt, uploadedBy: up.meta.uploadedBy, workbookSaved: up.meta.workbookModified } : null };
  const retry = src && (!live || live.meta.stale);
  return { data, slot: slot.getTime(), checkedAt: Date.now(), retryAfter: retry ? Date.now() + 10 * 60000 : null };
}

let cache = null;
let inflight = null;
function invalidate() { cache = null; }
// Re-checks Blobs at most once a minute, so an upload or a new link reaches every instance within ~60 s.
export async function getData({ force = false } = {}) {
  const slot = latestSlot();
  const fresh = cache && cache.slot === slot.getTime() && Date.now() - cache.checkedAt < 60000 && !(cache.retryAfter && Date.now() > cache.retryAfter);
  if (!force && fresh) return cache.data;
  if (!inflight) inflight = resolve(slot, force).then((c) => { cache = c; return c.data; }).finally(() => { inflight = null; });
  return inflight;
}
