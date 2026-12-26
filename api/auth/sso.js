import { ssoEnabled, ssoStart } from '../../lib/auth.js';
export async function GET(req) {
  if (!ssoEnabled()) return Response.redirect(new URL('/?error=sso_not_configured', req.url), 302);
  const { url, cookie } = await ssoStart(req);
  return new Response(null, { status: 302, headers: { location: url, 'set-cookie': cookie, 'cache-control': 'no-store' } });
}
