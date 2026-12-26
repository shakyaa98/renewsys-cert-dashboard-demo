// Sessions (HMAC-signed cookie), Microsoft Entra ID SSO helpers, and email sign-in with a personal password per person.
import { createHash, timingSafeEqual, randomBytes, randomInt, createCipheriv, createDecipheriv } from 'node:crypto';
import { getStore } from '@netlify/blobs';

const env = (k, d = '') => (process.env[k] ?? d).trim();
export const ALLOWED_DOMAINS = () => env('ALLOWED_EMAIL_DOMAINS', 'example.com').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
export const SESSION_COOKIE = 'rs_session';
// Who may upload a workbook or change the live link. Empty DATA_MANAGERS = every signed-in user.
export const dataManagers = () => env('DATA_MANAGERS').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
// Uploading a workbook or changing the data source: admins only (DATA_MANAGERS, if set, replaces that list).
export const canManageData = (session) => !!session && (dataManagers().length ? dataManagers().includes(String(session.email || '').toLowerCase()) : isAdmin(session));
const OAUTH_COOKIE = 'rs_oauth';
const SESSION_HOURS = 12;

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const fromB64u = (s) => Buffer.from(s, 'base64url');
const onNetlify = () => typeof globalThis.Netlify !== 'undefined';
// Session signing key: SESSION_SECRET if set; on Netlify otherwise a random key generated once and kept in
// Netlify Blobs (never leaves the platform); local development uses a fixed dev key.
let cachedSecret = null;
async function secretKey() {
  if (cachedSecret) return cachedSecret;
  const s = env('SESSION_SECRET');
  if (s) return (cachedSecret = s);
  if (onNetlify()) {
    const store = getStore({ name: 'app-secrets', consistency: 'strong' });
    let v = await store.get('session-secret');
    if (!v) {
      await store.set('session-secret', randomBytes(48).toString('base64url'), { onlyIfNew: true });
      v = await store.get('session-secret');
    }
    if (!v) throw new Error('Session key unavailable');
    return (cachedSecret = v);
  }
  if (process.env.VERCEL_ENV === 'production') throw new Error('SESSION_SECRET is not set');
  return 'dev-only-secret-change-me';
}
export const sessionSecretSource = () => (env('SESSION_SECRET') ? 'env' : onNetlify() ? 'netlify-blobs' : process.env.VERCEL_ENV === 'production' ? 'missing' : 'dev-fallback');

async function sign(data) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(await secretKey()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
}
async function seal(obj) { const body = b64u(JSON.stringify(obj)); return `${body}.${await sign(body)}`; }
async function unseal(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const good = await sign(body);
  const a = Buffer.from(sig), b = Buffer.from(good);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const obj = JSON.parse(fromB64u(body).toString());
  if (obj.exp && obj.exp < Date.now()) return null;
  return obj;
}

export const cookies = (req) => Object.fromEntries((req.headers.get('cookie') || '').split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))]; }));
export const setCookie = (name, value, maxAgeSec) => `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;

export async function createSessionCookie(user) {
  const token = await seal({ email: user.email, name: user.name || user.email.split('@')[0], method: user.method, ...(user.pv != null ? { pv: user.pv } : {}), exp: Date.now() + SESSION_HOURS * 3600e3 });
  return setCookie(SESSION_COOKIE, token, SESSION_HOURS * 3600);
}
export async function getSession(req) {
  try {
    const s = await unseal(cookies(req)[SESSION_COOKIE]);
    if (s && s.method === 'sso' && !ssoUserAllowed(s.email)) return null; // removed from the SSO list: session ends
    // Email sign-in: the person must still be on the list, and their password must not have been reset since.
    // (Sessions from the old shared password carry no version, so they end too.)
    if (s && s.method === 'password' && (!ssoUserAllowed(s.email) || s.pv == null || (await passwordVersion(s.email)) !== s.pv)) return null;
    return s;
  } catch { return null; }
}
export const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
export async function requireSession(req) {
  const s = await getSession(req);
  return s ? { session: s } : { response: json({ error: 'Not signed in' }, 401) };
}

// ---- who may use Microsoft SSO ----
// SSO sign-in is limited to these people (the 14 first given, plus demo.admin2, added as an admin on 9 Dec 2026).
// SSO_ALLOWED_EMAILS (comma-separated) replaces the list without a code change.
// "exmple.com" is read as the company domain example.com, so a misspelt entry still matches.
const SSO_DEFAULT_ALLOW = [
  'demo.viewer1', 'demo.viewer2', 'demo.admin3', 'demo.viewer3', 'demo.admin4', 'demo.certification', 'demo.viewer4',
  'demo.viewer5', 'demo.viewer6', 'demo.admin', 'demo.viewer7', 'demo.viewer8', 'demo.viewer9', 'demo.admin5',
  'demo.admin2',
].map((u) => `${u}@example.com`);
const normEmail = (e) => String(e || '').trim().toLowerCase().replace(/@exmple\.com$/, '@example.com');
export const ssoAllowList = () => { const v = env('SSO_ALLOWED_EMAILS'); return (v ? v.split(',') : SSO_DEFAULT_ALLOW).map(normEmail).filter(Boolean); };
export const ssoUserAllowed = (email) => ssoAllowList().includes(normEmail(email));
export const SSO_DENIED = "This Microsoft account isn't on the dashboard's SSO access list. Ask the Certification team to add it.";

export const emailAllowed = (email) => {
  const m = /^[a-z0-9._%+'-]+@([a-z0-9.-]+)$/i.exec(String(email || '').trim());
  return !!m && ALLOWED_DOMAINS().includes(m[1].toLowerCase());
};

// ---- email sign-in: a personal password for each person on the access list ----
// Each person on the list gets their own random 8-character password, made on the server the first time it is needed
// and kept encrypted in Netlify Blobs (never in code or the repository). Admins can view and reset them.
export const altLoginEnabled = () => env('ALT_LOGIN_ENABLED', 'true') !== 'false';
// Admins: the User passwords card, uploading or changing the data source, no watermark or screenshot shield, CSV export.
// ADMINS (comma-separated) replaces this list without a code change. An admin must also be on the access list above.
const ADMINS_DEFAULT = ['demo.certification', 'demo.admin', 'demo.admin4', 'demo.admin2', 'demo.admin5', 'demo.admin3'].map((u) => `${u}@example.com`);
export const admins = () => { const v = env('ADMINS'); return (v ? v.split(',') : ADMINS_DEFAULT).map(normEmail).filter(Boolean); };
export const accessConfig = () => ({ accessList: { source: env('SSO_ALLOWED_EMAILS') ? 'env' : 'built-in', people: ssoAllowList().length }, admins: { source: env('ADMINS') ? 'env' : 'built-in', people: admins().length } });
export const isAdmin = (s) => !!s && admins().includes(normEmail(s.email));
export const canViewPasswords = (s) => isAdmin(s) && s.method === 'sso'; // the list opens only after Microsoft sign-in
const PW_KEY = 'user-passwords';
const PW_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'; // no look-alikes (0/O, 1/l/I)
const pwStore = () => getStore({ name: 'app-secrets', consistency: 'strong' });
const pwKey = async () => createHash('sha256').update('rs-user-passwords:' + await secretKey()).digest();
async function encPw(pw) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', await pwKey(), iv); const ct = Buffer.concat([c.update(pw, 'utf8'), c.final()]); return [iv, c.getAuthTag(), ct].map((b) => b.toString('base64url')).join('.'); }
async function decPw(v) { const [iv, tag, ct] = String(v).split('.').map((x) => Buffer.from(x, 'base64url')); const d = createDecipheriv('aes-256-gcm', await pwKey(), iv); d.setAuthTag(tag); return Buffer.concat([d.update(ct), d.final()]).toString('utf8'); }
function newPassword(taken) {
  for (;;) {
    let p = ''; for (let i = 0; i < 8; i++) p += PW_ALPHABET[randomInt(PW_ALPHABET.length)];
    if (/[A-Z]/.test(p) && /[a-z]/.test(p) && /[2-9]/.test(p) && !taken.has(p)) return p; // mixed, and unique across people
  }
}
const takenSet = async (users) => new Set(await Promise.all(Object.values(users).map((u) => decPw(u.enc).catch(() => ''))));
let pwCache = null;
async function loadPasswords({ create = true } = {}) {
  if (!create && pwCache && Date.now() - pwCache.at < 20000) return pwCache.data;
  const s = pwStore();
  for (let i = 0; i < 6; i++) {
    const cur = await s.getWithMetadata(PW_KEY, { type: 'json' });
    const data = cur?.data && typeof cur.data === 'object' ? cur.data : {};
    data.users ||= {};
    // New people, and anyone whose stored password can no longer be read (the session key was changed), get a new one.
    const unreadable = async (e) => !data.users[e] || (await decPw(data.users[e].enc).then(() => false, () => true));
    const missing = create ? (await Promise.all(ssoAllowList().map(async (e) => ((await unreadable(e)) ? e : null)))).filter(Boolean) : [];
    if (missing.length) {
      const taken = await takenSet(data.users), at = new Date().toISOString();
      for (const e of missing) { const p = newPassword(taken); taken.add(p); data.users[e] = { enc: await encPw(p), v: (data.users[e]?.v || 0) + 1, changedAt: at, changedBy: 'generated' }; }
      const r = cur ? await s.setJSON(PW_KEY, data, { onlyIfMatch: cur.etag }) : await s.setJSON(PW_KEY, data, { onlyIfNew: true });
      if (r?.modified === false) continue; // someone else saved at the same moment: read again
    }
    pwCache = { at: Date.now(), data };
    return data;
  }
  throw new Error('Could not save the personal passwords');
}
async function passwordVersion(email) { try { return (await loadPasswords({ create: false })).users[normEmail(email)]?.v ?? null; } catch { return null; } }
// Returns the password version when the email + password pair is right, otherwise null.
export async function checkPassword(email, pw) {
  try {
    const e = normEmail(email); if (!ssoUserAllowed(e)) return null;
    const u = (await loadPasswords()).users[e]; if (!u) return null;
    const a = createHash('sha256').update(String(pw ?? '')).digest(), b = createHash('sha256').update(await decPw(u.enc)).digest();
    return timingSafeEqual(a, b) ? u.v : null;
  } catch (err) { console.error('[passwords] check failed:', err.message); return null; }
}
export async function listPasswords() {
  const d = await loadPasswords();
  return Promise.all(ssoAllowList().map(async (e) => ({ email: e, password: await decPw(d.users[e].enc), changedAt: d.users[e].changedAt, changedBy: d.users[e].changedBy, admin: admins().includes(e) })));
}
export async function resetPassword(email, by) {
  const e = normEmail(email); if (!ssoUserAllowed(e)) throw new Error('That address is not on the access list');
  await loadPasswords();
  const s = pwStore();
  for (let i = 0; i < 6; i++) {
    const cur = await s.getWithMetadata(PW_KEY, { type: 'json' });
    const data = cur.data, p = newPassword(await takenSet(data.users)), at = new Date().toISOString();
    data.users[e] = { enc: await encPw(p), v: (data.users[e]?.v || 0) + 1, changedAt: at, changedBy: by };
    const r = await s.setJSON(PW_KEY, data, { onlyIfMatch: cur.etag });
    if (r?.modified === false) continue;
    pwCache = { at: Date.now(), data };
    return { email: e, password: p, changedAt: at, changedBy: by, admin: admins().includes(e) };
  }
  throw new Error('Could not save the new password');
}

// ---- Microsoft Entra ID SSO (auth code + PKCE) ----
export const ssoConfig = () => ({ tenant: env('AZURE_AD_TENANT_ID') || 'example.com', clientId: env('AZURE_AD_CLIENT_ID'), clientSecret: env('AZURE_AD_CLIENT_SECRET') });
export const ssoEnabled = () => { const c = ssoConfig(); return !!(c.clientId && c.clientSecret); };
export const baseUrl = (req) => env('APP_BASE_URL') || new URL(req.url).origin;

export async function ssoStart(req) {
  const c = ssoConfig();
  const state = b64u(randomBytes(16)), nonce = b64u(randomBytes(16)), verifier = b64u(randomBytes(32));
  const challenge = b64u(createHash('sha256').update(verifier).digest());
  const q = new URLSearchParams({
    client_id: c.clientId, response_type: 'code', response_mode: 'query', redirect_uri: `${baseUrl(req)}/api/auth/callback`,
    scope: 'openid profile email', state, nonce, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account', domain_hint: ALLOWED_DOMAINS()[0],
  });
  const cookie = setCookie(OAUTH_COOKIE, await seal({ state, nonce, verifier, exp: Date.now() + 10 * 60e3 }), 600);
  return { url: `https://login.microsoftonline.com/${encodeURIComponent(c.tenant)}/oauth2/v2.0/authorize?${q}`, cookie };
}

export async function ssoFinish(req) {
  const c = ssoConfig();
  const u = new URL(req.url);
  if (u.searchParams.get('error')) throw new Error(u.searchParams.get('error_description') || u.searchParams.get('error'));
  const saved = await unseal(cookies(req)[OAUTH_COOKIE]);
  if (!saved || saved.state !== u.searchParams.get('state')) throw new Error('Sign-in session expired or state mismatch. Please try again.');
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(c.tenant)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, grant_type: 'authorization_code', code: u.searchParams.get('code') || '', redirect_uri: `${baseUrl(req)}/api/auth/callback`, code_verifier: saved.verifier }),
  });
  const tok = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(tok.error_description?.split('\n')[0] || 'Token exchange failed');
  const claims = JSON.parse(fromB64u(tok.id_token.split('.')[1]).toString());
  if (claims.aud !== c.clientId) throw new Error('Token audience mismatch');
  if (claims.nonce !== saved.nonce) throw new Error('Token nonce mismatch');
  if (claims.exp * 1000 < Date.now()) throw new Error('Token expired');
  if (/^[0-9a-f-]{36}$/i.test(c.tenant) && claims.tid !== c.tenant) throw new Error('Account is not from the Example Solar tenant');
  const email = (claims.email || claims.preferred_username || claims.upn || '').toLowerCase();
  if (!emailAllowed(email)) throw new Error(`Only ${ALLOWED_DOMAINS().map((d) => '@' + d).join(', ')} accounts can sign in`);
  if (!ssoUserAllowed(email)) { const e = new Error(SSO_DENIED); e.code = 'sso_denied'; e.email = email; throw e; }
  return { email, name: claims.name, method: 'sso', clearCookie: setCookie(OAUTH_COOKIE, '', 0) };
}
