import { json, requireSession, canManageData } from '../../lib/auth.js';
// Signed-in user who is allowed to change the data source, or a ready error response.
export async function requireManager(req) {
  const { session, response } = await requireSession(req);
  if (response) return { response };
  if (!canManageData(session)) return { response: json({ error: 'Only admins can upload a workbook or change the data source. If the data needs updating, ask the Certification team (demo.certification@example.com).' }, 403) };
  return { session };
}
export const summary = (d) => ({ boms: d.boms.length, plants: d.plants.map((p) => p.code), classes: d.productClasses, certRows: d.certifications.rows.length, bee: d.bee.ratings.length, sheetsUsed: d.sheetsUsed, warnings: d.warnings });
export const current = (d) => ({ source: d.meta.source, fileName: d.meta.fileName, savedAt: d.meta.workbookModified || d.meta.lastModified, changedAt: d.meta.changedAt || null, slotLabel: d.meta.slotLabel, uploadedBy: d.meta.uploadedBy || null, uploadedAt: d.meta.uploadedAt || null, stale: !!d.meta.stale, lastError: d.meta.lastError || null });
