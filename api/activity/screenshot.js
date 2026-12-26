// POST /api/activity/screenshot {how} — the screenshot shield reports a blocked attempt; it lands in the sign-in log.
import { json, getSession, isAdmin } from '../../lib/auth.js';
import { recordSignIn } from '../../lib/accesslog.js';
const HOW = { printscreen: 'Print Screen key', shortcut: 'Screenshot shortcut' };
const last = new Map(); // email -> time, so a held key or repeated presses don't flood the log
export async function POST(req) {
  const s = await getSession(req);
  if (!s) return json({ error: 'Not signed in' }, 401);
  if (isAdmin(s)) return json({ ok: true, skipped: 'admin' });
  const body = await req.json().catch(() => ({}));
  const now = Date.now();
  if (now - (last.get(s.email) || 0) < 15000) return json({ ok: true, skipped: 'recent' });
  last.set(s.email, now);
  await recordSignIn(req, { email: s.email, name: s.name, method: 'screenshot', result: 'blocked', reason: HOW[body.how] || 'Screenshot shortcut' });
  return json({ ok: true });
}
