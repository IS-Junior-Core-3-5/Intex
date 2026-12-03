// Staff account editing for admins (Users page). Mounted at /admin before routes/admin.js.
const express = require('express');
const { knex } = require('../src/db');
const auth = require('../src/auth');
const { audit } = require('../src/helpers');

const router = express.Router();
const { requireStaff, requireRole } = auth;

// Texting needs Twilio settings; until they exist the forms say codes go to email.
router.use((req, res, next) => {
  res.locals.smsReady = Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM);
  next();
});

// Admin edits a staff member's details: name, email, phone, how codes are sent, and optionally a new
// temporary password. Role and on/off stay as their own controls in the table.
router.post('/users/:id/edit', requireStaff, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  const user = await knex('staff_users').where({ user_id: id }).first();
  if (!user) return res.redirect('/admin/users');
  const full_name = String(req.body.full_name || '').trim().slice(0, 120);
  const email = String(req.body.email || '').trim();
  const rawPhone = String(req.body.phone || '').trim();
  const phone = auth.normPhone(rawPhone);
  const mfa_method = req.body.mfa_method === 'sms' ? 'sms' : 'email';
  const password = String(req.body.password || '');
  const problems = [];
  if (!full_name) problems.push('Enter the full name.');
  if (!auth.validEmail(email)) problems.push('Enter a valid email address.');
  else {
    const other = await auth.findUserByEmail(email);
    if (other && other.user_id !== id) problems.push('That email already belongs to another account.');
  }
  if (rawPhone && !phone) problems.push('Enter the phone number with its country code, like +677 7412345.');
  if (mfa_method === 'sms' && !phone) problems.push('Enter a mobile number to send codes by text.');
  if (password && password.length < auth.MIN_PASSWORD) problems.push(`Use at least ${auth.MIN_PASSWORD} characters for the new password, or leave it blank.`);
  if (problems.length) {
    req.session.flash = `${user.full_name} was not changed. ${problems.join(' ')}`;
    return res.redirect(`/admin/users#edit-${id}`);
  }
  const changes = { full_name, email: auth.normEmail(email), phone: phone || null, mfa_method };
  if (password) changes.password_hash = await auth.hashPassword(password);
  const changed = ['full_name', 'email', 'phone', 'mfa_method'].filter(k => String(changes[k] || '') !== String(user[k] || ''));
  if (password) changed.push('password');
  await knex('staff_users').where({ user_id: id }).update(changes);
  if (id === req.session.user.user_id) Object.assign(req.session.user, { full_name, email: changes.email });
  await audit(req, 'edit_user', 'staff_user', id, changed.length ? `Changed: ${changed.join(', ')}` : 'No changes');
  req.session.flash = changed.length ? `Saved ${full_name}'s details.` : 'Nothing changed.';
  res.redirect('/admin/users');
});

module.exports = router;
