import { ssoFinish, createSessionCookie } from '../../lib/auth.js';
import { recordSignIn } from '../../lib/accesslog.js';
export async function GET(req) {
  try {
    const user = await ssoFinish(req);
    await recordSignIn(req, { email: user.email, name: user.name, method: 'sso', result: 'signed-in' });
    const h = new Headers({ location: '/dashboard', 'cache-control': 'no-store' });
    h.append('set-cookie', await createSessionCookie(user));
    h.append('set-cookie', user.clearCookie);
    return new Response(null, { status: 302, headers: h });
  } catch (e) {
    console.error('SSO callback error:', e.code === 'sso_denied' ? `not on SSO list: ${e.email}` : e.message);
    if (e.code === 'sso_denied') await recordSignIn(req, { email: e.email, method: 'sso', result: 'refused', reason: 'Not on the SSO list' });
    const h = new Headers({ location: `/?error=${encodeURIComponent(e.code === 'sso_denied' ? 'sso_denied' : e.message)}`, 'cache-control': 'no-store' });
    h.append('set-cookie', 'rs_oauth=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
    return new Response(null, { status: 302, headers: h });
  }
}
