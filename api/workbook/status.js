// Data source panel: what is shown now, the live link, uploads and the schedule.
import { json, requireSession, canManageData } from '../../lib/auth.js';
import { getData, liveSource, defaultLink, maskLink, uploadInfo, storageAvailable, fmtIST, nextSlot, status } from '../../lib/source.js';
import { current } from './common.js';
export async function GET(req) {
  const { session, response } = await requireSession(req);
  if (response) return response;
  const d = await getData();
  const src = await liveSource();
  const up = await uploadInfo();
  const live = d.meta.alternatives?.live;
  return json({
    canManage: canManageData(session), restricted: true, storage: storageAvailable(),
    current: current(d),
    link: src ? { method: src.method, origin: src.origin, hasDefault: !!defaultLink(), masked: src.url ? maskLink(src.url) : null, setBy: src.setBy || null, setAt: src.setAt || null, lastSync: live?.slotLabel || null, changedAt: live?.changedAt || null, stale: !!live?.stale, lastError: !live || live.stale ? status.lastError : null } : null,
    upload: up,
    schedule: 'Mon–Sat · 09:40 & 13:40 IST', nextSync: fmtIST(nextSlot()),
  });
}
