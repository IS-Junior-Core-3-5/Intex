// Staff accounts: password check, two-step sign-in codes, sign-up approval and role checks.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { knex } = require('./db');
const { sendEmail, sendSms } = require('./services');

const isProd = process.env.NODE_ENV === 'production';
const CODE_MINUTES = 10;
const MAX_CODE_TRIES = 5;
const MIN_PASSWORD = 12;
const BCRYPT_ROUNDS = 12;

const normEmail = email => String(email || '').toLowerCase().trim();
const validEmail = email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());

// Phone numbers are stored in E.164 form (+ country code + number), which SMS services need.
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

// "j***@srca.org" or "***-***-4567", so the screen says where the code went without showing it all.
function maskedDestination(user, channel) {
  if (channel === 'sms') return `phone ending ${String(user.phone).slice(-4)}`;
  const [name, domain] = String(user.email).split('@');
  return `${name.slice(0, 1)}***@${domain}`;
}

// Codes are stored as a keyed hash, so a database leak doesn't reveal live codes.
const codeKey = process.env.SESSION_SECRET || 'dev-only-secret-change-me';
const hashCode = (codeId, code) => crypto.createHmac('sha256', codeKey).update(`${codeId}:${code}`).digest('hex');

// Creates a fresh 6-digit code (older unused codes for the same purpose stop working) and sends it.
// Returns { sent, channel, to, devCode }. devCode is only set when nothing could be sent outside
// production, so the team can test locally without SES or Twilio.
async function sendCode(user, purpose) {
  const channel = user.mfa_method === 'sms' && user.phone ? 'sms' : 'email';
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await knex('verification_codes').where({ user_id: user.user_id, purpose }).whereNull('used_at').update({ used_at: knex.fn.now() });
  const [{ code_id }] = await knex('verification_codes').insert({
    user_id: user.user_id, purpose, channel, code_hash: 'pending',
    expires_at: new Date(Date.now() + CODE_MINUTES * 60 * 1000),
  }).returning('code_id');
  await knex('verification_codes').where({ code_id }).update({ code_hash: hashCode(code_id, code) });

  const what = purpose === 'signup' ? 'confirm your new SR&C staff account' : 'finish signing in to SR&C';
  const text = `Your code to ${what} is ${code}. It expires in ${CODE_MINUTES} minutes. If you didn't ask for it, ignore this message.`;
  let used = channel;
  let sent = channel === 'sms' ? await sendSms({ to: user.phone, text: `SR&C: ${text}` }) : false;
  // Email is the fallback: if a text can't be sent (Twilio not set up, bad number, outage),
  // the same code goes to the account's email so the person isn't locked out.
  if (!sent) {
    used = 'email';
    sent = await sendEmail({ to: user.email, subject: 'Your SR&C verification code', text });
  }
  if (used !== channel) await knex('verification_codes').where({ code_id }).update({ channel: used });
  return { sent, channel: used, to: maskedDestination(user, used), devCode: !sent && !isProd ? code : null };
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
  // A correct code proves the person controls that email or phone.
  await knex('staff_users').where({ user_id: userId }).whereNull('contact_verified_at').update({ contact_verified_at: knex.fn.now() });
  return 'ok';
}

const codeMessages = {
  wrong: "That code isn't right. Check the latest message and try again.",
  expired: 'That code has expired. Send a new code.',
  locked: 'Too many wrong codes. Send a new code.',
};

// Middleware: must be signed in.
function requireStaff(req, res, next) {
  if (req.session.user) return next();
  req.session.returnTo = req.originalUrl;
  return res.redirect('/admin/login');
}

// Middleware factory: allow only some roles. Editor < admin.
const rank = { editor: 1, admin: 2 };
function requireRole(minRole) {
  return (req, res, next) => {
    const user = req.session.user;
    if (user && rank[user.role] >= rank[minRole]) return next();
    res.status(403).render('error', { title: 'Not allowed', message: `This needs the ${minRole} role. Ask an admin if you need access.` });
  };
}

module.exports = {
  findUserByEmail, checkPassword, hashPassword, accountState, sendCode, verifyCode, codeMessages,
  requireStaff, requireRole, normEmail, normPhone, validEmail, MIN_PASSWORD,
};
