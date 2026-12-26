// Swap the current upload with the previous one.
import { json } from '../../lib/auth.js';
import { revertUpload, getData } from '../../lib/source.js';
import { requireManager, current } from './common.js';
export async function POST(req) {
  const { response } = await requireManager(req);
  if (response) return response;
  try { const meta = await revertUpload(); return json({ ok: true, upload: meta, current: current(await getData()) }); }
  catch (e) { return json({ error: e.message }, 400); }
}
