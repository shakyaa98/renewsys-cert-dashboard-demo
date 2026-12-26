// "Ask Agent": answers certification / BOM questions from the parsed workbook.
// Primary path: Netlify AI Gateway (Anthropic SDK, credentials injected) or Vercel AI Gateway. Fallback: deterministic keyword engine.
import Anthropic from '@anthropic-ai/sdk';
import { PLANT_NAMES } from './parse.js';

const env = (k, d = '') => (process.env[k] ?? d).trim();
const STATUS_WORD = { certified: 'YES (certified)', planned: 'PLANNED', none: 'NO', na: '—', unknown: '?' };
const cellEsc = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();

export function buildContext(data) {
  const out = [];
  out.push(`DATA SOURCE: ${data.meta?.fileName} — ${data.meta?.source === 'live' ? `live SharePoint copy, synced ${data.meta.slotLabel}` : data.meta?.source === 'upload' ? `workbook uploaded by ${data.meta.uploadedBy} on ${data.meta.uploadedAt} (saved ${data.meta.workbookModified})` : `bundled snapshot (file last modified ${data.meta?.lastModified})`}.`);
  out.push(`PLANTS: ${data.plants.map((p) => `${p.code}${p.name ? ' = ' + p.name : ''}${p.hasBoms ? '' : ' (appears in certification sheet only, no BIS BOMs)'}`).join('; ')}.`);
  const fam = data.certifications.models || {};
  out.push(`PRODUCT CLASSES: ${data.productClasses.map((c) => `${c}${fam[c] ? ' (model family ' + fam[c] + ')' : ''}`).join('; ')}. M10R uses 91.875×182.2 mm half-cut cells; G12R uses 105×182.x mm half-cut cells.`);
  const altIds = new Map();
  const altRef = (list) => { const k = list.join('; '); if (!altIds.has(k)) altIds.set(k, `L${altIds.size + 1}`); return altIds.get(k); };
  const bomLines = [];
  bomLines.push(`\n## APPROVED BIS BOM COMBINATIONS (${data.boms.length} BOMs). ID format = plant-class-variant. "alternates: Ln" refers to the ALTERNATE MAKE LISTS section.`);
  for (const b of data.boms) {
    bomLines.push(`\n### ${b.id} | plant ${b.plant} | class ${b.productClass}`);
    bomLines.push(`- Cell: ${b.cell.supplier} ${b.cell.model} (${b.cell.dims || ''}${b.cell.tech ? ', ' + b.cell.tech : ''}${b.cell.busbars ? ', ' + b.cell.busbars : ''}${b.cell.thickness ? ', thickness ' + b.cell.thickness : ''})`);
    for (const [k, c] of Object.entries(b.components)) {
      if (k === 'cell') continue;
      let line = `- ${c.label}: `;
      if (k === 'encapsulant' && c.layers) line += `front ${c.layers.front?.product || '?'} [${c.layers.front?.material || '?'}], back ${c.layers.back?.product || '?'} [${c.layers.back?.material || '?'}]; ${cellEsc(c.spec)}`;
      else line += cellEsc(c.spec);
      if (c.maker) line += ` | make: ${c.maker}`;
      if (c.alternates?.length) line += ` | alternates: ${altRef(c.alternates)}`;
      bomLines.push(line);
    }
    for (const e of b.extras) bomLines.push(`- ${e.label}: ${cellEsc(e.value)}`);
  }
  out.push(...bomLines, '\n## ALTERNATE MAKE LISTS', ...[...altIds].map(([k, id]) => `- ${id}: ${k}`));
  const cols = data.certifications.columns;
  out.push(`\n## CERTIFICATIONS (${data.sheetsUsed.certifications}). Columns are plant (class).`);
  out.push(`| Standard | Category | ${cols.map((c) => `${c.plant} (${c.productClass})`).join(' | ')} | ${data.certifications.scopeColumns.map((s) => `Scope ${s.productClass}`).join(' | ')} |`);
  out.push(`|${'---|'.repeat(2 + cols.length + data.certifications.scopeColumns.length)}`);
  for (const r of data.certifications.rows) {
    out.push(`| ${r.standard} | ${r.category} | ${cols.map((c) => cellEsc(r.status[c.key]?.raw || '—')).join(' | ')} | ${data.certifications.scopeColumns.map((s) => cellEsc(r.scope[s.productClass] || '—')).join(' | ')} |`);
  }
  out.push(`Status meaning: YES = currently certified/listed; "To be Planned"/"Planned" = planned, not yet certified; NO = not certified.`);
  if (data.bee.ratings.length) {
    out.push(`\n## ${data.bee.title || 'BEE STAR RATINGS'}`);
    out.push('| Class | Model | Rating | Lab | Valid till |\n|---|---|---|---|---|');
    for (const r of data.bee.ratings) out.push(`| ${r.productClass} | ${r.model} | ${r.rating} | ${r.lab || ''} | ${r.validity || ''} |`);
  }
  out.push(`\n## APPROVED CELLS\n| Cell | Class | BOMs per plant |\n|---|---|---|`);
  for (const c of data.cells) out.push(`| ${c.name} | ${c.productClass || ''} | ${Object.entries(c.byPlant).map(([p, n]) => `${p}: ${n}`).join(', ') || '0'} |`);
  return out.join('\n');
}

function systemPrompt(data) {
  const today = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'long' }).format(new Date());
  return `You are "Ask Agent", the assistant inside Example Solar's PV Module Certification & BIS BOM dashboard. Today is ${today}.
Answer ONLY from the DATA section. Never invent certificates, wattage ranges, suppliers, labs or dates; if something is not in the data, say so plainly.
Rules:
- Plants: SolA = North, SolB = West. Product classes: M10R and G12R. Always say which plant and class an answer applies to.
- "Current" certification = YES; "planned" = "To be Planned"/"Planned"; NO = not held.
- For BOM questions, filter the approved BIS BOM list exactly (cell supplier/model, encapsulant materials POE/EVA/EPE, glass, junction box, frame, etc.) and cite BOM IDs like SolB-G12R-3. Count carefully.
- If a requested combination is not in the list, say it is NOT an approved BIS BOM combination and show the closest approved BOMs and what differs.
- Use a GitHub-flavoured markdown table when the user asks for a table/comparison/list, or when you list 3+ items that share attributes. Otherwise reply in short prose. Keep table cells short (use make names, not full spec text, unless asked).
- Mention alternate makes only when asked or relevant. Flag ratings/certificates close to expiry when relevant.
- Be concise. No preamble, no closing offers.

DATA
${buildContext(data)}`;
}

// Netlify AI Gateway injects ANTHROPIC_API_KEY / ANTHROPIC_BASE_URL into functions (no key to manage).
// Claude Haiku 5.5 is the default: accurate on this data and cheap enough for the Netlify Free credit allowance.
const NETLIFY_MODELS = () => [env('AGENT_MODEL'), 'claude-haiku-5-5', 'claude-sonnet-5-5'].filter(Boolean);
const VERCEL_MODELS = () => [env('AGENT_MODEL'), 'anthropic/claude-sonnet-5', 'google/gemini-3.5-flash-lite', 'openai/gpt-5-mini'].filter(Boolean);
const vercelToken = (req) => req?.headers?.get('x-vercel-oidc-token') || env('VERCEL_OIDC_TOKEN') || env('AI_GATEWAY_API_KEY');
export const aiProvider = (req) => (env('ANTHROPIC_API_KEY') ? 'netlify-ai-gateway' : vercelToken(req) ? 'vercel-ai-gateway' : null);

// Anthropic needs strictly alternating turns that start with the user.
function tidy(messages) {
  const out = [];
  for (const m of messages) {
    if (!out.length && m.role !== 'user') continue;
    if (out.length && out.at(-1).role === m.role) out.at(-1).content += '\n\n' + m.content;
    else out.push({ role: m.role, content: m.content });
  }
  return out;
}

async function askAnthropic(sys, messages) {
  const client = new Anthropic();
  let lastErr;
  for (const model of [...new Set(NETLIFY_MODELS())]) {
    try {
      const req = { model, max_tokens: 1800, temperature: 0.1, system: [{ type: 'text', text: sys, cache_control: { type: 'ephemeral' } }], messages: tidy(messages) };
      const r = await client.messages.create(req).catch((e) => {
        // Some newer models fix sampling parameters; retry once without temperature instead of failing.
        if (e.status === 400 && /temperature/i.test(e.message)) { delete req.temperature; return client.messages.create(req); }
        throw e;
      });
      const reply = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      if (reply) return { reply, model };
      lastErr = new Error(`AI Gateway returned an empty reply (${model})`);
    } catch (e) {
      lastErr = new Error(`AI Gateway ${e.status || ''} (${model}): ${e.error?.error?.message || e.message}`.replace(/\s+/g, ' '));
      if (![400, 404].includes(e.status)) break; // only try the next model on model-not-found style errors
    }
  }
  throw lastErr;
}

async function askVercel(token, sys, messages) {
  let lastErr;
  for (const model of [...new Set(VERCEL_MODELS())]) {
    const res = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model, temperature: 0.1, max_tokens: 1800, messages: [{ role: 'system', content: sys }, ...messages] }),
    });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j.choices?.[0]?.message?.content) return { reply: j.choices[0].message.content, model };
    lastErr = new Error(`AI Gateway ${res.status} (${model}): ${j.error?.message || j.error?.type || JSON.stringify(j).slice(0, 200)}`);
    if (![400, 404].includes(res.status)) break;
  }
  throw lastErr;
}

export async function askAI(req, data, messages) {
  const provider = aiProvider(req);
  if (!provider) throw new Error('AI Gateway credentials unavailable on this deployment');
  const sys = systemPrompt(data);
  return provider === 'netlify-ai-gateway' ? askAnthropic(sys, messages) : askVercel(vercelToken(req), sys, messages);
}

// ---------------- offline fallback ----------------
const has = (q, re) => re.test(q);
export function offlineAnswer(question, data) {
  const q = question.toLowerCase();
  const plants = data.plants.filter((p) => q.includes(p.code.toLowerCase()) || (p.name && q.includes(p.name.toLowerCase()))).map((p) => p.code);
  const classes = data.productClasses.filter((c) => q.includes(c.toLowerCase()));
  const certMode = has(q, /certif|iec|\bul\b|csa|bis\b(?!.*bom)|almm|bee|star|pid|salt|ammonia|sand|transport|planned|plan\b|61215|61730|63209|61853|62716|61701|62804|62759|standard/);
  const bomMode = has(q, /bom|encapsul|poe|eva|epe|glass|frame|junction|jb\b|diode|ribbon|interconnect|bus\s*bar|sealant|potting|cell|supplier|make|combination|alpha|beta|gamma|delta|epsilon|zeta|reserv/);
  const lines = [];
  if (certMode && (!bomMode || has(q, /certif|planned|iec|ul|bee|almm/))) {
    const cols = data.certifications.columns.filter((c) => (!plants.length || plants.includes(c.plant)) && (!classes.length || classes.includes(c.productClass)));
    let rows = data.certifications.rows;
    const terms = q.match(/\b(\d{5}(?:-\d)?|bis|almm|ul|csa|pid|salt|ammonia|sand|transport|iam|pan)\b/g);
    if (terms) { const f = rows.filter((r) => terms.some((t) => r.standard.toLowerCase().includes(t))); if (f.length) rows = f; }
    if (has(q, /planned|plan\b|pending|upcoming/)) rows = rows.filter((r) => cols.some((c) => r.status[c.key]?.state === 'planned'));
    if (has(q, /\bbee\b|star/) && data.bee.ratings.length) {
      const bee = data.bee.ratings.filter((r) => !classes.length || classes.includes(r.productClass));
      lines.push(`**BEE star ratings** (${data.bee.validTill ? 'valid till ' + data.bee.validTill : ''}):`, '', '| Class | Model | Rating | Lab | Valid till |', '|---|---|---|---|---|', ...bee.map((r) => `| ${r.productClass} | ${r.model} | ${r.rating} | ${r.lab || ''} | ${r.validity || ''} |`));
    } else {
      lines.push(rows.length ? `**Certification status**${plants.length ? ' for ' + plants.join(', ') : ''}${classes.length ? ' · ' + classes.join(', ') : ''}:` : 'No matching certification rows found.', '');
      if (rows.length) lines.push(`| Standard | ${cols.map((c) => `${c.plant} ${c.productClass}`).join(' | ')} |`, `|---|${cols.map(() => '---|').join('')}`, ...rows.map((r) => `| ${r.standard} | ${cols.map((c) => STATUS_WORD[r.status[c.key]?.state] + (r.status[c.key]?.note ? ` (${r.status[c.key].note})` : '')).join(' | ')} |`));
    }
  } else {
    let boms = data.boms.filter((b) => (!plants.length || plants.includes(b.plant)) && (!classes.length || classes.includes(b.productClass)));
    const suppliers = [...new Set(data.boms.map((b) => b.cell.supplierKey))].filter((k) => k && q.includes(k));
    if (suppliers.length) boms = boms.filter((b) => suppliers.includes(b.cell.supplierKey));
    const mats = q.match(/\b(poe|eva|epe)\b/g);
    if (mats) {
      const [f, bk] = [mats[0].toUpperCase(), (mats[1] || mats[0]).toUpperCase()];
      boms = boms.filter((b) => { const L = b.components.encapsulant?.layers || {}; return mats.length > 1 ? L.front?.material === f && L.back?.material === bk : [L.front?.material, L.back?.material].includes(f); });
    }
    lines.push(boms.length ? `**${boms.length} approved BIS BOM${boms.length > 1 ? 's' : ''}** match${boms.length > 1 ? '' : 'es'}:` : 'No approved BIS BOM matches that combination.', '');
    if (boms.length) lines.push('| BOM | Plant | Class | Cell | Encapsulant (F/B) | Glass make | JB make | Frame make |', '|---|---|---|---|---|---|---|---|', ...boms.map((b) => `| ${b.id} | ${b.plant} | ${b.productClass} | ${b.cell.supplier} ${b.cell.model} | ${b.components.encapsulant?.summary || ''} | ${b.components.frontGlass?.maker || ''} | ${b.components.junctionBox?.maker || ''} | ${b.components.frame?.maker || ''} |`));
  }
  lines.push('', '_Offline answer (AI agent unavailable) — keyword match only._');
  return lines.join('\n');
}
