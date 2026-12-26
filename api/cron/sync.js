// Manual / Vercel-Cron sync endpoint (Bearer CRON_SECRET). On Netlify the schedule runs in netlify/functions/scheduled-sync.mjs.
import { json } from '../../lib/auth.js';
import { getData, status, liveSource } from '../../lib/source.js';
export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return json({ error: 'Manual sync is disabled (CRON_SECRET not set). The Mon–Sat 09:40 & 13:40 IST schedule runs automatically.' }, 403);
  if (req.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'Unauthorized' }, 401);
  const started = Date.now();
  const src = await liveSource();
  const data = await getData({ force: true });
  const live = data.meta.alternatives?.live;
  const result = { ok: !!(live && !live.stale), source: data.meta.source, stale: !!data.meta.stale, liveSource: src ? `${src.method} (${src.origin})` : null, boms: data.boms.length, certRows: data.certifications.rows.length, warnings: data.warnings.length, lastModified: data.meta.lastModified, error: status.lastError, ms: Date.now() - started };
  console.log('[sync]', JSON.stringify(result));
  return json(result, result.ok || !src ? 200 : 502);
}
