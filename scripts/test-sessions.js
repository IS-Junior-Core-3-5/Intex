// npm test (part): staff stay signed in. The session cookie lasts 90 days and every visit renews it,
// so field staff who come back days later (or go days without signal) don't have to sign in again.
process.env.PORT = process.env.PORT_SESSION_TEST || '3997';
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
const daysLeft = header => {
  const expires = header?.match(/Expires=([^;]+)/i)?.[1];
  return expires ? (Date.parse(expires) - Date.now()) / 864e5 : 0;
};
const postForm = (path, cookie, fields) => fetch(`${base}${path}`, {
  method: 'POST',
  redirect: 'manual',
  headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields),
});

setTimeout(async () => {
  try {
    // Sign in: password, then the 6-digit code shown on the code page in test mode.
    const loginPage = await fetch(`${base}/admin/login`);
    const cookie = loginPage.headers.get('set-cookie')?.split(';')[0];
    const token = (await loginPage.text()).match(/name="_csrf" value="([^"]+)"/)?.[1];
    await postForm('/admin/login', cookie, { _csrf: token, email: 'editor@srca.org', password: 'ChangeMe!2026' });
    const codeHtml = await (await fetch(`${base}/admin/verify`, { headers: { cookie } })).text();
    const code = codeHtml.match(/the code is <b>(\d{6})<\/b>/)?.[1] || '';
    const codeToken = codeHtml.match(/name="_csrf" value="([^"]+)"/)?.[1];
    const verified = await postForm('/admin/verify', cookie, { _csrf: codeToken, code });
    const signedIn = verified.headers.get('set-cookie');
    const session = signedIn?.split(';')[0];
    check(verified.status === 302 && !!session, 'editor signs in');
    check(daysLeft(signedIn) > 89 && /HttpOnly/i.test(signedIn || ''), 'sign-in cookie lasts 90 days and is httpOnly');

    const renewed = await fetch(`${base}/admin/login`, { headers: { cookie: session } });
    const renewedHtml = await renewed.text();
    check(daysLeft(renewed.headers.get('set-cookie')) > 89, 'each visit renews the 90-day sign-in');
    check(renewedHtml.includes('action="/admin/logout"'), 'the same cookie is still signed in on the next visit');

    const logoutToken = renewedHtml.match(/name="_csrf" value="([^"]+)"/)?.[1];
    await postForm('/admin/logout', session, { _csrf: logoutToken });
    const after = await (await fetch(`${base}/admin/login`, { headers: { cookie: session } })).text();
    check(after.includes('action="/admin/login"'), 'signing out still ends the session at once');
  } catch (err) {
    failed++;
    console.error('FAIL session test crashed:', err);
  }
  console.log(failed ? `${failed} session checks failed` : 'All session checks passed');
  await knex.destroy().catch(() => {});
  process.exit(failed ? 1 : 0);
}, 1500);
