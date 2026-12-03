// Staff accounts: password check, two-step sign-in codes, sign-up approval and role checks.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { knex } = require('./db');
const { sendEmail } = require('./services');

const isProd = process.env.NODE_ENV === 'production';
const CODE_MINUTES = 10;
const MAX_CODE_TRIES = 5;
const MIN_PASSWORD = 12;
const BCRYPT_ROUNDS = 12;

const normEmail = email => String(email || '').toLowerCase().trim();
const validEmail = email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());

// Phone numbers (optional contact info) are stored in E.164 form: + country code + number.
// "(555) 123-4567" with no country code is treated as a US number.
function normPhone(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const digits = s.replace(/\D/g, '');
  if (s.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return null;
}

// Any account with this email, whatever its status (callers decide what the status allows).
async function findUserByEmail(email) {
  const user = await knex('staff_users').where({ email: normEmail(email) }).first();
  return user || null;
}

async function checkPassword(user, password) {
  return Boolean(user) && bcrypt.compare(String(password), user.password_hash);
}

const hashPassword = password => bcrypt.hash(String(password), BCRYPT_ROUNDS);

// What a correct password lets this account do next.
function accountState(user) {
  if (user.approval_status === 'rejected' || (user.approval_status === 'approved' && !user.is_active)) return 'inactive';
  if (!user.contact_verified_at && user.approval_status === 'pending') return 'unverified';
  if (user.approval_status === 'pending') return 'pending';
  return 'ok';
}

// "j***@srca.org", so the screen says where the code went without showing the whole address.
function maskedDestination(user) {
  const [name, domain] = String(user.email).split('@');
  return `${name.slice(0, 1)}***@${domain}`;
}

// Codes are stored as a keyed hash, so a database leak doesn't reveal live codes.
const codeKey = process.env.SESSION_SECRET || 'dev-only-secret-change-me';
const hashCode = (codeId, code) => crypto.createHmac('sha256', codeKey).update(`${codeId}:${code}`).digest('hex');

// Creates a fresh 6-digit code (older unused codes for the same purpose stop working) and sends it.
// Returns { sent, channel, to, devCode }. devCode is only set when nothing could be sent outside
// production, so the team can test locally without SES.
async function sendCode(user, purpose) {
  const channel = 'email'; // codes always go by email
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await knex('verification_codes').where({ user_id: user.user_id, purpose }).whereNull('used_at').update({ used_at: knex.fn.now() });
  const [{ code_id }] = await knex('verification_codes').insert({
    user_id: user.user_id, purpose, channel, code_hash: 'pending',
    expires_at: new Date(Date.now() + CODE_MINUTES * 60 * 1000),
  }).returning('code_id');
  await knex('verification_codes').where({ code_id }).update({ code_hash: hashCode(code_id, code) });

  const what = purpose === 'signup' ? 'confirm your new SR&C staff account' : 'finish signing in to SR&C';
  const sent = await sendEmail({
    to: user.email,
    subject: 'Your SR&C verification code',
    text: `Enter this code to ${what}.`,
    verification: { code, minutes: CODE_MINUTES },
  });
  return { sent, channel, to: maskedDestination(user), devCode: !sent && !isProd ? code : null };
}

// Checks a code. Returns 'ok', 'wrong', 'expired' or 'locked' (too many tries: ask for a new code).
async function verifyCode(userId, purpose, code) {
  const row = await knex('verification_codes').where({ user_id: userId, purpose }).whereNull('used_at')
    .orderBy('code_id', 'desc').first();
  if (!row) return 'expired';
  if (new Date(row.expires_at) < new Date()) return 'expired';
  if (row.attempts >= MAX_CODE_TRIES) return 'locked';
  const given = String(code || '').replace(/\D/g, '');
  const ok = given.length === 6 && crypto.timingSafeEqual(Buffer.from(hashCode(row.code_id, given)), Buffer.from(row.code_hash));
  if (!ok) {
    await knex('verification_codes').where({ code_id: row.code_id }).increment('attempts', 1);
    return row.attempts + 1 >= MAX_CODE_TRIES ? 'locked' : 'wrong';
  }
  const used = await knex('verification_codes').where({ code_id: row.code_id }).whereNull('used_at')
    .where('expires_at', '>', knex.fn.now()).where('attempts', '<', MAX_CODE_TRIES).update({ used_at: knex.fn.now() });
  if (!used) return 'expired';
  // A correct code proves the person controls that email address.
  await knex('staff_users').where({ user_id: userId }).whereNull('contact_verified_at').update({ contact_verified_at: knex.fn.now() });
  return 'ok';
}

const codeMessages = {
  wrong: "That code isn't right. Check the latest message and try again.",
  expired: 'That code has expired. Send a new code.',
  locked: 'Too many wrong codes. Send a new code.',
};

// Staff roles. The stored value stays 'editor' for Board so existing accounts keep working;
// people only ever see the labels.
//   admin  - everything, including users, CSV export and the audit log
//   editor - "Board": CRM, field entry review, publishing, donor updates
//   field  - "Field staff": the field app only (/field and /api/field), nothing else
const ROLES = ['admin', 'editor', 'field'];
const OFFICE_ROLES = ['admin', 'editor'];
const ROLE_LABELS = { admin: 'Admin', editor: 'Board', field: 'Field staff' };
const roleLabel = role => ROLE_LABELS[role] || role;

// Middleware: must be signed in with an office role (admin or board). Field staff are sent to
// the field app, which is the only part of the site they can use.
function requireStaff(req, res, next) {
  const user = req.session.user;
  if (user && OFFICE_ROLES.includes(user.role)) return next();
  if (user && user.role === 'field') {
    if (req.originalUrl.startsWith('/api/')) return res.status(403).json({ error: 'not_allowed' });
    return res.redirect('/field');
  }
  req.session.returnTo = req.originalUrl;
  return res.redirect('/admin/login');
}

// Middleware: any signed-in role, field staff included. Used only by the field app.
function requireFieldAccess(req, res, next) {
  if (req.session.user && ROLES.includes(req.session.user.role)) return next();
  req.session.returnTo = req.originalUrl;
  return res.redirect('/admin/login');
}

// Middleware factory: allow only some roles. Field staff < board < admin.
const rank = { field: 0, editor: 1, admin: 2 };
function requireRole(minRole) {
  return (req, res, next) => {
    const user = req.session.user;
    if (user && rank[user.role] >= rank[minRole]) return next();
    res.status(403).render('error', { title: 'Not allowed', message: `This needs the ${roleLabel(minRole)} role. Ask an admin if you need access.` });
  };
}

module.exports = {
  findUserByEmail, checkPassword, hashPassword, accountState, sendCode, verifyCode, codeMessages,
  requireStaff, requireFieldAccess, requireRole, normEmail, normPhone, validEmail, MIN_PASSWORD,
  ROLES, OFFICE_ROLES, ROLE_LABELS, roleLabel,
};
