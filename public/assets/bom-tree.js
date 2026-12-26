/* BOM tree: a pop-out that branches a section (plant · class, a cell source, or the
   current filter) out into the cell sources and BIS BOMs certified today. Clicking a
   cell source branches out its BOMs and opens a collapsible list of them, one by one,
   with every part as enlisted. Charts beside it follow the selection. */
(() => {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const COMP_ORDER = ['cell', 'encapsulant', 'frontGlass', 'rearGlass', 'interconnect', 'busbar', 'junctionBox', 'jbCable', 'jbConnector', 'diode', 'potting', 'sealant', 'frame', 'solder', 'flux', 'tape'];
  const RM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  // ---------- data helpers ----------
  const MATS = ['EVA', 'POE', 'EPE'];
  const encOf = (b) => {
    const e = b.components.encapsulant, f = e?.layers?.front?.material || null, k = e?.layers?.back?.material || null;
    return { front: f, back: k, label: e?.summary || (f || k ? `${f || '?'} / ${k || '?'}` : 'Encapsulant not stated') };
  };
  const cellOf = (b) => `${b.cell.supplier} · ${b.cell.model}`;
  const secOf = (b) => `${b.plant} · ${b.productClass}`;
  const byId = (a, b) => a.id.localeCompare(b.id, undefined, { numeric: true });
  const DIM = { section: { key: secOf, word: 'plant · class' }, cell: { key: cellOf, word: 'cell source' }, encap: { key: (b) => encOf(b).label, word: 'encapsulant pairing' } };

  // ---------- tree model ----------
  let T = null, seq = 0;
  const COL = 252, W = 220, H = 46, R = 54, IND = 16, PAD = 14, STAG = 170, DUR = 440;
  const ease = (k) => 1 - Math.pow(1 - k, 3);
  const lerp = (a, b, k) => a + (b - a) * k;
  function mk(o) { const n = { id: 'n' + (++seq), children: null, expanded: false, ...o }; T.nodes.set(n.id, n); return n; }
  function buildTree() {
    T.nodes = new Map();
    const { boms, title, cellRoot } = T.opts;
    const dims = cellRoot ? ['section'].filter((d) => new Set(boms.map(DIM[d].key)).size > 1)
      : [...['section'].filter((d) => new Set(boms.map(DIM[d].key)).size > 1), 'cell'];
    const root = mk({ kind: 'root', label: title, sub: plural(boms.length, 'certified BOM'), expanded: true, parent: null, boms });
    const group = (list, parent, di) => {
      if (di >= dims.length) { parent.children = list.slice().sort(byId).map((b) => mk({ kind: 'bom', bom: b, label: b.id, sub: encOf(b).label, title: `${b.id} · ${cellOf(b)} · ${encOf(b).label}`, parent })); return; }
      const m = new Map();
      for (const b of list) { const k = DIM[dims[di]].key(b); if (!m.has(k)) m.set(k, []); m.get(k).push(b); }
      parent.children = [...m.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([k, bs]) => {
        const n = mk({ kind: dims[di], label: k, sub: plural(bs.length, 'certified BOM'), parent, expanded: dims[di] !== 'cell', boms: bs });
        group(bs, n, di + 1); return n;
      });
    };
    group(boms, root, 0);
    T.root = root; T.dims = dims; T.sel = null; T.win = null;
  }
  const expandable = (n) => n.kind === 'section' || n.kind === 'cell';
  const clickable = (n) => expandable(n) || n.kind === 'bom';

  // ---------- layout ----------
  function layout() {
    const vis = [], pos = new Map();
    const walk = (n, d) => { n.depth = d; vis.push(n); if (n.expanded && n.children) n.children.forEach((c) => walk(c, d + 1)); };
    walk(T.root, 0);
    let width, height;
    if (T.mode === 'h') {
      let row = 0, maxD = 0;
      const place = (n) => {
        maxD = Math.max(maxD, n.depth);
        const kids = n.expanded && n.children?.length ? n.children : null; let y;
        if (!kids) y = row++ * R; else { kids.forEach(place); y = (pos.get(kids[0].id).y + pos.get(kids[kids.length - 1].id).y) / 2; }
        pos.set(n.id, { x: PAD + n.depth * COL, y: PAD + y, w: W });
      };
      place(T.root);
      width = PAD * 2 + maxD * COL + W; height = PAD * 2 + Math.max(1, row) * R - (R - H);
    } else {
      const cw = Math.max(260, T.wrap.clientWidth - 16);
      vis.forEach((n, i) => pos.set(n.id, { x: 4 + n.depth * IND, y: PAD + i * R, w: cw - 8 - n.depth * IND }));
      width = cw; height = PAD * 2 + vis.length * R - (R - H);
    }
    return { vis, pos, width, height };
  }

  // ---------- render + animate ----------
  const CARET = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="v" d="M8 4v8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const LIST = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 4.5h8M5 8h8M5 11.5h8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="2.6" cy="4.5" r="1" fill="currentColor"/><circle cx="2.6" cy="8" r="1" fill="currentColor"/><circle cx="2.6" cy="11.5" r="1" fill="currentColor"/></svg>';
  function nodeEl(n) {
    const btn = clickable(n);
    const el = document.createElement(btn ? 'button' : 'div');
    el.className = `bt-node k-${n.kind}`; el.dataset.id = n.id; el.style.zIndex = String(50 - n.depth);
    el.innerHTML = `<span class="t"></span><span class="s"></span>${expandable(n) ? `<span class="cv">${CARET}</span>` : n.kind === 'bom' ? `<span class="cv">${LIST}</span>` : ''}`;
    if (btn) el.type = 'button';
    el.querySelector('.t').textContent = n.label; el.querySelector('.s').textContent = n.sub || '';
    if (n.title) el.title = n.title;
    return el;
  }
  function syncEl(el, n) {
    if (expandable(n)) {
      el.setAttribute('aria-expanded', String(!!n.expanded));
      el.setAttribute('aria-label', `${n.label}, ${n.sub}. ${n.expanded ? 'Close branch' : n.kind === 'cell' ? 'Open branch and list its BOMs' : 'Open branch'}`);
    } else if (n.kind === 'bom') el.setAttribute('aria-label', `${n.label}, ${n.sub}. Show its parts in the list`);
    el.classList.toggle('sel', T.sel === n || (n.kind === 'bom' && !!T.win && T.win.focus === n.bom));
    el.removeAttribute('tabindex');
  }
  function apply(anchorDepth = 0, baseDelay = 0) {
    const L = layout(), now = performance.now(), rm = RM();
    const visIds = new Set(L.vis.map((n) => n.id));
    for (const n of L.vis) {
      const to = { ...L.pos.get(n.id), o: 1 };
      let el = T.els.get(n.id);
      if (!el) {
        el = nodeEl(n); T.els.set(n.id, el); T.canvas.appendChild(el);
        const pt = n.parent ? L.pos.get(n.parent.id) : null;
        const from = pt ? { x: pt.x + (T.mode === 'h' ? COL * 0.3 : IND), y: pt.y, w: to.w, o: 0 } : { ...to, o: 0 };
        el._a = { from, to, start: now + (rm ? 0 : baseDelay + Math.max(0, n.depth - anchorDepth - 1) * STAG), cur: { ...from } };
        if (n.parent) { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); T.svg.appendChild(p); T.paths.set(n.id, p); }
      } else el._a = { from: { ...el._a.cur }, to, start: now, cur: { ...el._a.cur } };
      syncEl(el, n);
    }
    for (const [id, el] of T.els) {
      if (visIds.has(id)) continue;
      let a = T.nodes.get(id)?.parent; while (a && !visIds.has(a.id)) a = a.parent;
      const tp = a ? L.pos.get(a.id) : el._a.cur;
      el._a = { from: { ...el._a.cur }, to: { x: tp.x, y: tp.y, w: el._a.cur.w, o: 0 }, start: now, cur: { ...el._a.cur }, leaving: true };
      el.tabIndex = -1;
    }
    T.canvas.style.width = Math.max(L.width, T.canvas.offsetWidth) + 'px';
    T.canvas.style.height = Math.max(L.height, T.canvas.offsetHeight) + 'px';
    T.final = L;
    T.on = new Set();
    let s = (T.win?.focus && L.vis.find((x) => x.kind === 'bom' && x.bom === T.win.focus)) || T.sel;
    while (s) { T.on.add(s.id); s = s.parent; }
    for (const [id, p] of T.paths) p.classList.toggle('on', T.on.has(id));
    if (!T.raf) T.raf = requestAnimationFrame(step);
    return L;
  }
  function step(t) {
    let active = false; const rm = RM();
    for (const [id, el] of T.els) {
      const a = el._a, k = rm ? 1 : Math.min(1, Math.max(0, (t - a.start) / DUR));
      if (k < 1) active = true;
      const e = ease(k);
      a.cur = { x: lerp(a.from.x, a.to.x, e), y: lerp(a.from.y, a.to.y, e), w: lerp(a.from.w, a.to.w, e), o: lerp(a.from.o, a.to.o, e) };
      el.style.transform = `translate(${a.cur.x}px,${a.cur.y}px)`; el.style.width = a.cur.w + 'px'; el.style.opacity = a.cur.o;
      el.style.visibility = a.cur.o < 0.02 ? 'hidden' : '';
      if (a.leaving && k >= 1) { el.remove(); T.els.delete(id); T.paths.get(id)?.remove(); T.paths.delete(id); }
    }
    drawPaths();
    if (active) T.raf = requestAnimationFrame(step);
    else { T.raf = null; T.canvas.style.width = T.final.width + 'px'; T.canvas.style.height = T.final.height + 'px'; }
  }
  function drawPaths() {
    for (const [id, p] of T.paths) {
      const n = T.nodes.get(id), ce = T.els.get(id), pe = n?.parent && T.els.get(n.parent.id);
      if (!ce || !pe) { p.setAttribute('d', ''); continue; }
      const c = ce._a.cur, q = pe._a.cur;
      if (T.mode === 'h') {
        const x1 = q.x + q.w, y1 = q.y + H / 2, x2 = c.x, y2 = c.y + H / 2, mx = x1 + Math.max(12, (x2 - x1) / 2);
        p.setAttribute('d', `M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`);
      } else {
        const x1 = q.x + 10, y1 = q.y + H, y2 = c.y + H / 2, x2 = c.x;
        p.setAttribute('d', y2 - y1 > 8 ? `M${x1} ${y1}V${y2 - 6}Q${x1} ${y2} ${x1 + 6} ${y2}H${x2}` : `M${x1} ${y1}V${y2}H${x2}`);
      }
      p.style.opacity = String(Math.min(c.o, pe._a.cur.o));
    }
  }
  function nodeClick(n) {
    if (n.kind === 'bom') {
      const owner = n.parent.kind === 'cell' ? n.parent : T.root;
      if (owner.kind === 'cell') T.sel = owner;
      openWin(owner, n.bom);
      apply(n.depth); charts(); return;
    }
    n.expanded = !n.expanded;
    if (n.kind === 'cell') {
      if (n.expanded) { T.sel = n; openWin(n, null); }
      else if (T.sel === n) { T.sel = null; closeWin(); }
    } else if (!n.expanded && T.sel) { let a = T.sel.parent; while (a) { if (a === n) { T.sel = null; closeWin(); break; } a = a.parent; } }
    const L = apply(n.depth);
    if (n.expanded && n.children?.length) reveal(n, L);
    charts();
  }
  function reveal(n, L) {
    const w = T.wrap, kids = n.children.map((c) => L.pos.get(c.id)).filter(Boolean); if (!kids.length) return;
    const last = kids[kids.length - 1], first = kids[0], me = L.pos.get(n.id);
    const right = (T.mode === 'h' ? first.x + W : me.x + me.w) + 24, top = Math.min(first.y, me.y) - 12, bottom = last.y + H + 16;
    const opts = { behavior: RM() ? 'auto' : 'smooth' };
    if (right > w.scrollLeft + w.clientWidth) opts.left = right - w.clientWidth;
    if (bottom > w.scrollTop + w.clientHeight) opts.top = Math.min(top, bottom - w.clientHeight); else if (top < w.scrollTop) opts.top = top;
    if ('left' in opts || 'top' in opts) w.scrollTo(opts);
  }

  // ---------- collapsible BOM list for a cell source ----------
  function openWin(node, focusBom) {
    const boms = (node.boms || []).slice().sort(byId);
    const same = T.win && T.win.node === node;
    const focus = focusBom || (same ? T.win.focus : boms[0]) || null;
    const open = same ? T.win.open : new Set();
    if (focus) open.add(focus.id);
    T.win = { node, boms, open, focus, folded: false };
    renderWin(focusBom, !same);
  }
  function closeWin() { T.win = null; T.winSlot.innerHTML = ''; }
  function partRows(b) {
    const keys = [...COMP_ORDER.filter((k) => b.components[k]), ...Object.keys(b.components).filter((k) => !COMP_ORDER.includes(k))];
    return keys.map((k) => {
      const c = b.components[k];
      let main;
      if (k === 'encapsulant' && c.layers) {
        main = ['front', 'back'].map((s) => c.layers[s] ? `<div><span class="lay">${s === 'front' ? 'Front' : 'Back'}</span> <b>${esc(c.layers[s].material || '?')}</b>${c.layers[s].product ? ` · ${esc(c.layers[s].product)}` : ''}</div>` : '').join('') + (c.maker ? `<div class="mk">${esc(c.maker)}</div>` : '');
      } else main = `<div><b>${esc(c.maker || c.spec || '—')}</b></div>${c.maker && c.spec ? `<div class="mk">${esc(c.spec)}</div>` : ''}`;
      const alts = c.alternates?.length ? `<div class="alts"><span class="alts-k">Alternates listed:</span> ${c.alternates.map(esc).join(', ')}</div>` : '';
      return `<tr><th scope="row">${esc(c.label || k)}</th><td>${main}${alts}</td></tr>`;
    }).join('') + b.extras.map((e) => `<tr><th scope="row">${esc(e.label)}</th><td>${esc(e.value)}</td></tr>`).join('');
  }
  function renderWin(scrollTo, toTop) {
    const w = T.win; if (!w) return;
    const isCell = w.node.kind === 'cell' || !!T.opts.cellRoot;
    const title = w.node.kind === 'cell' ? w.node.label : T.opts.title;
    const where = [...new Set(w.boms.map(secOf))].join(', ');
    T.winSlot.innerHTML = `<section class="bt-win${w.folded ? ' folded' : ''}" aria-label="Certified BOMs for ${esc(title)}">
      <header class="bt-win-h">
        <button type="button" class="bt-win-fold" aria-expanded="${!w.folded}" aria-controls="bt-win-body" title="${w.folded ? 'Expand the list' : 'Collapse the list'}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <div class="bt-win-t"><h3>${esc(title)}</h3><div class="sub">${esc(plural(w.boms.length, 'certified BOM'))}${isCell ? ` · ${esc(where)}` : ''}</div></div>
        <button type="button" class="bt-win-x" aria-label="Close the BOM list" title="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>
      </header>
      <div class="bt-win-b" id="bt-win-body"${w.folded ? ' hidden' : ''}>
        <div class="bt-win-tools"><button type="button" class="rowbtn" data-all="open">Expand all</button><button type="button" class="rowbtn" data-all="close">Collapse all</button></div>
        ${w.boms.map((b, i) => {
          const open = w.open.has(b.id), next = w.boms[i + 1];
          return `<div class="bt-acc${open ? ' open' : ''}${w.focus === b ? ' focus' : ''}" data-bom="${esc(b.id)}">
            <button type="button" class="bt-acc-h" aria-expanded="${open}" aria-controls="bt-acc-${i}"><span class="no">${i + 1}</span><span class="id">${esc(b.id)}<small>${esc(secOf(b))} · ${esc(encOf(b).label)}${isCell ? '' : ` · ${esc(cellOf(b))}`}</small></span><svg class="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
            <div class="bt-acc-b" id="bt-acc-${i}"${open ? '' : ' hidden'}><table class="bt-parts"><tbody>${partRows(b)}</tbody></table>
              ${next ? `<button type="button" class="rowbtn bt-next" data-next="${esc(next.id)}">Next BOM: ${esc(next.id)}</button>` : ''}</div></div>`;
        }).join('')}
      </div></section>`;
    if (scrollTo || toTop) {
      const stacked = getComputedStyle(T.back.querySelector('.bt-body')).display === 'block', behavior = RM() ? 'auto' : 'smooth';
      const el = scrollTo && T.winSlot.querySelector(`.bt-acc[data-bom="${CSS.escape(scrollTo.id)}"]`);
      requestAnimationFrame(() => {
        if (el && !(toTop && !stacked && el.offsetTop < T.side.clientHeight - 80)) el.scrollIntoView({ behavior, block: 'start' });
        else if (stacked) T.winSlot.scrollIntoView({ behavior, block: 'start' });
        else T.side.scrollTo({ top: 0, behavior });
      });
    }
  }
  function refocus(id) { T.winSlot.querySelector(`.bt-acc[data-bom="${CSS.escape(id)}"] .bt-acc-h`)?.focus({ preventScroll: true }); }
  function winClick(e) {
    const w = T.win; if (!w) return;
    if (e.target.closest('.bt-win-x')) { if (T.sel?.kind === 'cell') T.sel.expanded = false; T.sel = null; closeWin(); apply(0); charts(); return; }
    if (e.target.closest('.bt-win-fold')) { w.folded = !w.folded; renderWin(); T.winSlot.querySelector('.bt-win-fold')?.focus(); return; }
    const all = e.target.closest('[data-all]'); if (all) { w.open = all.dataset.all === 'open' ? new Set(w.boms.map((b) => b.id)) : new Set(); renderWin(); return; }
    const nx = e.target.closest('.bt-next');
    if (nx) { const cur = nx.closest('.bt-acc').dataset.bom, b = w.boms.find((x) => x.id === nx.dataset.next); w.open.delete(cur); w.open.add(b.id); w.focus = b; renderWin(b); refocus(b.id); apply(0); return; }
    const h = e.target.closest('.bt-acc-h');
    if (h) { const id = h.closest('.bt-acc').dataset.bom, b = w.boms.find((x) => x.id === id); if (w.open.has(id)) w.open.delete(id); else { w.open.add(id); w.focus = b; } renderWin(); refocus(id); apply(0); }
  }

  // ---------- charts ----------
  const RAMP = ['#4FB8E8', '#1A92CF', '#006BA3', '#00405F']; // one hue, light to dark (validated ordinal ramp)
  const RAMP_INK = ['#0B1F2A', '#0B1F2A', '#FFFFFF', '#FFFFFF'];
  function barList(rows, { label, act }) {
    const m = Math.max(1, ...rows.map((r) => r.value));
    return `<div class="bc" aria-label="${esc(label)}">${rows.map((r, i) => `<div class="bc-row${r.hl ? ' hl' : ''}${act ? ' act' : ''}" tabindex="0" data-tip="${i}"${act ? ` data-key="${esc(r.full)}" role="button" aria-label="${esc(r.full)}: ${r.value} certified BOMs. Open in the tree"` : ''}>
      <span class="bc-l" title="${esc(r.full || r.label)}">${esc(r.label)}</span>
      <span class="bc-bar"><span class="bc-fill" style="width:calc((100% - 48px) * ${Math.max(0.015, r.value / m).toFixed(4)});animation-delay:${i * 40}ms"></span><span class="bc-v">${r.value}</span></span></div>`).join('')}</div>
      <table class="sr-only"><caption>${esc(label)}</caption><tbody>${rows.map((r) => `<tr><th>${esc(r.full || r.label)}</th><td>${r.value}</td></tr>`).join('')}</tbody></table>`;
  }
  function charts() {
    const box = T.charts, boms = T.opts.boms;
    T.tips = {};
    if (!boms.length) { box.innerHTML = '<div class="bt-empty">No certified BOMs are listed for this selection, so there is nothing to chart yet.</div>'; return; }
    const selBoms = T.win && T.win.node !== T.root ? T.win.boms : null;
    const dim = T.dims.includes('cell') ? 'cell' : T.dims.includes('section') ? 'section' : 'encap';
    const g = new Map(); for (const b of boms) { const k = DIM[dim].key(b); if (!g.has(k)) g.set(k, []); g.get(k).push(b); }
    const hlKeys = new Set((selBoms || []).map(DIM[dim].key));
    const r1 = [...g.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([k, bs]) => ({
      label: dim === 'cell' ? k.replace(/\s·\s/, ' ') : k, full: k, value: bs.length, hl: hlKeys.has(k),
      tip: [plural(bs.length, 'certified BOM'), k, bs.map((b) => b.id).join(', ')],
    }));
    T.tips.c1 = r1.map((r) => r.tip);
    const mats = MATS.filter((m) => boms.some((b) => encOf(b).front === m || encOf(b).back === m));
    const unstated = boms.filter((b) => !mats.includes(encOf(b).front) || !mats.includes(encOf(b).back)).length;
    const cnt = (f, k) => boms.filter((b) => encOf(b).front === f && encOf(b).back === k);
    const maxC = Math.max(1, ...mats.flatMap((f) => mats.map((k) => cnt(f, k).length)));
    const stepOf = (v) => Math.max(0, Math.min(3, Math.ceil((v * 4) / maxC) - 1));
    const ranges = [0, 1, 2, 3].map((s) => { const lo = Math.floor((s * maxC) / 4) + 1, hi = Math.floor(((s + 1) * maxC) / 4); return lo > hi ? null : lo === hi ? `${lo}` : `${lo}–${hi}`; });
    const selPairs = new Set((selBoms || []).map((b) => `${encOf(b).front}|${encOf(b).back}`));
    T.tips.c2 = {};
    const grid = mats.length ? `<div class="hm" style="--n:${mats.length}" role="img" aria-label="Certified BOMs by front and back encapsulant">
      <span class="corner">Front ↓ · Back →</span>${mats.map((m) => `<span class="hd">${m}</span>`).join('')}
      ${mats.map((f) => `<span class="rh">${f}</span>${mats.map((k) => {
        const bs = cnt(f, k), v = bs.length, key = `${f}|${k}`; T.tips.c2[key] = [plural(v, 'certified BOM'), `${f} front · ${k} back`, v ? bs.map((b) => b.id).join(', ') : 'No certified BOM uses this pairing'];
        const s = v ? stepOf(v) : -1, hl = selPairs.has(key);
        return `<span class="c${v ? '' : ' z'}${hl ? ' hl' : ''}" tabindex="0" data-hm="${key}" style="${v ? `background:${RAMP[s]};color:${RAMP_INK[s]}` : ''}">${v || '–'}</span>`;
      }).join('')}`).join('')}</div>
      <div class="hm-legend"><span>BOMs</span>${ranges.map((t, s) => (t ? `<span><i style="background:${RAMP[s]}"></i>${t}</span>` : '')).join('')}<span><i class="z"></i>none</span>${selBoms ? '<span><i class="ring"></i>used by the open cell</span>' : ''}</div>
      <table class="sr-only"><caption>Certified BOMs by front and back encapsulant</caption><thead><tr><th>Front \\ Back</th>${mats.map((m) => `<th>${m}</th>`).join('')}</tr></thead><tbody>${mats.map((f) => `<tr><th>${f}</th>${mats.map((k) => `<td>${cnt(f, k).length}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<div class="bt-empty">Encapsulant materials are not stated for these BOMs.</div>';
    box.innerHTML = `
      <section class="bt-chart"><h3>Certified BOMs by ${DIM[dim].word}</h3><div class="sub">${dim === 'cell' ? 'Click a bar to open that cell source' : 'Hover or focus a bar for the BOM list'}</div><div data-c="c1">${barList(r1, { label: `Certified BOMs by ${DIM[dim].word}`, act: dim === 'cell' })}</div></section>
      <section class="bt-chart"><h3>Encapsulant pairing</h3><div class="sub">Certified BOMs for each front and back material${unstated ? ` · ${plural(unstated, 'BOM')} not stated` : ''}</div>${grid}</section>`;
  }
  function showTip(target, lines, x, y) {
    const tip = T.tip; tip.replaceChildren();
    const b = document.createElement('b'); b.textContent = lines[0]; tip.appendChild(b);
    lines.slice(1).forEach((l) => { const s = document.createElement('span'); s.textContent = l; tip.appendChild(s); });
    tip.hidden = false;
    const r = target.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    const px = x ?? r.left + r.width / 2, py = y ?? r.top;
    tip.style.left = Math.max(8, Math.min(innerWidth - tw - 8, px - tw / 2)) + 'px';
    tip.style.top = (py - th - 12 < 8 ? py + 22 : py - th - 12) + 'px';
  }
  function tipFor(el) {
    const row = el.closest('[data-tip]'), cell = el.closest('[data-hm]');
    if (row) { const c = row.closest('[data-c]')?.dataset.c; return T.tips[c]?.[+row.dataset.tip]; }
    if (cell) return T.tips.c2?.[cell.dataset.hm];
    return null;
  }
  function openCellByKey(key) {
    const n = [...T.nodes.values()].find((x) => x.kind === 'cell' && x.label === key);
    if (!n) return;
    let a = n.parent; while (a) { a.expanded = true; a = a.parent; }
    if (!n.expanded) nodeClick(n); else { T.sel = n; openWin(n, null); apply(0); charts(); }
  }

  // ---------- dialog ----------
  function close() {
    if (!T) return;
    cancelAnimationFrame(T.raf); removeEventListener('resize', T.onResize); document.removeEventListener('keydown', T.onKey, true);
    T.back.remove(); document.body.classList.remove('bt-open');
    const op = T.opener; T = null; if (op && document.contains(op)) op.focus();
  }
  function open(opts) {
    if (T) close();
    const back = document.createElement('div');
    back.className = 'bt-backdrop';
    back.innerHTML = `<section class="bt-modal" role="dialog" aria-modal="true" aria-labelledby="bt-title">
      <header class="bt-head"><div class="bt-ttl"><h2 id="bt-title"></h2><div class="sub"></div></div><div class="bt-badge">${opts.badgeHtml || ''}</div><button class="ds-x bt-x" type="button" aria-label="Close">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke-linecap="round"/></svg></button></header>
      <div class="bt-stats"></div>
      <div class="bt-body">
        <div class="bt-treepane"><div class="bt-tree-h"><h3>Certified BOM tree</h3><span class="sub">${opts.cellRoot ? 'Click a BOM to show its parts in the list.' : 'Click a cell source to branch out its BOMs and list them one by one.'}</span><span class="spacer"></span><button class="rowbtn bt-reset" type="button">Reset tree</button></div>
          <div class="bt-wrap"><div class="bt-canvas"><svg class="bt-links" aria-hidden="true"></svg></div></div></div>
        <aside class="bt-side" aria-label="BOM list and charts"><div class="bt-winslot"></div><div class="bt-charts"></div></aside>
      </div>
      <footer class="bt-actions">${opts.onFilter ? `<button class="btn bt-filter" type="button">${esc(opts.filterLabel || 'Show these BOMs in the dashboard')}</button>` : ''}<button class="btn btn-primary bt-done" type="button">Close</button></footer>
    </section><div class="bt-tip" role="tooltip" hidden></div>`;
    document.body.appendChild(back); document.body.classList.add('bt-open');
    T = { opts, back, opener: opts.opener || document.activeElement, els: new Map(), paths: new Map(), raf: null,
      canvas: back.querySelector('.bt-canvas'), svg: back.querySelector('.bt-links'), wrap: back.querySelector('.bt-wrap'), side: back.querySelector('.bt-side'),
      winSlot: back.querySelector('.bt-winslot'), charts: back.querySelector('.bt-charts'), tip: back.querySelector('.bt-tip') };
    back.querySelector('#bt-title').textContent = opts.title;
    back.querySelector('.bt-ttl .sub').textContent = opts.subtitle || '';
    const boms = opts.boms, nCells = new Set(boms.map(cellOf)).size, nEnc = new Set(boms.map((b) => encOf(b).label)).size, nSec = new Set(boms.map(secOf)).size;
    const stats = [[boms.length, boms.length === 1 ? 'certified BOM' : 'certified BOMs'], opts.cellRoot ? [nSec, nSec === 1 ? 'plant · class' : 'plant · class sections'] : [nCells, nCells === 1 ? 'cell source' : 'cell sources'], [nEnc, nEnc === 1 ? 'encapsulant pairing' : 'encapsulant pairings']];
    back.querySelector('.bt-stats').innerHTML = stats.map(([v, l]) => `<div class="bt-stat"><div class="v">${esc(v)}</div><div class="l">${esc(l)}</div></div>`).join('');
    T.mode = T.wrap.clientWidth < 620 ? 'v' : 'h';
    buildTree();
    if (!boms.length) T.wrap.insertAdjacentHTML('beforeend', '<div class="bt-empty">No certified BOMs are listed for this selection in the BOM sheet.</div>');

    // events
    T.canvas.addEventListener('click', (e) => { const el = e.target.closest('button.bt-node'); if (el) { const n = T.nodes.get(el.dataset.id); if (n) nodeClick(n); } });
    T.winSlot.addEventListener('click', winClick);
    back.querySelector('.bt-reset').onclick = () => { for (const el of T.els.values()) el.remove(); for (const p of T.paths.values()) p.remove(); T.els.clear(); T.paths.clear(); T.canvas.style.width = T.canvas.style.height = '0px'; buildTree(); closeWin(); if (opts.cellRoot && boms.length) openWin(T.root, null); apply(0); charts(); T.wrap.scrollTo({ left: 0, top: 0 }); };
    back.querySelector('.bt-x').onclick = close; back.querySelector('.bt-done').onclick = close;
    const f = back.querySelector('.bt-filter'); if (f) f.onclick = () => { const cb = opts.onFilter; close(); cb(); };
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    const ch = T.charts;
    ch.addEventListener('pointermove', (e) => { const l = tipFor(e.target); if (l) showTip(e.target, l, e.clientX, e.clientY); else T.tip.hidden = true; });
    ch.addEventListener('pointerleave', () => { T.tip.hidden = true; });
    ch.addEventListener('focusin', (e) => { const l = tipFor(e.target); if (l) showTip(e.target, l); });
    ch.addEventListener('focusout', () => { T.tip.hidden = true; });
    ch.addEventListener('click', (e) => { const r = e.target.closest('.bc-row.act'); if (r) { T.tip.hidden = true; openCellByKey(r.dataset.key); } });
    ch.addEventListener('keydown', (e) => { const r = e.target.closest('.bc-row.act'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openCellByKey(r.dataset.key); } });
    T.onKey = (e) => {
      if (!T) return;
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key === 'Tab') {
        const f = [...back.querySelectorAll('button:not([tabindex="-1"]),[tabindex="0"]')].filter((x) => x.offsetParent !== null && x.style.visibility !== 'hidden');
        if (!f.length) return; const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', T.onKey, true);
    let rt; T.onResize = () => { clearTimeout(rt); rt = setTimeout(() => { if (!T) return; const m = T.wrap.clientWidth < 620 ? 'v' : 'h'; if (m !== T.mode || m === 'v') { T.mode = m; apply(0); } }, 150); };
    addEventListener('resize', T.onResize);

    if (opts.cellRoot && boms.length) openWin(T.root, null);
    const L0 = apply(0, RM() ? 0 : 160);
    const rp = L0.pos.get(T.root.id); if (T.mode === 'h' && rp) T.wrap.scrollTop = Math.max(0, rp.y + H / 2 - T.wrap.clientHeight / 2);
    charts();
    back.querySelector('.bt-x').focus();
  }

  window.BomTree = { open, close };
})();
