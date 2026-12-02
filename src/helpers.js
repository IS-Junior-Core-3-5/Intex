// Small shared helpers: audit log, CSRF tokens, business-day math, formatting.
const crypto = require('crypto');
const { knex } = require('./db');

// Record who changed or exported what. Never put personal details in `detail`.
async function audit(req, action, entity, entityId, detail) {
  const user = req.session && req.session.user;
  await knex('audit_log').insert({
    user_id: user ? user.user_id : null,
    actor_name: user ? user.full_name : null,
    action,
    entity,
    entity_id: entityId == null ? null : String(entityId),
    detail: detail || null,
  });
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
  // Step from the received time itself (not midnight), so a day only counts once it has fully passed.
  const d = new Date(start);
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
