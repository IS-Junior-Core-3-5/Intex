// npm test: starts the app on the in-memory database and checks every public page loads.
// It also signs in with the demo admin account to check the staff project pages render.
process.env.PORT = process.env.PORT || '3999';
delete process.env.RDS_HOSTNAME;
delete process.env.DATABASE_URL;
require('../index');

const BASE = `http://localhost:${process.env.PORT}`;
const paths = ['/', '/about', '/our-work', '/our-work/education', '/our-work/basic-needs', '/our-work/jobs', '/stories/1',
  '/impact-map', '/businesses', '/accountability', '/privacy', '/get-involved', '/get-involved/donors',
  '/get-involved/universities', '/get-involved/businesses', '/university-projects', '/contact', '/thanks', '/health', '/admin/login'];

// A tiny cookie jar so the signed-in checks keep the session between requests.
const jar = new Map();
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
function keepCookies(res) {
  for (const raw of res.headers.getSetCookie()) {
    const [pair] = raw.split(';');
    const at = pair.indexOf('=');
    jar.set(pair.slice(0, at), pair.slice(at + 1));
  }
}
async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: { ...(options.headers || {}), ...(jar.size ? { cookie: cookieHeader() } : {}) },
    redirect: 'manual',
  });
  keepCookies(res);
  return res;
}
const csrfFrom = html => (html.match(/name="_csrf" value="([^"]+)"/) || [])[1];

setTimeout(async () => {
  let failed = 0;
  const check = (ok, label) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`); };

  for (const p of paths) {
    const res = await fetch(`${BASE}${p}`);
    check(res.status === 200, `${res.status} ${p}`);
  }

  const guarded = await fetch(`${BASE}/admin/inquiries`, { redirect: 'manual' });
  check(guarded.status === 302, 'admin pages need sign in');

  // Sign in as the demo admin, then open the project management pages.
  let res = await request('/admin/login');
  const csrf = csrfFrom(await res.text());
  res = await request('/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf, email: 'admin@srca.org', password: 'ChangeMe!2026' }).toString(),
  });
  check(res.status === 302 && res.headers.get('location') === '/admin', 'demo admin can sign in');

  for (const [path, expected] of [['/admin/projects', 'Auki water station'], ['/admin/projects/new', 'Add a project'], ['/admin/projects/1', 'Auki water station']]) {
    res = await request(path);
    const html = await res.text();
    check(res.status === 200 && html.includes(expected), `${res.status} ${path}`);
  }

  console.log(failed ? `${failed} failed` : 'All smoke tests passed');
  process.exit(failed ? 1 : 0);
}, 3000);
