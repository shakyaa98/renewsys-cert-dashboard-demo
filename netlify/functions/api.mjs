// One Netlify Function serves every /api/* route by reusing the platform-neutral handlers in /api.
import * as authCallback from '../../api/auth/callback.js';
import * as authConfig from '../../api/auth/config.js';
import * as authLogin from '../../api/auth/login.js';
import * as authLogout from '../../api/auth/logout.js';
import * as authMe from '../../api/auth/me.js';
import * as authSso from '../../api/auth/sso.js';
import * as chat from '../../api/chat.js';
import * as data from '../../api/data.js';
import * as health from '../../api/health.js';
import * as cronSync from '../../api/cron/sync.js';
import * as wbStatus from '../../api/workbook/status.js';
import * as wbUpload from '../../api/workbook/upload.js';
import * as wbRevert from '../../api/workbook/revert.js';
import * as wbLink from '../../api/workbook/link.js';
import * as wbSync from '../../api/workbook/sync.js';
import * as adminSignins from '../../api/admin/signins.js';
import * as adminPasswords from '../../api/admin/passwords.js';
import * as actScreenshot from '../../api/activity/screenshot.js';

const ROUTES = {
  '/api/auth/callback': authCallback,
  '/api/auth/config': authConfig,
  '/api/auth/login': authLogin,
  '/api/auth/logout': authLogout,
  '/api/auth/me': authMe,
  '/api/auth/sso': authSso,
  '/api/chat': chat,
  '/api/data': data,
  '/api/health': health,
  '/api/cron/sync': cronSync,
  '/api/workbook/status': wbStatus,
  '/api/workbook/upload': wbUpload,
  '/api/workbook/revert': wbRevert,
  '/api/workbook/link': wbLink,
  '/api/workbook/sync': wbSync,
  '/api/admin/signins': adminSignins,
  '/api/admin/passwords': adminPasswords,
  '/api/activity/screenshot': actScreenshot,
};
// netlify.toml [[headers]] only covers static files, so function responses get the same headers here.
const SECURITY_HEADERS = { 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' };
const jsonError = (error, status, extra = {}) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store', ...extra } });

export default async (req, context) => {
  const path = new URL(req.url).pathname.replace(/\/+$/, '');
  const route = ROUTES[path];
  if (!route) return withHeaders(jsonError('Not found', 404));
  const handler = route[req.method] || (req.method === 'HEAD' ? route.GET : null);
  if (!handler) return withHeaders(jsonError('Method not allowed', 405, { allow: Object.keys(route).filter((k) => /^[A-Z]+$/.test(k)).join(', ') }));
  try {
    return withHeaders(await handler(req, context));
  } catch (e) {
    console.error(`[api] ${req.method} ${path} failed:`, e);
    return withHeaders(jsonError('Internal error: ' + e.message, 500));
  }
};

function withHeaders(res) {
  const out = new Response(res.body, { status: res.status, statusText: res.statusText, headers: new Headers(res.headers) });
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
  if (!out.headers.has('cache-control')) out.headers.set('cache-control', 'no-store');
  return out;
}

export const config = { path: '/api/*' };
