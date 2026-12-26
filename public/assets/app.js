(() => {
  'use strict';
  const S = { data: null, user: null, plant: 'ALL', cls: 'ALL', q: '', tab: 'bis', cell: 'ALL', view: 'list', onlyDiff: true, open: new Set(), chat: [], busy: false };
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = {
    certified: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3.5 8.5l3 3 6-7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    planned: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8" cy="8" r="6"/><path d="M8 4.8V8l2.2 1.6" stroke-linecap="round"/></svg>',
    none: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke-linecap="round"/></svg>',
    warn: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 2 15 14H1L8 2Z" stroke-linejoin="round"/><path d="M8 6.5v3.2M8 11.8h.01" stroke-linecap="round"/></svg>',
    info: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="8" cy="8" r="6.3"/><path d="M8 7.3v4M8 4.9h.01" stroke-linecap="round"/></svg>',
    tree: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="1.5" y="6" width="4" height="4" rx="1"/><rect x="10.5" y="1.5" width="4" height="4" rx="1"/><rect x="10.5" y="10.5" width="4" height="4" rx="1"/><path d="M5.5 8H8m0-4.5V12.5M8 3.5h2.5M8 12.5h2.5" stroke-linecap="round"/></svg>',
    search: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="7" cy="7" r="4.8"/><path d="M10.6 10.6 14 14" stroke-linecap="round"/></svg>',
  };
  const LABEL = { certified: 'Certified', planned: 'Planned', none: 'Not held', na: 'No entry', unknown: 'See note' };
  const chip = (st) => `<span class="chip ${st.state}">${I[st.state] || ''}${LABEL[st.state] || esc(st.raw)}</span>${st.note ? `<span class="note">${esc(st.note)}</span>` : (st.state === 'unknown' ? `<span class="note">${esc(st.raw)}</span>` : '')}`;
  const plantName = (c) => S.data.plants.find((p) => p.code === c)?.name;
  const plantLabel = (c) => `${c}${plantName(c) ? ' · ' + plantName(c) : ''}`;
  const CLASS_ORDER = (c) => ['M10R', 'G12R'].indexOf(c) + 1 || 9;
  const PLANT_ORDER = (p) => ['SolA', 'SolB'].indexOf(p) + 1 || 9;
  const SUFFIX = /[\s,]*\b(co\.?,?\s*ltd\.?|ltd\.?|pvt\.?|private|limited|llp|inc\.?|corporation|corp\.?|sdn\.?\s*bhd|technology|technologies|new\s+energy|new\s+materials?|new-type\s+materials|materials?|industry|industries|co\.?)\b\.?/gi;
  const short = (m) => { if (!m) return ''; let s = m, prev; do { prev = s; s = s.replace(SUFFIX, '').replace(/[\s.,]+$/, '').trim(); } while (s !== prev && s.length > 3); return s || m; };
  const makeTag = (c) => c?.maker ? `<span class="make" title="${esc(c.maker)}">${esc(short(c.maker))}</span>` : `<span class="make">${esc(c?.spec || '—')}</span>`;
  const COMP_ORDER = ['cell', 'encapsulant', 'frontGlass', 'rearGlass', 'interconnect', 'busbar', 'junctionBox', 'jbCable', 'jbConnector', 'diode', 'potting', 'sealant', 'frame', 'solder', 'flux', 'tape'];

  async function api(path, opts) {
    const r = await fetch(path, { credentials: 'same-origin', ...opts });
    if (r.status === 401) { location.replace('/'); throw new Error('signed out'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
    return j;
  }

  // ---------------- derived data ----------------
  const inPlant = (p) => S.plant === 'ALL' || p === S.plant;
  const inClass = (c) => S.cls === 'ALL' || c === S.cls || c === 'ALL';
  function combos() {
    const set = new Map();
    for (const b of S.data.boms) if (b.plant && b.productClass) set.set(`${b.plant}|${b.productClass}`, { plant: b.plant, cls: b.productClass });
    for (const c of S.data.certifications.columns) set.set(`${c.plant}|${c.productClass}`, { plant: c.plant, cls: c.productClass });
    return [...set.values()].filter((c) => inPlant(c.plant) && inClass(c.cls)).sort((a, b) => PLANT_ORDER(a.plant) - PLANT_ORDER(b.plant) || a.plant.localeCompare(b.plant) || CLASS_ORDER(a.cls) - CLASS_ORDER(b.cls));
  }
  const hay = new WeakMap();
  const haystack = (b) => { if (!hay.has(b)) hay.set(b, [b.id, b.plant, b.productClass, b.cell.key, ...Object.values(b.components).map((c) => c.raw), ...b.extras.map((e) => e.value)].join(' ').toLowerCase()); return hay.get(b); };
  const qTerms = () => S.q.toLowerCase().split(/\s+/).filter(Boolean);
  function boms({ ignoreCell = false, ignoreQuery = false } = {}) {
    const t = ignoreQuery ? [] : qTerms();
    return S.data.boms.filter((b) => inPlant(b.plant) && inClass(b.productClass) && (ignoreCell || S.cell === 'ALL' || b.cell.key === S.cell) && t.every((w) => haystack(b).includes(w)));
  }
  function foundIn(b, t) {
    const out = [];
    const add = (label) => { if (!out.includes(label)) out.push(label); };
    for (const w of t) {
      if (b.id.toLowerCase().includes(w)) add('BOM ID');
      if (`${b.plant} ${b.productClass}`.toLowerCase().includes(w)) add('Plant / class');
      for (const c of Object.values(b.components)) {
        const raw = (c.raw || '').toLowerCase(); if (!raw.includes(w)) continue;
        const listed = `${c.maker || ''} ${c.spec || ''} ${c.summary || ''}`.toLowerCase().includes(w) || !(c.alternates || []).some((a) => a.toLowerCase().includes(w));
        add(`${c.label}${listed ? '' : ' (alternate)'}`);
      }
      for (const e of b.extras) if (String(e.value).toLowerCase().includes(w)) add(e.label);
    }
    return out;
  }
  const certCol = (plant, cls) => S.data.certifications.columns.find((c) => c.plant === plant && (c.productClass === cls || c.productClass === 'ALL'));
  const scopeFor = (row, cls) => row.scope[cls] || row.scope.ALL || '';
  const bins = (s) => String(s || '').split(/,\s*(?=\d{2,3}x)/).filter(Boolean);
  function parseDate(s) { const m = /(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\s+(\d{4})/i.exec(s || ''); if (!m) return null; const d = new Date(`${m[1]} ${m[2]} ${m[3]} 23:59:59 GMT+0530`); return isNaN(d) ? null : d; }

  // ---------------- top-level render ----------------
  function render() {
    renderFresh();
    const main = $('#main');
    const certRowsOther = S.data.certifications.rows.filter((r) => r.category !== 'BIS');
    main.innerHTML = `
      <div class="card filters" role="region" aria-label="Filters">
        <div class="fgroup"><span>Plant</span><div class="seg" id="f-plant">${['ALL', ...S.data.plants.map((p) => p.code)].map((p) => `<button data-v="${p}" aria-pressed="${S.plant === p}">${p === 'ALL' ? 'All' : esc(p)}${plantName(p) ? ` <small>${esc(plantName(p))}</small>` : ''}</button>`).join('')}</div></div>
        <div class="fgroup"><span>Product class</span><div class="seg" id="f-cls">${['ALL', ...S.data.productClasses].map((c) => `<button data-v="${c}" aria-pressed="${S.cls === c}">${c === 'ALL' ? 'All' : esc(c)}</button>`).join('')}</div></div>
        <label class="search">${I.search}<span class="sr-only">Search</span><input id="f-q" type="search" placeholder="Search makes, models, BOM IDs… e.g. Alpha, EPE, SolB-G12R-4" value="${esc(S.q)}">${S.q.trim() ? (() => { const bis = S.tab === 'bis', n = bis ? boms().length : S.data.certifications.rows.filter((r) => r.category !== 'BIS' && qTerms().every((w) => r.standard.toLowerCase().includes(w))).length, N = bis ? boms({ ignoreQuery: true }).length : S.data.certifications.rows.filter((r) => r.category !== 'BIS').length; return `<button type="button" class="q-jump" id="q-jump" title="Go to the results (or press Enter)">${n} of ${N} ${bis ? 'BOMs' : 'standards'} · Show</button>`; })() : ''}</label>
      </div>
      <div id="kpi"></div>
      <div class="tiles" id="tiles"></div>
      <div class="tabs" role="tablist">
        <button class="tab" role="tab" id="tab-bis" aria-selected="${S.tab === 'bis'}" aria-controls="pane-bis">BIS <span class="count">${boms({ ignoreCell: true }).length} BOMs</span></button>
        <button class="tab" role="tab" id="tab-other" aria-selected="${S.tab === 'other'}" aria-controls="pane-other">IEC · UL · CAN-CSA · Other <span class="count">${certRowsOther.length} standards</span></button>
      </div>
      <section class="pane ${S.tab === 'bis' ? 'active' : ''}" id="pane-bis" role="tabpanel" aria-labelledby="tab-bis"></section>
      <section class="pane ${S.tab === 'other' ? 'active' : ''}" id="pane-other" role="tabpanel" aria-labelledby="tab-other"></section>`;
    renderTiles(); renderBis(); renderOther(); bindMain();
    window.RSCharts?.kpi(insightsCtx());
  }
  // Key figures + full insights (charts.js): follow the Plant / Product class filters.
  function insightsCtx() {
    const cols = combos().map((c) => ({ ...c, col: certCol(c.plant, c.cls) })).filter((c) => c.col);
    const scroll = () => setTimeout(() => $('#bom-view')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 60);
    return {
      data: S.data, S, cols, boms: boms({ ignoreCell: true, ignoreQuery: true }),
      setQuery: (q) => { S.q = q; S.tab = 'bis'; render(); scroll(); },
      setFilter: (plant, cls) => { const same = S.plant === plant && S.cls === cls; S.plant = same ? 'ALL' : plant; S.cls = same ? 'ALL' : cls; S.cell = 'ALL'; render(); },
      fresh: $('#fresh')?.textContent?.trim() || '',
    };
  }

  const fmtDate = (iso) => iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) : '';
  function renderFresh() {
    const m = S.data.meta, el = $('#fresh');
    const live = m.source === 'live' && !m.stale;
    const label = live ? `Live · synced ${esc(m.slotLabel)}`
      : m.source === 'live' ? 'Live sync failed · showing last good copy'
      : m.source === 'upload' ? `Uploaded workbook · ${esc(fmtDate(m.uploadedAt))}`
      : `Built-in copy · ${esc(fmtDate(m.workbookModified || m.lastModified).split(',')[0])}`;
    el.className = `pill ${live ? 'live' : m.source === 'upload' ? 'up' : 'snap'}`;
    const short = live ? 'Live' : m.source === 'live' ? 'Sync failed' : m.source === 'upload' ? 'Uploaded' : 'Built-in copy';
    el.innerHTML = `<span class="dot"></span><span class="pl-long">${label}</span><span class="pl-short">${short}</span>`;
    el.title = m.source === 'upload' ? `Uploaded by ${m.uploadedBy} · workbook saved ${fmtDate(m.workbookModified)} IST` : (m.lastError || `Next sync ${m.nextSync}`);
  }

  function renderTiles() {
    const rows = S.data.certifications.rows.filter((r) => r.category !== 'BEE');
    $('#tiles').innerHTML = combos().map(({ plant, cls }) => {
      const bs = S.data.boms.filter((b) => b.plant === plant && b.productClass === cls);
      const cells = new Set(bs.map((b) => b.cell.key)).size;
      const col = certCol(plant, cls);
      const held = col ? rows.filter((r) => r.status[col.key]?.state === 'certified').length : null;
      const planned = col ? rows.filter((r) => r.status[col.key]?.state === 'planned').length : null;
      const pinfo = S.data.plants.find((p) => p.code === plant);
      const note = !bs.length ? 'No BIS BOMs in the BOM sheet' : !col ? 'No column in the certification sheet' : !pinfo?.primary ? 'Plant code not in configured list' : '';
      const on = S.plant === plant && S.cls === cls;
      return `<button class="tile" data-plant="${plant}" data-cls="${cls}" data-on="${on}" aria-haspopup="dialog" title="Open the certified BOM tree for ${esc(plant)} · ${esc(cls)}">
        <div class="t-h"><div class="t-name">${esc(plant)} · ${esc(cls)}<small>${esc(plantName(plant) || 'Unlisted plant')}</small></div><span class="badge cls">${esc(cls)}</span></div>
        <div class="t-stats">
          <div class="stat"><div class="v">${bs.length}</div><div class="l">BIS BOMs</div></div>
          <div class="stat"><div class="v">${cells}</div><div class="l">Cell sources</div></div>
          <div class="stat"><div class="v">${held ?? '–'}${planned ? `<small style="font-size:12px;color:var(--warn-ink)"> +${planned}</small>` : ''}</div><div class="l">Certs held${planned ? ' / planned' : ''}</div></div>
        </div>${note ? `<div class="t-note">${esc(note)}</div>` : ''}${bs.length ? `<div class="t-foot"><span class="t-tree">${I.tree}Open BOM tree</span></div>` : ''}</button>`;
    }).join('') || '<div class="empty card">No plant / product-class combination matches the filters.</div>';
  }

  // ---------------- BIS pane ----------------
  function renderBis() {
    const pane = $('#pane-bis');
    const bisRows = S.data.certifications.rows.filter((r) => r.category === 'BIS');
    const strip = combos().map(({ plant, cls }) => {
      const col = certCol(plant, cls);
      return bisRows.map((r) => {
        const st = col ? r.status[col.key] : { state: 'na', raw: '', note: '' };
        const sc = bins(scopeFor(r, cls));
        return `<button type="button" class="bis-card" data-plant="${esc(plant)}" data-cls="${esc(cls)}" aria-haspopup="dialog" title="Open the certified BOM tree for ${esc(plant)} · ${esc(cls)}"><div class="h"><b>${esc(plant)} · ${esc(cls)}</b>${chip({ ...st, note: '' })}</div>${st.note ? `<div class="bnote">${esc(st.note)}</div>` : ''}
          <div class="scope">${esc(r.standard)}${sc.length ? `<div>${sc.map((s) => `<span>${esc(s)}</span>`).join('')}</div>` : ''}</div></button>`;
      }).join('');
    }).join('');

    const allB = boms({ ignoreCell: true });
    const byCell = new Map();
    for (const b of allB) { const e = byCell.get(b.cell.key) || { key: b.cell.key, cls: b.productClass, sup: b.cell.supplier, model: b.cell.model, n: 0 }; e.n++; byCell.set(b.cell.key, e); }
    if (S.cell !== 'ALL' && !byCell.has(S.cell)) S.cell = 'ALL';
    const classes = [...new Set([...byCell.values()].map((c) => c.cls))].sort((a, b) => CLASS_ORDER(a) - CLASS_ORDER(b));
    const cellbar = `<div class="cellbar"><div class="cellrow"><b>Cell</b><button class="cchip" data-cell="ALL" aria-pressed="${S.cell === 'ALL'}">All cells<span class="n">${allB.length}</span></button></div>${classes.map((cls) => `<div class="cellrow"><b>${esc(cls)}</b>${[...byCell.values()].filter((c) => c.cls === cls).sort((a, b) => b.n - a.n).map((c) => `<button class="cchip" data-cell="${esc(c.key)}" aria-pressed="${S.cell === c.key}" title="${esc(c.key)}">${esc(c.sup)} · ${esc(c.model)}<span class="n">${c.n}</span></button>`).join('')}</div>`).join('')}</div>`;

    const list = boms();
    const scopeN = S.q.trim() ? boms({ ignoreQuery: true }).length : list.length;
    const qShown = esc(S.q.trim());
    const searchNote = !qShown || !list.length ? ''
      : list.length === scopeN ? `<div class="callout search-all">${I.info || ''}<div><b>“${qShown}” is in all ${scopeN} BOMs shown</b>, as a listed maker or an alternate, so the search has nothing to filter out. Try a more specific term, such as a cell maker, an encapsulant type or a BOM ID.</div></div>`
      : `<div class="search-note">${list.length} of ${scopeN} BOMs contain “${qShown}”. Each row shows where it was found.</div>`;
    pane.innerHTML = `
      <div class="section-title"><h2>BIS certification</h2><span class="sub">IS 14286 status and model scope per plant and product class · click a card to see its certified BOM tree</span></div>
      <div class="bis-strip">${strip || '<div class="empty">No BIS row found in the certification sheet.</div>'}</div>
      <div class="section-title"><h2>Approved BIS BOM combinations</h2><span class="sub">${list.length} of ${S.data.boms.length} BOMs shown</span></div>

      <div class="card card-b" style="display:flex;flex-direction:column;gap:12px">${cellbar}
        <div class="toolbar">
          <div class="seg" id="f-view"><button data-v="list" aria-pressed="${S.view === 'list'}">List</button><button data-v="compare" aria-pressed="${S.view === 'compare'}">Side-by-side</button></div>
          ${S.view === 'compare' ? `<label class="check"><input type="checkbox" id="f-diff" ${S.onlyDiff ? 'checked' : ''}> Show only rows that differ</label>` : ''}
          <span class="spacer"></span>
          <button class="rowbtn" id="branch" aria-haspopup="dialog">Branch out as a tree</button>
          ${S.user?.isAdmin ? '<button class="rowbtn" id="export">Export CSV</button>' : ''}
        </div>
      </div>
      ${searchNote}
      <div id="bom-view">${!list.length ? `<div class="empty card">${qShown ? `No BOM contains “${qShown}” with the current filters.` : 'No BOM matches these filters.'}</div>` : S.view === 'compare' ? compareView(list) : listView(list)}</div>
      <div class="section-title"><h2>Approved cells</h2><span class="sub">From ${esc(S.data.sheetsUsed.cells || 'BOM sheet')} · BOM counts recomputed from the BOM sheet</span></div>
      ${cellsTable()}`;
  }

  const mats = (c) => c?.layers ? `<span class="mat">${['front', 'back'].map((s) => `<span class="${esc(c.layers[s]?.material || '')}" title="${esc(s)}: ${esc(c.layers[s]?.product || '')}">${s === 'front' ? 'F' : 'B'} ${esc(c.layers[s]?.material || '?')}</span>`).join('')}</span>` : '';
  const altTag = (c) => c?.alternates?.length ? `<span class="alt" title="${esc(c.alternates.join('\n'))}">+${c.alternates.length} alt</span>` : '';
  const comp = (c, { spec = true } = {}) => c ? `<span class="make">${esc(c.maker || c.spec)}</span>${spec && c.maker && c.spec ? `<span class="spec">${esc(c.spec)}</span>` : ''}${altTag(c)}` : '<span class="spec">—</span>';

  function listView(list) {
    const t = qTerms();
    return `<div class="tbl-wrap"><table><thead><tr><th>BOM</th><th>Cell</th><th>Encapsulant</th><th>Front / rear glass</th><th>Junction box</th><th>Ribbon · busbar</th><th>Frame</th><th></th></tr></thead><tbody>${list.map((b) => {
      const c = b.components, open = S.open.has(b.id);
      return `<tr>
        <td><b>${esc(b.id)}</b><div style="margin-top:4px;display:flex;gap:4px"><span class="badge">${esc(b.plant)}</span><span class="badge cls">${esc(b.productClass)}</span></div>${t.length ? (() => { const f = foundIn(b, t); return f.length ? `<div class="found">Found in: ${esc(f.slice(0, 3).join(', '))}${f.length > 3 ? ` +${f.length - 3} more` : ''}</div>` : ''; })() : ''}</td>
        <td><span class="make">${esc(b.cell.supplier)}</span><span class="spec">${esc(b.cell.model)} · ${esc(b.cell.dims || '')}${b.cell.tech ? ' · ' + esc(b.cell.tech) : ''}${b.cell.busbars ? ' · ' + esc(b.cell.busbars) : ''}</span></td>
        <td>${mats(c.encapsulant)}<span class="spec">${esc([c.encapsulant?.layers?.front?.product, c.encapsulant?.layers?.back?.product].filter(Boolean).join(' / '))}</span></td>
        <td>${makeTag(c.frontGlass)}<span class="spec">${esc([c.frontGlass?.thickness, c.rearGlass?.thickness].filter(Boolean).join(' / ') || '')}${c.rearGlass?.maker && c.rearGlass.maker !== c.frontGlass?.maker ? ' · rear: ' + esc(short(c.rearGlass.maker)) : ''}</span>${altTag(c.frontGlass)}</td>
        <td>${makeTag(c.junctionBox)}<span class="spec">${esc((c.junctionBox?.spec || '').split(',')[0])}</span></td>
        <td>${makeTag(c.interconnect)}<span class="spec">${esc((c.interconnect?.spec || '').replace(/Diameter:\s*/i, '').split(/alternate|\(/i)[0])}</span>${altTag(c.interconnect)}</td>
        <td>${makeTag(c.frame)}${altTag(c.frame)}</td>
        <td><button class="rowbtn" data-open="${esc(b.id)}" aria-expanded="${open}">${open ? 'Hide' : 'All parts'}</button></td>
      </tr>${open ? `<tr class="detail"><td colspan="8">${detail(b)}</td></tr>` : ''}`;
    }).join('')}</tbody></table></div>`;
  }

  function detail(b) {
    const keys = [...COMP_ORDER.filter((k) => b.components[k]), ...Object.keys(b.components).filter((k) => !COMP_ORDER.includes(k))];
    return `<div class="comp-grid">${keys.map((k) => { const c = b.components[k]; return `<div class="comp"><h4>${esc(c.label)}</h4>${c.summary ? mats(c) + '<br>' : ''}<div class="make">${esc(c.maker || '')}</div><div class="spec">${esc(c.spec)}</div>${c.alternates.length ? `<ul class="alts">${c.alternates.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}</div>`; }).join('')}${b.extras.map((e) => `<div class="comp"><h4>${esc(e.label)}</h4><div class="spec">${esc(e.value)}</div></div>`).join('')}</div>`;
  }

  function compareView(list) {
    const keys = [...COMP_ORDER.filter((k) => list.some((b) => b.components[k])), ...new Set(list.flatMap((b) => Object.keys(b.components)).filter((k) => !COMP_ORDER.includes(k)))];
    const extraLabels = [...new Set(list.flatMap((b) => b.extras.map((e) => e.label)))];
    const sig = (c) => (c ? `${c.maker}|${c.spec}|${c.alternates.join(',')}` : '');
    const rows = keys.map((k) => {
      const same = list.every((b) => sig(b.components[k]) === sig(list[0].components[k]));
      if (S.onlyDiff && same && list.length > 1) return '';
      const label = list.find((b) => b.components[k])?.components[k].label || k;
      return `<tr class="${same ? 'same' : 'diff'}"><td class="rowh">${esc(label)}</td>${list.map((b) => { const c = b.components[k]; return `<td>${c ? (k === 'encapsulant' ? mats(c) + '<span class="spec">' + esc([c.layers?.front?.product, c.layers?.back?.product].filter(Boolean).join(' / ')) + '</span>' : comp(c)) : '—'}</td>`; }).join('')}</tr>`;
    }).join('') + extraLabels.map((l) => `<tr class="diff"><td class="rowh">${esc(l)}</td>${list.map((b) => `<td>${esc(b.extras.find((e) => e.label === l)?.value || '—')}</td>`).join('')}</tr>`).join('');
    const hint = list.length > 8 ? `<p class="sub" style="margin:0 0 8px;color:var(--muted)">Tip: pick a cell above to narrow the comparison (${list.length} BOMs side by side).</p>` : '';
    return `${hint}<div class="tbl-wrap"><table class="cmp"><thead><tr><th class="rowh">Component</th>${list.map((b) => `<th>${esc(b.id)}<div class="spec" style="font-weight:500">${esc(b.cell.supplier)} ${esc(b.cell.model)}</div></th>`).join('')}</tr></thead><tbody>${rows || `<tr><td class="rowh">—</td><td colspan="${list.length}">All components are identical across these BOMs.</td></tr>`}</tbody></table></div>`;
  }

  function cellsTable() {
    const plants = S.data.plants.filter((p) => p.hasBoms && inPlant(p.code)).map((p) => p.code);
    const t = qTerms();
    const cells = S.data.cells.filter((c) => inClass(c.productClass) && (S.plant === 'ALL' || c.byPlant[S.plant]) && t.every((w) => c.name.toLowerCase().includes(w) || boms({ ignoreCell: true }).some((b) => b.cell.key === c.name)));
    if (!cells.length) return '<div class="empty card">No approved cells match these filters.</div>';
    return `<div class="tbl-wrap"><table><thead><tr><th>Cell</th><th>Class</th><th>Technology</th><th>Size</th>${plants.map((p) => `<th>BOMs at ${esc(plantLabel(p))}</th>`).join('')}<th>Total</th></tr></thead><tbody>${cells.sort((a, b) => CLASS_ORDER(a.productClass) - CLASS_ORDER(b.productClass) || b.bomCount - a.bomCount).map((c) => `<tr>
      <td><button type="button" class="cell-tree" data-celltree="${esc(c.name)}" aria-haspopup="dialog" title="Open the BOM tree for this cell"><span class="make">${esc(c.supplier)}</span><span class="spec">${esc(c.model)}</span></button></td><td><span class="badge cls">${esc(c.productClass || '?')}</span></td><td>${esc(c.tech || '—')}</td><td>${esc(c.dims || '—')}</td>
      ${plants.map((p) => `<td>${c.byPlant[p] || '<span class="spec">0</span>'}</td>`).join('')}
      <td><b>${c.bomCount}</b>${c.sheetCount != null && c.sheetCount !== c.bomCount ? ` <span class="chip planned" title="Count in cell sheet differs">${I.warn}sheet says ${c.sheetCount}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  }

  // ---------------- IEC / UL / CSA / Other pane ----------------
  function renderOther() {
    const pane = $('#pane-other');
    const cols = combos().map((c) => ({ ...c, col: certCol(c.plant, c.cls) })).filter((c) => c.col);
    const t = qTerms();
    const rows = S.data.certifications.rows.filter((r) => r.category !== 'BIS' && t.every((w) => r.standard.toLowerCase().includes(w) || t.length === 0));
    const groups = [['IEC', 'IEC standards'], ['UL/CSA', 'UL / CAN-CSA (North America)'], ['ALMM', 'ALMM (MNRE)'], ['Other', 'Other']];
    let tally = { certified: 0, planned: 0, none: 0 };
    rows.forEach((r) => cols.forEach((c) => { const s = r.status[c.col.key]?.state; if (s in tally) tally[s]++; }));
    const planned = rows.flatMap((r) => cols.filter((c) => r.status[c.col.key]?.state === 'planned').map((c) => `${r.standard} — ${c.plant} ${c.cls}`));
    const classesShown = [...new Set(cols.map((c) => c.cls))];
    const matrix = cols.length ? `<div class="tbl-wrap"><table class="mx"><thead><tr><th>Standard</th>${cols.map((c) => `<th>${esc(c.plant)} · ${esc(c.cls)}<div class="spec" style="font-weight:500">${esc(plantName(c.plant) || 'Unlisted plant')}</div></th>`).join('')}</tr></thead><tbody>${groups.map(([g, title]) => {
      const rs = rows.filter((r) => r.category === g);
      if (!rs.length) return '';
      return `<tr class="grp"><td colspan="${cols.length + 1}">${esc(title)}</td></tr>` + rs.map((r) => `<tr><td class="std"><b>${esc(r.standard)}</b>${classesShown.map((cl) => scopeFor(r, cl) ? `<div class="sc">${esc(cl)}: ${esc(scopeFor(r, cl))}</div>` : '').join('')}</td>${cols.map((c) => `<td>${chip(r.status[c.col.key] || { state: 'na', raw: '', note: '' })}</td>`).join('')}</tr>`).join('');
    }).join('')}</tbody></table></div>` : '<div class="empty card">No certification columns match the filters.</div>';

    const bee = S.data.bee;
    const beeRows = bee.ratings.filter((r) => inClass(r.productClass) && t.every((w) => r.model.toLowerCase().includes(w) || t.length === 0));
    const vt = parseDate(bee.validTill || beeRows[0]?.validity);
    const days = vt ? Math.ceil((vt - Date.now()) / 86400000) : null;
    const beeClasses = [...new Set(beeRows.map((r) => r.productClass))].sort((a, b) => CLASS_ORDER(a) - CLASS_ORDER(b));
    pane.innerHTML = `
      <div class="section-title"><h2>IEC · UL · CAN-CSA · Other certifications</h2><span class="sub">${tally.certified} certified · ${tally.planned} planned · ${tally.none} not held (visible cells)</span></div>
      ${planned.length ? `<div class="callout">${I.planned}<div><b>Planned certifications (${planned.length})</b><br>${planned.map(esc).join('<br>')}</div></div>` : ''}
      ${t.length && !rows.length ? `<div class="empty card">No standard name contains “${esc(S.q.trim())}”. On this tab, search looks at standard names, for example IEC 61215.</div>` : matrix}
      <div class="section-title"><h2>BEE star ratings</h2><span class="sub">${esc(bee.title || '')}</span></div>
      ${days != null && days <= 90 ? `<div class="callout">${I.warn}<div><b>${days > 0 ? `BEE ratings expire in ${days} day${days === 1 ? '' : 's'}` : 'BEE ratings have expired'}</b> (valid till ${esc(bee.validTill || beeRows[0]?.validity)}). Plan renewal with the labs listed below.</div></div>` : ''}
      ${beeRows.length ? `<div class="bee-grid">${beeClasses.map((cl) => `<div class="tbl-wrap"><table><thead><tr><th>${esc(cl)} model${S.data.certifications.models[cl] ? ` <span class="spec" style="display:inline">(${esc(S.data.certifications.models[cl])})</span>` : ''}</th><th>Rating</th><th>Lab</th><th>Valid till</th></tr></thead><tbody>${beeRows.filter((r) => r.productClass === cl).map((r) => `<tr><td><b>${esc(r.model)}</b></td><td class="nowrap"><span class="stars" aria-hidden="true">${'★'.repeat(r.stars || 0)}</span> ${esc(r.rating)}</td><td>${esc(r.lab || '—')}</td><td class="nowrap">${esc(r.validity || '—')}</td></tr>`).join('')}</tbody></table></div>`).join('')}</div>` : '<div class="empty card">No BEE ratings match the filters.</div>'}`;
  }

  // ---------------- events ----------------
  function bindMain() {
    $('#f-plant').onclick = (e) => { const v = e.target.closest('button')?.dataset.v; if (v) { S.plant = v; S.cell = 'ALL'; render(); } };
    $('#f-cls').onclick = (e) => { const v = e.target.closest('button')?.dataset.v; if (v) { S.cls = v; S.cell = 'ALL'; render(); } };
    const toResults = () => { const el = S.tab === 'bis' ? ($('#bom-view')?.previousElementSibling?.classList.contains('search-note') || $('#bom-view')?.previousElementSibling?.classList.contains('search-all') ? $('#bom-view').previousElementSibling : $('#bom-view')) : $('#pane-other'); el?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); };
    $('#q-jump') && ($('#q-jump').onclick = (e) => { e.preventDefault(); toResults(); });
    $('#f-q').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(tmr); if (S.q !== e.target.value) { S.q = e.target.value; render(); } setTimeout(toResults, 50); } };
    let tmr; $('#f-q').oninput = (e) => { clearTimeout(tmr); tmr = setTimeout(() => { S.q = e.target.value; const pos = e.target.selectionStart; render(); const el = $('#f-q'); el.focus(); el.setSelectionRange(pos, pos); }, 200); };
    $('#tiles').onclick = (e) => { const t = e.target.closest('.tile'); if (t) openSection(t.dataset.plant, t.dataset.cls, t); };
    document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => { S.tab = t.id === 'tab-bis' ? 'bis' : 'other'; render(); }));
    const pane = $('#pane-bis');
    pane.onclick = (e) => {
      const bc = e.target.closest('.bis-card'); if (bc) { openSection(bc.dataset.plant, bc.dataset.cls, bc); return; }
      const ct = e.target.closest('[data-celltree]'); if (ct) { openCell(ct.dataset.celltree, ct); return; }
      if (e.target.closest('#branch')) { openCurrent(e.target.closest('#branch')); return; }
      const c = e.target.closest('[data-cell]'); if (c) { S.cell = c.dataset.cell; renderBis(); return; }
      const v = e.target.closest('#f-view button'); if (v) { S.view = v.dataset.v; renderBis(); return; }
      const o = e.target.closest('[data-open]'); if (o) { const id = o.dataset.open; S.open.has(id) ? S.open.delete(id) : S.open.add(id); renderBis(); return; }
      if (e.target.id === 'export' && S.user?.isAdmin) exportCsv(); // export is admin-only
    };
    pane.onchange = (e) => { if (e.target.id === 'f-diff') { S.onlyDiff = e.target.checked; renderBis(); } };
  }

  // ---------------- certified BOM tree (bom-tree.js) ----------------
  function openSection(plant, cls, opener) {
    if (!window.BomTree) return;
    const col = certCol(plant, cls), bis = S.data.certifications.rows.find((r) => r.category === 'BIS');
    const st = col && bis ? bis.status[col.key] : null;
    BomTree.open({
      title: `${plant} · ${cls}`, subtitle: `${plantName(plant) || 'Unlisted plant'} · BIS BOMs certified today`,
      boms: S.data.boms.filter((b) => b.plant === plant && b.productClass === cls),
      badgeHtml: st ? `<span class="spec" style="font-size:12px;color:var(--muted)">BIS</span>${chip({ ...st, note: '' })}` : '',
      opener, filterLabel: `Filter the dashboard to ${plant} · ${cls}`,
      onFilter: () => { S.plant = plant; S.cls = cls; S.cell = 'ALL'; S.tab = 'bis'; render(); $('#tiles')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    });
  }
  function openCell(key, opener) {
    if (!window.BomTree) return;
    const list = S.data.boms.filter((b) => b.cell.key === key), c = list[0]?.cell, meta = S.data.cells.find((x) => x.name === key);
    BomTree.open({
      title: c ? `${c.supplier} · ${c.model}` : key, subtitle: `Cell source${(c?.dims || meta?.dims) ? ' · ' + (c?.dims || meta.dims) : ''}${(c?.tech || meta?.tech) ? ' · ' + (c?.tech || meta.tech) : ''}`,
      boms: list, cellRoot: true, opener, filterLabel: 'Show these BOMs in the dashboard',
      onFilter: () => { S.plant = 'ALL'; S.cls = 'ALL'; S.q = ''; S.cell = key; S.tab = 'bis'; render(); $('#bom-view')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    });
  }
  function openCurrent(opener) {
    if (!window.BomTree) return;
    const cellLbl = S.cell === 'ALL' ? '' : (() => { const b = S.data.boms.find((x) => x.cell.key === S.cell); return b ? `${b.cell.supplier} ${b.cell.model}` : S.cell; })();
    const parts = [S.plant !== 'ALL' && S.plant, S.cls !== 'ALL' && S.cls, cellLbl, S.q && `“${S.q}”`].filter(Boolean);
    BomTree.open({ title: parts.length ? parts.join(' · ') : 'All approved BIS BOMs', subtitle: parts.length ? 'Current dashboard filters' : 'Every plant and product class', boms: boms(), opener });
  }

  function exportCsv() {
    const list = boms();
    const keys = COMP_ORDER.filter((k) => list.some((b) => b.components[k]));
    const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const head = ['BOM', 'Plant', 'Product class', 'Cell', ...keys.flatMap((k) => { const l = list.find((b) => b.components[k]).components[k].label; return [`${l} – make`, `${l} – spec`, `${l} – alternates`]; })];
    const rows = list.map((b) => [b.id, b.plant, b.productClass, b.cell.key, ...keys.flatMap((k) => { const c = b.components[k]; return [c?.maker || '', c?.spec || '', (c?.alternates || []).join('; ')]; })]);
    const blob = new Blob([decodeURIComponent('%EF%BB%BF') + [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `BIS_BOMs_${S.plant}_${S.cls}.csv` });
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------------- markdown (safe subset) ----------------
  function md(src) {
    const L = String(src || '').replace(/\r/g, '').split('\n');
    const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>').replace(/(^|\s)_([^_]+?)_(?=[\s.,;:!?]|$)/g, '$1<em>$2</em>');
    const isRow = (l) => /^\s*\|.*\|\s*$/.test(l);
    const isSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
    const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    let html = '', i = 0;
    while (i < L.length) {
      const l = L[i];
      if (isRow(l) && i + 1 < L.length && isSep(L[i + 1])) {
        const head = cells(l); i += 2; const body = [];
        while (i < L.length && isRow(L[i])) body.push(cells(L[i++]));
        html += `<div class="mdt"><table><thead><tr>${head.map((h) => `<th>${inline(h)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
        continue;
      }
      if (/^\s*[-*•]\s+/.test(l)) { const it = []; while (i < L.length && /^\s*[-*•]\s+/.test(L[i])) it.push(L[i++].replace(/^\s*[-*•]\s+/, '')); html += `<ul>${it.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`; continue; }
      if (/^\s*\d+[.)]\s+/.test(l)) { const it = []; while (i < L.length && /^\s*\d+[.)]\s+/.test(L[i])) it.push(L[i++].replace(/^\s*\d+[.)]\s+/, '')); html += `<ol>${it.map((x) => `<li>${inline(x)}</li>`).join('')}</ol>`; continue; }
      if (/^#{1,6}\s/.test(l)) { html += `<h4>${inline(l.replace(/^#+\s*/, ''))}</h4>`; i++; continue; }
      if (!l.trim()) { i++; continue; }
      const p = [];
      while (i < L.length && L[i].trim() && !(isRow(L[i]) && i + 1 < L.length && isSep(L[i + 1])) && !/^\s*([-*•]|\d+[.)]|#{1,6})\s/.test(L[i])) p.push(L[i++]);
      html += `<p>${p.map(inline).join('<br>')}</p>`;
    }
    return html;
  }

  // ---------------- Ask Agent ----------------
  const SUGGESTIONS = ['Which SolB G12R BOMs use POE on both sides?', 'Compare all Alpha-cell BOMs in a table', 'What certifications are planned, and for which plant?', 'Is IEC 62804 PID covered for SolA G12R? What test duration?', 'List BEE 5-star models with lab and validity'];
  function saveChat() { try { sessionStorage.setItem('rs_chat', JSON.stringify(S.chat.slice(-30))); } catch {} }
  function loadChat() { try { S.chat = JSON.parse(sessionStorage.getItem('rs_chat') || '[]'); } catch { S.chat = []; } }
  function renderChat() {
    const box = $('#msgs');
    const welcome = `<div class="msg bot"><p>Hi${S.user?.name ? ' ' + esc(S.user.name.split(/[ .]/)[0].replace(/^./, (c) => c.toUpperCase())) : ''} — ask me about current or planned certifications, or any combination of BOM components across SolA / SolB and M10R / G12R. Ask for a table whenever you want one.</p></div>`;
    box.innerHTML = welcome + S.chat.map((m) => m.role === 'user' ? `<div class="msg user">${esc(m.content)}</div>` : `<div class="msg bot">${md(m.content)}${m.mode ? `<span class="meta">${m.mode === 'ai' ? 'AI · ' + esc(m.model || '') : 'Offline keyword engine'}</span>` : ''}</div>`).join('') + (S.busy ? '<div class="msg bot"><span class="typing"><i></i><i></i><i></i></span></div>' : '');
    box.scrollTop = box.scrollHeight;
    $('#sugs').innerHTML = S.chat.length ? '' : SUGGESTIONS.map((s) => `<button type="button">${esc(s)}</button>`).join('');
  }
  async function ask(text) {
    if (!text.trim() || S.busy) return;
    S.chat.push({ role: 'user', content: text.trim() }); S.busy = true; renderChat();
    try {
      const j = await api('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: S.chat.map(({ role, content }) => ({ role, content })) }) });
      S.chat.push({ role: 'assistant', content: j.reply, mode: j.mode, model: j.model });
      $('#chat-mode').textContent = j.mode === 'ai' ? 'AI agent' : 'Offline mode';
    } catch (e) { S.chat.push({ role: 'assistant', content: `Sorry — ${e.message}`, mode: 'error' }); }
    S.busy = false; saveChat(); renderChat();
  }
  function bindChat() {
    const ta = $('#q');
    $('#composer').onsubmit = (e) => { e.preventDefault(); const v = ta.value; ta.value = ''; ta.style.height = ''; ask(v); };
    ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#composer').requestSubmit(); } };
    ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 110) + 'px'; };
    $('#sugs').onclick = (e) => { const b = e.target.closest('button'); if (b) ask(b.textContent); };
  }

  // ---------------- greeting ----------------
  // First name from the sign-in: "demo.admin@example.com" -> "Demo"; SSO "Demo Admin" -> "Demo".
  const firstName = (u) => { const t = String(u?.name || u?.email || '').split('@')[0].trim().split(/[\s._-]+/)[0] || ''; return t ? t[0].toUpperCase() + t.slice(1).toLowerCase() : ''; };
  const partOfDay = (d = new Date()) => { const h = d.getHours(); return h >= 5 && h < 12 ? 'Good Morning' : h >= 12 && h < 17 ? 'Good Afternoon' : 'Good Evening'; };
  function startGreeting() {
    const paint = () => { const n = firstName(S.user); const text = `${partOfDay()}${n ? `, ${n}` : ''}`; ['#greet', '#greet-m'].forEach((sel) => { const el = $(sel); if (el && el.textContent !== text) el.textContent = text; }); };
    paint();
    setInterval(paint, 60000); // switches morning -> afternoon -> evening while the page stays open
  }

  // ---------------- boot ----------------
  (async function init() {
    try {
      S.user = (await api('/api/auth/me')).user;
      $('#avatar').textContent = (S.user.name || S.user.email).slice(0, 2).toUpperCase();
      $('#avatar').title = `${S.user.email} (${S.user.method === 'sso' ? 'Microsoft SSO' : 'email sign-in'})`;
      startGreeting();
      loadChat(); renderChat(); bindChat();
      S.data = await api('/api/data');
      render();
      // Used by the Data source panel after an upload or a link change.
      window.RS = { user: S.user, api, reload: async () => { S.data = await api('/api/data'); render(); } };
      document.dispatchEvent(new CustomEvent('rs:ready'));
    } catch (e) {
      if (e.message !== 'signed out') $('#main').innerHTML = `<div class="card card-b"><b>Could not load the dashboard.</b><p>${esc(e.message)}</p></div>`;
    }
  })();
})();
