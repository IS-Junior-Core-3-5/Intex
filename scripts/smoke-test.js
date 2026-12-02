// npm test: starts the app on the in-memory database and checks every public page loads.
// For the full browser test (login + MFA, inbox, 10-entry airplane-mode sync) see TESTING in README.
process.env.PORT = process.env.PORT || '3999';
delete process.env.RDS_HOSTNAME;
delete process.env.DATABASE_URL;
require('../index');

const paths = ['/', '/about', '/our-work', '/our-work/education', '/our-work/basic-needs', '/our-work/jobs', 
  '/impact', '/impact-map', '/businesses', '/accountability', '/privacy', '/get-involved', '/get-involved/donors',
  '/get-involved/universities', '/get-involved/businesses', '/university-projects', '/contact', '/thanks', '/health', '/admin/login'];

setTimeout(async () => {
  let failed = 0;
  const check = (ok, label) => {
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
  };
  const base = `http://localhost:${process.env.PORT}`;
  for (const p of paths) {
    const res = await fetch(`${base}${p}`);
    const ok = res.status === 200;
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${res.status} ${p}`);
  }
  const guarded = await fetch(`${base}/admin/inquiries`, { redirect: 'manual' });
  console.log(`${guarded.status === 302 ? 'PASS' : 'FAIL'} admin pages need sign in`);
  if (guarded.status !== 302) failed++;

  const anonymousHome = await (await fetch(`${base}/`)).text();
  check(!anonymousHome.includes('site-admin-toolbar'), 'signed-out visitors do not see the admin toolbar');

  async function signIn(email) {
    const page = await fetch(`${base}/admin/login`);
    const cookie = page.headers.get('set-cookie')?.split(';')[0];
    const html = await page.text();
    const token = html.match(/name="_csrf" value="([^"]+)"/)?.[1];
    if (!cookie || !token) throw new Error('Sign-in page did not provide a session cookie and CSRF token');
    const response = await fetch(`${base}/admin/login`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: token, email, password: 'ChangeMe!2026' }),
    });
    return { response, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }

  const adminLogin = await signIn('admin@srca.org');
  check(adminLogin.response.status === 302 && adminLogin.response.headers.get('location') === '/',
    'admins land on the public homepage after signing in');
  const adminHome = await (await fetch(`${base}/`, { headers: { cookie: adminLogin.cookie } })).text();
  check(adminHome.includes('site-admin-toolbar') && /<a href="\/"(?: aria-current="page")?>Overview<\/a>/.test(adminHome) &&
    adminHome.includes('/admin/users') && /href="\/#site-admin-toolbar"[^>]*>Admin menu<\/a>/.test(adminHome),
    'admins see the toolbar and admin-only links on the public homepage');
  const adminOverview = await fetch(`${base}/admin`, { headers: { cookie: adminLogin.cookie }, redirect: 'manual' });
  check(adminOverview.status === 302 && adminOverview.headers.get('location') === '/',
    'admin overview redirects to the public homepage');
  const inboxPage = await fetch(`${base}/admin/inquiries`, { headers: { cookie: adminLogin.cookie } });
  const inboxHtml = await inboxPage.text();
  check(inboxPage.status === 200 && inboxHtml.includes('site-admin-toolbar') &&
    inboxHtml.includes('site-head') && inboxHtml.includes('<main id="main" class="admin-main">') &&
    !inboxHtml.includes('admin-head'),
    'admin tools render inside the regular site shell');
  const fieldPage = await fetch(`${base}/field`, { headers: { cookie: adminLogin.cookie } });
  const fieldHtml = await fieldPage.text();
  check(fieldPage.status === 200 && fieldHtml.includes('site-admin-toolbar') &&
    fieldHtml.includes('admin-shell') && fieldHtml.includes('data-projects=') &&
    fieldHtml.includes('/js/field.js'),
    'admin field app renders inside the regular site shell');

  const editorLogin = await signIn('editor@srca.org');
  check(editorLogin.response.status === 302 && editorLogin.response.headers.get('location') === '/admin',
    'non-admin staff keep the existing sign-in destination');
  const editorHome = await (await fetch(`${base}/`, { headers: { cookie: editorLogin.cookie } })).text();
  check(!editorHome.includes('site-admin-toolbar'), 'non-admin staff do not see the admin toolbar');

  console.log(failed ? `${failed} failed` : 'All smoke tests passed');
  process.exit(failed ? 1 : 0);
}, 3000);
