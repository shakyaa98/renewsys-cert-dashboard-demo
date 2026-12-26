// Data source panel: shows where the workbook comes from, lets a data manager upload the latest
// workbook or connect the "Anyone with the link" SharePoint link for automatic sync.
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (iso) => iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) + ' IST' : '—';
  const ICON = {
    lock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3" stroke-linecap="round"/></svg>',
    up: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" stroke-linecap="round"/></svg>',
    link: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" stroke-linecap="round"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" stroke-linecap="round"/></svg>',
    x: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke-linecap="round"/></svg>',
  };
  let st = null, opener = null, busy = false, flash = { upload: null, link: null };

  const backdrop = document.createElement('div');
  backdrop.className = 'ds-backdrop';
  backdrop.hidden = true;
  backdrop.innerHTML = `<section class="ds-modal" role="dialog" aria-modal="true" aria-labelledby="ds-title">
      <header class="ds-head"><div><h2 id="ds-title">Data source</h2><div class="sub">Where the dashboard's workbook comes from</div></div>
        <button class="ds-x" type="button" aria-label="Close">${ICON.x}</button></header>
      <div class="ds-body" id="ds-body"><div class="ds-loading"><div class="spinner"></div>Loading…</div></div>
    </section>`;
  document.body.appendChild(backdrop);
  const body = $('#ds-body', backdrop);

  async function call(path, opts = {}) {
    const r = await fetch(path, { credentials: 'same-origin', ...opts });
    if (r.status === 401) { location.replace('/'); throw new Error('signed out'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || `Request failed (${r.status})`), { data: j });
    return j;
  }

  function open() {
    opener = document.activeElement;
    backdrop.hidden = false;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('ds-open');
    load();
    setTimeout(() => $('.ds-x', backdrop).focus(), 0);
  }
  function close() {
    backdrop.hidden = true;
    document.body.style.overflow = '';
    document.body.classList.remove('ds-open');
    flash = { upload: null, link: null };
    if (opener && opener.focus) opener.focus();
  }
  async function load() {
    try { st = await call('/api/workbook/status'); render(); }
    catch (e) { if (e.message !== 'signed out') body.innerHTML = `<div class="ds-msg err">${esc(e.message)}</div>`; }
  }

  const summaryLine = (s) => s ? `${s.boms} BOMs · ${esc(s.plants.join(', '))} · ${esc(s.classes.join(', '))} · ${s.certRows} certification rows · ${s.bee} BEE ratings` : '';
  const msg = (f) => f ? `<div class="ds-msg ${f.kind}" role="status">${f.html}</div>` : '';

  function nowCard() {
    const c = st.current;
    const src = c.source === 'live' ? (c.stale ? 'Automatic sync — last sync failed, showing the last good copy' : 'Automatic sync')
      : c.source === 'upload' ? 'Uploaded workbook' : 'Built-in copy';
    const lines = [];
    if (c.source === 'live') lines.push(`Synced ${esc(c.slotLabel)}`);
    if (c.source === 'upload') lines.push(`${esc(c.fileName)} · uploaded by ${esc(c.uploadedBy)} on ${fmt(c.uploadedAt)}`);
    lines.push(c.source === 'live' ? `Last change seen in OneDrive ${fmt(c.changedAt)}` : `Workbook last saved ${fmt(c.savedAt)}`);
    if (st.link) lines.push(`Next automatic check ${esc(st.nextSync)}`);
    const tip = c.source === 'snapshot' && st.canManage ? '<div class="ds-tip">Upload the latest workbook below, or connect the "Anyone" link to keep the dashboard current automatically.</div>' : '';
    return `<div class="ds-now ${c.source}${c.stale ? ' stale' : ''}"><div class="ds-k">Showing now</div><div class="ds-v">${src}</div><div class="ds-meta">${lines.join('<br>')}</div>${tip}</div>`;
  }

  function uploadSection(dis) {
    const cur = st.upload.current, prev = st.upload.previous;
    const curInfo = cur ? `<div class="ds-meta">Latest upload: <b>${esc(cur.fileName)}</b> by ${esc(cur.uploadedBy)}, ${fmt(cur.uploadedAt)}</div>
      <div class="ds-row">${prev ? `<button class="btn btn-ghost btn-sm" data-act="revert" ${dis}>Use previous upload (${esc(prev.fileName)}, ${fmt(prev.uploadedAt)})</button>` : ''}
      <button class="btn btn-ghost btn-sm" data-act="remove" ${dis}>Remove upload</button></div>` : (prev ? `<div class="ds-row"><button class="btn btn-ghost btn-sm" data-act="revert" ${dis}>Restore last upload (${esc(prev.fileName)})</button></div>` : '');
    return `<section class="ds-sec"><h3>Upload latest workbook</h3>
      <p class="sub">Use this after the Excel file is edited. It is checked with the same keyword rules before it replaces anything.</p>
      <label class="ds-drop${dis ? ' off' : ''}" id="ds-drop">
        <input type="file" id="ds-file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ${dis}>
        ${ICON.up}<span><b>Drop the .xlsx here</b> or <u>choose a file</u></span><small>Excel workbook · up to 5 MB</small>
      </label>
      ${msg(flash.upload)}${curInfo}</section>`;
  }

  function linkSection(dis, syncDis = dis) {
    const admin = st.canManage;
    const l = st.link;
    let inner;
    if (l && l.origin === 'it-app') inner = '<div class="ds-msg info">Automatic sync runs through the Microsoft IT app (Graph). No link is needed.</div>';
    else if (l && l.origin === 'netlify-env') inner = `<div class="ds-conn"><span class="ds-dot ${l.stale || l.lastError ? 'bad' : 'ok'}"></span><div><b>${l.stale || l.lastError ? 'Connected, but the last sync failed' : 'Connected'}</b>
        ${l.lastSync ? `<div class="ds-meta">Last synced ${esc(l.lastSync)}</div>` : ''}</div></div>
        ${l.lastError ? `<div class="ds-msg err">${esc(l.lastError)}</div>` : ''}
        <div class="ds-row"><button class="btn btn-primary btn-sm" data-act="sync" ${syncDis}>Sync now</button></div>
        ${admin ? changeBlock(dis, l.stale || l.lastError) : ''}`;
    else if (l) inner = `<div class="ds-conn"><span class="ds-dot ${l.stale || l.lastError ? 'bad' : 'ok'}"></span><div><b>${l.stale || l.lastError ? 'Connected, but the last sync failed' : 'Connected'}</b>
        <div class="ds-meta">Link set by ${esc(l.setBy)} on ${fmt(l.setAt)}${l.lastSync ? `<br>Last synced ${esc(l.lastSync)}` : ''}</div></div></div>
        ${l.lastError ? `<div class="ds-msg err">${esc(l.lastError)}</div>` : ''}
        <div class="ds-row"><button class="btn btn-primary btn-sm" data-act="sync" ${syncDis}>Sync now</button>${admin ? `<button class="btn btn-ghost btn-sm" data-act="disconnect" ${dis}>${l.hasDefault ? 'Go back to the default link' : 'Disconnect'}</button>` : ''}</div>
        ${admin ? changeBlock(dis, l.stale || l.lastError) : ''}`;
    else if (!admin) inner = '<div class="ds-msg info">Automatic sync isn\'t connected yet. An admin can connect it.</div>';
    else inner = `${STEPS}${linkForm(dis, 'Test & connect')}
        <p class="ds-meta">If "Anyone" is not offered in the Share dialog, it is turned off for the company; keep using uploads.</p>`;
    return `<section class="ds-sec"><h3>Automatic sync</h3>
      <p class="sub">Checked ${esc(st.schedule.replace('·', 'at'))}. If there is also an upload, the most recent change wins: an edit in OneDrive replaces an earlier upload, and a new upload replaces an earlier OneDrive version.</p>
      ${inner}${msg(flash.link)}</section>`;
  }
  const STEPS = `<ol class="ds-steps">
        <li>Open the workbook in Excel for the web and click <b>Share</b>.</li>
        <li>In the link settings choose <b>Anyone</b> · <b>Can view</b>, keep <b>Block download</b> off, then <b>Apply</b> and <b>Copy</b>.</li>
        <li>Paste it below. The dashboard downloads it once to check it, then syncs it automatically.</li></ol>`;
  // Admins: paste a new link when the OneDrive file moves or its link expires. Checked before anything switches.
  const changeBlock = (dis, failing) => `<div class="ds-change${failing ? ' warn' : ''}">
        <div class="ds-change-h">Change the OneDrive link</div>
        <p class="ds-meta">${failing ? 'The current link may have expired or the file may have moved. ' : ''}Paste the new "Anyone" link of the workbook. It is downloaded and checked first; the dashboard switches only if it reads correctly.</p>
        ${linkForm(dis, 'Test & switch')}
        <details class="ds-how"><summary>How do I get this link?</summary>${STEPS}</details></div>`;
  const linkForm = (dis, label) => `<form class="ds-row" data-form="link"><label class="sr-only" for="ds-url">"Anyone" link</label>
      <input class="ds-input" id="ds-url" type="url" inputmode="url" placeholder="https://example-my.sharepoint.com/:x:/g/personal/…" required ${dis}>
      <button class="btn btn-primary btn-sm" type="submit" ${dis}>${label}</button></form>`;

  function render() {
    const dis = st.canManage && st.storage ? '' : 'disabled';
    const note = !st.storage ? '<div class="ds-msg info">Uploads and saved links need the Netlify deployment.</div>'
      : !st.canManage ? `<div class="ds-msg info ds-lock">${ICON.lock || ''}<span><b>View only.</b> Only admins can upload a workbook or change the data source. If the data needs updating, ask the Certification team (demo.certification@example.com).</span></div>` : '';
    // Non-admins see what is shown and can pull the latest copy (Sync now); upload and link changes are for admins.
    body.innerHTML = nowCard() + note + (st.canManage ? uploadSection(dis) : '') + linkSection(dis, st.storage ? '' : 'disabled');
    bind();
  }

  function setBusy(on, text) {
    busy = on;
    backdrop.classList.toggle('busy', on);
    body.querySelectorAll('button, input').forEach((el) => { if (on) { el.dataset.wasDisabled = el.disabled; el.disabled = true; } else if (el.dataset.wasDisabled !== undefined) { el.disabled = el.dataset.wasDisabled === 'true'; delete el.dataset.wasDisabled; } });
    let b = $('.ds-busy', body);
    if (on) { if (!b) { b = document.createElement('div'); b.className = 'ds-busy'; body.prepend(b); } b.innerHTML = `<div class="spinner"></div>${esc(text)}`; }
    else if (b) b.remove();
  }
  async function after(changed) {
    await load();
    if (changed && window.RS) await window.RS.reload().catch(() => {});
  }

  async function upload(file) {
    if (!file || busy) return;
    if (!/\.xlsx$/i.test(file.name)) { flash.upload = { kind: 'err', html: 'Please choose the Excel workbook (.xlsx).' }; return render(); }
    if (file.size > 5 * 1024 * 1024) { flash.upload = { kind: 'err', html: 'The file is larger than 5 MB.' }; return render(); }
    setBusy(true, `Checking ${file.name}…`);
    try {
      const j = await call('/api/workbook/upload', { method: 'POST', headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'x-file-name': encodeURIComponent(file.name), 'x-file-modified': String(file.lastModified || '') }, body: file });
      flash.upload = { kind: j.shown ? 'ok' : 'info', html: `<b>${esc(j.upload.fileName)} accepted.</b> ${summaryLine(j.summary)}.<br>${esc(j.note)}` };
      setBusy(false); await after(true);
    } catch (e) { setBusy(false); flash.upload = { kind: 'err', html: esc(e.message) }; render(); }
  }
  async function act(name, run, text, key) {
    if (busy) return;
    setBusy(true, text);
    try { const j = await run(); flash[key] = { kind: 'ok', html: j }; setBusy(false); await after(true); }
    catch (e) { setBusy(false); flash[key] = { kind: 'err', html: esc(e.message) }; render(); }
  }

  function bind() {
    const drop = $('#ds-drop', body), file = $('#ds-file', body);
    if (file) file.onchange = () => upload(file.files[0]);
    if (drop && !file.disabled) {
      ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
      ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
      drop.addEventListener('drop', (e) => upload(e.dataTransfer.files[0]));
    }
    body.querySelectorAll('form[data-form="link"]').forEach((f) => f.onsubmit = (e) => {
      e.preventDefault();
      const url = $('input', f).value.trim(), hadLink = !!st.link;
      act('link', async () => { const j = await call('/api/workbook/link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }) }); return `<b>${hadLink ? 'Link changed.' : 'Connected.'}</b> ${summaryLine(j.summary)}. The dashboard now syncs this link automatically.`; }, 'Downloading and checking the workbook…', 'link');
    });
    body.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => {
      const a = b.dataset.act;
      if (a === 'sync') act(a, async () => { const j = await call('/api/workbook/sync', { method: 'POST' }); return `<b>Synced.</b> ${summaryLine(j.summary)}.`; }, 'Fetching the latest workbook…', 'link');
      if (a === 'disconnect') act(a, async () => { const j = await call('/api/workbook/link', { method: 'DELETE' }); return j.fallback ? (j.warning ? esc(j.warning) : '<b>Back on the default link.</b> The dashboard syncs it automatically again.') : 'Disconnected. Automatic sync is off; the uploaded or built-in workbook is shown.'; }, 'Switching…', 'link');
      if (a === 'revert') act(a, async () => { const j = await call('/api/workbook/revert', { method: 'POST' }); return `Now using ${esc(j.upload.fileName)} (uploaded ${fmt(j.upload.uploadedAt)}).`; }, 'Switching uploads…', 'upload');
      if (a === 'remove') act(a, async () => { await call('/api/workbook/upload', { method: 'DELETE' }); return 'Upload removed. You can restore it with "Restore last upload".'; }, 'Removing…', 'upload');
    });
  }

  $('.ds-x', backdrop).onclick = close;
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop && !busy) close(); });
  document.addEventListener('keydown', (e) => {
    if (backdrop.hidden) return;
    if (e.key === 'Escape' && !busy) { e.stopPropagation(); close(); }
    if (e.key === 'Tab') { // keep focus inside the dialog
      const f = [...backdrop.querySelectorAll('button, input, summary, [href]')].filter((el) => !el.disabled && el.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
      else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
    }
  }, true);
  const btn = document.getElementById('ds-open');
  if (btn) btn.addEventListener('click', open);
  const pill = document.getElementById('fresh');
  if (pill) { pill.setAttribute('role', 'button'); pill.tabIndex = 0; pill.addEventListener('click', open); pill.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }); }
})();
