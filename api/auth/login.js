import { json, emailAllowed, altLoginEnabled, checkPassword, createSessionCookie, ALLOWED_DOMAINS, ssoUserAllowed } from '../../lib/auth.js';
import { recordSignIn } from '../../lib/accesslog.js';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const WRONG = "Email or password is incorrect. If you don't have a personal password yet, ask the dashboard admin.";
export async function POST(req) {
  if (!altLoginEnabled()) return json({ error: 'Email sign-in is disabled. Please use Example Solar SSO.' }, 403);
  const body = await req.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase();
  if (!emailAllowed(email)) { await pause(300); return json({ error: `Use your ${ALLOWED_DOMAINS().map((d) => '@' + d).join(' / ')} email address.` }, 401); }
  const pv = await checkPassword(email, body.password);
  if (pv == null) {
    await recordSignIn(req, { email, method: 'password', result: 'refused', reason: ssoUserAllowed(email) ? 'Wrong password' : 'Not on the access list' });
    await pause(500);
    return json({ error: WRONG }, 401); // same message either way, so nobody can test which addresses have access
  }
  const cookie = await createSessionCookie({ email, method: 'password', pv });
  await recordSignIn(req, { email, name: email.split('@')[0], method: 'password', result: 'signed-in' });
  return json({ ok: true, redirect: '/dashboard' }, 200, { 'set-cookie': cookie });
}
