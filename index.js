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

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1); // the load balancer terminates HTTPS and tells us via X-Forwarded-Proto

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
      imgSrc: ["'self'", 'data:', 'blob:'],
      styleSrc: ["'self'", 'https://fonts.googleapis.com'],
      styleSrcAttr: ["'unsafe-inline'"], // small style="" attributes (e.g. progress bar widths); no inline scripts allowed
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'"],
      upgradeInsecureRequests: isProd ? [] : null,
    },
  },
  hsts: isProd,
}));
app.use(compression()); // gzip keeps pages small on slow 3G
app.use(express.urlencoded({ extended: false, limit: '200kb' }));
app.use(express.json({ limit: '6mb' })); // field app sync sends compressed photos as base64
app.use(express.static(path.join(__dirname, 'public'), { maxAge: isProd ? '7d' : 0 }));

// Sessions live in PostgreSQL (through Knex) on AWS so every server behind the load balancer shares them.
// The session cookie is httpOnly (JavaScript can't read it) and secure (HTTPS only) in production.
const sessionOptions = {
  secret: sessionSecret || 'dev-only-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 1000 * 60 * 60 * 8 },
};
if (db.usingRds) {
  const { ConnectSessionKnexStore } = require('connect-session-knex');
  sessionOptions.store = new ConnectSessionKnexStore({ knex, tableName: 'sessions', createTable: false });
}
app.use(session(sessionOptions));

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
app.use('/admin', require('./routes/admin'));
app.use('/field', require('./routes/field'));
app.use('/api/field', require('./routes/field-api'));

app.use((req, res) => res.status(404).render('error', { title: 'Page not found', message: 'That page does not exist. Check the address or go back to the home page.' }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('error', { title: 'Something went wrong', message: 'The page could not load. Try again in a minute. If it keeps happening, tell an admin.' });
});

db.ready()
  .then(() => app.listen(PORT, () => console.log(`SRCA app listening on port ${PORT}`)))
  .catch(err => {
    console.error('Could not connect to the database:', err.message);
    process.exit(1);
  });

module.exports = app;
