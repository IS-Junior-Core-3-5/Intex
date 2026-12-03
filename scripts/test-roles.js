// npm test (part): roles are Admin, Board (stored as 'editor') and Field staff. Field staff can use
// only the field app, and staff phone numbers no longer appear anywhere in the staff site.
process.env.PORT = process.env.PORT_ROLES_TEST || '3995';
delete process.env.RDS_HOSTNAME;
delete process.env.DATABASE_URL;
require('../index');
const { knex } = require('../src/db');

const base = `http://localhost:${process.env.PORT}`;
let failed = 0;
const check = (ok, label) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
};
const csrfOf = html => html.match(/name="_csrf" value="([^"]+)"/)?.[1];
const post = (path, cookie, fields) => fetch(`${base}${path}`, {
  method: 'POST', redirect: 'manual',
  headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields),
});
const get = (path, cookie) => fetch(`${base}${path}`, { headers: { cookie }, redirect: 'manual' });

// Password, then the 6-digit code the code page shows in local test mode.
async function signIn(email) {
  const page = await fetch(`${base}/admin/login`);
  const cookie = page.headers.get('set-cookie')?.split(';')[0];
  await post('/admin/login', cookie, { _csrf: csrfOf(await page.text()), email, password: 'ChangeMe!2026' });
  const codeHtml = await (await get('/admin/verify', cookie)).text();
  const code = codeHtml.match(/the code is <b>(\d{6})<\/b>/)?.[1] || '';
  const done = await post('/admin/verify', cookie, { _csrf: csrfOf(codeHtml), code });
  return { done, cookie: done.headers.get('set-cookie')?.split(';')[0] || cookie };
}

(async () => {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${base}/health`)).ok) break; } catch (e) { /* not listening yet */ }
    await new Promise(r => setTimeout(r, 500));
  }
  try {
    // Field staff: straight to the field app, and nothing else.
    const field = await signIn('field@srca.org');
    check(field.done.headers.get('location') === '/field', 'field staff land on the field app after sign-in');
    check((await get('/field', field.cookie)).status === 200, 'field staff can open the field app');
    for (const path of ['/admin/inquiries', '/admin/field-entries', '/admin/stories', '/admin/users', '/admin/audit', '/admin/export.csv', '/admin/content-records/projects']) {
      const res = await get(path, field.cookie);
      check(res.status === 302 && res.headers.get('location') === '/field', `field staff are sent back to the field app from ${path}`);
    }
    const donor = await get('/admin/donor-updates', field.cookie);
    check(donor.status === 302 && donor.headers.get('location') === '/field', 'field staff cannot open donor updates');
    const home = await (await get('/', field.cookie)).text();
    check(home.includes('href="/field">Field app</a>') && home.includes('Field staff') && !home.includes('id="edit-mode-toggle"')
      && !home.includes('href="/admin/inquiries"'), 'field staff see only the field app link and sign-out on the public site');
    const inlineEdit = await post('/admin/inline-edit', field.cookie, { _csrf: csrfOf(home) });
    check(inlineEdit.status !== 200, 'field staff cannot edit public pages');
    check((await get('/api/field/projects', field.cookie)).status === 200, 'field staff can sync through the field API');

    // Board (stored as editor): the staff site, shown as "Board".
    const board = await signIn('editor@srca.org');
    check(board.done.headers.get('location') === '/', 'Board members land on the site after sign-in');
    check((await get('/admin/inquiries', board.cookie)).status === 200, 'Board members can open the inquiries');
    const boardHome = await (await get('/', board.cookie)).text();
    check(boardHome.includes('John Kiriau, Board'), 'the toolbar shows the Board label, not "editor"');
    check((await get('/admin/users', board.cookie)).status === 403, 'Board members cannot manage users');

    // Admin: role names and no staff phone numbers on the Users page.
    const admin = await signIn('admin@srca.org');
    const users = await (await get('/admin/users', admin.cookie)).text();
    check(users.includes('Field staff') && users.includes('Board') && !/<th[^>]*>Phone<\/th>/.test(users) && !users.includes('type="tel"'),
      'the Users page shows Admin, Board and Field staff and has no phone fields');
    const inbox = await (await get('/admin/inquiries', admin.cookie)).text();
    check(!/<option[^>]*>\s*Grace Tanaboe\s*<\/option>/.test(inbox), 'field staff are not offered as inquiry owners');

    const register = await (await fetch(`${base}/admin/register`)).text();
    check(!register.includes('type="tel"') && !register.includes('name="phone"'), 'the account request form does not ask for a phone number');

    // An admin can create a field staff account.
    const created = await post('/admin/users', admin.cookie, {
      _csrf: csrfOf(users), full_name: 'Test Field Worker', email: 'fieldtest@example.org', role: 'field', password: 'Field-Test-Pass-2026',
    });
    const row = await knex('staff_users').where({ email: 'fieldtest@example.org' }).first('role', 'phone');
    check(created.status === 302 && row && row.role === 'field' && row.phone == null, 'admins can create a Field staff account (no phone stored)');
  } catch (err) {
    failed++;
    console.error('FAIL role test crashed:', err);
  }
  console.log(failed ? `${failed} role checks failed` : 'All role checks passed');
  await knex.destroy().catch(() => {});
  process.exit(failed ? 1 : 0);
})();
