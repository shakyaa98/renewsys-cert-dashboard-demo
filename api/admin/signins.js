// GET /api/admin/signins?from=YYYY-MM-DD&to=YYYY-MM-DD (IST days, inclusive) — sign-in log, log viewers only.
import { json, getSession } from '../../lib/auth.js';
import { canViewLog, readLog, istDay } from '../../lib/accesslog.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export async function GET(req) {
  const s = await getSession(req);
  if (!s) return json({ error: 'Not signed in' }, 401);
  if (!canViewLog(s)) return json({ error: 'Not found' }, 404); // other users don't learn the log exists
  const u = new URL(req.url), today = istDay();
  let from = u.searchParams.get('from') || today, to = u.searchParams.get('to') || today;
  if (!DAY.test(from) || !DAY.test(to)) return json({ error: 'Dates must look like 2026-12-05' }, 400);
  if (from > to) [from, to] = [to, from];
  if (to > today) to = today;
  const spanDays = (new Date(to) - new Date(from)) / 86400000;
  if (spanDays > 366) return json({ error: 'Pick a range of one year or less' }, 400);
  const { started, events } = await readLog(from, to);
  return json({ from, to, today, startedDay: started?.day || null, events });
}
