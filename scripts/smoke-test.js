// npm test: starts the app on the in-memory database and checks every public page loads.
// It also signs in with the demo admin account to check the staff project pages render.
process.env.PORT = process.env.PORT || '3999';
delete process.env.RDS_HOSTNAME;
delete process.env.DATABASE_URL;
require('../index');

const BASE = `http://localhost:${process.env.PORT}`;
const paths = ['/', '/about', '/our-work', '/our-work/education', '/our-work/basic-needs', '/our-work/jobs', '/impact', '/impact-map', '/businesses', '/accountability', '/privacy', '/get-involved', '/get-involved/donors',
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
const postForm = (path, fields) => request(path, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
});

setTimeout(async () => {
  let failed = 0;
  const check = (ok, label) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`); };

  for (const p of paths) {
    const res = await fetch(`${BASE}${p}`);
    check(res.status === 200, `${res.status} ${p}`);
  }

  const missing = await fetch(`${BASE}/no-such-page`);
  check(missing.status === 404, 'unknown pages return 404');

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
  check(res.status === 302 && ['/admin', '/'].includes(res.headers.get('location') || ''), 'demo admin can sign in');

  for (const [path, expected] of [['/admin/projects', 'Auki water station'], ['/admin/projects/new', 'Add a project'], ['/admin/projects/1', 'Auki water station']]) {
    res = await request(path);
    const html = await res.text();
    check(res.status === 200 && html.includes(expected), `${res.status} ${path}`);
  }

  // The new content editors must render for staff.
  for (const [path, expected] of [
    ['/admin/pages', 'Site content'], ['/admin/pages?page=about-profile', 'About: organization profile'],
    ['/admin/pages?page=privacy', 'Privacy policy'],
    ['/admin/content-records/projects', 'Content records'],
    ['/admin/field-entries', 'Field entries'], ['/admin/stories', 'Stories and consent'],
    ['/admin/users', 'Users and roles'], ['/admin/audit', 'Audit log'],
    ['/admin/pages?page=pillar-education', 'Pillar: Education'],
    ['/admin/pillars', 'Pillars'], ['/admin/university-problems', 'University board'],
    ['/admin/university-problems/new', 'Add a problem'], ['/admin/university-problems/1', 'Low-cost water quality testing kit'],
  ]) {
    res = await request(path);
    const html = await res.text();
    check(res.status === 200 && html.includes(expected), `${res.status} ${path}`);
  }

  // Site content: save a draft, publish it, and check the public page changes.
  res = await request('/admin/pages?page=thanks');
  let html = await res.text();
  const token = csrfFrom(html);
  check(Boolean(token), 'site content editor has a CSRF token');

  // Unsaved preview: shows the editor text on the real page but must not touch the live page.
  const previewTitle = 'Smoke test preview heading';
  const previewBody = 'This preview text must never be published by the smoke test.';
  res = await postForm('/admin/pages/thanks/preview', { _csrf: token, message: previewTitle, inquiry: previewBody });
  check(res.status === 302, 'editor can preview unsaved site content');
  const previewUrl = res.headers.get('location') || '';
  check(previewUrl.startsWith('/thanks?preview='), 'preview opens the public page with a token');
  if (previewUrl.startsWith('/thanks?preview=')) {
    res = await request(previewUrl);
    html = await res.text();
    check(html.includes(previewTitle), 'preview shows unsaved changes');
    check(html.includes('This preview is not public'), 'preview page is marked as not public');
    check(html.includes('noindex'), 'preview page asks search engines to skip it');
    res = await request('/thanks');
    html = await res.text();
    check(!html.includes(previewTitle), 'preview does not change the public page');
  }

  const thanksTitle = 'Smoke test thank-you';
  const thanksBody = 'This thank-you message was published by the automated smoke test.';
  res = await postForm('/admin/pages/thanks/draft', { _csrf: token, message: thanksTitle, inquiry: thanksBody });
  check(res.status === 302, 'editor can save a site content draft');

  res = await request('/admin/pages?page=thanks');
  html = await res.text();
  const versionId = (html.match(/action="\/admin\/pages\/versions\/(\d+)\/publish"/) || [])[1];
  check(Boolean(versionId), 'draft appears in the site content version history');

  // Saved draft preview and page-level preview of all drafts in the group.
  if (versionId) {
    res = await request('/admin/pages/versions/' + versionId + '/preview');
    check(res.status === 302, 'editor can preview a saved draft');
    const draftPreviewUrl = res.headers.get('location') || '';
    if (draftPreviewUrl.startsWith('/thanks?preview=')) {
      res = await request(draftPreviewUrl);
      html = await res.text();
      check(html.includes(thanksTitle), 'saved draft preview shows the draft text');
    }

    res = await request('/admin/pages/thanks/preview-page');
    check(res.status === 302, 'editor can preview all saved drafts for a page');
    const groupPreviewUrl = res.headers.get('location') || '';
    if (groupPreviewUrl.startsWith('/thanks?preview=')) {
      res = await request(groupPreviewUrl);
      html = await res.text();
      check(html.includes(thanksTitle), 'page preview shows saved draft text');
    }
  }

  if (versionId) {
    res = await postForm(`/admin/pages/versions/${versionId}/publish`, { _csrf: token });
    check(res.status === 302, 'editor can publish a site content draft');
    res = await request('/thanks');
    html = await res.text();
    check(html.includes(thanksTitle), 'published site content appears on the public page');
  }

  // Pillars: edit a goal and check the public Our work page.
  res = await postForm('/admin/pillars/1', { _csrf: token, name: 'Education', goal: 'Smoke test education goal.' });
  check(res.status === 302, 'editor can update a pillar');
  res = await request('/our-work');
  html = await res.text();
  check(html.includes('Smoke test education goal.'), 'pillar goal appears on the public Our work page');

  // University board: add a problem and check the public board.
  const problemTitle = 'Smoke test university problem';
  res = await postForm('/admin/university-problems', {
    _csrf: token, title: problemTitle, pillar_id: '1', description: 'A problem created by the automated smoke test.',
    funding_usd: '1000', status: 'open',
  });
  check(res.status === 302, 'editor can add a university problem');
  res = await request('/university-projects');
  html = await res.text();
  check(html.includes(problemTitle), 'new university problem appears on the public board');

  console.log(failed ? `${failed} failed` : 'All smoke tests passed');
  process.exit(failed ? 1 : 0);
}, 3000);
