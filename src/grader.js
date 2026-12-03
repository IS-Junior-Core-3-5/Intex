// Grader account: one shared staff login for the INTEX TAs and judges that signs in with a password
// only (no emailed code), so graders don't each need an account and an inbox.
//
// It is OFF unless both settings exist (Beanstalk environment properties; keep the password in
// Secrets Manager like RDS_PASSWORD):
//   GRADER_EMAIL     the login email, e.g. grader@solomonrise.3-05.is404.net
//   GRADER_PASSWORD  at least 12 characters; never in the repo
//   GRADER_ROLE      optional: admin (default) or editor; used only when the account is created
//
// At startup the account is created if missing. If it exists, only its password is updated, so an
// admin can still turn it off on Users and roles. Only this one email skips the code step; every
// other account still signs in with password + emailed code (routes/admin.js).
// To end the exception after grading: remove GRADER_EMAIL and GRADER_PASSWORD (the environment
// restarts), then turn the account off on Users and roles.
const express = require('express');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const { knex } = require('./db');
const auth = require('./auth');
const { audit } = require('./helpers');

const MIN_LENGTH = 12;
const graderEmail = () => String(process.env.GRADER_EMAIL || '').trim().toLowerCase();
const graderPassword = () => String(process.env.GRADER_PASSWORD || '');
const enabled = () => Boolean(graderEmail()) && graderPassword().length >= MIN_LENGTH;

async function ensureGraderAccount(db = knex) {
  if (!graderEmail() && !graderPassword()) return null;
  if (!enabled()) {
    console.error(`Grader account skipped: set GRADER_EMAIL and a GRADER_PASSWORD of at least ${MIN_LENGTH} characters.`);
    return null;
  }
  const role = process.env.GRADER_ROLE === 'editor' ? 'editor' : 'admin';
  const email = graderEmail();
  const existing = await db('staff_users').where({ email }).first('user_id', 'password_hash');
  if (existing) {
    // Keep the password in step with the setting, but leave role and on/off to the admins.
    if (!(await bcrypt.compare(graderPassword(), existing.password_hash))) {
      await db('staff_users').where({ user_id: existing.user_id }).update({ password_hash: await auth.hashPassword(graderPassword()) });
      await db('audit_log').insert({ user_id: null, action: 'grader password set', entity: 'staff_user', entity_id: String(existing.user_id), detail: 'From GRADER_PASSWORD at startup' });
    }
    return existing.user_id;
  }
  const [row] = await db('staff_users').insert({
    email, full_name: process.env.GRADER_NAME || 'INTEX Grader', role,
    password_hash: await auth.hashPassword(graderPassword()),
    is_active: true, approval_status: 'approved', contact_verified_at: db.fn.now(),
  }).returning('user_id');
  await db('audit_log').insert({ user_id: null, action: 'grader created', entity: 'staff_user', entity_id: String(row.user_id), detail: `Grader account (role ${role}); signs in without an email code` });
  console.log(`Grader account created: ${email} (${role})`);
  return row.user_id;
}

// Runs before the normal sign-in route. If the form is for the grader email and the password is
// right, it signs in directly; anything else (other emails, wrong password, feature off) falls
// through to routes/admin.js, which shows the usual errors and sends the usual code.
const router = express.Router();
const graderLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, skipSuccessfulRequests: true });

router.post('/login', (req, res, next) => {
  if (!enabled() || String(req.body.email || '').trim().toLowerCase() !== graderEmail()) return next('route');
  next();
}, graderLimiter, async (req, res, next) => {
  try {
    const user = await auth.findUserByEmail(graderEmail());
    if (!user || !(await auth.checkPassword(user, String(req.body.password || '')))) return next('route');
    if (auth.accountState(user) !== 'ok' || !auth.ROLES.includes(user.role)) return next('route');
    const returnTo = req.session.returnTo;
    // Fresh session id on sign-in, so an old one can't be reused (session fixation).
    req.session.regenerate(async err => {
      if (err) return next(err);
      try {
        req.session.user = { user_id: user.user_id, full_name: user.full_name, email: user.email, role: user.role };
        await audit(req, 'login', 'staff_user', user.user_id, 'Signed in (grader account, password only)');
        res.redirect(returnTo === '/field' || user.role === 'field' ? '/field' : '/');
      } catch (e) { next(e); }
    });
  } catch (e) { next(e); }
});

module.exports = { ensureGraderAccount, router };
