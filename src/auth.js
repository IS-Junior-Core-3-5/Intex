// Staff login and role checks.
const bcrypt = require('bcryptjs');
const db = require('./db');

async function findUserByEmail(email) {
  const rows = await db.query('SELECT * FROM staff_users WHERE email = $1 AND is_active', [String(email).toLowerCase().trim()]);
  return rows[0] || null;
}

async function checkPassword(user, password) {
  return Boolean(user) && bcrypt.compare(String(password), user.password_hash);
}

// Middleware: must be signed in.
function requireStaff(req, res, next) {
  if (req.session.user) return next();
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

module.exports = { findUserByEmail, checkPassword, requireStaff, requireRole };
