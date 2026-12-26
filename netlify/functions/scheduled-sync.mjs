// Scheduled sync: Mon–Sat at 04:10 and 08:10 UTC = 09:40 and 13:40 IST (India has no DST).
// Pulls the workbook, parses it by keyword and stores the result in Netlify Blobs for every request to read.
import { getData, status, liveSource, sharedCache } from '../../lib/source.js';

export default async (req) => {
  const { next_run } = await req.json().catch(() => ({}));
  const started = Date.now();
  const src = await liveSource();
  const d = await getData({ force: true });
  const result = {
    ok: !!(d.meta.alternatives?.live && !d.meta.alternatives.live.stale),
    source: d.meta.source, stale: !!d.meta.stale, liveSource: src ? `${src.method} (${src.origin})` : null, shown: d.meta.source,
    boms: d.boms.length, certRows: d.certifications.rows.length, warnings: d.warnings.length,
    lastModified: d.meta.lastModified, slot: d.meta.slotLabel, sharedCache: sharedCache.backend,
    error: status.lastError, ms: Date.now() - started, next_run,
  };
  console.log('[scheduled-sync]', JSON.stringify(result));
};

export const config = { schedule: '10 4,8 * * 1-6' };
