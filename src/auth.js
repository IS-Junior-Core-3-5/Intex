// Staff login, MFA (authenticator app codes) and role checks.
const bcrypt = require('bcryptjs');
const { authenticator } = require('otplib');
const QRCode = require('qrcode');
const db = require('./db');

authenticator.options = { window: 1 }; // accept the code before/after the current one (clock drift)

async function findUserByEmail(email) {
  const rows = await db.query('SELECT * FROM staff_users WHERE email = $1 AND is_active', [String(email).toLowerCase().trim()]);
  return rows[0] || null;
}

async function checkPassword(user, password) {
  return Boolean(user) && bcrypt.compare(String(password), user.password_hash);
}

function verifyCode(secret, code) {
  return authenticator.check(String(code).replace(/\s/g, ''), secret);
}

// New MFA secret + QR code the staff member scans with Google Authenticator, Microsoft
// Authenticator, Authy etc.
async function newMfaSetup(user) {
  const secret = authenticator.generateSecret();
  const uri = authenticator.keyuri(user.email, 'SRCA Staff', secret);
  return { secret, qr: await QRCode.toDataURL(uri) };
}

// Middleware: must be logged in AND past the MFA step.
function requireStaff(req, res, next) {
  if (req.session.user && req.session.mfaPassed) return next();
  req.session.returnTo = req.originalUrl;
  return res.redirect('/admin/login');
}

// Middleware factory: allow only some roles. Viewer < editor < admin.
const rank = { viewer: 1, editor: 2, admin: 3 };
function requireRole(minRole) {
  return (req, res, next) => {
    const user = req.session.user;
    if (user && rank[user.role] >= rank[minRole]) return next();
    res.status(403).render('error', { title: 'Not allowed', message: `This needs the ${minRole} role. Ask an admin if you need access.` });
  };
}

module.exports = { findUserByEmail, checkPassword, verifyCode, newMfaSetup, requireStaff, requireRole };
