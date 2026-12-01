// npm test: starts the app on the in-memory database and checks every public page loads.
// For the full browser test (login + MFA, inbox, 10-entry airplane-mode sync) see TESTING in README.
process.env.PORT = process.env.PORT || '3999';
delete process.env.RDS_HOSTNAME;
delete process.env.DATABASE_URL;
require('../index');

const paths = ['/', '/about', '/our-work', '/our-work/education', '/our-work/basic-needs', '/our-work/jobs', '/stories/1',
  '/impact-map', '/businesses', '/accountability', '/privacy', '/get-involved', '/get-involved/donors',
  '/get-involved/universities', '/get-involved/businesses', '/university-projects', '/contact', '/thanks', '/health', '/admin/login'];

setTimeout(async () => {
  let failed = 0;
  for (const p of paths) {
    const res = await fetch(`http://localhost:${process.env.PORT}${p}`);
    const ok = res.status === 200;
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${res.status} ${p}`);
  }
  const guarded = await fetch(`http://localhost:${process.env.PORT}/admin/inquiries`, { redirect: 'manual' });
  console.log(`${guarded.status === 302 ? 'PASS' : 'FAIL'} admin pages need sign in`);
  if (guarded.status !== 302) failed++;
  console.log(failed ? `${failed} failed` : 'All smoke tests passed');
  process.exit(failed ? 1 : 0);
}, 3000);
