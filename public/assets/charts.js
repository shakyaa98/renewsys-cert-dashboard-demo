// Key figures (Power BI style): one compact row of cards with live counters and ring charts above the plant tiles.
// Clicking a card opens the full insights view with larger rings and the detail charts. Everything follows the
// Plant / Product class filters. Example Solar blues: a validated one-hue ramp, grey = other / not held.
(() => {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtN = (n) => new Intl.NumberFormat('en-IN').format(Math.round(n));
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const tt = (lines) => esc(JSON.stringify(lines.filter(Boolean)));
  const RM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const RAMP = ['#00405F', '#006BA3', '#1A92CF', '#4FB8E8']; // validated blues, dark to light
  const GREY = '#C9D6E0', TRACK = '#E6EFF5';
  const SUFFIX = /[\s,]*\b(co\.?,?\s*ltd\.?|ltd\.?|pvt\.?|private|limited|llp|inc\.?|corporation|corp\.?|sdn\.?\s*bhd|technology|technologies|new\s+energy|new\s+materials?|materials?|industry|industries|co\.?)\b\.?/gi;
  const short = (m) => { if (!m) return ''; let s = m, p; do { p = s; s = s.replace(SUFFIX, '').replace(/[\s.,]+$/, '').trim(); } while (s !== p && s.length > 3); return s || m; };
  const dateIN = (d) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  let hidden = false; try { hidden = localStorage.getItem('rs-kpi-hidden') === '1'; } catch {}
  let gid = 0;

  // ---------- tooltip (hover and keyboard focus) ----------
  let tip;
  function showTip(el, x, y) {
    let lines; try { lines = JSON.parse(el.dataset.tt); } catch { return; }
    tip ||= Object.assign(document.createElement('div'), { className: 'ch-tip', role: 'tooltip' });
    if (!tip.isConnected) document.body.appendChild(tip);
    tip.replaceChildren(); lines.forEach((l, i) => { const n = document.createElement(i ? 'span' : 'b'); n.textContent = l; tip.appendChild(n); });
    tip.hidden = false;
    const r = el.getBoundingClientRect(), px = x ?? r.left + r.width / 2, py = y ?? r.top;
    tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, px - tip.offsetWidth / 2)) + 'px';
    tip.style.top = (py - tip.offsetHeight - 12 < 8 ? py + 20 : py - tip.offsetHeight - 12) + 'px';
  }
  const hideTip = () => { if (tip) tip.hidden = true; };
  document.addEventListener('pointermove', (e) => { const el = e.target.closest?.('.ix [data-tt]'); el ? showTip(el, e.clientX, e.clientY) : hideTip(); });
  document.addEventListener('focusin', (e) => { const el = e.target.closest?.('.ix [data-tt]'); el ? showTip(el) : hideTip(); });
  document.addEventListener('scroll', hideTip, true);

  // ---------- the numbers ----------
  function compute({ data, S, cols, boms }) {
    const rows = data.certifications.rows;
    // BOMs per plant · class, in the dashboard's own section order so each keeps its colour
    const order = cols.map((c) => `${c.plant} · ${c.cls}`);
    const bySec = new Map(); boms.forEach((b) => { const k = `${b.plant} · ${b.productClass}`; bySec.set(k, [...(bySec.get(k) || []), b.id]); });
    const secs = [...bySec.entries()].sort((a, b) => (order.indexOf(a[0]) + 1 || 99) - (order.indexOf(b[0]) + 1 || 99)).map(([k, ids]) => ({ label: k, value: ids.length, detail: ids.join(', ') }));
    // coverage: every standard in the sheet, for each plant · class shown
    const cov = { certified: 0, planned: 0, none: 0 };
    const perCol = cols.map((c) => { const st = { certified: [], planned: [], none: [] }; rows.forEach((r) => { const s = r.status[c.col.key]?.state || 'none'; (st[s] || st.none).push(r.standard); }); Object.keys(cov).forEach((k) => (cov[k] += st[k].length)); return { c, st }; });
    const cells = rows.length * cols.length;
    // ALMM enlisted capacity
    const almm = rows.find((r) => r.category === 'ALMM');
    const caps = almm ? cols.map((c) => { const s = almm.status[c.col.key]; const mw = s?.state === 'certified' ? +(String(s.note || s.raw).match(/([\d,]+(?:\.\d+)?)\s*MW/i)?.[1] || '0').replace(/,/g, '') : 0; return { label: `${c.plant} · ${c.cls}`, value: mw, detail: s?.raw ? `Sheet: ${s.raw}` : '' }; }) : [];
    // BEE star ratings and their validity
    const bee = data.bee || {}, ratings = (bee.ratings || []).filter((r) => S.cls === 'ALL' || r.productClass === S.cls);
    const until = (() => { const m = String(bee.validTill || ratings[0]?.validity || '').match(/(\d{1,2})\w*\s+([a-z]{3})\w*\s+(\d{4})/i); return m ? new Date(`${m[1]} ${m[2]} ${m[3]} 23:59:59 GMT+0530`) : null; })();
    const days = until ? Math.ceil((until - Date.now()) / 86400000) : null;
    const byStar = new Map(); ratings.forEach((r) => byStar.set(r.stars, [...(byStar.get(r.stars) || []), r]));
    const stars = [...byStar.keys()].sort((a, b) => b - a).map((s) => ({ label: `${s} star`, value: byStar.get(s).length, detail: byStar.get(s).map((r) => `${r.model} (${r.productClass})`).join(', ') }));
    // cell suppliers (spellings that differ only in capitals are merged)
    const sup = new Map(); boms.forEach((b) => { const n = b.cell.supplier.trim(), k = n.toLowerCase(); const e = sup.get(k) || { ids: [], names: new Map(), models: new Set() }; e.ids.push(b.id); e.models.add(b.cell.model); e.names.set(n, (e.names.get(n) || 0) + 1); sup.set(k, e); });
    const suppliers = [...sup.values()].map((e) => ({ label: [...e.names.entries()].sort((a, b) => b[1] - a[1])[0][0], value: e.ids.length, detail: `${[...e.models].join(', ')} · ${e.ids.join(', ')}` })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
    // encapsulant pairings (front / back)
    const enc = new Map(); boms.forEach((b) => { const k = b.components.encapsulant?.summary || 'Not stated'; enc.set(k, [...(enc.get(k) || []), b.id]); });
    const encaps = [...enc.entries()].map(([k, ids]) => ({ label: k, value: ids.length, detail: ids.join(', ') })).sort((a, b) => b.value - a.value);
    // power windows: BIS against IEC 61215
    const parse = (s) => [...String(s || '').matchAll(/(\d+)\s*x\s*\(\s*(\d+)\s*[-–]\s*(\d+)\s*W\s*\)/gi)].map((m) => ({ cells: +m[1], lo: +m[2], hi: +m[3] }));
    const bisRow = rows.find((r) => r.category === 'BIS'), iecRow = rows.find((r) => /61215/.test(r.standard));
    const classes = (S.cls === 'ALL' ? data.productClasses : [S.cls]).filter((c) => bisRow?.scope?.[c] || iecRow?.scope?.[c]);
    const fam = classes.flatMap((cl) => { const b = parse(bisRow?.scope?.[cl]), i = parse(iecRow?.scope?.[cl]); return [...new Set([...b, ...i].map((x) => x.cells))].sort((x, y) => y - x).map((n) => ({ cl, n, b: b.find((x) => x.cells === n), i: i.find((x) => x.cells === n) })); });
    const bisMax = Math.max(0, ...fam.map((f) => f.b?.hi || 0)), iecMax = Math.max(0, ...fam.map((f) => f.i?.hi || 0));
    // approved makers per part, incl. listed alternates
    const parts = new Map();
    boms.forEach((b) => Object.entries(b.components).forEach(([k, c]) => { if (k === 'cell' || k === 'encapsulant') return; const p = parts.get(k) || { label: c.label || k, makers: new Map() }; [c.maker || c.spec, ...(c.alternates || [])].filter(Boolean).forEach((m) => p.makers.set(short(m).toLowerCase(), short(m))); parts.set(k, p); }));
    const depth = [...parts.values()].map((p) => ({ label: p.label, value: p.makers.size, detail: [...p.makers.values()].join(', ') })).sort((a, b) => a.value - b.value || a.label.localeCompare(b.label));
    return { secs, cov, perCol, cells, caps, almm, ratings, until, days, stars, suppliers, encaps, fam, bisMax, iecMax, depth, rowsN: rows.length };
  }

  // ---------- rings ----------
  // More than `max` categories fold into one grey "Other" segment.
  function fold(items, max = 4) {
    if (items.length <= max) return items.map((x) => ({ ...x }));
    const keep = items.slice(0, max - 1).map((x) => ({ ...x })), rest = items.slice(max - 1);
    return [...keep, { label: `Other (${rest.length})`, value: rest.reduce((a, x) => a + x.value, 0), detail: rest.map((x) => `${x.label} ${x.value}`).join(', '), other: true }];
  }
  // Donut: segments with a 2px gap, centre label as HTML so it uses the page font.
  function donut(items, { size = 78, stroke = 11, center = '', sub = '', unit = '' } = {}) {
    const total = items.reduce((a, x) => a + x.value, 0), r = (size - stroke) / 2, C = 2 * Math.PI * r;
    const gap = items.filter((x) => x.value).length > 1 ? 2.2 : 0, h = size / 2;
    let off = 0, k = 0;
    const segs = total ? items.map((x) => {
      x._c = x.other ? GREY : RAMP[Math.min(k++, RAMP.length - 1)];
      if (!x.value) return '';
      const len = (x.value / total) * C, dash = Math.max(0.5, len - gap);
      const s = `<circle class="seg" cx="${h}" cy="${h}" r="${r}" fill="none" stroke="${x._c}" stroke-width="${stroke}" stroke-dasharray="${dash.toFixed(2)} ${(C - dash).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" data-len="${dash.toFixed(2)}" data-c="${C.toFixed(2)}" data-tt="${tt([`${x.label}: ${fmtN(x.value)}${unit}`, `${Math.round((x.value / total) * 100)}% of ${fmtN(total)}${unit}`, x.detail])}"/>`;
      off += len; return s;
    }).join('') : '';
    return `<span class="ring" style="width:${size}px;height:${size}px"><svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true"><circle cx="${h}" cy="${h}" r="${r}" fill="none" stroke="${TRACK}" stroke-width="${stroke}"/><g transform="rotate(-90 ${h} ${h})">${segs}</g></svg>${center !== '' ? `<span class="rc"><b>${center}</b>${sub ? `<i>${esc(sub)}</i>` : ''}</span>` : ''}</span>`;
  }
  // Gauge: share of a whole on a light track, cyan-to-blue gradient. `half` draws a semicircle.
  function gauge(value, max, { size = 78, stroke = 11, center = '', sub = '', label = '', half = false } = {}) {
    const id = `rsg${++gid}`, r = (size - stroke) / 2, frac = max ? Math.max(0, Math.min(1, value / max)) : 0;
    const C = 2 * Math.PI * r, arc = half ? C / 2 : C, len = arc * frac, c = size / 2;
    const ht = half ? Math.ceil(c + stroke / 2 + 1) : size;
    return `<span class="ring${half ? ' half' : ''}" style="width:${size}px;height:${ht}px" data-tt="${tt([label || `${fmtN(value)} of ${fmtN(max)}`])}"><svg viewBox="0 0 ${size} ${ht}" width="${size}" height="${ht}" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#00AEEF"/><stop offset="1" stop-color="#0077B3"/></linearGradient></defs>
      <g transform="rotate(${half ? 180 : -90} ${c} ${c})"><circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${TRACK}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${arc.toFixed(2)} ${C.toFixed(2)}"/>
      ${len > 0 ? `<circle class="seg" cx="${c}" cy="${c}" r="${r}" fill="none" stroke="url(#${id})" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" data-len="${len.toFixed(2)}" data-c="${C.toFixed(2)}"/>` : ''}</g></svg>
      ${center !== '' ? `<span class="rc"><b>${center}</b>${sub ? `<i>${esc(sub)}</i>` : ''}</span>` : ''}</span>`;
  }
  const legend = (items, unit = '', act = false) => `<ul class="ix-leg">${items.filter((x) => x.value).map((x) => `<li${act && !x.other ? ' class="act" role="button"' : ''} tabindex="0" data-tt="${tt([`${x.label}: ${fmtN(x.value)}${unit}`, x.detail])}"><i style="background:${x._c || GREY}"></i><span>${esc(x.label)}</span><b>${fmtN(x.value)}${esc(unit)}</b></li>`).join('')}</ul>`;

  // ---------- live counters ----------
  // Each number counts up from the value it last showed (first load counts from zero); rings sweep in.
  const last = new Map();
  const counter = (key, n, suffix = '') => `<span class="cnt" data-count="${n}" data-key="${esc(key)}" data-suffix="${esc(suffix)}">${fmtN(n)}${esc(suffix)}</span>`;
  function animate(root) {
    const rm = RM();
    root.querySelectorAll('[data-count]').forEach((el) => {
      const to = +el.dataset.count, key = el.dataset.key, from = last.has(key) ? last.get(key) : 0, suffix = el.dataset.suffix || '';
      last.set(key, to);
      if (rm || from === to) { el.textContent = fmtN(to) + suffix; return; }
      const t0 = performance.now(), d = 900;
      const step = (t) => { const k = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - k, 3); el.textContent = fmtN(from + (to - from) * e) + suffix; if (k < 1) requestAnimationFrame(step); };
      el.textContent = fmtN(from) + suffix; requestAnimationFrame(step);
    });
    if (rm) return;
    root.querySelectorAll('circle.seg').forEach((c, i) => {
      const len = +c.dataset.len, C = +c.dataset.c;
      c.style.transition = 'none'; c.setAttribute('stroke-dasharray', `0 ${C}`);
      requestAnimationFrame(() => requestAnimationFrame(() => { c.style.transition = `stroke-dasharray .9s cubic-bezier(.2,.8,.3,1) ${Math.min(i % 6, 5) * 50}ms`; c.setAttribute('stroke-dasharray', `${len} ${C - len}`); }));
    });
  }

  // ---------- key-figures strip on the main page ----------
  function kpi(ctx) {
    const el = document.getElementById('kpi'); if (!el) return;
    const d = compute(ctx);
    const pct = d.cells ? Math.round((d.cov.certified / d.cells) * 100) : 0;
    const almmTotal = d.caps.reduce((a, x) => a + x.value, 0), notEnlisted = d.caps.filter((x) => !x.value).map((x) => x.label);
    const due = d.days != null && d.days <= 30;
    const card = (id, title, num, ring, foot, flag) => `<button type="button" class="kc${flag ? ' is-due' : ''}" data-open="${id}" aria-haspopup="dialog"><span class="kt">${esc(title)}</span><span class="kb"><span class="kn">${num}</span>${ring}</span><span class="kf">${foot}</span></button>`;
    const cards = [
      card('boms', 'Certified BIS BOMs', counter('boms', ctx.boms.length), donut(d.secs.map((x) => ({ ...x })), { size: 62, stroke: 9 }),
        esc(d.secs.map((x) => `${x.label} ${x.value}`).join(' · ') || 'None for this selection')),
      card('cov', 'Certification coverage', counter('cov', pct, '%'), gauge(d.cov.certified, d.cells, { size: 62, stroke: 9, label: `${d.cov.certified} of ${d.cells} certified` }),
        `${d.cov.certified} of ${d.cells} held${d.cov.planned ? ` · <em>${d.cov.planned} planned</em>` : ''}`),
      card('almm', 'ALMM enlisted', `${counter('almm', almmTotal)}<small> MW</small>`, donut(d.caps.map((x) => ({ ...x })), { size: 62, stroke: 9, unit: ' MW' }),
        notEnlisted.length ? `<em>${esc(notEnlisted.join(', '))} not enlisted</em>` : 'Every section enlisted', notEnlisted.length > 0),
      card('bee', 'BEE ratings valid for', d.days != null ? `${counter('bee', Math.max(0, d.days))}<small> days</small>` : '–', donut(d.stars.map((x) => ({ ...x })), { size: 62, stroke: 9, center: d.ratings.length }),
        d.until ? `${due ? '<em>Renewal due</em> · ' : ''}${plural(d.ratings.length, 'model')} · till ${esc(dateIN(d.until))}` : 'No validity date', due),
      card('cells', 'Cell suppliers', counter('cells', d.suppliers.length), donut(fold(d.suppliers, 4), { size: 62, stroke: 9 }),
        esc(d.suppliers.slice(0, 2).map((x) => `${x.label} ${x.value}`).join(' · ') || '–')),
      card('power', 'Top BIS-certified power', `${counter('power', d.bisMax)}<small> W</small>`, gauge(d.bisMax, d.iecMax, { size: 68, stroke: 9, half: true, label: `BIS up to ${d.bisMax} W of IEC 61215's ${d.iecMax} W` }),
        d.iecMax > d.bisMax ? `IEC 61215 goes to ${d.iecMax} W · <em>+${d.iecMax - d.bisMax} W not yet in BIS</em>` : `IEC 61215 up to ${d.iecMax} W`),
    ].join('');
    el.className = `ix kpi${hidden ? ' off' : ''}`;
    el.innerHTML = `<div class="kpi-h"><h3>Key figures</h3><span class="live" title="Recounted from the workbook on every sync"><i></i>Live</span><span class="sp"></span>
      <button type="button" class="rowbtn" data-open="all"${hidden ? ' hidden' : ''}>Open full insights</button><button type="button" class="rowbtn kpi-hide" aria-expanded="${!hidden}">${hidden ? 'Show key figures' : 'Hide'}</button></div>
      <div class="kpi-row"${hidden ? ' hidden' : ''}>${cards}</div>`;
    el.querySelector('.kpi-hide').onclick = () => { hidden = !hidden; try { localStorage.setItem('rs-kpi-hidden', hidden ? '1' : '0'); } catch {} kpi(ctx); };
    el.onclick = (e) => { const b = e.target.closest('[data-open]'); if (b) { hideTip(); openInsights(ctx, b.dataset.open, b); } };
    if (!hidden) animate(el);
  }

  // ---------- full insights view ----------
  let back = null, opener = null;
  function closeInsights() {
    if (!back) return;
    back.remove(); back = null; document.body.style.overflow = ''; document.body.classList.remove('ds-open'); hideTip();
    if (opener?.isConnected) opener.focus(); else document.querySelector(`#kpi [data-open]`)?.focus();
  }
  function openInsights(ctx, focus, from) {
    closeInsights(); opener = from || document.activeElement;
    const d = compute(ctx), S = ctx.S;
    const scope = `${S.plant === 'ALL' ? 'All plants' : S.plant} · ${S.cls === 'ALL' ? 'all product classes' : S.cls}`;
    const pct = d.cells ? Math.round((d.cov.certified / d.cells) * 100) : 0;
    const almmTotal = d.caps.reduce((a, x) => a + x.value, 0);
    const panel = (id, title, sub, body, wide) => `<section class="ix-p${wide === 2 ? ' span2' : wide ? ' wide' : ''}" id="ix-${id}"><h3>${esc(title)}</h3><div class="ix-sub">${sub}</div>${body}</section>`;
    const big = (items, opts, unit = '', act = false) => `<div class="ix-donut">${donut(items, { size: 128, stroke: 17, unit, ...opts })}${legend(items, unit, act)}</div>`;
    const secItems = d.secs.map((x) => ({ ...x })), capItems = d.caps.map((x) => ({ ...x })), starItems = d.stars.map((x) => ({ ...x }));
    const supItems = fold(d.suppliers, 5), encItems = fold(d.encaps, 4);
    // coverage: one gauge per plant · class; click to filter the dashboard
    const covBody = d.perCol.length ? `<div class="ix-gauges">${d.perCol.map(({ c, st }) => { const n = st.certified.length, t = n + st.planned.length + st.none.length; const on = S.plant === c.plant && S.cls === c.cls; return `<button type="button" class="ix-g${on ? ' on' : ''}" aria-pressed="${on}" data-filter="${esc(c.plant)}|${esc(c.cls)}" data-tt="${tt([`${c.plant} · ${c.cls}: ${n} of ${t} certified`, st.planned.length ? `Planned: ${st.planned.join(', ')}` : '', st.none.length ? `Not held: ${st.none.join(', ')}` : ''])}">${gauge(n, t, { size: 84, stroke: 10, center: `${n}/${t}` })}<span class="gl">${esc(c.plant)} · ${esc(c.cls)}</span>${st.planned.length ? `<em>${st.planned.length} planned</em>` : st.none.length ? `<em class="muted">${st.none.length} not held</em>` : '<em class="muted">All held</em>'}</button>`; }).join('')}</div>` : '<div class="ix-empty">Nothing to show for the current filters.</div>';
    // power windows: IEC band behind the BIS bar
    let pw = '<div class="ix-empty">No power ranges in the certification sheet.</div>';
    if (d.fam.length) {
      const lo = Math.floor((Math.min(...d.fam.flatMap((f) => [f.b?.lo, f.i?.lo].filter(Boolean))) - 10) / 50) * 50;
      const hi = Math.ceil(Math.max(...d.fam.flatMap((f) => [f.b?.hi, f.i?.hi].filter(Boolean))) / 50) * 50;
      const P = (w) => (((w - lo) / (hi - lo)) * 100).toFixed(2), span = (r) => `left:${P(r.lo)}%;width:${(P(r.hi) - P(r.lo)).toFixed(2)}%`;
      const ticks = []; for (let w = lo; w <= hi; w += 50) ticks.push(w);
      pw = `<div class="pw">${d.fam.map((f) => { const g = f.b && f.i ? f.i.hi - f.b.hi : 0; return `<div class="pw-row" tabindex="0" data-tt="${tt([`${f.n}x · ${f.cl}`, f.b ? `BIS: ${f.b.lo}–${f.b.hi} W` : 'Not in BIS scope', f.i ? `IEC 61215: ${f.i.lo}–${f.i.hi} W` : 'Not in IEC 61215 scope', g > 0 ? `IEC goes ${g} W higher than BIS` : ''])}"><span class="pw-l"><b>${f.n}x</b> ${esc(f.cl)}</span><span class="pw-t">${ticks.map((w) => `<i class="g${w % 100 ? ' odd' : ''}" style="left:${P(w)}%"></i>`).join('')}${f.i ? `<span class="pw-i" style="${span(f.i)}"></span>` : ''}${f.b ? `<span class="pw-b" style="${span(f.b)}"></span>` : ''}</span><span class="pw-v">${f.b ? `${f.b.lo}–${f.b.hi} W` : '<span class="muted">Not in BIS</span>'}${g > 0 ? ` <em>+${g} W in IEC</em>` : ''}</span></div>`; }).join('')}
        <div class="pw-row pw-axis" aria-hidden="true"><span></span><span class="pw-t">${ticks.map((w) => `<span class="tk${w % 100 ? ' odd' : ''}" style="left:${P(w)}%">${w} W</span>`).join('')}</span><span></span></div></div>
        <ul class="ix-leg inline"><li><i style="background:#0077B3"></i><span>BIS window</span></li><li><i style="background:#5FC2EE"></i><span>IEC 61215 window</span></li></ul>`;
    }
    // approved makers per part, fewest first; single-source parts flagged
    const mmax = Math.max(1, ...d.depth.map((x) => x.value));
    const depth = d.depth.length ? `<div class="ix-bars">${d.depth.slice(0, 10).map((x) => `<div class="ix-bar" tabindex="0" data-tt="${tt([plural(x.value, 'approved maker'), x.label, x.detail])}"><span class="l">${esc(x.label)}</span><span class="t"><span class="f" style="width:calc((100% - 120px) * ${(x.value / mmax).toFixed(4)})"></span><b>${plural(x.value, 'maker')}</b>${x.value === 1 ? '<em class="flag">single source</em>' : ''}</span></div>`).join('')}</div>` : '<div class="ix-empty">Nothing to show for the current filters.</div>';
    const kp = (key, n, suffix, label, flag) => `<div class="ix-k${flag ? ' is-due' : ''}"><b>${counter(key, n, suffix)}</b><span>${label}</span></div>`;
    back = document.createElement('div');
    back.className = 'ds-backdrop ix-backdrop';
    back.innerHTML = `<section class="ds-modal ix ix-modal" role="dialog" aria-modal="true" aria-labelledby="ix-title">
      <header class="ds-head ix-head"><div><h2 id="ix-title">Certification insights</h2><div class="sub">${esc(scope)} · hover or tap a ring, bar or legend row for details</div></div><button class="ds-x" type="button" aria-label="Close"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke-linecap="round"/></svg></button></header>
      <div class="ix-scroll"><div class="ix-kpis">
        ${kp('x-boms', ctx.boms.length, '', 'certified BIS BOMs')}
        ${kp('x-cov', pct, '%', `standards held${d.cov.planned ? ` · ${d.cov.planned} planned` : ''}`)}
        ${kp('x-almm', almmTotal, ' MW', 'ALMM enlisted')}
        ${d.days != null ? kp('x-bee', Math.max(0, d.days), '', 'days left on BEE ratings', d.days <= 30) : ''}
        ${kp('x-cells', d.suppliers.length, '', 'cell suppliers')}
        ${kp('x-pow', d.bisMax, ' W', `top BIS power · IEC ${d.iecMax} W`)}
      </div>
      <div class="ix-body">
        ${panel('boms', 'Certified BIS BOMs', 'By plant and product class', d.secs.length ? big(secItems, { center: ctx.boms.length, sub: 'BOMs' }) : '<div class="ix-empty">No certified BOMs for this selection.</div>')}
        ${panel('cov', 'Certification coverage', `${plural(d.rowsN, 'standard')} per plant · class · click a ring to filter the dashboard`, covBody, 2)}
        ${panel('almm', 'ALMM enlisted capacity', almmTotal ? `${fmtN(almmTotal)} MW across the sections shown` : 'From the ALMM row of the certification sheet', d.almm ? big(capItems, { center: fmtN(almmTotal), sub: 'MW' }, ' MW') : '<div class="ix-empty">No ALMM row in the certification sheet.</div>')}
        ${panel('bee', 'BEE star ratings', d.until ? `${d.days > 0 ? `${plural(d.days, 'day')} left` : 'Expired'} · valid till ${esc(dateIN(d.until))}${d.days <= 30 ? ' · <em class="due">renewal due</em>' : ''}` : 'Models rated per star level', starItems.length ? big(starItems, { center: d.ratings.length, sub: 'models' }) : '<div class="ix-empty">No BEE ratings for this selection.</div>')}
        ${panel('cells', 'Cell suppliers', 'Share of certified BOMs · click a supplier to list its BOMs', d.suppliers.length ? `<div data-sup>${big(supItems, { center: d.suppliers.length, sub: 'suppliers' }, '', true)}</div>` : '<div class="ix-empty">Nothing to show for the current filters.</div>')}
        ${panel('power', 'Certified power windows', 'Power range per module size: the dark bar is the BIS window, the light band behind it the IEC 61215 window', pw, 2)}
        ${panel('enc', 'Encapsulant pairing', 'Front / back material across the BOMs', d.encaps.length ? big(encItems, { center: d.encaps.length, sub: 'pairings' }) : '<div class="ix-empty">Nothing to show for the current filters.</div>')}
        ${panel('depth', 'Approved makers per part', 'Unique makers incl. listed alternates, fewest first', depth, true)}
      </div></div></section>`;
    document.body.appendChild(back); document.body.style.overflow = 'hidden'; document.body.classList.add('ds-open');
    const modal = back.querySelector('.ix-modal');
    back.querySelector('.ds-x').onclick = closeInsights;
    back.addEventListener('mousedown', (e) => { if (e.target === back) closeInsights(); });
    const act = (t) => {
      const f = t.closest('[data-filter]'); if (f) { const [p, c] = f.dataset.filter.split('|'); closeInsights(); ctx.setFilter(p, c); return true; }
      const li = t.closest('[data-sup] .ix-leg li.act'); if (li) { const name = li.querySelector('span').textContent; closeInsights(); ctx.setQuery(name); return true; }
      return false;
    };
    back.addEventListener('click', (e) => act(e.target));
    back.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeInsights(); return; }
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('li.act')) { e.preventDefault(); act(e.target); return; }
      if (e.key === 'Tab') { // keep focus inside the dialog
        const f = [...modal.querySelectorAll('button,[tabindex="0"]')].filter((n) => n.offsetParent);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
        else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
      }
    });
    back.querySelector('.ds-x').focus({ preventScroll: true });
    animate(back);
    if (focus && focus !== 'all') {
      const t = back.querySelector(`#ix-${focus}`);
      if (t) requestAnimationFrame(() => { const sc = back.querySelector('.ix-scroll'); sc.scrollTop = Math.max(0, t.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 16); t.classList.add('flash'); });
    }
  }

  window.RSCharts = { kpi, openInsights };
})();
