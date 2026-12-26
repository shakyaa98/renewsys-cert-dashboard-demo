// Upload the latest workbook (raw .xlsx body). Validated with the same keyword parser before it is stored.
import { json } from '../../lib/auth.js';
import { readXlsx } from '../../lib/xlsx.js';
import { validateBook, saveUpload, removeUpload, storageAvailable, getData } from '../../lib/source.js';
import { requireManager, summary, current } from './common.js';
const MAX = 5 * 1024 * 1024;
export async function POST(req) {
  const { session, response } = await requireManager(req);
  if (response) return response;
  if (!storageAvailable()) return json({ error: 'Uploads are only available on the Netlify deployment.' }, 501);
  if (Number(req.headers.get('content-length') || 0) > MAX) return json({ error: 'The file is larger than 5 MB.' }, 413);
  const buf = new Uint8Array(await req.arrayBuffer());
  if (!buf.length) return json({ error: 'The file is empty.' }, 400);
  if (buf.length > MAX) return json({ error: 'The file is larger than 5 MB.' }, 413);
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) return json({ error: 'Please upload the Excel workbook (.xlsx). Older .xls files and CSVs are not supported.' }, 415);
  let book, parsed;
  try { book = readXlsx(buf); parsed = validateBook(book); }
  catch (e) { return json({ error: e.message }, 422); }
  let fileName = 'workbook.xlsx';
  try { fileName = decodeURIComponent(req.headers.get('x-file-name') || '') || fileName; } catch {}
  fileName = fileName.replace(/[^\w .()&-]/g, '_').slice(0, 120);
  const fm = Number(req.headers.get('x-file-modified'));
  const uploadedAt = new Date().toISOString();
  const meta = { fileName, uploadedBy: session.email, uploadedAt, workbookModified: book.modified || (fm > 0 ? new Date(fm).toISOString() : uploadedAt), size: buf.length, boms: parsed.boms.length };
  await saveUpload(buf, meta);
  const d = await getData();
  const shown = d.meta.source === 'upload';
  return json({ ok: true, upload: meta, summary: summary(parsed), shown, current: current(d),
    note: shown ? 'This workbook is now shown to everyone (other open sessions update within a minute).' : 'Saved, but the OneDrive file changed more recently, so that copy stays on screen.' });
}
export async function DELETE(req) {
  const { response } = await requireManager(req);
  if (response) return response;
  try { await removeUpload(); } catch (e) { return json({ error: e.message }, 400); }
  return json({ ok: true, current: current(await getData()) });
}
