// SRCA web app entry point: public site, staff admin site and the offline field app.
// Runs on AWS Elastic Beanstalk (Node.js) behind an Application Load Balancer.
const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const compression = require('compression');

const app = express();
const PORT = process.env.PORT || 8080; // Beanstalk sets PORT; 8080 is its default
const isProd = process.env.NODE_ENV === 'production';
const sessionSecret = process.env.SESSION_SECRET;
if (isProd && (sessionSecret?.trim().length ?? 0) < 32) {
  throw new Error('Production requires SESSION_SECRET with at least 32 characters.');
}
const db = require('./src/db');
const { knex } = db;
const { csrf, fmtDate, fmtNum } = require('./src/helpers');
const { ROLES, roleLabel } = require('./src/auth');

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.locals.contact = {};
app.locals.pillarPages = {};
app.locals.roleLabel = roleLabel; // views show "Board" and "Field staff", never the stored value
// Beanstalk has two proxies in front of Node: the ALB and nginx on the instance. Trusting only 1 hop
// makes req.ip the ALB's address, so every visitor shares one rate-limit bucket.
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || (isProd ? 2 : 1)));

// Health check for the load balancer and Beanstalk. Must stay fast and not need a login.
app.get('/health', async (req, res) => {
  try {
    await knex.raw('SELECT 1');
    res.json({ status: 'ok', database: db.usingRds ? 'rds' : 'in-memory' });
  } catch (err) {
    res.status(503).json({ status: 'error', database: 'unreachable' });
  }
});

// HTTP to HTTPS redirect (the ALB listener can also do this; doing it here too is a safe default).
app.use((req, res, next) => {
  if (isProd && process.env.FORCE_HTTPS !== 'false' && req.get('x-forwarded-proto') === 'http') {
    return res.redirect(301, `https://${req.get('host')}${req.originalUrl}`);
  }
  next();
});

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https://tile.openstreetmap.org'],
      styleSrc: ["'self'", 'https://fonts.googleapis.com'],
      styleSrcAttr: ["'unsafe-inline'"], // small style="" attributes (e.g. progress bar widths); no inline scripts allowed
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'"],
      upgradeInsecureRequests: isProd ? [] : null,
    },
  },
  hsts: isProd,
  // Send the Referer to our own pages only, so the contact form can record its source page.
  referrerPolicy: { policy: 'same-origin' },
}));
app.use(compression()); // gzip keeps pages small on slow 3G
app.use(express.urlencoded({ extended: false, limit: '200kb' }));
app.use(express.json({ limit: '6mb' })); // field app sync sends compressed photos as base64
app.use(express.static(path.join(__dirname, 'public'), { maxAge: isProd ? '7d' : 0 }));
app.use('/vendor/leaflet/1.9.4', express.static(path.dirname(require.resolve('leaflet')), {
  maxAge: isProd ? '1y' : 0,
  immutable: isProd,
}));

// Sessions live in PostgreSQL (through Knex) on AWS so every server behind the load balancer shares them.
// The session cookie is httpOnly (JavaScript can't read it) and secure (HTTPS only) in production.
// Staff stay signed in: field staff may go days without signal, and US staff use the site off and on.
// `rolling` renews the 90-day lifetime on every request, so anyone who uses the site at least once
// every 90 days never has to sign in again. Signing out, deactivating the account, or resetting the
// password still ends the session at once (see the check below and routes/password-reset.js).
const SESSION_DAYS = 90;
const sessionOptions = {
  secret: sessionSecret || 'dev-only-secret-change-me',
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000 },
};
if (db.usingRds) {
  const { ConnectSessionKnexStore } = require('connect-session-knex');
  sessionOptions.store = new ConnectSessionKnexStore({ knex, tableName: 'sessions', createTable: false });
}
app.use(session(sessionOptions));

// Re-check the signed-in staff member on every request, so a role change or a deactivated
// account takes effect at once instead of when the session runs out.
app.use(async (req, res, next) => {
  if (!req.session.user) return next();
  const fresh = await knex('staff_users').where({ user_id: req.session.user.user_id, is_active: true, approval_status: 'approved' }).first('role');
  if (!fresh) delete req.session.user;
  else if (ROLES.includes(fresh.role)) req.session.user.role = fresh.role;
  else delete req.session.user;
  next();
});

// Values every view can use.
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  res.locals.path = req.path;
  res.locals.fmtDate = fmtDate;
  res.locals.fmtNum = fmtNum;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  next();
});
app.use(csrf);

app.use('/', require('./routes/public'));
app.use('/admin/donor-updates', require('./routes/donor-updates'));
app.use('/admin', require('./src/grader').router); // shared INTEX grader login (off unless configured)
app.use('/admin', require('./routes/password-reset'));
app.use('/admin', require('./routes/staff-users'));
app.use('/admin', require('./routes/deletes')); // admin-only deletes (confirm box, audited)
app.use('/admin', require('./routes/contact-edit')); // edit CRM contact details
app.use('/admin', require('./routes/admin'));
app.use('/field', require('./routes/field'));
app.use('/api/field', require('./routes/field-api'));

app.use((req, res) => res.status(404).render('error', { title: 'Page not found', message: 'That page does not exist. Check the address or go back to the home page.' }));
app.use((err, req, res, next) => {
  // Body-parser errors (bad JSON, body too large) happen before the middleware that sets
  // res.locals.user, so the error page itself crashed and Express showed a raw stack trace.
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(err);
  // The field app reads JSON from /api, so answer it in JSON.
  if (req.path.startsWith('/api/')) return res.status(status).json({ error: status === 500 ? 'server_error' : 'bad_request' });
  res.locals.user ??= null;
  res.locals.path ??= req.path;
  res.status(status).render('error', { title: 'Something went wrong', message: 'The page could not load. Try again in a minute. If it keeps happening, tell an admin.' });
});

db.ready()
  // Optional shared grader login for INTEX grading (off unless GRADER_EMAIL and GRADER_PASSWORD are set).
  .then(() => require('./src/grader').ensureGraderAccount())
  .then(() => app.listen(PORT, () => console.log(`SRCA app listening on port ${PORT}`)))
  .catch(err => {
    console.error('Could not connect to the database:', err.message);
    process.exit(1);
  });

module.exports = app;
