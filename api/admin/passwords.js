// Personal passwords for email sign-in — admins only, and only after a Microsoft sign-in.
// GET  /api/admin/passwords        → everyone on the access list with their current password
// POST /api/admin/passwords {email} → makes a new password for that person (their email sign-in sessions end)
import { json, getSession, isAdmin, canViewPasswords, listPasswords, resetPassword } from '../../lib/auth.js';

async function gate(req) {
  const s = await getSession(req);
  if (!s) return { res: json({ error: 'Not signed in' }, 401) };
  if (!isAdmin(s)) return { res: json({ error: 'Not found' }, 404) }; // other users don't learn this exists
  if (!canViewPasswords(s)) return { res: json({ error: 'For safety, the password list opens only after you sign in with Microsoft. Sign out, then use "Sign in with Microsoft".', needSso: true }, 403) };
  return { s };
}
export async function GET(req) {
  const { s, res } = await gate(req); if (res) return res;
  try { return json({ users: await listPasswords(), viewer: s.email }); }
  catch (e) { console.error('[passwords] list failed:', e.message); return json({ error: 'The password list could not be loaded. Try again in a minute.' }, 500); }
}
export async function POST(req) {
  const { s, res } = await gate(req); if (res) return res;
  const body = await req.json().catch(() => ({}));
  try { return json({ user: await resetPassword(String(body.email || ''), s.email) }); }
  catch (e) { return json({ error: e.message }, 400); }
}
