// Sign-in log: every sign-in (and every refused attempt) is kept in Netlify Blobs, one record list per IST day.
// Only the log viewers can read it, and only after a Microsoft (SSO) sign-in, because anyone who knows the shared
// password could type a viewer's address into the email sign-in.
import { getStore } from '@netlify/blobs';

const env = (k, d = '') => (process.env[k] ?? d).trim();
export const logViewers = () => env('LOG_VIEWERS', 'demo.admin@example.com').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
export const canViewLog = (session) => !!session && session.method === 'sso' && logViewers().includes(String(session.email || '').toLowerCase());

const store = () => { try { return getStore({ name: 'access-log', consistency: 'strong' }); } catch { return null; } };
export const istDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));

// Coarse device label from the user agent (no IP addresses are stored).
export function deviceOf(ua = '') {
  const os = /Windows/i.test(ua) ? 'Windows' : /iPhone|iPad/i.test(ua) ? 'iOS' : /Android/i.test(ua) ? 'Android' : /Mac OS X|Macintosh/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [br, os].filter(Boolean).join(' · ') || 'Unknown device';
}

// Never throws: a logging problem must not block anyone from signing in.
// Each sign-in is its own Blobs entry (unique key), so simultaneous sign-ins can never overwrite each other.
// The record is packed into the key, so a month of sign-ins is read back with a single list call.
// (split into 200-character path segments so no single segment exceeds common file-name limits in local development)
const pack = (o) => Buffer.from(JSON.stringify(o)).toString('base64url').match(/.{1,200}/g).join('/');
const unpack = (s) => { try { return JSON.parse(Buffer.from(s.replace(/\//g, ''), 'base64url').toString()); } catch { return null; } };
export async function recordSignIn(req, { email, name, method, result, reason }) {
  try {
    const s = store(); if (!s) return false;
    const at = new Date(), day = istDay(at);
    const rec = { e: String(email || '').toLowerCase().slice(0, 80), n: String(name || '').slice(0, 40), m: method, r: result, x: String(reason || '').slice(0, 40), d: deviceOf(req.headers.get('user-agent') || '') };
    await s.setJSON('meta/started', { at: at.toISOString(), day }, { onlyIfNew: true }).catch(() => {});
    const head = `ev/${day}/${at.toISOString()}~${Math.random().toString(36).slice(2, 8)}~`;
    let key = head + pack(rec);
    while (new TextEncoder().encode(key).length > 590 && (rec.n || rec.e.length > 20)) { if (rec.n) rec.n = rec.n.slice(0, -4); else rec.e = rec.e.slice(0, -4); key = head + pack(rec); } // keys are capped at 600 bytes
    await s.set(key, '1');
    return true;
  } catch (e) { console.error('[access-log] not recorded:', e.message); return false; }
}

export async function readLog(fromDay, toDay) {
  const s = store(); if (!s) return { started: null, events: [] };
  const started = await s.get('meta/started', { type: 'json' }).catch(() => null);
  const months = [];
  for (let d = new Date(`${fromDay.slice(0, 7)}-01T00:00:00Z`); d <= new Date(`${toDay}T00:00:00Z`) && months.length < 14; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 7));
  const pages = await Promise.all(months.map((m) => s.list({ prefix: `ev/${m}-` }).then((r) => r.blobs).catch(() => [])));
  const events = pages.flat().map(({ key }) => {
    const parts = key.split('/'), day = parts[1], rest = parts.slice(2).join('/'); if (!rest || day < fromDay || day > toDay) return null;
    const [at, , packed] = rest.split('~'); const r = unpack(packed); if (!r) return null;
    return { at, email: r.e, name: r.n, method: r.m, result: r.r, reason: r.x, device: r.d };
  }).filter(Boolean).sort((a, b) => b.at.localeCompare(a.at));
  return { started, events };
}
