// Sign-in log panel: shown only to log viewers (the server decides; others never get the button or the data).
(() => {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const METHOD = { sso: 'Microsoft', password: 'Email + password', screenshot: 'Screenshot attempt' };
  const RESULT = (e) => (e.result === 'signed-in' ? '<span class="chip certified">Signed in</span>' : e.result === 'blocked' ? `<span class="chip planned">Blocked</span><span class="note">${esc(e.reason)}</span>` : `<span class="chip none">Refused</span><span class="note">${esc(e.reason)}</span>`);
  const who = (e) => (e.name && /\s/.test(e.name) ? e.name : e.email.split('@')[0].split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' '));
  const fmtTime = (iso) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(iso));
  const fmtDay = (d) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
  const istToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 4h10a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H9"/><path d="M4 12h10M10 8l4 4-4 4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  let back, st = { preset: 'today', from: null, to: null, today: null, refused: true, data: null, busy: false }, opener = null;

  function mount() {
    const ds = document.getElementById('ds-open');
    const btn = document.createElement('button');
    btn.id = 'lg-open'; btn.type = 'button'; btn.className = 'hbtn lg-btn'; btn.setAttribute('aria-haspopup', 'dialog'); btn.title = 'Sign-in log (only you can see this)';
    btn.innerHTML = `${ICON}<span class="lbl">Sign-in log</span>`;
    (ds?.parentNode || document.querySelector('.topbar')).insertBefore(btn, ds || null);
    btn.addEventListener('click', open);
    back = document.createElement('div');
    back.className = 'ds-backdrop lg-backdrop'; back.hidden = true;
    back.innerHTML = `<section class="ds-modal lg-modal" role="dialog" aria-modal="true" aria-labelledby="lg-title">
      <header class="ds-head"><div><h2 id="lg-title">Sign-in log</h2><div class="sub">Everyone who signed in to the dashboard · only you can see this</div></div>
        <button class="ds-x" type="button" aria-label="Close"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke-linecap="round"/></svg></button></header>
      <div class="lg-controls">
        <div class="seg" id="lg-preset" role="group" aria-label="Time frame">
          <button type="button" data-p="today">Today</button><button type="button" data-p="7">Last 7 days</button><button type="button" data-p="30">Last 30 days</button><button type="button" data-p="custom">Custom</button></div>
        <label class="lg-date">From <input type="date" id="lg-from"></label>
        <label class="lg-date">To <input type="date" id="lg-to"></label>
        <label class="check"><input type="checkbox" id="lg-refused" checked> Show refused attempts</label>
        <span class="spacer"></span>
        <button type="button" class="rowbtn" id="lg-csv">Export CSV</button>
      </div>
      <div class="lg-body" id="lg-body" aria-live="polite"></div>
    </section>`;
    document.body.appendChild(back);
    back.querySelector('.ds-x').onclick = close;
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    back.querySelector('#lg-preset').onclick = (e) => { const p = e.target.closest('button')?.dataset.p; if (!p) return; st.preset = p; if (p !== 'custom') setPreset(p); syncControls(); if (p !== 'custom') load(); else back.querySelector('#lg-from').focus(); };
    back.querySelector('#lg-from').onchange = (e) => { if (e.target.value) { st.from = e.target.value; st.preset = 'custom'; syncControls(); load(); } };
    back.querySelector('#lg-to').onchange = (e) => { if (e.target.value) { st.to = e.target.value; st.preset = 'custom'; syncControls(); load(); } };
    back.querySelector('#lg-refused').onchange = (e) => { st.refused = e.target.checked; render(); };
    back.querySelector('#lg-csv').onclick = exportCsv;
    document.addEventListener('keydown', (e) => {
      if (back.hidden) return;
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      if (e.key === 'Tab') {
        const f = [...back.querySelectorAll('button, input, [href]')].filter((el) => !el.disabled && el.offsetParent);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
        else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
      }
    }, true);
  }
  function setPreset(p) {
    const t = st.today || istToday();
    st.to = t; st.from = p === 'today' ? t : addDays(t, -(Number(p) - 1));
  }
  function syncControls() {
    back.querySelectorAll('#lg-preset button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.p === st.preset)));
    const f = back.querySelector('#lg-from'), t = back.querySelector('#lg-to');
    f.value = st.from || ''; t.value = st.to || '';
    const max = st.today || ''; f.max = max; t.max = max;
    const min = st.data?.startedDay || st.today || ''; f.min = min; t.min = min;
  }
  function open() {
    opener = document.activeElement; back.hidden = false;
    document.body.style.overflow = 'hidden'; document.body.classList.add('ds-open');
    if (!st.from) setPreset('today');
    syncControls(); load();
    setTimeout(() => back.querySelector('.ds-x').focus(), 0);
  }
  function close() {
    back.hidden = true; document.body.style.overflow = ''; document.body.classList.remove('ds-open');
    if (opener?.focus) opener.focus();
  }
  async function load() {
    const body = back.querySelector('#lg-body');
    st.busy = true; body.classList.add('busy');
    if (!st.data) body.innerHTML = '<div class="ds-loading"><div class="spinner"></div>Loading the sign-in log…</div>';
    try {
      const q = new URLSearchParams({ from: st.from, to: st.to });
      const r = await fetch(`/api/admin/signins?${q}`, { credentials: 'same-origin' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(r.status === 404 ? 'The sign-in log opens only when you sign in with Microsoft.' : j.error || `Request failed (${r.status})`);
      st.data = j; st.today = j.today; st.from = j.from; st.to = j.to;
      syncControls(); render();
    } catch (e) { body.innerHTML = `<div class="callout">${esc(e.message)}</div>`; }
    st.busy = false; body.classList.remove('busy');
  }
  const shown = () => (st.data?.events || []).filter((e) => st.refused || e.result !== 'refused');
  function render() {
    const body = back.querySelector('#lg-body'), d = st.data; if (!d) return;
    const all = d.events, ok = all.filter((e) => e.result === 'signed-in'), refused = all.filter((e) => e.result === 'refused'), shots = all.filter((e) => e.result === 'blocked');
    const people = new Map();
    for (const e of ok) { const p = people.get(e.email) || { email: e.email, name: e.name, n: 0, last: e.at, methods: new Set() }; p.n++; if (e.at > p.last) p.last = e.at; if (e.name && e.name !== e.email.split('@')[0]) p.name = e.name; p.methods.add(METHOD[e.method] || e.method); people.set(e.email, p); }
    const range = d.from === d.to ? fmtDay(d.from) : `${fmtDay(d.from)} – ${fmtDay(d.to)}`;
    const rows = shown();
    body.innerHTML = `
      <div class="lg-stats">
        <div class="bt-stat"><div class="v">${ok.length}</div><div class="l">${ok.length === 1 ? 'sign-in' : 'sign-ins'}</div></div>
        <div class="bt-stat"><div class="v">${people.size}</div><div class="l">${people.size === 1 ? 'person' : 'people'}</div></div>
        <div class="bt-stat"><div class="v">${refused.length}</div><div class="l">refused ${refused.length === 1 ? 'attempt' : 'attempts'}</div></div>
        <div class="bt-stat"><div class="v">${shots.length}</div><div class="l">screenshot ${shots.length === 1 ? 'attempt' : 'attempts'} blocked</div></div>
        <div class="lg-range">${esc(range)}<span>${d.startedDay ? `Recording since ${esc(fmtDay(d.startedDay))}` : 'Recording starts with the next sign-in'}</span></div>
      </div>
      ${people.size ? `<h3 class="lg-h">People who signed in</h3>
      <div class="tbl-wrap"><table><thead><tr><th>Person</th><th>Sign-ins</th><th>Last sign-in (IST)</th><th>Signed in with</th></tr></thead><tbody>
        ${[...people.values()].sort((a, b) => b.last.localeCompare(a.last)).map((p) => `<tr><td><b>${esc(who(p))}</b><span class="spec">${esc(p.email)}</span></td><td>${p.n}</td><td class="nowrap">${esc(fmtTime(p.last))}</td><td>${esc([...p.methods].join(', '))}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
      <h3 class="lg-h">Every sign-in${st.refused ? ', refused attempt' : ''} and blocked screenshot</h3>
      ${rows.length ? `<div class="tbl-wrap"><table><thead><tr><th>Time (IST)</th><th>Person</th><th>Method</th><th>Result</th><th>Device</th></tr></thead><tbody>
        ${rows.map((e) => `<tr><td class="nowrap">${esc(fmtTime(e.at))}</td><td><b>${esc(who(e))}</b><span class="spec">${esc(e.email)}</span></td><td>${esc(METHOD[e.method] || e.method)}</td>
          <td>${RESULT(e)}</td><td>${esc(e.device)}</td></tr>`).join('')}
      </tbody></table></div>` : `<div class="empty card">No ${st.refused ? 'sign-ins or refused attempts' : 'sign-ins'} for ${esc(range)}.</div>`}`;
  }
  function exportCsv() {
    const rows = shown(); if (!st.data) return;
    const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const lines = [['Time (IST)', 'Name', 'Email', 'Method', 'Result', 'Reason', 'Device'], ...rows.map((e) => [fmtTime(e.at), who(e), e.email, METHOD[e.method] || e.method, e.result === 'signed-in' ? 'Signed in' : e.result === 'blocked' ? 'Blocked' : 'Refused', e.reason, e.device])];
    const blob = new Blob([decodeURIComponent('%EF%BB%BF') + lines.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `Sign-in log ${st.data.from} to ${st.data.to}.csv` });
    document.body.appendChild(a); a.click(); a.remove();
  }

  const start = () => { if (window.RS?.user?.canViewLog && !document.getElementById('lg-open')) mount(); };
  document.addEventListener('rs:ready', start);
  if (window.RS) start();
})();
