// Admin card: personal email sign-in passwords for everyone on the access list. Shown only to admins; the server
// sends the list only after a Microsoft sign-in, and the browser forgets it when the window closes.
(() => {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nameOf = (email) => email.split('@')[0].split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  const fmt = (iso) => (iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso)) : '');
  const LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3" stroke-linecap="round"/></svg>';
  const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.1 6.1A17 17 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 4.4-1" stroke-linecap="round"/></svg>';

  let back, opener = null;
  const st = { users: null, shown: new Set(), confirm: null, copied: null, msg: null };

  function mount() {
    const card = document.createElement('button');
    card.type = 'button'; card.id = 'admin-card'; card.className = 'admin-card'; card.setAttribute('aria-haspopup', 'dialog');
    card.innerHTML = `<span class="ac-ico">${LOCK}</span><span class="ac-t"><b>User passwords</b><span>Personal email sign-in passwords for everyone with access · admins only</span></span><span class="ac-go">Open</span>`;
    const layout = document.querySelector('.layout') || document.getElementById('main');
    layout.parentNode.insertBefore(card, layout); // outside the page grid, so dashboard redraws never remove it
    card.addEventListener('click', open);
    back = document.createElement('div');
    back.className = 'ds-backdrop ad-backdrop'; back.hidden = true;
    back.innerHTML = `<section class="ds-modal ad-modal" role="dialog" aria-modal="true" aria-labelledby="ad-title">
      <header class="ds-head"><div><h2 id="ad-title">User passwords</h2><div class="sub">Personal passwords for email sign-in · visible only to admins</div></div>
        <button class="ds-x" type="button" aria-label="Close"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke-linecap="round"/></svg></button></header>
      <div class="ad-body" id="ad-body" aria-live="polite"></div>
    </section>`;
    document.body.appendChild(back);
    back.querySelector('.ds-x').onclick = close;
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    back.querySelector('#ad-body').addEventListener('click', onClick);
    document.addEventListener('keydown', (e) => {
      if (back.hidden) return;
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      if (e.key === 'Tab') {
        const f = [...back.querySelectorAll('button, [href]')].filter((el) => !el.disabled && el.offsetParent);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
        else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
      }
    }, true);
  }
  async function open() {
    opener = document.activeElement; back.hidden = false;
    document.body.style.overflow = 'hidden'; document.body.classList.add('ds-open');
    const body = back.querySelector('#ad-body');
    body.innerHTML = '<div class="ds-loading"><div class="spinner"></div>Loading…</div>';
    setTimeout(() => back.querySelector('.ds-x').focus(), 0);
    try {
      const r = await fetch('/api/admin/passwords', { credentials: 'same-origin', cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { body.innerHTML = `<div class="ds-msg ${j.needSso ? 'info' : 'err'}">${esc(j.error || `Request failed (${r.status})`)}</div>`; return; }
      st.users = j.users; render();
    } catch { body.innerHTML = '<div class="ds-msg err">The password list could not be loaded. Check your connection and try again.</div>'; }
  }
  function close() {
    back.hidden = true; document.body.style.overflow = ''; document.body.classList.remove('ds-open');
    st.users = null; st.shown.clear(); st.confirm = null; st.msg = null; // forget the passwords
    back.querySelector('#ad-body').innerHTML = '';
    if (opener?.focus) opener.focus();
  }
  function render() {
    const body = back.querySelector('#ad-body'), u = st.users; if (!u) return;
    const allShown = u.every((x) => st.shown.has(x.email));
    body.innerHTML = `
      <div class="ad-tools"><span>${u.length} people · share each password with its owner privately</span><span class="spacer"></span>
        <button type="button" class="rowbtn" data-act="all">${allShown ? 'Hide all' : 'Show all'}</button></div>
      ${st.msg ? `<div class="ds-msg ${st.msg.kind}">${st.msg.html}</div>` : ''}
      <div class="tbl-wrap"><table class="ad-tbl"><thead><tr><th>Person</th><th>Password</th><th>Last changed</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>
      ${u.map((x) => {
        const shown = st.shown.has(x.email), conf = st.confirm === x.email, e = esc(x.email);
        return `<tr${conf ? ' class="conf"' : ''}>
          <td><b>${esc(nameOf(x.email))}</b>${x.admin ? ' <span class="badge cls">Admin</span>' : ''}<span class="spec">${e}</span></td>
          <td><span class="ad-pw${shown ? '' : ' masked'}" aria-label="${shown ? 'Password shown' : 'Password hidden'}">${shown ? esc(x.password) : '••••••••'}</span>
            <button type="button" class="ad-icon" data-act="toggle" data-email="${e}" aria-label="${shown ? 'Hide' : 'Show'} password for ${e}" title="${shown ? 'Hide' : 'Show'}">${shown ? EYE_OFF : EYE}</button>
            <button type="button" class="rowbtn ad-copy" data-act="copy" data-email="${e}">${st.copied === x.email ? 'Copied' : 'Copy'}</button></td>
          <td class="nowrap">${x.changedBy === 'generated' ? `Generated ${esc(fmt(x.changedAt))}` : `Reset ${esc(fmt(x.changedAt))}<span class="spec">by ${esc(nameOf(x.changedBy))}</span>`}</td>
          <td class="nowrap">${conf ? `<span class="ad-q">Make a new password?</span><button type="button" class="rowbtn ad-danger" data-act="reset-yes" data-email="${e}">Yes, reset</button><button type="button" class="rowbtn" data-act="reset-no">Cancel</button>`
            : `<button type="button" class="rowbtn" data-act="reset" data-email="${e}">Reset</button>`}</td></tr>`;
      }).join('')}
      </tbody></table></div>
      <p class="ad-note">Resetting makes a new random password and signs that person out of email sign-in. Their Microsoft sign-in isn't affected. Passwords are 8 characters, unique to each person, and stored encrypted on the server.</p>`;
  }
  async function onClick(e) {
    const b = e.target.closest('[data-act]'); if (!b || !st.users) return;
    const act = b.dataset.act, email = b.dataset.email, refocus = (sel) => back.querySelector(sel)?.focus();
    if (act === 'all') { const all = st.users.every((x) => st.shown.has(x.email)); st.shown = all ? new Set() : new Set(st.users.map((x) => x.email)); render(); refocus('[data-act="all"]'); }
    if (act === 'toggle') { st.shown.has(email) ? st.shown.delete(email) : st.shown.add(email); render(); refocus(`[data-act="toggle"][data-email="${CSS.escape(email)}"]`); }
    if (act === 'copy') {
      const pw = st.users.find((x) => x.email === email)?.password;
      try { await navigator.clipboard.writeText(pw); st.copied = email; render(); refocus(`[data-act="copy"][data-email="${CSS.escape(email)}"]`); setTimeout(() => { if (st.copied === email) { st.copied = null; if (st.users) render(); } }, 1500); }
      catch { st.msg = { kind: 'err', html: 'Copy is blocked in this browser. Use Show and copy the password by hand.' }; render(); }
    }
    if (act === 'reset') { st.confirm = email; render(); refocus('[data-act="reset-yes"]'); }
    if (act === 'reset-no') { const was = st.confirm; st.confirm = null; render(); refocus(`[data-act="reset"][data-email="${CSS.escape(was)}"]`); }
    if (act === 'reset-yes') {
      b.disabled = true; b.textContent = 'Resetting…';
      try {
        const r = await fetch('/api/admin/passwords', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
        st.users = st.users.map((x) => (x.email === email ? j.user : x)); st.shown.add(email); st.confirm = null;
        st.msg = { kind: 'ok', html: `New password made for <b>${esc(nameOf(email))}</b>. Share it with them privately; their earlier email sign-in has ended.` };
      } catch (err) { st.confirm = null; st.msg = { kind: 'err', html: esc(err.message) }; }
      render(); refocus(`[data-act="copy"][data-email="${CSS.escape(email)}"]`);
    }
  }
  const start = () => { if (window.RS?.user?.isAdmin && !document.getElementById('admin-card')) mount(); };
  document.addEventListener('rs:ready', start);
  if (window.RS) start();
})();
