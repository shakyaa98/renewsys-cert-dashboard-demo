import { json, ssoEnabled, altLoginEnabled, ALLOWED_DOMAINS } from '../../lib/auth.js';
export function GET() {
  return json({ ssoEnabled: ssoEnabled(), altEnabled: altLoginEnabled(), domains: ALLOWED_DOMAINS() });
}
