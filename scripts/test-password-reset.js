// npm test (part): checks the staff "Forgot your password?" flow end to end on the in-memory database.
// With no email set up locally, the forgot-password page shows the reset link (test mode only),
// which is how this script follows it.
process.env.PORT = process.env.PORT_RESET_TEST || '3998';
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

async function formPage(path, cookie) {
  const page = await fetch(`${base}${path}`, cookie ? { headers: { cookie } } : {});
  const html = await page.text();
  return { page, html, cookie: cookie || page.headers.get('set-cookie')?.split(';')[0], token: html.match(/name="_csrf" value="([^"]+)"/)?.[1] };
}

const postForm = (path, cookie, fields) => fetch(`${base}${path}`, {
  method: 'POST',
  redirect: 'manual',
  headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields),
});

// Full sign-in: password, then the 6-digit code shown on the code page in test mode.
async function signIn(email, password) {
  const login = await formPage('/admin/login');
  const step1 = await postForm('/admin/login', login.cookie, { _csrf: login.token, email, password });
  if (step1.headers.get('location') !== '/admin/verify') return { step1 };
  const codePage = await formPage('/admin/verify', login.cookie);
  const code = codePage.html.match(/the code is <b>(\d{6})<\/b>/)?.[1] || '';
  const step2 = await postForm('/admin/verify', login.cookie, { _csrf: codePage.token, code });
  return { step1, step2 };
}

setTimeout(async () => {
  try {
    const loginPage = await (await fetch(`${base}/admin/login`)).text();
    check(loginPage.includes('href="/admin/forgot-password"'), 'the sign-in page links to Forgot your password');

    const forgot = await formPage('/admin/forgot-password');
    check(forgot.page.status === 200 && forgot.html.includes('Email me a reset link'), 'the forgot-password page loads');

    const badEmail = await postForm('/admin/forgot-password', forgot.cookie, { _csrf: forgot.token, email: 'not-an-email' });
    check(badEmail.status === 400 && (await badEmail.text()).includes('Enter a valid email address'), 'an invalid email is rejected');

    const unknown = await postForm('/admin/forgot-password', forgot.cookie, { _csrf: forgot.token, email: 'nobody-here@example.com' });
    const unknownHtml = await unknown.text();
    check(unknown.status === 200 && unknownHtml.includes('If that email belongs to an active') && !unknownHtml.includes('/admin/reset-password/'),
      'an unknown email gets the same message and no reset link');

    const request = await postForm('/admin/forgot-password', forgot.cookie, { _csrf: forgot.token, email: 'Editor@SRCA.org' });
    const requestHtml = await request.text();
    const resetPath = requestHtml.match(/href="https?:\/\/[^/"]+(\/admin\/reset-password\/[A-Za-z0-9_\-.]+)"/)?.[1];
    check(request.status === 200 && requestHtml.includes('If that email belongs to an active') && Boolean(resetPath),
      'a staff email (any letter case) gets the same message, plus the link in test mode');

    const tampered = await fetch(`${base}${resetPath}x`);
    check(tampered.status === 400 && (await tampered.text()).includes('expired or was already used'), 'a changed reset link is refused');

    const resetForm = await formPage(resetPath, forgot.cookie);
    check(resetForm.page.status === 200 && resetForm.html.includes('Choose a new password'), 'a valid reset link opens the new-password form');

    const tooShort = await postForm(resetPath, forgot.cookie, { _csrf: resetForm.token, password: 'short', password_confirm: 'short' });
    check(tooShort.status === 400 && (await tooShort.text()).includes('Use at least 12 characters'), 'the reset form rejects a short password');

    const newPassword = 'Reset test passphrase 2026';
    const mismatch = await postForm(resetPath, forgot.cookie, { _csrf: resetForm.token, password: newPassword, password_confirm: `${newPassword}!` });
    check(mismatch.status === 400 && (await mismatch.text()).includes("The passwords don&#39;t match"), 'the reset form rejects passwords that do not match');

    const done = await postForm(resetPath, forgot.cookie, { _csrf: resetForm.token, password: newPassword, password_confirm: newPassword });
    check(done.status === 302 && done.headers.get('location') === '/admin/login', 'saving a new password returns to sign in');
    const afterReset = await (await fetch(`${base}/admin/login`, { headers: { cookie: forgot.cookie } })).text();
    check(afterReset.includes('Your password was changed'), 'the sign-in page confirms the password was changed');

    const reused = await fetch(`${base}${resetPath}`);
    check(reused.status === 400, 'a reset link stops working after it is used');

    const oldPassword = await signIn('editor@srca.org', 'ChangeMe!2026');
    check(oldPassword.step1.status === 401, 'the old password no longer signs in');

    const newLogin = await signIn('editor@srca.org', newPassword);
    check(newLogin.step1.headers.get('location') === '/admin/verify' && newLogin.step2?.status === 302
      && newLogin.step2.headers.get('location') === '/', 'the new password signs in, still with the 2-step email code');

    const pending = await knex('staff_users').where({ approval_status: 'pending' }).first();
    if (pending) {
      const pendingReq = await postForm('/admin/forgot-password', forgot.cookie, { _csrf: forgot.token, email: pending.email });
      check(!(await pendingReq.text()).includes('/admin/reset-password/'), 'accounts waiting for approval get no reset link');
    }

    const logged = await knex('audit_log').whereIn('action', ['password_reset_requested', 'password_reset']).pluck('action');
    check(logged.includes('password_reset_requested') && logged.includes('password_reset'), 'the request and the reset are in the audit log');
  } catch (err) {
    failed++;
    console.log(`FAIL password reset test crashed: ${err.message}`);
  }
  console.log(failed ? `${failed} password reset checks failed` : 'All password reset checks passed');
  process.exit(failed ? 1 : 0);
}, 3000);
