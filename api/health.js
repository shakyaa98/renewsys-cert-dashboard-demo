// Public health summary (no workbook content). Deep check (?deep=1&token=…) also exercises live sync and the AI agent.
import { json, ssoEnabled, altLoginEnabled, sessionSecretSource, accessConfig } from '../lib/auth.js';
import { getData, status, liveSource, storageAvailable, sharedCache, fmtIST, nextSlot, latestSlot } from '../lib/source.js';
import { askAI, aiProvider } from '../lib/agent.js';
export async function GET(req) {
  const u = new URL(req.url);
  const deep = u.searchParams.get('deep') === '1' && process.env.HEALTH_TOKEN && u.searchParams.get('token') === process.env.HEALTH_TOKEN;
  const platform = process.env.RS_SELFHOST ? 'self-hosted' : typeof globalThis.Netlify !== 'undefined' ? 'netlify' : process.env.VERCEL ? 'vercel' : 'local';
  const checks = { sessionSecret: sessionSecretSource(), ssoConfigured: ssoEnabled(), emailLoginEnabled: altLoginEnabled(), liveSyncConfigured: false, liveSyncMethod: null, uploadsEnabled: storageAvailable(), aiAgent: aiProvider(req) || 'offline keyword engine', manualSyncEndpoint: process.env.CRON_SECRET ? 'enabled (CRON_SECRET)' : 'disabled', scheduledSync: platform === 'netlify' ? 'netlify scheduled function' : platform === 'self-hosted' ? 'self-hosted timer' : platform === 'vercel' ? 'vercel cron' : 'n/a', ...accessConfig() };
  const out = { status: 'ok', platform, time: new Date().toISOString(), schedule: 'Mon–Sat 09:40 & 13:40 IST', lastScheduledSlot: fmtIST(latestSlot()), nextSync: fmtIST(nextSlot()), checks };
  try {
    const src = await liveSource();
    checks.liveSyncConfigured = !!src; checks.liveSyncMethod = src ? `${src.method} (${src.origin})` : null;
    const d = await getData({ force: deep });
    out.data = { source: d.meta.source, stale: !!d.meta.stale, lastModified: d.meta.lastModified, workbookSaved: d.meta.workbookModified || null, uploadedBy: d.meta.uploadedBy || null, alternatives: d.meta.alternatives, boms: d.boms.length, plants: d.plants.map((p) => p.code), classes: d.productClasses, certRows: d.certifications.rows.length, bee: d.bee.ratings.length, warnings: d.warnings.length, sheetsUsed: d.sheetsUsed };
    if (deep) out.data.warningList = d.warnings;
    out.sync = { ...status, sharedCache: { ...sharedCache } };
    if (deep) {
      try {
        const t = Date.now();
        const r = await askAI(req, d, [{ role: 'user', content: 'Reply with exactly: OK. Then state how many BOMs are in the data.' }]);
        out.agent = { ok: true, model: r.model, ms: Date.now() - t, sample: r.reply.slice(0, 120) };
      } catch (e) { out.agent = { ok: false, error: e.message }; }
    }
  } catch (e) { out.status = 'error'; out.error = e.message; }
  if (['missing', 'dev-fallback'].includes(checks.sessionSecret) && platform !== 'local') out.status = 'degraded';
  return json(out, out.status === 'error' ? 500 : 200);
}
