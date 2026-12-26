import { json, requireSession } from '../lib/auth.js';
import { getData } from '../lib/source.js';
export async function GET(req) {
  const { response } = await requireSession(req);
  if (response) return response;
  try { return json(await getData()); }
  catch (e) { console.error('data error', e); return json({ error: 'Could not load workbook data: ' + e.message }, 500); }
}
