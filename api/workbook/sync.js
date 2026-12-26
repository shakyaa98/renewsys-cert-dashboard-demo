// "Sync now": fetch the live workbook immediately (limited to once every 2 minutes). Open to everyone signed in:
// it only pulls the latest version of the source an admin connected, the same as the scheduled sync.
import { json, requireSession } from '../../lib/auth.js';
import { getStore } from '@netlify/blobs';
import { liveSource, getData, status } from '../../lib/source.js';
import { summary, current } from './common.js';
export async function POST(req) {
  const { session, response } = await requireSession(req);
  if (response) return response;
  if (!(await liveSource())) return json({ error: 'Connect an "Anyone" link first.' }, 400);
  let s = null;
  try { s = getStore({ name: 'dashboard-settings', consistency: 'strong' }); } catch {}
  if (s) {
    const last = await s.get('last-manual-sync', { type: 'json' }).catch(() => null);
    const wait = last ? 120 - Math.floor((Date.now() - Date.parse(last.at)) / 1000) : 0;
    if (wait > 0) return json({ error: `Synced a moment ago. Try again in ${wait} s.` }, 429);
    await s.setJSON('last-manual-sync', { at: new Date().toISOString(), by: session.email });
  }
  const d = await getData({ force: true });
  const ok = d.meta.alternatives?.live && !d.meta.alternatives.live.stale;
  return json({ ok: !!ok, error: ok ? null : status.lastError, summary: summary(d), current: current(d) }, ok ? 200 : 502);
}
