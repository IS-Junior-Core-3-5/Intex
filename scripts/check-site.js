// Deployment check for the website (npm run check:site -- http://your-site).
// It visits the site like a browser would and prints PASS, FAIL or WARN for each check, so the
// team can see right away whether a deploy actually works. It exits with code 1 if anything failed.
//
// How this differs from tools/devops/verify.mjs: verify.mjs only checks the home page, /health and
// the HTTP-to-HTTPS redirect. This script checks every public page, the login and access rules,
// static files, security headers, page size, and (optionally) a real staff sign-in.
//
// Usage:
//   npm run check:site                                   (checks http://localhost:8080)
//   npm run check:site -- https://your-domain            (checks a deployed site)
//   npm run check:site -- https://your-domain --expect-rds   (also require /health to say "rds")
//   npm run check:site -- https://your-domain --write    (also sends ONE test inquiry; see below)
// Optional sign-in test: set SRCA_TEST_EMAIL and SRCA_TEST_PASSWORD before running.
//
// Read-only by default: without --write it never submits the contact form or changes data.
// (The app does store a session row for visitors, same as any browser visit.)
// Uses only Node's built-in fetch, so no extra packages are needed.

const args = process.argv.slice(2);
const flags = new Set(args.filter(a => a.startsWith('--')));
const baseArg = args.find(a => !a.startsWith('--')) || 'http://localhost:8080';
const expectRds = flags.has('--expect-rds');
const allowWrite = flags.has('--write');

const ONE_MB = 1024 * 1024;
const SLOW_MS = 5000; // the brief says main content must be readable within 5 seconds on slow 3G

let base;
try {
  base = new URL(baseArg);
  if (!['http:', 'https:'].includes(base.protocol)) throw new Error('not http');
} catch {
  console.error(`"${baseArg}" is not a web address. Example: npm run check:site -- https://srca.example.org`);
  process.exit(1);
}

// ---------- counters and output ----------
let passed = 0;
let failed = 0;
let warned = 0;
const pass = msg => { passed++; console.log(`PASS  ${msg}`); };
const fail = msg => { failed++; console.log(`FAIL  ${msg}`); };
const warn = msg => { warned++; console.log(`WARN  ${msg}`); };
const info = msg => console.log(`      ${msg}`);
const section = name => console.log(`\n== ${name} ==`);

// ---------- a tiny cookie jar ----------
// Node's fetch does not remember cookies, so we keep the session cookie ourselves.
// That lets the CSRF token from one page be used on the next request, like a browser.
const jar = new Map();
function saveCookies(res) {
  for (const line of res.headers.getSetCookie?.() || []) {
    const [pair] = line.split(';');
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
}
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');

// ---------- one request ----------
// Never follows redirects automatically, so we can check where a redirect points.
// Returns the response plus its body text, size in bytes and how long it took.
async function request(path, { method = 'GET', form } = {}) {
  const url = new URL(path, base);
  const headers = { 'user-agent': 'srca-check-site/1.0' };
  if (jar.size) headers.cookie = cookieHeader();
  let body;
  if (form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(form).toString();
  }
  const started = Date.now();
  try {
    const res = await fetch(url, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(20000) });
    const buf = Buffer.from(await res.arrayBuffer());
    saveCookies(res);
    return { res, status: res.status, text: buf.toString('utf8'), bytes: buf.length, ms: Date.now() - started, type: res.headers.get('content-type') || '' };
  } catch (err) {
    return { error: err.cause?.code || err.name || err.message, ms: Date.now() - started };
  }
}

// Error pages from nginx (the web server in front of Node on Beanstalk) mean the request
// never reached our Express app. Our own pages never contain the word "nginx".
const isNginxPage = text => /<center>\s*nginx/i.test(text) || /<hr>\s*<center>nginx/i.test(text) || /^\s*<html>\s*<head><title>\d{3}/i.test(text);

// Explains a status code that is not what we expected, with the most likely cause.
function explain(r) {
  if (r.error) return `could not connect (${r.error}). Is the address right and the site running?`;
  if (isNginxPage(r.text)) {
    if (r.status === 502) return 'nginx 502 Bad Gateway: the Node app is not running or crashed. Check the Beanstalk logs.';
    if (r.status === 504) return 'nginx 504 Gateway Timeout: the app is too slow or stuck (often the database connection).';
    return `nginx ${r.status} page: the request never reached the app.`;
  }
  if (r.status === 503 && r.text.includes('unreachable')) return '503: the app is up but cannot reach the database.';
  if (r.status >= 500) return `${r.status} server error from the app. Check the Beanstalk logs.`;
  return `status ${r.status}`;
}

const redirectsTo = (r, target) => [301, 302, 303, 307, 308].includes(r.status)
  && new URL(r.res.headers.get('location') || '', base).pathname === target;

// Pulls the hidden CSRF token out of a form. Every POST in the app must send it back.
const csrfFrom = html => (html.match(/name="_csrf"\s+value="([^"]+)"/) || [])[1];

const kb = n => `${(n / 1024).toFixed(1)} KB`;

async function main() {
  console.log(`Checking ${base.origin}${expectRds ? ' (expecting RDS)' : ''}${allowWrite ? ' (--write: will send one test inquiry)' : ''}`);

  // ---------- 1. health check ----------
  section('Health check');
  const h = await request('/health');
  if (h.error) {
    fail(`/health ${explain(h)}`);
    console.log('\nStopping: the site cannot be reached, so the other checks would all fail too.');
    return;
  }
  let health = null;
  try { health = JSON.parse(h.text); } catch { /* not JSON, reported below */ }
  if (h.status === 200 && health && h.type.includes('json')) {
    pass(`/health 200 JSON status="${health.status}" database="${health.database}" (${h.ms} ms)`);
  } else {
    fail(`/health ${health ? `${h.status} ${JSON.stringify(health)}` : explain(h)}`);
  }
  if (expectRds) {
    if (health?.database === 'rds') pass('/health says the app is using RDS');
    else fail(`/health database is "${health?.database}", expected "rds". The app is not connected to RDS (check RDS_HOSTNAME and NODE_ENV=production in Beanstalk).`);
  } else if (health?.database) {
    info(`Database reported by the app: ${health.database} (add --expect-rds to require "rds")`);
  }

  // ---------- 2. public pages ----------
  // Each page must return 200 with HTML. We also report size and time, because pages used in
  // the Solomon Islands must stay under 1 MB and load fast on slow connections.
  section('Public pages (status, size, time)');
  const publicPages = ['/', '/about', '/our-work', '/our-work/education', '/impact', '/businesses',
    '/get-involved', '/get-involved/donors', '/get-involved/universities', '/get-involved/businesses',
    '/university-projects', '/contact', '/privacy', '/thanks'];
  let home = null;
  for (const path of publicPages) {
    const r = await request(path);
    if (path === '/') home = r;
    if (r.status === 200 && r.type.includes('text/html')) {
      pass(`${path.padEnd(28)} 200  ${kb(r.bytes).padStart(9)}  ${r.ms} ms`);
      if (r.bytes > ONE_MB) warn(`${path} HTML is ${kb(r.bytes)}, over the 1 MB first-load budget`);
      if (r.ms > SLOW_MS) warn(`${path} took ${r.ms} ms (over ${SLOW_MS} ms even before slow 3G)`);
    } else {
      fail(`${path.padEnd(28)} ${r.status === 200 ? `200 but content-type is "${r.type}"` : explain(r)}`);
    }
  }
  info('Sizes are uncompressed HTML only; the server gzips them, and CSS/JS/images load separately.');

  // ---------- 3. security headers ----------
  // Helmet (index.js) adds these. If they are missing, something in front of the app is
  // replacing responses, or helmet was removed.
  section('Security headers (on the home page)');
  if (home?.res) {
    const hdr = name => home.res.headers.get(name);
    if (hdr('content-security-policy')) pass('content-security-policy is set');
    else fail('content-security-policy header is missing');
    if ((hdr('x-content-type-options') || '').toLowerCase() === 'nosniff') pass('x-content-type-options: nosniff');
    else fail('x-content-type-options: nosniff header is missing');
    if (base.protocol === 'https:') {
      if (hdr('strict-transport-security')) pass('strict-transport-security (HSTS) is set');
      else warn('strict-transport-security is missing on HTTPS (is NODE_ENV=production set?)');
    }
    if (hdr('x-powered-by')) warn(`x-powered-by header reveals "${hdr('x-powered-by')}"`);
  } else {
    fail('could not load the home page to read its headers');
  }

  // ---------- 4. staff areas must be locked when signed out ----------
  section('Access control (signed out)');
  const login = await request('/admin/login');
  if (login.status === 200 && csrfFrom(login.text)) pass('/admin/login 200 and the form has a _csrf token');
  else fail(`/admin/login ${login.status === 200 ? 'loaded but has no _csrf field' : explain(login)}`);

  const admin = await request('/admin');
  if (redirectsTo(admin, '/admin/login')) pass('/admin redirects to /admin/login when signed out');
  else fail(`/admin should redirect to /admin/login when signed out, got ${explain(admin)}`);

  const field = await request('/field');
  if (redirectsTo(field, '/admin/login')) pass('/field redirects to /admin/login when signed out');
  else fail(`/field should redirect to /admin/login when signed out, got ${explain(field)}`);

  const api = await request('/api/field/projects');
  let apiJson = null;
  try { apiJson = JSON.parse(api.text); } catch { /* reported below */ }
  if (api.status === 401 && apiJson) pass(`/api/field/projects 401 JSON ${JSON.stringify(apiJson)} when signed out`);
  else fail(`/api/field/projects should be 401 JSON when signed out, got ${explain(api)}`);

  // ---------- 5. static files ----------
  // If these fail, the "public" folder was left out of the deploy zip.
  section('Static files');
  for (const path of ['/css/site.css', '/js/field.js', '/js/site.js', '/sw.js', '/manifest.webmanifest']) {
    const r = await request(path);
    if (r.status === 200 && r.bytes > 0) pass(`${path.padEnd(24)} 200  ${kb(r.bytes).padStart(9)}`);
    else fail(`${path} ${explain(r)}`);
  }

  // ---------- 6. unknown address shows the APP's 404 page ----------
  // Our app answers unknown paths with its own "Page not found" page. If nginx answers instead,
  // the request never reached Node (wrong proxy setup, or the app is not running).
  section('Not-found page');
  const nf = await request(`/this-page-does-not-exist-${Date.now()}`);
  if (nf.status === 404 && nf.text.includes('That page does not exist')) pass('unknown path returns the app\'s own 404 page');
  else if (isNginxPage(nf.text)) fail(`unknown path returned nginx's ${nf.status} page: request never reached the app`);
  else fail(`unknown path should be the app's 404 page, got ${explain(nf)}`);

  // ---------- 7. optional: real staff sign-in ----------
  const email = process.env.SRCA_TEST_EMAIL;
  const password = process.env.SRCA_TEST_PASSWORD;
  section('Staff sign-in');
  if (!email || !password) {
    info('Skipped. Set SRCA_TEST_EMAIL and SRCA_TEST_PASSWORD to test signing in.');
  } else {
    await checkSignIn(email, password);
  }

  // ---------- 8. optional: one test inquiry ----------
  section('Contact form submission');
  if (!allowWrite) {
    info('Skipped (read-only). Add --write to send one clearly marked test inquiry.');
  } else {
    await checkContactForm();
  }
}

// Signs in, opens three staff pages, then signs out. Uses the cookie jar and CSRF token
// exactly like a browser. The password is never printed.
async function checkSignIn(email, password) {
  const page = await request('/admin/login');
  const token = csrfFrom(page.text);
  if (!token) return fail('cannot sign in: no _csrf token on /admin/login');
  if (!jar.size) {
    // In production the session cookie is "secure", so the app only sends it over HTTPS.
    return fail(`no session cookie was set${base.protocol === 'http:' ? '. In production the cookie only works over HTTPS; run this against the https:// address' : ''}`);
  }
  const r = await request('/admin/login', { method: 'POST', form: { _csrf: token, email, password } });
  if (r.status === 401) return fail(`sign-in rejected for ${email}: wrong email or password, or the account is inactive`);
  if (r.status === 429) return fail('sign-in rate limited (10 tries per 15 minutes). Wait and try again.');
  if (r.status === 403 && r.text.includes('Form expired')) return fail('sign-in got 403 "Form expired": the session cookie was not kept between requests');
  if (r.status === 403) return fail(`sign-in blocked for ${email}: the account is waiting for approval or turned off`);
  if (r.status === 503) return fail('password accepted, but the 2-step code could not be sent (check SMTP_* / TWILIO_* settings)');
  if (![302, 303].includes(r.status)) return fail(`sign-in returned ${explain(r)}`);
  // Two-step sign-in: a correct password sends a code to a real inbox or phone, which a script can't read.
  if (redirectsTo(r, '/admin/verify')) {
    pass(`password accepted for ${email} and a 2-step code was sent; finish the sign-in test in a browser`);
    return;
  }
  pass(`signed in as ${email}`);

  let csrfAfter = null;
  for (const path of ['/admin', '/admin/inquiries', '/admin/field-entries']) {
    const p = await request(path);
    if (p.status === 200 && p.type.includes('text/html')) {
      pass(`${path.padEnd(22)} 200 (signed in)  ${p.ms} ms`);
      csrfAfter = csrfAfter || csrfFrom(p.text);
    } else if (redirectsTo(p, '/admin/login')) {
      fail(`${path} sent us back to sign in: the session was not kept (sessions table, or SESSION_SECRET differs between servers?)`);
    } else {
      fail(`${path} ${explain(p)}`);
    }
  }

  // Sign out with the new CSRF token (it changes after sign-in), then make sure /admin is locked again.
  const out = await request('/admin/logout', { method: 'POST', form: { _csrf: csrfAfter || '' } });
  const after = await request('/admin');
  if ([302, 303].includes(out.status) && redirectsTo(after, '/admin/login')) pass('signed out, and /admin is locked again');
  else fail(`sign-out did not work (logout ${out.status}, /admin afterwards ${after.status})`);
}

// Sends ONE test inquiry through the real contact form, then checks it lands on /thanks.
// Clearly labeled so staff can find and delete it: name "Deploy Check", email deploy-check@example.com.
async function checkContactForm() {
  const page = await request('/contact');
  const token = csrfFrom(page.text);
  const pillarId = (page.text.match(/name="pillars" value="(\d+)"/) || [])[1];
  if (!token) return fail('cannot submit: no _csrf token on /contact');
  if (!pillarId) return fail('cannot submit: the form has no pillar checkboxes (pillars table is empty; load lookup data)');
  const r = await request('/contact', {
    method: 'POST',
    form: {
      _csrf: token,
      source_page: '/deploy-check',
      website: '', // honeypot: must stay empty or the app silently drops the message
      inquiry_type: 'other',
      full_name: 'Deploy Check',
      email: 'deploy-check@example.com',
      country: 'United States',
      pillars: pillarId,
      support: 'expertise',
      message: 'AUTOMATED DEPLOYMENT TEST from scripts/check-site.js. Not a real inquiry. Safe to mark as spam or delete.',
      consent: 'yes',
    },
  });
  if (redirectsTo(r, '/thanks')) {
    pass('test inquiry submitted and redirected to /thanks (look for "Deploy Check" in the admin inbox)');
  } else if (r.status === 422) {
    fail('contact form rejected the test data (422). The form fields may have changed.');
  } else if (r.status === 429) {
    fail('contact form rate limited (5 per 15 minutes per IP). Wait and try again.');
  } else {
    fail(`contact form submission ${explain(r)}`);
  }
}

main()
  .catch(err => fail(`unexpected error: ${err.stack || err.message}`))
  .finally(() => {
    console.log(`\n${passed} passed, ${failed} failed, ${warned} warnings`);
    process.exitCode = failed ? 1 : 0;
  });
