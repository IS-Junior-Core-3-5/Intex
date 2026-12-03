// npm test: starts the app on the in-memory database and checks every public page loads.
// For the full browser test (login + 2-step code, inbox, 10-entry airplane-mode sync) see TESTING in README.
process.env.PORT = process.env.PORT || '3999';
delete process.env.RDS_HOSTNAME;
delete process.env.DATABASE_URL;
require('../index');
const { knex } = require('../src/db');
const { validate: validateAdminAccount } = require('./create-admin');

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

  const contactFormPage = await fetch(`${base}/contact`);
  const contactCookie = contactFormPage.headers.get('set-cookie')?.split(';')[0];
  const contactFormHtml = await contactFormPage.text();
  const contactToken = contactFormHtml.match(/name="_csrf" value="([^"]+)"/)?.[1];
  if (!contactCookie || !contactToken) throw new Error('Contact form did not provide a session cookie and CSRF token');
  check(contactFormHtml.includes('stored in our staff CRM') && contactFormHtml.includes('href="/privacy"')
    && contactFormHtml.includes('name="form_extra_trap"') && !contactFormHtml.includes('name="website"'),
    'Contact Us discloses CRM storage and links to the Privacy Notice');
  const generalMessage = 'Automated general contact message for the CRM smoke test.';
  const contactSubmission = await fetch(`${base}/contact`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: contactCookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      _csrf: contactToken,
      name: 'CRM Contact Smoke Test',
      email: 'crm-contact-smoke@example.com',
      message: generalMessage,
      consent: 'yes',
      form_extra_trap: '',
      website: 'https://autofilled.example',
    }),
  });
  check(contactFormHtml.includes('name="consent"') && contactFormHtml.includes('I agree that SRCA may store my message'),
    'Contact Us asks for consent with a checkbox');
  const noConsent = await fetch(`${base}/contact`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: contactCookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: contactToken, name: 'No Consent', email: 'no-consent@example.com', message: 'This message should not be stored without consent.' }),
  });
  const noConsentHtml = await noConsent.text();
  check(noConsent.status === 422 && noConsentHtml.includes('Check this box so we are allowed to store your message')
    && !(await knex('contacts').where({ email: 'no-consent@example.com' }).first()),
    'Contact Us refuses and stores nothing without consent');
  const privacyHtml = await (await fetch(`${base}/privacy`)).text();
  check(['Last updated', 'AI tools', 'How long we keep it', 'Where your information is stored', 'Keeping it safe'].every(t => privacyHtml.includes(t)),
    'the privacy policy has a date and covers AI, retention, storage and security');
  const contactRedirect = contactSubmission.headers.get('location') || '';
  check(contactSubmission.status === 302 && /^\/thanks\?kind=contact(?:&notification=failed)?$/.test(contactRedirect),
    'Contact Us accepts and confirms a saved general message');
  const savedContact = await knex('contacts').where({ email: 'crm-contact-smoke@example.com' }).first();
  const savedGeneral = savedContact
    ? await knex('inquiries').where({ contact_id: savedContact.contact_id, inquiry_type: 'general' }).first()
    : null;
  check(Boolean(savedContact && savedGeneral && savedContact.country === 'Not provided'
    && savedGeneral.source_page === '/contact' && savedGeneral.message === generalMessage),
  'Contact Us stores its message as a general CRM inquiry');
  if (contactRedirect.includes('notification=failed')) {
    const contactThanks = await (await fetch(`${base}${contactRedirect}`)).text();
    check(contactThanks.includes('saved for our staff') && contactThanks.includes('do not need to submit it again'),
      'the confirmation explains that the CRM message was saved when email notification failed');
  }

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
  check(adminHome.includes('site-admin-toolbar') && /<a href="\/admin"[^>]*>Overview<\/a>/.test(adminHome) &&
    adminHome.includes('/admin/users') && /href="\/#site-admin-toolbar"[^>]*>Admin menu<\/a>/.test(adminHome),
    'admins see an Overview link (the metrics page) and keep admin-only links');
  check(adminHome.includes('data-banner-edit') && adminHome.includes('class="home-hero-photo"'),
    'homepage banner is available for photo editing');
  const aboutPage = await fetch(`${base}/about`, { headers: { cookie: adminLogin.cookie } });
  const aboutHtml = await aboutPage.text();
  check(aboutPage.status === 200 && aboutHtml.includes('class="page-head page-head-with-photo" data-banner-edit') &&
    aboutHtml.includes('class="page-head-photo"'),
    'photo banners on public pages are available for editing');
  const adminOverview = await fetch(`${base}/admin`, { headers: { cookie: adminLogin.cookie }, redirect: 'manual' });
  const adminOverviewHtml = await adminOverview.text();
  check(adminOverview.status === 200 && adminOverviewHtml.includes('href="/admin" aria-current="page">Overview</a>'),
    'admins can open the Overview metrics page from the staff menu');
  const inboxPage = await fetch(`${base}/admin/inquiries`, { headers: { cookie: adminLogin.cookie } });
  const inboxHtml = await inboxPage.text();
  check(inboxPage.status === 200 && inboxHtml.includes('site-admin-toolbar') &&
    inboxHtml.includes('site-head') && inboxHtml.includes('<main id="main" class="admin-main">') &&
    !inboxHtml.includes('admin-head'),
    'admin tools render inside the regular site shell');
  const generalInboxPage = await fetch(`${base}/admin/inquiries?tab=general`, { headers: { cookie: adminLogin.cookie } });
  const generalInboxHtml = await generalInboxPage.text();
  check(generalInboxPage.status === 200 && generalInboxHtml.includes('General messages (1)')
    && generalInboxHtml.includes(generalMessage)
    && !generalInboxHtml.includes('We fund school access programs in the Pacific')
    && /<option(?:\s+[^>]*)?>\s*General message\s*<\/option>/i.test(generalInboxHtml),
  'the General messages filter shows only general contact submissions');
  const fieldPage = await fetch(`${base}/field`, { headers: { cookie: adminLogin.cookie } });
  const fieldHtml = await fieldPage.text();
  check(fieldPage.status === 200 && fieldHtml.includes('site-admin-toolbar') &&
    fieldHtml.includes('site-head public-head') && fieldHtml.includes('data-projects=') &&
    fieldHtml.includes('/js/field.js'),
    'admin field app renders inside the regular site shell');

  const editorLogin = await signIn('editor@srca.org');
  check(editorLogin.response.status === 302 && editorLogin.response.headers.get('location') === '/',
    'editors land on the public site after sign-in');
  const signedInLogin = await fetch(`${base}/admin/login`, { headers: { cookie: editorLogin.cookie } });
  const signedInLoginHtml = await signedInLogin.text();
  check(signedInLogin.status === 200 && signedInLoginHtml.includes('<h1 style="font-size:32px">Staff account</h1>') &&
    signedInLoginHtml.includes('<form method="post" action="/admin/logout">') &&
    /class="btn btn-primary" type="submit" style="width:100%">Sign out<\/button>/.test(signedInLoginHtml) &&
    !signedInLoginHtml.includes('<form method="post" action="/admin/login"'),
    'signed-in staff see a sign-out button instead of the sign-in form');
  const editorHome = await (await fetch(`${base}/`, { headers: { cookie: editorLogin.cookie } })).text();
  check(editorHome.includes('id="edit-mode-toggle"') && editorHome.includes('>Sign out</button>') && editorHome.includes('href="/admin/donor-updates"')
    && !editorHome.includes('href="/admin/inquiries"') && !editorHome.includes('href="/admin/field-entries"')
    && !editorHome.includes('href="/admin/stories"'), 'editors can open donor updates and edit mode from the site toolbar');
  const editorInbox = await fetch(`${base}/admin/inquiries`, { headers: { cookie: editorLogin.cookie } });
  const editorInboxHtml = await editorInbox.text();
  check(editorInbox.status === 200 && editorInboxHtml.includes('site-head public-head')
    && editorInboxHtml.includes('site-admin-toolbar') && editorInboxHtml.includes('href="/admin/pages"')
    && !/<a href="\/admin"[^>]*>Overview<\/a>/.test(editorInboxHtml),
    'the editor workspace uses the shared header and retains its staff navigation');

  const staffRequestPage = await fetch(`${base}/admin/register`);
  const staffRequestHtml = await staffRequestPage.text();
  check(staffRequestPage.status === 200 && !staffRequestHtml.includes('name="role"'),
    'staff account requests do not let applicants choose a role');
  const seededViewerCount = await knex('staff_users').where({ role: 'viewer' }).count({ n: '*' }).first();
  check(Number(seededViewerCount.n) === 0, 'the seeded database has no viewer accounts');
  check(validateAdminAccount({
    email: 'legacy-role-test@srca.org',
    fullName: 'Legacy Role Test',
    password: 'TemporaryPassword!2026',
    role: 'viewer',
  }).some(problem => problem.startsWith('Role must be one of:')),
  'the admin account tool rejects the removed role');

  const usersPage = await fetch(`${base}/admin/users`, { headers: { cookie: adminLogin.cookie } });
  const usersHtml = await usersPage.text();
  check(usersPage.status === 200 && !usersHtml.toLowerCase().includes('viewer')
    && /<option value="admin"[^>]*>\s*Admin\s*<\/option>/.test(usersHtml)
    && /<option value="editor"[^>]*>\s*Board\s*<\/option>/.test(usersHtml)
    && /<option value="field"[^>]*>\s*Field staff\s*<\/option>/.test(usersHtml),
    'the user-management page offers Admin, Board and Field staff');
  const usersToken = usersHtml.match(/name="_csrf" value="([^"]+)"/)?.[1];
  if (!usersToken) throw new Error('User-management page did not provide a CSRF token');
  const rejectedRole = await fetch(`${base}/admin/users`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: adminLogin.cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      _csrf: usersToken,
      full_name: 'Removed Role Test',
      email: 'removed-role-test@srca.org',
      phone: '',
      mfa_method: 'email',
      role: 'viewer',
      password: 'TemporaryPassword!2026',
    }),
  });
  const unexpectedAccount = await knex('staff_users').where({ email: 'removed-role-test@srca.org' }).first();
  check(rejectedRole.status === 302 && rejectedRole.headers.get('location') === '/admin/users#new-user' && !unexpectedAccount,
    'the account-creation endpoint rejects the removed role');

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
  check(fieldRes.status === 200 && fieldBody.user && fieldBody.user.role === 'field', 'field API signs in field staff');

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

  // The Android app now uploads WebP q65 to cut photo data by roughly a third.
  const webpPhotoUuid = '5b0f0c9e-3a5d-4a0f-9a4e-2f7b1c8d6e23';
  fieldRes = await fieldPost('/api/field/photos', {
    client_uuid: webpPhotoUuid,
    entry_uuid: entryBody.client_uuid,
    data: 'data:image/webp;base64,UklGRjYAAABXRUJQVlA4ICoAAACQAQCdASoEAAQAAkA4JaACdLoAA5gA/vDEC/8lP67vKLtc/xbSOhUaAAA=',
  });
  const storedPhoto = await knex('photos').where({ client_uuid: webpPhotoUuid }).first('mime_type');
  check(fieldRes.status === 200 && storedPhoto?.mime_type === 'image/webp',
    'field API accepts and stores the WebP photo the Android app sends');

  const oldCookie = fieldCookie;
  fieldRes = await fieldPost('/api/field/logout', {});
  check(fieldRes.status === 200, 'field API signs out');
  fieldRes = await fetch(`${base}/api/field/me`, { headers: oldCookie ? { cookie: oldCookie } : {} });
  check(fieldRes.status === 401, 'field API reports signed out after logout');

  console.log(failed ? `${failed} failed` : 'All smoke tests passed');
  process.exit(failed ? 1 : 0);
}, 3000);
