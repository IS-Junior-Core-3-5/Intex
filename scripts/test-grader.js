// npm test (part): the shared grader account (src/grader.js) signs in with a password only,
// and every other account still needs the emailed code.
process.env.PORT = process.env.PORT_GRADER_TEST || '3996';
process.env.GRADER_EMAIL = 'grader@example.org';
process.env.GRADER_PASSWORD = 'Grader-Test-Pass-2026';
delete process.env.RDS_HOSTNAME;
delete process.env.DATABASE_URL;
require('../index');
const { knex } = require('../src/db');
const { ensureGraderAccount } = require('../src/grader');

const base = `http://localhost:${process.env.PORT}`;
let failed = 0;
const check = (ok, label) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
};

async function passwordStep(email, password) {
  const page = await fetch(`${base}/admin/login`);
  const cookie = page.headers.get('set-cookie')?.split(';')[0];
  const token = (await page.text()).match(/name="_csrf" value="([^"]+)"/)?.[1];
  const res = await fetch(`${base}/admin/login`, {
    method: 'POST', redirect: 'manual',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: token, email, password }),
  });
  return { res, cookie: res.headers.get('set-cookie')?.split(';')[0] || cookie };
}

(async () => {
  // Wait until the app (and the grader account) is ready.
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${base}/health`)).ok) break; } catch (e) { /* not listening yet */ }
    await new Promise(r => setTimeout(r, 500));
  }
  try {
    const grader = await knex('staff_users').where({ email: 'grader@example.org' }).first();
    check(grader && grader.role === 'admin' && grader.is_active && grader.approval_status === 'approved',
      'startup creates the grader account as an approved admin');

    const signIn = await passwordStep('Grader@Example.org', 'Grader-Test-Pass-2026');
    check(signIn.res.status === 302 && signIn.res.headers.get('location') === '/', 'grader signs in with the password alone (no code page)');
    const staffPage = await fetch(`${base}/admin/inquiries`, { headers: { cookie: signIn.cookie }, redirect: 'manual' });
    check(staffPage.status === 200, 'grader can open staff pages');
    const audited = await knex('audit_log').where({ action: 'login', entity_id: String(grader.user_id) }).orderBy('audit_id', 'desc').first();
    check(audited && /password only/.test(audited.detail || ''), 'the password-only sign-in is recorded in the audit log');

    const wrong = await passwordStep('grader@example.org', 'not-the-password-123');
    check(wrong.res.status === 401, 'a wrong grader password is still refused');

    const editor = await passwordStep('editor@srca.org', 'ChangeMe!2026');
    check(editor.res.headers.get('location') === '/admin/verify', 'other staff still get the emailed code step');

    // Turned off by an admin: a restart must not turn it back on, and it can't sign in.
    await knex('staff_users').where({ user_id: grader.user_id }).update({ is_active: false });
    await ensureGraderAccount();
    const after = await knex('staff_users').where({ user_id: grader.user_id }).first('is_active');
    check(after.is_active === false, 'a restart leaves a turned-off grader account off');
    const blocked = await passwordStep('grader@example.org', 'Grader-Test-Pass-2026');
    check(blocked.res.status === 403, 'a turned-off grader account cannot sign in');

    // Without the settings, the grader email gets the normal code step.
    await knex('staff_users').where({ user_id: grader.user_id }).update({ is_active: true });
    delete process.env.GRADER_PASSWORD;
    const off = await passwordStep('grader@example.org', 'Grader-Test-Pass-2026');
    check(off.res.headers.get('location') === '/admin/verify', 'with GRADER_PASSWORD removed, the grader needs the code like everyone else');
  } catch (err) {
    failed++;
    console.error('FAIL grader test crashed:', err);
  }
  console.log(failed ? `${failed} grader checks failed` : 'All grader checks passed');
  await knex.destroy().catch(() => {});
  process.exit(failed ? 1 : 0);
})();
