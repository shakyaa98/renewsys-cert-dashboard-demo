(function () {
  const $ = (id) => document.getElementById(id);
  const alertBox = $('alert');
  const show = (msg, kind = 'error') => { alertBox.textContent = msg; alertBox.className = `alert show ${kind}`; };
  const MESSAGES = { sso_not_configured: 'Microsoft SSO has not been configured yet. Please use email sign-in.', sso_denied: "This Microsoft account isn't on the dashboard's SSO access list. Ask the Certification team to add it." };
  const params = new URLSearchParams(location.search);
  if (params.get('error')) show(MESSAGES[params.get('error')] || params.get('error'));
  if (params.get('signedout')) show('You have been signed out.', 'info');
  if (params.toString()) history.replaceState(null, '', '/');

  fetch('/api/auth/me', { credentials: 'same-origin' }).then((r) => { if (r.ok) location.replace('/dashboard'); }).catch(() => {});
  fetch('/api/auth/config').then((r) => r.json()).then((cfg) => {
    if (!cfg.ssoEnabled) { $('sso').disabled = true; $('sso-hint').hidden = false; }
    if (!cfg.altEnabled) $('alt-block').hidden = true;
  }).catch(() => {});

  $('sso').addEventListener('click', () => { $('signing').classList.add('show'); location.href = '/api/auth/sso'; });

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('email').value.trim();
    const password = $('password').value;
    if (!/^[^\s@]+@example\.com$/i.test(email)) return show('Please use your @example.com email address.');
    if (!password) return show('Please enter your password.');
    $('signing').classList.add('show');
    try {
      const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }), credentials: 'same-origin' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Sign-in failed.');
      location.replace(j.redirect || '/dashboard');
    } catch (err) {
      $('signing').classList.remove('show');
      show(err.message);
      $('password').value = ''; $('password').focus();
    }
  });
})();
