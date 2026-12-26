// Keyword-driven workbook parser. Nothing here depends on a fixed cell address:
// sheets, header rows, label columns and record columns are all located by searching for keywords,
// so operators can insert rows/columns or move blocks without breaking the dashboard.

export const PLANT_NAMES = { SolA: 'North', SolB: 'West' };
export const PRIMARY_PLANTS = ['SolA', 'SolB'];
export const PRIMARY_CLASSES = ['M10R', 'G12R'];

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const lines = (s) => String(s ?? '').replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);

// Ordered most-specific first: the first matching rule wins.
export const COMPONENTS = [
  { key: 'variant', label: 'BOM Variant ID', re: /variant|bom\s*id|^id$|sr\.?\s*no|^s\.?\s*no\.?$|serial/i, meta: true },
  { key: 'group', label: 'Plant / Series', re: /series|table\s*group|^plant|plant\b|location|site|factory/i, meta: true },
  { key: 'cellKey', label: 'Cell (lookup key)', re: /lookup\s*key|cell.*\bkey\b/i, meta: true },
  { key: 'encapsulant', label: 'Encapsulant (Front / Back)', re: /encapsul/i },
  { key: 'busbar', label: 'Bus Bar', re: /bus\s*-?\s*bar/i },
  { key: 'interconnect', label: 'Cell Interconnect Ribbon', re: /interconnect|ribbon/i },
  { key: 'tape', label: 'Cell Fix Tape', re: /\btape\b/i },
  { key: 'flux', label: 'Flux', re: /\bflux\b/i },
  { key: 'solder', label: 'Solder Wire', re: /solder/i },
  { key: 'jbCable', label: 'JB Cable', re: /cable/i },
  { key: 'jbConnector', label: 'JB Connector', re: /connector|\bmc4\b/i },
  { key: 'potting', label: 'Potting Material', re: /potting/i },
  { key: 'diode', label: 'Bypass Diode', re: /diode/i },
  { key: 'sealant', label: 'JB & Frame Sealant', re: /seal(ant|ing)|adhesive/i },
  { key: 'junctionBox', label: 'Junction Box', re: /junction\s*box|\bj\.?\s?b\b/i },
  { key: 'frontGlass', label: 'Front Glass', re: /front\s*-?\s*(sheet|glass|cover)|frontsheet/i },
  { key: 'rearGlass', label: 'Rear Glass / Backsheet', re: /back\s*-?\s*sheet|rear\s*(glass|cover|sheet)|back\s*glass/i },
  { key: 'frame', label: 'Aluminium Frame', re: /frame|alumin/i },
  { key: 'cell', label: 'Solar Cell', re: /^(solar\s*)?cells?\b|cell\s*(description|details|spec)/i },
];
const COMPONENT_BY_KEY = Object.fromEntries(COMPONENTS.map((c) => [c.key, c]));

export const matchComponent = (label) => {
  const t = norm(label);
  if (!t || t.length > 70) return null;
  return COMPONENTS.find((c) => c.re.test(t)) || null;
};

const PLANT_RE = /\bSol\s?([A-Z])\b/i;
export const detectPlant = (text) => {
  const m = PLANT_RE.exec(norm(text));
  return m ? 'Sol' + m[1].toUpperCase() : null;
};

const CLASS_ALIASES = { M10R: 'M10R', G12R: 'G12R', '210R': 'G12R', '182R': 'M10R', '183R': 'M10R', M10: 'M10R', G12: 'G12R' };
export const classFromText = (text) => {
  const m = /\b(M10R|G12R|210R|182R|183R)\b/i.exec(norm(text));
  return m ? CLASS_ALIASES[m[1].toUpperCase()] : null;
};
export const classFromDims = (text) => {
  for (const m of norm(text).matchAll(/(\d{2,3}(?:\.\d+)?)\s*(?:mm)?\s*[x×*]\s*(\d{2,3}(?:\.\d+)?)/gi)) {
    const a = +m[1], b = +m[2];
    const small = Math.min(a, b), large = Math.max(a, b);
    if (large >= 178 && large <= 187) {
      if (small >= 100 && small <= 112) return 'G12R'; // half-cut 210R (105 x 182.x)
      if (small >= 86 && small <= 96) return 'M10R';   // half-cut 182R (91.x x 182.x)
      if (small >= 178) return 'M10R';
    }
    if (large >= 205 && large <= 215 && small >= 178 && small <= 187) return 'G12R';
  }
  return null;
};
export const dims = (text) => {
  const m = /(\d{2,3}(?:\.\d+)?)\s*(?:mm)?\s*[x×*]\s*(\d{2,3}(?:\.\d+)?)/i.exec(norm(text));
  return m ? `${+m[1]} × ${+m[2]} mm` : null;
};

// ---------- component text helpers (declutter long BOM cells) ----------
const SPEC_HINT = /[:Φ]|\d/;
const COMPANY_HINT = /(co\.?,?\s*ltd|ltd\.?|llp|limited|pvt|private|inc\.?|corporation|corp\b|gmbh|s\.?d\.?n\.?\s*bhd|solar|technolog|material|industr|glass|metals?|renewables?|adhesive|energy|aluminium|aluminum)/i;

export function splitAlternates(raw) {
  const text = String(raw ?? '').replace(/\r/g, '');
  const hits = [...text.matchAll(/alternat(?:e|es|ive)?s?\s*(manufacturers?|makes?|suppliers?|vendors?)?\s*:?/gi)];
  if (!hits.length) return { main: text, alternates: [] };
  let pick = hits.find((h) => h[1]);
  if (!pick) {
    for (let i = hits.length - 1; i >= 0; i--) {
      const after = text.slice(hits[i].index + hits[i][0].length);
      const firstLine = after.split('\n')[0].trim();
      const numbered = /^\s*\d{1,2}\s*(?:\.\)|\.|\))\s*[A-Za-z]/m.test(after);
      if (numbered || !/^[Φ\d]/.test(firstLine)) { pick = hits[i]; break; }
    }
  }
  if (!pick) return { main: text, alternates: [] };
  const main = text.slice(0, pick.index);
  const tail = text.slice(pick.index + pick[0].length).replace(/\s+/g, ' ').trim();
  const alternates = tail
    .split(/(?:^|\s)\d{1,2}\s*(?:\.\)|\.|\))\s*(?=[A-Za-z])/)
    .map((s) => s.replace(/^\d{1,2}\s*(?:\.\)|\.|\))\s*/, '').replace(/[\s,;]+$/, '').trim())
    .filter(Boolean);
  return { main, alternates };
}

export function describeComponent(key, raw) {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  const { main, alternates } = splitAlternates(value);
  let maker = null;
  const by = /manufactur\w*\s+by\s+(.+?)(?:\s*$|\n)/i.exec(main);
  if (by) maker = norm(by[1]).replace(/[.,\s]+$/, '');
  if (!maker) {
    const ls = lines(main);
    const run = [];
    for (let i = ls.length - 1; i >= 0; i--) {
      const l = ls[i];
      const isSpec = /:/.test(l) || (SPEC_HINT.test(l) && !COMPANY_HINT.test(l));
      if (isSpec || /^alternat/i.test(l)) break;
      run.unshift(l);
    }
    if (run.length && run.length < ls.length) maker = norm(run.join(' ')).replace(/[.,\s]+$/, '');
  }
  let spec = norm(main);
  if (maker) {
    spec = spec.replace(/,?\s*manufactur\w*\s+by\s+.*$/i, '');
    const idx = spec.lastIndexOf(maker.split(' ')[0]);
    if (!by && idx > 0) spec = spec.slice(0, idx);
  }
  spec = spec.replace(/[\s,;]+$/, '').trim();
  const out = { raw: value, spec, maker, alternates };
  if (key === 'encapsulant') {
    const layers = {};
    for (const m of value.matchAll(/([^\n]*?)\(\s*(front|back|rear)\s*\)\s*-?\s*([A-Z]{3})?/gi)) {
      const side = /front/i.test(m[2]) ? 'front' : 'back';
      layers[side] = { product: norm(m[1]).replace(/[-–\s]+$/, ''), material: (m[3] || '').toUpperCase() || null };
    }
    out.layers = layers;
    const f = layers.front?.material, b = layers.back?.material;
    if (f || b) out.summary = `${f || '?'} / ${b || '?'}`;
  }
  if (key === 'cell') {
    out.tech = /topcon/i.test(value) ? 'TOPCon' : /pertop/i.test(value) ? 'PERTOP' : /hjt|hetero/i.test(value) ? 'HJT' : /perc/i.test(value) ? 'PERC' : /back\s*contact|\btbc\b|\bbc\b/i.test(value) ? 'BC' : null;
    const bb = /(\d{1,2})\s*BB\b/i.exec(value);
    out.busbars = bb ? `${bb[1]}BB` : null;
    out.bifacial = /bifacial/i.test(value);
    const th = /thickness\s*:?\s*([\d.]+\s*±\s*[\d.]+\s*(?:μm|um|%)?)/i.exec(value);
    out.thickness = th ? norm(th[1]) : null;
  }
  if (key === 'frontGlass' || key === 'rearGlass') {
    const th = /thickness\s*:?\s*([\d.]+)\s*mm/i.exec(value);
    out.thickness = th ? `${th[1]} mm` : null;
  }
  return out;
}

const splitCellKey = (key) => {
  const t = norm(key);
  const m = /^(.+?)\s*-\s*(.+)$/.exec(t);
  const supplier = m ? m[1].trim() : t;
  let model = m ? m[2] : '';
  model = model.replace(/[-\s]*\(\s*[\d.]+\s*[x×*]\s*[\d.]+\s*\)\s*$/, '').replace(/[-\s]+$/, '').trim();
  return { supplier, model };
};
const supplierKey = (s) => norm(s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => !['pt', 'solar'].includes(w))[0] || norm(s).toLowerCase();

// ---------- sheet location ----------
function findSheet(sheets, nameRe, scoreFn) {
  const byName = sheets.filter((s) => nameRe.test(s.name));
  const scored = (byName.length ? byName : sheets).map((s) => ({ s, score: scoreFn(s.grid) })).sort((a, b) => b.score - a.score);
  if (scored.length && scored[0].score > 0) return scored[0].s;
  const any = sheets.map((s) => ({ s, score: scoreFn(s.grid) })).sort((a, b) => b.score - a.score);
  return any.length && any[0].score > 0 ? any[0].s : null;
}

const bomScore = (grid) => {
  let n = 0;
  for (const row of grid) for (const v of row) if (matchComponent(v) && !matchComponent(v).meta) n++;
  return n;
};
const certScore = (grid) => {
  let n = 0;
  for (const row of grid) {
    const hasStd = row.some((v) => /standard|scheme|certification/i.test(v) && v.length < 60);
    const plants = row.filter((v) => v.length < 40 && detectPlant(v)).length;
    if (hasStd && plants) n += 10 + plants;
    if (row.some((v) => /\bIEC\s*\d{4,5}|\bBIS\b|\bUL\b/i.test(v))) n++;
  }
  return n;
};
const cellListScore = (grid) => {
  for (const row of grid) {
    const i = row.findIndex((v) => /cell/i.test(v) && v.length < 80);
    if (i >= 0 && row.some((v, j) => j !== i && /count|bom|qty|number/i.test(v))) return 5;
  }
  return 0;
};

// ---------- Master BOM ----------
function parseMasterBom(sheet, warnings) {
  if (!sheet) { warnings.push('No BOM sheet found (looked for component keywords such as Encapsulant, Junction Box, Frame).'); return []; }
  const g = sheet.grid;
  const colHits = {}, rowHits = {};
  g.forEach((row, r) => row.forEach((v, c) => {
    const m = matchComponent(v);
    if (m) { colHits[c] = (colHits[c] || 0) + 1; rowHits[r] = (rowHits[r] || 0) + 1; }
  }));
  const best = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0] || [null, 0];
  const [bc, bcn] = best(colHits), [br, brn] = best(rowHits);
  const vertical = bcn >= brn; // labels down a column → each BOM is a column
  const labelAt = vertical ? +bc : +br;

  // label lines: index → {label, comp}
  const labelLines = [];
  const len = vertical ? g.length : (g[labelAt] || []).length;
  for (let i = 0; i < len; i++) {
    const label = norm(vertical ? g[i]?.[labelAt] : g[labelAt]?.[i]);
    if (!label) continue;
    labelLines.push({ i, label, comp: matchComponent(label) });
  }
  const recLen = vertical ? (g[0] || []).length : g.length;
  const records = [];
  for (let j = 0; j < recLen; j++) {
    if (j === labelAt) continue;
    if (!vertical && j <= labelAt) continue;
    const get = (i) => String((vertical ? g[i]?.[j] : g[j]?.[i]) ?? '').trim();
    const filled = labelLines.filter((l) => get(l.i)).length;
    if (filled < Math.max(3, Math.floor(labelLines.length * 0.3))) continue;
    const fields = {}, extras = [];
    for (const l of labelLines) {
      const v = get(l.i);
      if (!v) continue;
      if (l.comp && !(l.comp.key in fields)) fields[l.comp.key] = v;
      else extras.push({ label: l.label, value: v });
    }
    records.push({ index: j, fields, extras });
  }

  const seen = {};
  return records.map((rec) => {
    const f = rec.fields;
    const extraPlant = rec.extras.find((e) => /plant|location|site|unit/i.test(e.label));
    const groupText = [f.group, extraPlant?.value].filter(Boolean).join(' ');
    const cellText = [f.cellKey, f.cell].filter(Boolean).join(' ');
    const plant = detectPlant(groupText) || detectPlant(Object.values(f).join(' '));
    const productClass = classFromText(groupText) || classFromDims(cellText) || classFromText(cellText);
    const cellKey = norm(f.cellKey || (f.cell ? lines(f.cell)[0] : ''));
    const { supplier, model } = splitCellKey(cellKey);
    const variant = norm(f.variant) || String(rec.index);
    let id = `${plant || 'Unknown'}-${productClass || 'NA'}-${variant}`;
    seen[id] = (seen[id] || 0) + 1;
    if (seen[id] > 1) id += `-${seen[id]}`;
    if (!plant) warnings.push(`BOM column ${rec.index + 1}: plant code (SolA/SolB…) not found.`);
    if (!productClass) warnings.push(`BOM column ${rec.index + 1}: product class (M10R/G12R) could not be determined.`);
    const components = {};
    for (const c of COMPONENTS) if (!c.meta && f[c.key]) components[c.key] = { label: c.label, ...describeComponent(c.key, f[c.key]) };
    return {
      id, variant, plant, productClass, group: norm(f.group),
      cell: { key: cellKey, supplier, supplierKey: supplierKey(supplier), model, dims: dims(cellKey) || dims(f.cell), ...(components.cell ? { tech: components.cell.tech, busbars: components.cell.busbars, bifacial: components.cell.bifacial, thickness: components.cell.thickness } : {}) },
      components,
      extras: rec.extras,
    };
  });
}

// ---------- Unique / approved cells ----------
function parseCellList(sheet, boms, warnings) {
  const computed = {};
  for (const b of boms) {
    const k = b.cell.key;
    if (!k) continue;
    computed[k] ||= { name: k, supplier: b.cell.supplier, model: b.cell.model, dims: b.cell.dims, productClass: b.productClass, tech: b.cell.tech, byPlant: {}, bomIds: [] };
    computed[k].byPlant[b.plant] = (computed[k].byPlant[b.plant] || 0) + 1;
    computed[k].bomIds.push(b.id);
  }
  const list = [];
  if (sheet) {
    const g = sheet.grid;
    let hr = -1, nameCol = -1, countCol = -1;
    for (let r = 0; r < g.length && hr < 0; r++) {
      const i = g[r].findIndex((v) => /cell/i.test(v) && v.length < 80);
      const j = g[r].findIndex((v, k) => k !== i && /count|bom|qty|number/i.test(v));
      if (i >= 0 && j >= 0) { hr = r; nameCol = i; countCol = j; }
    }
    if (hr >= 0) {
      for (let r = hr + 1; r < g.length; r++) {
        const name = norm(g[r][nameCol]);
        if (!name) continue;
        const sheetCount = Number(g[r][countCol]);
        const c = computed[name];
        const { supplier, model } = splitCellKey(name);
        list.push({ name, supplier, model, dims: dims(name), productClass: c?.productClass || classFromDims(name) || classFromText(name), tech: c?.tech || null, sheetCount: Number.isFinite(sheetCount) ? sheetCount : null, bomCount: c ? c.bomIds.length : 0, byPlant: c?.byPlant || {}, bomIds: c?.bomIds || [] });
        if (Number.isFinite(sheetCount) && c && sheetCount !== c.bomIds.length) warnings.push(`Cell "${name}": ${sheet.name} says ${sheetCount} BOMs but ${c.bomIds.length} found in BOM sheet.`);
        if (!c) warnings.push(`Cell "${name}" is listed in ${sheet.name} but no BOM uses it.`);
      }
    } else warnings.push(`${sheet.name}: header with "cell" and "count" not found; cell list built from BOM sheet instead.`);
  }
  for (const [k, c] of Object.entries(computed)) {
    if (!list.find((x) => x.name === k)) list.push({ ...c, sheetCount: null, bomCount: c.bomIds.length });
  }
  return list;
}

// ---------- Certifications & BEE ----------
export function certCategory(label) {
  if (/\bBIS\b|IS\s*14286/i.test(label)) return 'BIS';
  if (/\bALMM\b/i.test(label)) return 'ALMM';
  if (/\bUL\b|CSA|CANCSA|CAN\s*\/\s*CSA/i.test(label)) return 'UL/CSA';
  if (/\bBEE\b|star\s*rating/i.test(label)) return 'BEE';
  if (/\bIEC\b|\bEN\s*\d/i.test(label)) return 'IEC';
  return 'Other';
}
export function parseStatus(raw) {
  const text = norm(raw);
  if (!text) return { raw: '', state: 'na', note: '' };
  const note = (/\(([^)]*)\)/.exec(text) || [])[1] || '';
  let state = 'unknown';
  if (/to\s*be\s*planned|planned|planning|in\s*progress|ongoing|applied|under\s*(test|process|review)|pending|wip|upcoming|scheduled/i.test(text)) state = 'planned';
  else if (/^(yes|y|certified|done|available|approved|valid|✓|✔)\b/i.test(text)) state = 'certified';
  else if (/^(no|n|not|nil|na|n\/a|—|-|✕|✗)\b/i.test(text)) state = 'none';
  return { raw: text, state, note };
}

function parseCertifications(sheet, warnings) {
  const out = { title: '', columns: [], scopeColumns: [], rows: [], models: {} };
  if (!sheet) { warnings.push('No certification sheet found.'); return out; }
  const g = sheet.grid;
  let hr = -1, labelCol = 0;
  for (let r = 0; r < g.length; r++) {
    const i = g[r].findIndex((v) => /standard|scheme|certification|test\b/i.test(v) && v.length < 60);
    if (i >= 0 && g[r].some((v, k) => k !== i && v.length < 40 && detectPlant(v))) { hr = r; labelCol = i; break; }
  }
  if (hr < 0) { warnings.push(`${sheet.name}: certification header row (Standard + plant columns) not found.`); return out; }
  out.title = norm(g.slice(0, hr).flat().find((v) => v.length > 10) || '');
  g[hr].forEach((h, c) => {
    if (c === labelCol || !norm(h)) return;
    const plant = h.length < 40 ? detectPlant(h) : null;
    const cls = classFromText(h);
    if (plant) out.columns.push({ col: c, header: norm(h), plant, productClass: cls || 'ALL', key: `${plant}|${cls || 'ALL'}` });
    else if (/model|scope|range|watt|series/i.test(h)) {
      out.scopeColumns.push({ col: c, header: norm(h), productClass: cls || 'ALL' });
      const fam = /\(([^)]+)\)/.exec(h);
      if (cls && fam) out.models[cls] = norm(fam[1]);
    }
  });
  for (let r = hr + 1; r < g.length; r++) {
    const label = norm(g[r][labelCol]);
    if (!label) { if (g[r].every((v) => !norm(v))) continue; else continue; }
    if (/\bBEE\b|star\s*rating/i.test(label) || (g[r].some((v) => /model/i.test(v)) && g[r].some((v) => /star/i.test(v)))) break;
    const status = {};
    for (const col of out.columns) status[col.key] = parseStatus(g[r][col.col]);
    const scope = {};
    for (const sc of out.scopeColumns) if (norm(g[r][sc.col])) scope[sc.productClass] = norm(g[r][sc.col]);
    if (!Object.values(status).some((s) => s.raw) && !Object.keys(scope).length) continue;
    out.rows.push({ standard: label, category: certCategory(label), scope, status });
  }
  return out;
}

function parseBee(sheet, warnings) {
  const out = { title: '', validTill: null, ratings: [] };
  if (!sheet) return out;
  const g = sheet.grid;
  const titleRows = g.map((row, i) => (row.some((v) => /\bBEE\b.*star|star\s*rating/i.test(v)) ? i : -1)).filter((i) => i >= 0);
  let tr = -1, hr = -1;
  for (const t of [...titleRows, -1]) {
    for (let r = Math.max(0, t); r < g.length && (t < 0 || r <= t + 4); r++) {
      if (g[r].some((v) => /model/i.test(v)) && g[r].some((v) => /star/i.test(v))) { hr = r; break; }
    }
    if (hr >= 0) { tr = t === hr ? -1 : t; break; }
  }
  if (hr < 0) { if (titleRows.length) warnings.push(`${sheet.name}: BEE header row (Model / Star Rating) not found.`); return out; }
  if (tr >= 0) {
    out.title = norm(g[tr].find((v) => /star/i.test(v)));
    const vt = /valid\w*\s*(?:till|until|upto|up to)\s*([^)]+)/i.exec(out.title);
    out.validTill = vt ? norm(vt[1]) : null;
  }
  const groups = [];
  g[hr].forEach((h, c) => {
    if (/model/i.test(h)) groups.push({ model: c, productClass: classFromText(h) || 'ALL', star: -1, lab: -1 });
    else if (groups.length) {
      const grp = groups[groups.length - 1];
      if (/star/i.test(h) && grp.star < 0) grp.star = c;
      else if (/lab|valid/i.test(h) && grp.lab < 0) grp.lab = c;
    }
  });
  for (let r = hr + 1; r < g.length; r++) {
    if (g[r].every((v) => !norm(v))) { if (out.ratings.length) break; continue; }
    if (g[r].some((v) => /standard|scheme/i.test(v))) break;
    for (const grp of groups) {
      const model = norm(g[r][grp.model]);
      if (!model) continue;
      const starTxt = grp.star >= 0 ? norm(g[r][grp.star]) : '';
      const labTxt = grp.lab >= 0 ? norm(g[r][grp.lab]) : '';
      const stars = (starTxt.match(/★/g) || []).length || +((/(\d)\s*star/i.exec(starTxt) || [])[1] || 0) || null;
      const lab = norm(labTxt.replace(/\(.*\)/, '')) || null;
      const validity = (/\(([^)]*)\)/.exec(labTxt) || [])[1] || out.validTill || null;
      out.ratings.push({ productClass: grp.productClass, model, rating: starTxt.replace(/\s*\(.*\)/, ''), stars, lab, validity: validity ? norm(validity) : null });
    }
  }
  return out;
}

// ---------- public entry ----------
export function parseWorkbook(book) {
  const warnings = [];
  const sheets = book.sheets.filter((s) => !/interactive|dashboard/i.test(s.name) || book.sheets.length === 1);
  const bomSheet = findSheet(sheets, /master|bom/i, bomScore);
  const certSheet = findSheet(sheets, /certif|compliance|bee/i, certScore);
  const cellSheet = findSheet(sheets.filter((s) => s !== bomSheet && s !== certSheet), /unique|approved|cell/i, cellListScore);
  const boms = parseMasterBom(bomSheet, warnings);
  const cells = parseCellList(cellSheet, boms, warnings);
  const certifications = parseCertifications(certSheet, warnings);
  const bee = parseBee(certSheet, warnings);

  const plantSet = new Set(PRIMARY_PLANTS);
  boms.forEach((b) => b.plant && plantSet.add(b.plant));
  certifications.columns.forEach((c) => plantSet.add(c.plant));
  const classSet = new Set(PRIMARY_CLASSES);
  boms.forEach((b) => b.productClass && classSet.add(b.productClass));
  certifications.columns.forEach((c) => c.productClass !== 'ALL' && classSet.add(c.productClass));
  const bomPlants = new Set(boms.map((b) => b.plant));
  const plants = [...plantSet].map((code) => ({ code, name: PLANT_NAMES[code] || null, primary: PRIMARY_PLANTS.includes(code), hasBoms: bomPlants.has(code) }));
  for (const p of plants) if (!p.primary) warnings.push(`Plant code ${p.code} appears in the workbook but is not one of the configured plants (SolA, SolB). It is shown as-is.`);

  return {
    sheetsUsed: { bom: bomSheet?.name || null, cells: cellSheet?.name || null, certifications: certSheet?.name || null },
    plants,
    productClasses: [...classSet],
    boms,
    cells,
    certifications,
    bee,
    unmappedBomRows: [...new Set(boms.flatMap((b) => b.extras.map((e) => e.label)))],
    warnings: [...new Set(warnings)],
  };
}
