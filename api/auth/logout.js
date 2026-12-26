import { setCookie, SESSION_COOKIE } from '../../lib/auth.js';
export function GET() {
  return new Response(null, { status: 302, headers: { location: '/?signedout=1', 'set-cookie': setCookie(SESSION_COOKIE, '', 0), 'cache-control': 'no-store' } });
}
export const POST = GET;
