import { json, getSession, canManageData, isAdmin, canViewPasswords } from '../../lib/auth.js';
import { canViewLog } from '../../lib/accesslog.js';
export async function GET(req) {
  const s = await getSession(req);
  return s ? json({ user: { email: s.email, name: s.name, method: s.method, canManageData: canManageData(s), canViewLog: canViewLog(s), isAdmin: isAdmin(s), canViewPasswords: canViewPasswords(s) } }) : json({ error: 'Not signed in' }, 401);
}
