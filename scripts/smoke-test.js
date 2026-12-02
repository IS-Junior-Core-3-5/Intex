// npm test: starts the app on the in-memory database and checks every public page loads.
// For the full browser test (login + 2-step code, inbox, 10-entry airplane-mode sync) see TESTING in README.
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
    // Step 2: the password sends a code. With no email set up locally, the code page shows it (test mode only).
    if (response.headers.get('location') !== '/admin/verify') return { response, cookie };
    const codePage = await (await fetch(`${base}/admin/verify`, { headers: { cookie } })).text();
    const code = codePage.match(/the code is <b>(\d{6})<\/b>/)?.[1];
    const verified = await fetch(`${base}/admin/verify`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: token, code: code || '' }),
    });
    return { response: verified, cookie: verified.headers.get('set-cookie')?.split(';')[0], passwordStep: response };
  }

  const adminLogin = await signIn('admin@srca.org');
  check(adminLogin.passwordStep?.headers.get('location') === '/admin/verify', 'a correct password leads to the 2-step code page, not straight in');
  check(adminLogin.response.status === 302 && adminLogin.response.headers.get('location') === '/',
    'admins land on the public homepage after signing in');
  const adminHome = await (await fetch(`${base}/`, { headers: { cookie: adminLogin.cookie } })).text();
  check(adminHome.includes('site-admin-toolbar') && /<a href="\/"(?: aria-current="page")?>Overview<\/a>/.test(adminHome) &&
    adminHome.includes('/admin/users') && /href="\/#site-admin-toolbar"[^>]*>Admin menu<\/a>/.test(adminHome),
    'admins see the toolbar and admin-only links on the public homepage');
  check(adminHome.includes('data-banner-edit') && adminHome.includes('class="home-hero-photo"'),
    'homepage banner is available for photo editing');
  const aboutPage = await fetch(`${base}/about`, { headers: { cookie: adminLogin.cookie } });
  const aboutHtml = await aboutPage.text();
  check(aboutPage.status === 200 && aboutHtml.includes('class="page-head page-head-with-photo" data-banner-edit') &&
    aboutHtml.includes('class="page-head-photo"'),
    'photo banners on public pages are available for editing');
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
  check(editorLogin.response.status === 302 && editorLogin.response.headers.get('location') === '/',
    'editors land on the public site after sign-in');
  const editorHome = await (await fetch(`${base}/`, { headers: { cookie: editorLogin.cookie } })).text();
  check(editorHome.includes('id="edit-mode-toggle"') && editorHome.includes('>Sign out</button>') && editorHome.includes('href="/admin/donor-updates"')
    && !editorHome.includes('href="/admin/inquiries"') && !editorHome.includes('href="/admin/field-entries"')
    && !editorHome.includes('href="/admin/stories"'), 'editors can open donor updates and edit mode from the site toolbar');

  // The native Android app signs in through the JSON field API and pushes the same payloads
  // as the browser field app. These checks guard that wire contract.
  let fieldCookie = '';
  async function fieldPost(path, payload) {
    const response = await fetch(`${base}${path}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/json', ...(fieldCookie ? { cookie: fieldCookie } : {}) },
      body: JSON.stringify(payload),
    });
    const setCookie = response.headers.get('set-cookie')?.split(';')[0];
    if (setCookie) fieldCookie = setCookie;
    return response;
  }
  const fieldGet = path => fetch(`${base}${path}`, { headers: fieldCookie ? { cookie: fieldCookie } : {} });

  let fieldRes = await fetch(`${base}/api/field/me`);
  check(fieldRes.status === 401, 'field API reports signed out before login');

  fieldRes = await fieldPost('/api/field/login', { email: 'field@srca.org', password: 'wrong-password' });
  check(fieldRes.status === 401, 'field API rejects a wrong password');

  fieldRes = await fieldPost('/api/field/login', { email: 'field@srca.org', password: 'ChangeMe!2026' });
  let fieldBody = await fieldRes.json();
  check(fieldRes.status === 202 && fieldBody.mfa_required && /^\d{6}$/.test(fieldBody.dev_code || ''), 'field API asks for a 2-step code after the password');
  fieldRes = await fieldPost('/api/field/verify', { code: '000000' === fieldBody.dev_code ? '111111' : '000000' });
  check(fieldRes.status === 401, 'field API rejects a wrong code');
  fieldRes = await fieldPost('/api/field/verify', { code: fieldBody.dev_code });
  fieldBody = await fieldRes.json();
  check(fieldRes.status === 200 && fieldBody.user && fieldBody.user.role === 'editor', 'field API signs in an editor');

  fieldRes = await fieldGet('/api/field/me');
  fieldBody = await fieldRes.json();
  check(fieldRes.status === 200 && fieldBody.user.email === 'field@srca.org', 'field API keeps the session for /me');

  fieldRes = await fieldGet('/api/field/projects');
  const projects = await fieldRes.json();
  check(fieldRes.status === 200 && Array.isArray(projects) && projects.length > 0, 'field API lists projects');
  check(Boolean(projects[0] && projects[0].id && projects[0].name && projects[0].pillar && projects[0].province),
    'field API projects include id, name, pillar and province');

  const entryBody = {
    client_uuid: '5b0f0c9e-3a5d-4a0f-9a4e-2f7b1c8d6e21',
    project_id: projects[0].id,
    entry_type: 'visit',
    entry_date: new Date().toISOString().slice(0, 10),
    latitude: -9.43,
    longitude: 159.95,
    note: 'Created by the automated smoke test.',
  };
  fieldRes = await fieldPost('/api/field/entries', entryBody);
  fieldBody = await fieldRes.json();
  check(fieldRes.status === 200 && fieldBody.status === 'created', 'field API accepts a phone entry');

  fieldRes = await fieldPost('/api/field/entries', entryBody);
  fieldBody = await fieldRes.json();
  check(fieldRes.status === 200 && fieldBody.status === 'already_saved', 'a retried entry is not duplicated');
  check(typeof fieldBody.version === 'number' && fieldBody.version >= 1,
    'a retried upload returns the stored version used as an older-server probe');

  fieldRes = await fieldPost('/api/field/entries', {
    ...entryBody, client_uuid: '5b0f0c9e-3a5d-4a0f-9a4e-2f7b1c8d6e22', entry_date: '2026-13-45',
  });
  check(fieldRes.status === 422, 'field API rejects an impossible date');

  fieldRes = await fieldGet(`/api/field/entries/${entryBody.client_uuid}`);
  fieldBody = await fieldRes.json();
  check(fieldRes.status === 200 && fieldBody.version >= 1, 'field API returns the entry version for edits');
  const entryVersion = fieldBody.version;

  fieldRes = await fieldPost('/api/field/entries', {
    ...entryBody, note: 'Edited by the automated smoke test.', base_version: entryVersion,
  });
  fieldBody = await fieldRes.json();
  check(fieldRes.status === 200 && fieldBody.status === 'updated' && fieldBody.version === entryVersion + 1,
    'field API applies an edit made against the current version');

  // A phone that missed the office change must not overwrite it: the edit is kept alongside.
  fieldRes = await fieldPost('/api/field/entries', {
    ...entryBody, note: 'Stale edit from a phone that missed the office change.', base_version: entryVersion,
  });
  fieldBody = await fieldRes.json();
  check(fieldRes.status === 200 && fieldBody.status === 'conflict',
    'field API keeps a stale edit as a conflict instead of overwriting');

  const oldCookie = fieldCookie;
  fieldRes = await fieldPost('/api/field/logout', {});
  check(fieldRes.status === 200, 'field API signs out');
  fieldRes = await fetch(`${base}/api/field/me`, { headers: oldCookie ? { cookie: oldCookie } : {} });
  check(fieldRes.status === 401, 'field API reports signed out after logout');

  console.log(failed ? `${failed} failed` : 'All smoke tests passed');
  process.exit(failed ? 1 : 0);
}, 3000);
