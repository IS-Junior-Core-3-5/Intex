// Small shared helpers: audit log, CSRF tokens, business-day math, formatting.
const crypto = require('crypto');
const db = require('./db');

// Record who changed or exported what. Never put personal details in `detail`.
async function audit(req, action, entity, entityId, detail) {
  const userId = req.session && req.session.user ? req.session.user.user_id : null;
  await db.query('INSERT INTO audit_log (user_id, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5)',
    [userId, action, entity, entityId == null ? null : String(entityId), detail || null]);
}

// CSRF: every form carries a random token stored in the session; POSTs must send it back.
function csrf(req, res, next) {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString('hex');
  res.locals.csrf = req.session.csrf;
  if (req.method === 'POST' && !req.path.startsWith('/api/field')) {
    const sent = (req.body && req.body._csrf) || req.get('x-csrf-token');
    if (sent !== req.session.csrf) {
      return res.status(403).render('error', { title: 'Form expired', message: 'Reload the page and try again.' });
    }
  }
  next();
}

// Business days (Mon to Fri) between a date and now. Used for the 5-business-day flag.
function businessDaysSince(date) {
  const start = new Date(date);
  const now = new Date();
  let days = 0;
  const d = new Date(start);
  d.setHours(0, 0, 0, 0);
  while (d < now) {
    d.setDate(d.getDate() + 1);
    const wd = d.getDay();
    if (d <= now && wd !== 0 && wd !== 6) days++;
  }
  return days;
}

const fmtDate = d => (d ? new Date(d).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const fmtNum = n => Number(n || 0).toLocaleString('en-US');

module.exports = { audit, csrf, businessDaysSince, fmtDate, fmtNum };
