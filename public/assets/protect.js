// View protection for non-admins: a screenshot shield, a personal watermark across every screen (so any copy shows who
// took it and when), and no printing, saving, copying or right-click. Admins see the dashboard without any of this.
// The shield hides the dashboard behind a solid cover the moment a screenshot key or shortcut is pressed (Print Screen,
// Win+Shift+S, Cmd+Shift+3/4/5) and whenever this window isn't the active one, so desktop screenshot tools capture the
// cover instead of the data; attempts are recorded in the sign-in log. A web page cannot stop phone screenshots,
// photos of the screen or screen-recording software.
(() => {
  'use strict';
  const nameOf = (u) => (u.name && /\s/.test(u.name) ? u.name : u.email.split('@')[0].split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' '));
  const stamp = () => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date()) + ' IST';
  const xml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
  const editable = (el) => !!el?.closest?.('input, textarea, [contenteditable="true"]');

  function tile(user) {
    const l1 = `${nameOf(user)} · ${user.email}`, l2 = stamp();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="240"><g transform="rotate(-22 230 120)" font-family="Segoe UI, system-ui, Arial, sans-serif" fill="#0F2233" fill-opacity="0.11" text-anchor="middle"><text x="230" y="112" font-size="15" font-weight="600">${xml(l1)}</text><text x="230" y="134" font-size="13">${xml(l2)}</text></g></svg>`;
    return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
  }
  function toast(text) {
    let t = document.getElementById('pv-toast');
    if (!t) { t = document.createElement('div'); t.id = 'pv-toast'; t.className = 'pv-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = text; t.classList.add('on');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2600);
  }

  // ---- screenshot shield ----
  const SHIELD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6l7-3z"/><path d="M9.5 12l1.8 1.8 3.4-3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function shield() {
    const el = document.createElement('div');
    el.id = 'pv-shield'; el.className = 'pv-shield'; el.setAttribute('role', 'alert'); el.setAttribute('aria-live', 'assertive');
    el.innerHTML = `<div class="pv-card">${SHIELD_ICON}<b></b><span></span></div>`;
    document.body.appendChild(el);
    let reasons = new Set(), holdUntil = 0, timer = null;
    const MSG = {
      away: ['Dashboard hidden', 'The dashboard is covered while this window isn\'t active. Click here or return to this window to keep viewing.'],
      shot: ['Screenshots aren\'t allowed', 'Screenshots of this dashboard are blocked and this attempt has been recorded. Ask an admin if you need a copy.'],
    };
    const paint = () => {
      const on = reasons.size > 0 || Date.now() < holdUntil;
      const key = Date.now() < holdUntil || reasons.has('shot') ? 'shot' : 'away';
      el.querySelector('b').textContent = MSG[key][0]; el.querySelector('span').textContent = MSG[key][1];
      el.classList.toggle('on', on); document.body.classList.toggle('pv-shielded', on);
    };
    const set = (r, on) => { on ? reasons.add(r) : reasons.delete(r); paint(); };
    const hold = (ms) => { holdUntil = Math.max(holdUntil, Date.now() + ms); paint(); clearTimeout(timer); timer = setTimeout(paint, ms + 30); };
    return { set, hold };
  }
  let lastReport = 0;
  function report(how) {
    if (Date.now() - lastReport < 15000) return; lastReport = Date.now();
    fetch('/api/activity/screenshot', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ how }), keepalive: true }).catch(() => {});
  }
  function guardScreenshots() {
    const sh = shield();
    // Print Screen (alone, with Alt or with Win): cover at once, wipe the captured image from the clipboard, record it.
    const wipe = () => { try { navigator.clipboard?.writeText?.(' ').catch(() => {}); } catch {} };
    const isShortcut = (e) => (e.metaKey && e.shiftKey) || (e.key === 'Meta' && e.shiftKey) || (e.key === 'Shift' && e.metaKey) || (e.metaKey && e.altKey && /^(r|printscreen)$/i.test(e.key));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen') { sh.hold(4000); report('printscreen'); return; }
      if (isShortcut(e)) { sh.set('keys', true); sh.hold(2500); report('shortcut'); }   // Win+Shift+S, Cmd+Shift+3/4/5
      else if (e.key === 'Meta') sh.set('keys', true);                                   // Win / Cmd held: cover early, before the combo completes
    }, true);
    document.addEventListener('keyup', (e) => {
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen') { wipe(); sh.hold(4000); }
      if (e.key === 'Meta' || !e.metaKey) sh.set('keys', false);
    }, true);
    // Window not active (snipping overlays, other apps, app switcher on phones): cover until the person comes back.
    addEventListener('blur', () => sh.set('away', true));
    addEventListener('focus', () => sh.set('away', false));
    document.addEventListener('visibilitychange', () => sh.set('away', document.visibilityState !== 'visible' || !document.hasFocus()));
    document.addEventListener('pointerdown', () => { if (document.hasFocus()) sh.set('away', false); }, true);
    if (!document.hasFocus()) sh.set('away', true);
  }

  function protect(user) {
    document.body.classList.add('pv-on');
    guardScreenshots();
    // 1. personal watermark, above everything (pop-outs and the Ask Agent panel included), never blocking clicks
    let wm;
    const paint = () => { wm.style.backgroundImage = tile(user); };
    const place = () => {
      wm = document.getElementById('pv-wm') || Object.assign(document.createElement('div'), { id: 'pv-wm', className: 'pv-wm' });
      wm.setAttribute('aria-hidden', 'true');
      if (!wm.isConnected) document.body.appendChild(wm);
      paint();
    };
    place();
    setInterval(paint, 60000); // keep the time current
    new MutationObserver(() => { if (!document.getElementById('pv-wm')) place(); }).observe(document.body, { childList: true });
    // 2. no printing or saving the page
    const PRINT_MSG = 'Printing and saving are turned off for this dashboard. Ask an admin if you need a copy.';
    document.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === 'p' || k === 's')) { e.preventDefault(); e.stopPropagation(); toast(PRINT_MSG); }
    }, true);
    addEventListener('beforeprint', () => toast(PRINT_MSG));
    // 3. no copying, cutting, dragging or right-click outside text boxes
    const COPY_MSG = 'Copying is turned off for this dashboard.';
    for (const ev of ['copy', 'cut']) document.addEventListener(ev, (e) => { if (!editable(e.target)) { e.preventDefault(); toast(COPY_MSG); } }, true);
    document.addEventListener('contextmenu', (e) => { if (!editable(e.target)) e.preventDefault(); }, true);
    document.addEventListener('dragstart', (e) => { if (!editable(e.target)) e.preventDefault(); }, true);
  }

  const start = () => { const u = window.RS?.user; if (u && !u.isAdmin && !document.body.classList.contains('pv-on')) protect(u); };
  document.addEventListener('rs:ready', start);
  if (window.RS) start();
})();
