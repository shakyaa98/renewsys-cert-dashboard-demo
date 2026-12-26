// Ask Agent launcher: expands into a chat panel, collapses out of view (Esc / chevron), remembers its state.
(() => {
  const fab = document.getElementById('agent-fab');
  const panel = document.getElementById('agent-panel');
  if (!fab || !panel) return;
  const msgs = document.getElementById('msgs');
  const input = document.getElementById('q');
  const wideBtn = document.getElementById('agent-wide');
  const minBtn = document.getElementById('agent-min');
  const ICON_EXPAND = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_SHRINK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const store = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* storage unavailable */ } },
  };
  const toBottom = () => { msgs.scrollTop = msgs.scrollHeight; };

  function setOpen(open, focus = true) {
    panel.hidden = !open;
    fab.hidden = open;
    fab.setAttribute('aria-expanded', String(open));
    store.set('rs_agent_open', open ? '1' : '0');
    if (open) { fab.classList.remove('unread'); toBottom(); if (focus) input.focus(); }
    else if (focus) fab.focus();
  }
  function setWide(wide) {
    panel.classList.toggle('wide', wide);
    wideBtn.setAttribute('aria-pressed', String(wide));
    wideBtn.title = wide ? 'Restore size' : 'Expand';
    wideBtn.setAttribute('aria-label', wide ? 'Restore chat size' : 'Expand chat');
    wideBtn.innerHTML = wide ? ICON_SHRINK : ICON_EXPAND;
    store.set('rs_agent_wide', wide ? '1' : '0');
    toBottom();
  }

  fab.addEventListener('click', () => setOpen(true));
  minBtn.addEventListener('click', () => setOpen(false));
  wideBtn.addEventListener('click', () => setWide(!panel.classList.contains('wide')));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) setOpen(false); });

  // Show a dot on the launcher if an answer arrives while the panel is collapsed.
  let answers = -1;
  new MutationObserver(() => {
    const n = msgs.querySelectorAll('.msg.bot .meta').length;
    if (answers >= 0 && n > answers && panel.hidden) fab.classList.add('unread');
    answers = n;
  }).observe(msgs, { childList: true });

  setWide(store.get('rs_agent_wide') === '1');
  setOpen(store.get('rs_agent_open') === '1', false);
})();
