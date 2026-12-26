process.env.SESSION_SECRET = 'test-secret'; process.env.ALT_LOGIN_PASSWORD = 'old-shared-password'; process.env.HEALTH_TOKEN='h';
const B = 'https://x.vercel.app';
const login = await import('../api/auth/login.js'), me = await import('../api/auth/me.js'), data = await import('../api/data.js'), chat = await import('../api/chat.js'), health = await import('../api/health.js'), cfg = await import('../api/auth/config.js'), sso = await import('../api/auth/sso.js'), cron = await import('../api/cron/sync.js');
const post = (p, body, cookie) => new Request(B + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const get = (p, cookie) => new Request(B + p, { headers: cookie ? { cookie } : {} });
let r = await login.POST(post('/api/auth/login', { email: 'someone@gmail.com', password: 'old-shared-password' })); console.log('bad domain', r.status, await r.text());
r = await login.POST(post('/api/auth/login', { email: 'x@example.com.evil.com', password: 'old-shared-password' })); console.log('spoof domain', r.status);
r = await login.POST(post('/api/auth/login', { email: 'Demo.Admin@Example.com', password: 'wrong' })); console.log('bad pw', r.status);
r = await login.POST(post('/api/auth/login', { email: 'Demo.Admin@Example.com', password: 'old-shared-password' })); const sc = r.headers.get('set-cookie'); console.log('good', r.status, sc.slice(0, 60));
const cookie = sc.split(';')[0];
console.log('me no cookie', (await me.GET(get('/api/auth/me'))).status, 'me', await (await me.GET(get('/api/auth/me', cookie))).text());
console.log('tampered', (await me.GET(get('/api/auth/me', cookie.slice(0, -3) + 'abc'))).status);
console.log('data no cookie', (await data.GET(get('/api/data'))).status);
const d = await (await data.GET(get('/api/data', cookie))).json(); console.log('data', d.boms.length, d.meta);
console.log('config', await (await cfg.GET()).text());
r = await sso.GET(get('/api/auth/sso')); console.log('sso unconfigured ->', r.status, r.headers.get('location'));
for (const q of ['Which BOMs at SolB use Alpha cells with POE/POE encapsulant?', 'What certifications are planned for G12R?', 'Show BEE star ratings for M10R', 'Is UL certified for SolA M10R?']) {
  r = await chat.POST(post('/api/chat', { messages: [{ role: 'user', content: q }] }, cookie)); const j = await r.json(); console.log('\nQ:', q, '| mode', j.mode, '|', j.error?.slice(0,80)); console.log(j.reply);
}
console.log('\nhealth', await (await health.GET(get('/api/health'))).text());
console.log('cron', await (await cron.GET(get('/api/cron/sync'))).text());
const { buildContext } = await import('../lib/agent.js'); const ctx = buildContext(d); console.log('context chars', ctx.length, '≈ tokens', Math.round(ctx.length / 3.6));
