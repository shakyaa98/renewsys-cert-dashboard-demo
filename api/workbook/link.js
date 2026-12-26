// Connect, change or remove the "Anyone with the link" workbook link from the dashboard (admins only).
// The link is downloaded and parsed before it is saved, so a wrong link never replaces working data.
// A pasted link takes over from the default link (SHAREPOINT_DOWNLOAD_URL); removing it goes back to the default.
import { json } from '../../lib/auth.js';
import { readXlsx } from '../../lib/xlsx.js';
import { liveSource, defaultLink, checkLinkFormat, fetchViaLink, validateBook, saveLinkSetting, storeLive, clearLive, storageAvailable, maskLink, getData } from '../../lib/source.js';
import { requireManager, summary, current } from './common.js';
export async function POST(req) {
  const { session, response } = await requireManager(req);
  if (response) return response;
  if (!storageAvailable()) return json({ error: 'Saving the link needs the Netlify deployment.' }, 501);
  const src = await liveSource();
  if (src?.origin === 'it-app') return json({ error: 'Live sync already runs through the Microsoft IT app; no link is needed.' }, 409);
  const body = await req.json().catch(() => ({}));
  try {
    const url = checkLinkFormat(body.url).toString();
    const f = await fetchViaLink(url);
    f.book = readXlsx(f.buffer);
    const parsed = validateBook(f.book);
    const setting = { url, setBy: session.email, setAt: new Date().toISOString() };
    await saveLinkSetting(setting);
    await storeLive(f, { method: 'link', origin: 'dashboard', url });
    const d = await getData();
    return json({ ok: true, link: { masked: maskLink(url), setBy: setting.setBy, setAt: setting.setAt }, summary: summary(parsed), current: current(d) });
  } catch (e) {
    return json({ error: e.message }, 422);
  }
}
export async function DELETE(req) {
  const { response } = await requireManager(req);
  if (response) return response;
  const src = await liveSource();
  if (src?.origin === 'it-app') return json({ error: 'Live sync runs through the Microsoft IT app and cannot be removed here.' }, 409);
  if (src?.origin === 'netlify-env') return json({ error: 'No pasted link to remove: the default link is in use. Paste a new link to replace it.' }, 409);
  await saveLinkSetting(null);
  const def = defaultLink();
  if (def) { // back to the default link: fetch it now so the dashboard switches straight away
    try {
      const f = await fetchViaLink(def); f.book = readXlsx(f.buffer); validateBook(f.book);
      await storeLive(f, { method: 'link', origin: 'netlify-env', url: def });
      return json({ ok: true, fallback: 'default', current: current(await getData()) });
    } catch (e) {
      await clearLive();
      return json({ ok: true, fallback: 'default', warning: `Back on the default link, but it could not be read: ${e.message}`, current: current(await getData()) });
    }
  }
  await clearLive();
  return json({ ok: true, current: current(await getData()) });
}
