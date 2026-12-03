// Staff "Forgot your password?": request a reset link by email, then choose a new password.
//
// How it works:
// - Staff enter their email. If it belongs to an active, approved account, we email a link.
//   The page says the same thing whether or not the email has an account, so it can't be used
//   to find out who works at SR&C.
// - The link carries a signed token: user id + expiry, signed with the server secret AND the
//   account's current password hash. No new database table or migration is needed, and the link
//   stops working as soon as the password changes, so each link works only once.
// - After a reset, the account is signed out everywhere, unused sign-in codes stop working, an
//   audit log entry is written and the person gets a "your password was changed" email.
//   Signing in afterwards still needs the 6-digit email code (two-step sign-in is unchanged).
const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { knex } = require('../src/db');
const auth = require('../src/auth');
const { audit } = require('../src/helpers');
const { sendEmail } = require('../src/services');

const router = express.Router();
const ROLES = ['admin', 'editor'];
const RESET_MINUTES = 30;
const secret = process.env.SESSION_SECRET || 'dev-only-secret-change-me';

// ---------- reset tokens ----------
const resetSig = (payload, user) => crypto.createHmac('sha256', secret)
  .update(`reset:${payload}:${user.password_hash}`).digest('base64url');

function makeResetToken(user) {
  const payload = Buffer.from(JSON.stringify({ u: user.user_id, e: Date.now() + RESET_MINUTES * 60 * 1000 })).toString('base64url');
  return `${payload}.${resetSig(payload, user)}`;
}

// Returns the account the token belongs to, or null if the token is changed, expired, already
// used, or the account can't sign in (pending, rejected, turned off or an old role).
async function checkResetToken(token) {
  const [payload, sig, extra] = String(token || '').split('.');
  if (!payload || !sig || extra !== undefined) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { return null; }
  if (!Number.isInteger(data?.u) || typeof data.e !== 'number' || data.e < Date.now()) return null;
  const user = await knex('staff_users').where({ user_id: data.u }).first();
  if (!user || !ROLES.includes(user.role) || auth.accountState(user) !== 'ok') return null;
  const expected = Buffer.from(resetSig(payload, user));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  return user;
}

// ---------- pages ----------
// Separate limits per browser address: asking for links (sends email) and submitting new passwords.
const limiter = limit => rateLimit({ windowMs: 15 * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).render('error', { title: 'Too many requests', message: 'Too many password reset requests. Wait 15 minutes and try again.' }) });
const requestLimiter = limiter(5);
const submitLimiter = limiter(10);

function renderForgot(res, status, { error = null, email = '', sent = false, devLink = null } = {}) {
  return res.status(status).render('admin/forgot-password', { title: 'Reset your password', error, email, sent, devLink, minutes: RESET_MINUTES });
}

function renderReset(res, status, { token, error = null, errors = {} } = {}) {
  return res.status(status).render('admin/reset-password', { title: 'Choose a new password', token, error, errors, minPassword: auth.MIN_PASSWORD });
}

const badLinkMessage = 'This reset link has expired or was already used. Ask for a new one.';

router.get('/forgot-password', (req, res) => renderForgot(res, 200));

router.post('/forgot-password', requestLimiter, async (req, res) => {
  const email = String(req.body.email || '').trim();
  if (!auth.validEmail(email)) return renderForgot(res, 400, { error: 'Enter a valid email address, like name@srca.org.', email });
  const user = await auth.findUserByEmail(email);
  let devLink = null;
  if (user && ROLES.includes(user.role) && auth.accountState(user) === 'ok') {
    const link = `${req.protocol}://${req.get('host')}/admin/reset-password/${makeResetToken(user)}`;
    const sent = await sendEmail({
      to: user.email,
      subject: 'Reset your SR&C staff password',
      text: `Hi ${user.full_name},\n\nSomeone asked to reset the password for your SR&C staff account. To choose a new password, open this link within ${RESET_MINUTES} minutes:\n\n${link}\n\nThe link works once. If you didn't ask for this, ignore this email and your password stays the same.`,
    });
    await audit(req, 'password_reset_requested', 'staff_user', user.user_id, sent ? 'Reset link emailed' : 'Reset link could not be emailed');
    // Local testing only: with no email set up, show the link so the team can test the flow.
    if (!sent && process.env.NODE_ENV !== 'production') devLink = link;
  }
  renderForgot(res, 200, { sent: true, devLink });
});

router.get('/reset-password/:token', async (req, res) => {
  const user = await checkResetToken(req.params.token);
  if (!user) return renderForgot(res, 400, { error: badLinkMessage });
  renderReset(res, 200, { token: req.params.token });
});

router.post('/reset-password/:token', submitLimiter, async (req, res) => {
  const token = req.params.token;
  const user = await checkResetToken(token);
  if (!user) return renderForgot(res, 400, { error: badLinkMessage });
  const password = String(req.body.password || '');
  const errors = {};
  if (password.length < auth.MIN_PASSWORD) errors.password = `Use at least ${auth.MIN_PASSWORD} characters.`;
  else if (password !== String(req.body.password_confirm || '')) errors.password_confirm = "The passwords don't match.";
  else if (await auth.checkPassword(user, password)) errors.password = 'Choose a different password from the one you have now.';
  if (Object.keys(errors).length) return renderReset(res, 400, { token, error: 'Check the highlighted fields and try again.', errors });

  // Changing the hash also makes this link (and any other reset link for this account) stop working.
  await knex('staff_users').where({ user_id: user.user_id }).update({ password_hash: await auth.hashPassword(password) });
  // Unused sign-in codes from before the reset stop working.
  await knex('verification_codes').where({ user_id: user.user_id }).whereNull('used_at').update({ used_at: knex.fn.now() });
  // Sign the account out everywhere (sessions live in the database on AWS). A failure here must not undo the reset.
  try {
    await knex('sessions').whereRaw("(sess::jsonb -> 'user' ->> 'user_id') = ?", [String(user.user_id)]).del();
  } catch (err) { console.error('Could not clear old sessions after a password reset:', err.message); }
  await audit(req, 'password_reset', 'staff_user', user.user_id, 'Password changed with an emailed reset link');
  await sendEmail({
    to: user.email,
    subject: 'Your SR&C staff password was changed',
    text: `Hi ${user.full_name},\n\nThe password for your SR&C staff account was just changed. If this wasn't you, tell an SR&C admin right away.`,
  });
  req.session.flash = 'Your password was changed. Sign in with your new password.';
  res.redirect('/admin/login');
});

module.exports = router;
