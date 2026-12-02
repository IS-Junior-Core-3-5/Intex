// Staff admin site: login, inquiry inbox (Lite CRM), field entry review, stories and
// consent, page drafts with version history, users and the audit log.
// Roles: viewer = read only; editor = change records, review entries, publish; admin = everything + CSV export + users.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { knex } = require('../src/db');
const auth = require('../src/auth');
const { audit, businessDaysSince } = require('../src/helpers');
const { fieldWeather, sendEmail } = require('../src/services');
const { sections, sectionFields, lines } = require('../src/site-content');

const router = express.Router();
const { requireStaff, requireRole } = auth;
const STATUSES = ['New', 'Contacted', 'In conversation', 'Partner/Donor', 'Closed'];
const TYPES = ['donor', 'funder', 'university', 'business', 'volunteer', 'other'];

// ---------- login ----------
// Email + password only (the team decided two-step sign-in isn't needed for this site).
function loginNotice(req) {
  const returnTo = req.session?.returnTo;
  if (!returnTo || !returnTo.startsWith('/') || returnTo.startsWith('//')) return null;
  if (returnTo === '/field') return 'Sign in to open the Field app.';
  if (returnTo.startsWith('/admin')) return 'Sign in to continue to the staff portal.';
  return null;
}

function renderLogin(res, status, { error = null, errors = {}, email = '', returnNotice = null } = {}) {
  return res.status(status).render('admin/login', {
    title: 'Staff sign in',
    error,
    errors,
    email,
    returnNotice,
  });
}

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => renderLogin(res, 429, {
    error: 'Too many sign-in attempts. Wait 15 minutes and try again.',
    email: String(req.body?.email || '').trim(),
  }) });

router.get('/login', (req, res) => renderLogin(res, 200, { returnNotice: loginNotice(req) }));

router.post('/login', loginLimiter, async (req, res, next) => {
  const email = String(req.body.email || '').trim();
  const password = String(req.body.password || '');
  const errors = {};
  if (!email) errors.email = 'Enter your staff email address.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Enter a valid email address, like name@srca.org.';
  if (!password) errors.password = 'Enter your password.';
  if (Object.keys(errors).length) {
    return renderLogin(res, 400, {
      error: 'Check the highlighted fields and try again.',
      errors,
      email,
      returnNotice: loginNotice(req),
    });
  }

  const user = await auth.findUserByEmail(email);
  if (!(await auth.checkPassword(user, password))) {
    return renderLogin(res, 401, {
      error: "That email and password don't match. Check both and try again.",
      email,
      returnNotice: loginNotice(req),
    });
  }
  // Regenerate the session on login so an old session id can't be reused (session fixation).
  const returnTo = req.session.returnTo;
  // Errors inside this callback are outside Express's promise handling, so pass them to next().
  req.session.regenerate(async err => {
    if (err) return next(err);
    try {
      req.session.user = { user_id: user.user_id, full_name: user.full_name, email: user.email, role: user.role };
      await audit(req, 'login', 'staff_user', user.user_id, 'Signed in');
      // Signing in from the field app (its home-screen shortcut) always returns to the field app, for every role.
      const safeReturn = returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : null;
      const destination = safeReturn === '/field' ? '/field' : (user.role === 'admin' ? '/' : (safeReturn || '/admin'));
      res.redirect(destination);
    } catch (e) { next(e); }
  });
});

router.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/')));

// Everything below needs a signed-in staff member.
router.use(requireStaff);
router.use(require('./content-records'));

// Forms send back the page they came from (helmet hides the Referer header). Only allow admin paths.
const safeBack = req => {
  const raw = String(req.body.back || '');
  return /^\/admin\/[\w\-./?=&%+~]*$/.test(raw) && !raw.includes('..') ? raw : '/admin/inquiries';
};

// ---------- overview (the "meaningful metric" for logged-in users) ----------
router.get('/', async (req, res) => {
  if (req.session.user.role === 'admin') return res.redirect('/');
  const open = await knex('inquiries as i')
    .join('contacts as c', 'c.contact_id', 'i.contact_id')
    .where('i.is_spam', false)
    .whereNotIn('c.status', ['Closed', 'Partner/Donor'])
    .select('i.received_at', 'i.first_response_at');
  const overdue = open.filter(i => !i.first_response_at && businessDaysSince(i.received_at) >= 5).length;
  const pending = await knex('field_entries').where('review_status', 'pending').count({ n: '*' }).first();
  // Average days to first reply over the last 90 days (date math stays in SQL via knex.raw).
  const avg = await knex('inquiries')
    .whereNotNull('first_response_at')
    .where('received_at', '>', knex.raw("NOW() - INTERVAL '90 days'"))
    .select(knex.raw('ROUND(AVG(EXTRACT(EPOCH FROM (first_response_at - received_at)) / 86400)::numeric, 1) AS days'))
    .first();
  const r = await knex('public_results').first();
  res.render('admin/overview', { title: 'Overview', open: open.length, overdue, pending: Number(pending.n), avgDays: avg.days, r, weather: await fieldWeather() });
});

// ---------- inquiries inbox (Lite CRM) ----------
// Builds the inbox list one filter at a time; Knex adds each .where() safely.
async function inboxRows(f, userId) {
  const q = knex('inquiries as i')
    .join('contacts as c', 'c.contact_id', 'i.contact_id')
    .leftJoin('staff_users as u', 'u.user_id', 'c.owner_user_id')
    .select('i.inquiry_id', 'i.inquiry_type', 'i.message', 'i.received_at', 'i.first_response_at', 'i.ai_value',
      'c.contact_id', 'c.full_name', 'c.organization', 'c.status', 'u.full_name as owner')
    .where('i.is_spam', f.tab === 'spam')
    .orderBy('i.received_at', 'desc')
    .limit(200);
  if (f.tab === 'mine') q.where('c.owner_user_id', userId);
  if (f.tab === 'needs-reply') q.whereNull('i.first_response_at').whereNotIn('c.status', ['Closed', 'Partner/Donor']);
  if (TYPES.includes(f.type)) q.where('i.inquiry_type', f.type);
  if (STATUSES.includes(f.status)) q.where('c.status', f.status);
  if (/^\d+$/.test(f.pillar || '')) {
    q.whereExists(knex('inquiry_pillars as ip').whereRaw('ip.inquiry_id = i.inquiry_id').where('ip.pillar_id', Number(f.pillar)));
  }
  if (/^\d+$/.test(f.owner || '')) q.where('c.owner_user_id', Number(f.owner));
  if (f.q) {
    const term = `%${f.q}%`;
    q.where(w => w.whereILike('c.full_name', term).orWhereILike('c.organization', term));
  }
  const rows = await q;
  return rows.map(r => ({ ...r, waitDays: r.first_response_at ? null : businessDaysSince(r.received_at) }));
}

// Filters are remembered in a cookie and in query strings so staff return to the same view.
const INBOX_TABS = ['needs-reply', 'mine', 'all', 'spam'];
const FILTER_KEYS = ['tab', 'type', 'status', 'pillar', 'owner', 'q'];

function buildFilterQuery(f, overrides = {}) {
  const merged = { ...f, ...overrides };
  const params = new URLSearchParams();
  FILTER_KEYS.forEach(k => {
    if (merged[k]) params.set(k, String(merged[k]));
  });
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

function readFilters(req, res) {
  let f = {};
  if (FILTER_KEYS.some(k => k in req.query)) {
    FILTER_KEYS.forEach(k => {
      if (req.query[k]) f[k] = String(req.query[k]).trim().slice(0, 60);
    });
    f.tab = INBOX_TABS.includes(f.tab) ? f.tab : 'needs-reply';
    res.cookie('inbox_filters', JSON.stringify(f), { httpOnly: true, sameSite: 'lax', maxAge: 30 * 864e5 });
  } else {
    const raw = (req.headers.cookie || '').match(/(?:^|;\s*)inbox_filters=([^;]+)/);
    try { f = JSON.parse(decodeURIComponent(raw ? raw[1] : '{}')); } catch { f = {}; }
    if (!f || typeof f !== 'object') f = {}; // a cookie of "null" used to crash the inbox with a 500
    f.tab = INBOX_TABS.includes(f.tab) ? f.tab : 'needs-reply';
  }
  return f;
}

async function inboxContext(req, res) {
  const f = readFilters(req, res);
  const [rows, pillars, staff, counts] = await Promise.all([
    inboxRows(f, req.session.user.user_id),
    knex('pillars').select('pillar_id', 'name').orderBy('pillar_id'),
    knex('staff_users').where('is_active', true).select('user_id', 'full_name').orderBy('full_name'),
    knex('inquiries').select(
      knex.raw('COUNT(*) FILTER (WHERE is_spam)::int AS spam'),
      knex.raw('COUNT(*) FILTER (WHERE NOT is_spam AND first_response_at IS NULL)::int AS needs'),
    ).first(),
  ]);
  const filterQuery = buildFilterQuery(f);
  const tabQuery = tab => buildFilterQuery(f, { tab });
  return { f, filterQuery, tabQuery, rows, pillars, staff, counts, STATUSES, TYPES };
}

router.get('/inquiries', async (req, res) => {
  const ctx = await inboxContext(req, res);
  res.render('admin/inbox', { title: 'Inquiries (CRM)', ...ctx, selected: null });
});

router.get('/inquiries/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  const pillarNames = knex('inquiry_pillars as ip').join('pillars as p', 'p.pillar_id', 'ip.pillar_id')
    .whereRaw('ip.inquiry_id = i.inquiry_id').select(knex.raw("string_agg(p.name, ', ')"));
  const supportNames = knex('inquiry_support_types as ist').join('support_types as s', 's.support_type_id', 'ist.support_type_id')
    .whereRaw('ist.inquiry_id = i.inquiry_id').select(knex.raw("string_agg(s.name, ', ')"));
  const selected = await knex('inquiries as i')
    .join('contacts as c', 'c.contact_id', 'i.contact_id')
    .leftJoin('staff_users as ao', 'ao.user_id', 'i.ai_owner_user_id')
    .where('i.inquiry_id', id)
    .select('i.*', 'c.full_name', 'c.email', 'c.phone', 'c.organization', 'c.org_role', 'c.country', 'c.state_region',
      'c.status', 'c.owner_user_id', 'c.newsletter_opt_in', 'ao.full_name as ai_owner_name',
      pillarNames.as('pillars'), supportNames.as('support'))
    .first();
  if (!selected) return next();
  const [notes, people, history] = await Promise.all([
    knex('contact_notes as n').join('staff_users as u', 'u.user_id', 'n.user_id')
      .where('n.contact_id', selected.contact_id).select('n.body', 'n.created_at', 'u.full_name').orderBy('n.created_at', 'desc'),
    knex('contact_people').where('contact_id', selected.contact_id).orderBy('full_name'),
    knex('inquiries').where('contact_id', selected.contact_id).whereNot('inquiry_id', id)
      .select('inquiry_id', 'inquiry_type', 'received_at').orderBy('received_at', 'desc'),
  ]);
  const ctx = await inboxContext(req, res);
  res.render('admin/inbox', { title: selected.full_name, ...ctx, selected: { ...selected, notes, people, history, waitDays: selected.first_response_at ? null : businessDaysSince(selected.received_at) } });
});

// Change status or owner. If staff override the AI's suggested owner, log it to measure accuracy.
router.post('/inquiries/:id/update', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const filterQuery = buildFilterQuery(readFilters(req, res));
  const row = await knex('inquiries as i').join('contacts as c', 'c.contact_id', 'i.contact_id')
    .where('i.inquiry_id', id).select('i.contact_id', 'i.ai_owner_user_id', 'c.status', 'c.owner_user_id').first();
  if (!row) return res.redirect(`/admin/inquiries${filterQuery}`);
  const status = STATUSES.includes(req.body.status) ? req.body.status : row.status;
  let owner = /^\d+$/.test(req.body.owner || '') ? Number(req.body.owner) : null;
  // An id that is not an active staff member used to fail the foreign key with a 500; keep the current owner instead.
  if (owner !== null && !(await knex('staff_users').where({ user_id: owner, is_active: true }).first('user_id'))) owner = row.owner_user_id;
  await knex('contacts').where('contact_id', row.contact_id).update({ status, owner_user_id: owner });
  if (owner !== row.ai_owner_user_id && owner !== row.owner_user_id) {
    await knex('ai_overrides').insert({
      inquiry_id: id, field_name: 'owner', ai_value: String(row.ai_owner_user_id), staff_value: String(owner), user_id: req.session.user.user_id,
    });
  }
  await audit(req, 'update', 'contact', row.contact_id, `Status ${row.status} -> ${status}; owner ${row.owner_user_id} -> ${owner}`);
  req.session.flash = 'Saved.';
  res.redirect(`/admin/inquiries/${id}${filterQuery}`);
});

router.post('/inquiries/:id/spam', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const filterQuery = buildFilterQuery(readFilters(req, res));
  const isSpam = req.body.spam === 'yes';
  await knex('inquiries').where('inquiry_id', id).update({ is_spam: isSpam });
  await audit(req, isSpam ? 'mark_spam' : 'not_spam', 'inquiry', id);
  req.session.flash = isSpam ? 'Moved to spam.' : 'Moved back to the inbox.';
  res.redirect(`/admin/inquiries/${id}${filterQuery}`);
});

// Staff send the (edited) reply. Nothing is ever sent without this click.
router.post('/inquiries/:id/reply', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const filterQuery = buildFilterQuery(readFilters(req, res));
  const body = String(req.body.reply || '').trim();
  const row = await knex('inquiries as i').join('contacts as c', 'c.contact_id', 'i.contact_id')
    .where('i.inquiry_id', id).select('i.contact_id', 'i.ai_draft_reply', 'c.email', 'c.status').first();
  if (!row || body.length < 5) { req.session.flash = 'Write a reply before sending.'; return res.redirect(`/admin/inquiries/${id}${filterQuery}`); }
  await sendEmail({ to: row.email, subject: 'Reply from Solomon Rise & Care', text: body });
  await knex('inquiries').where('inquiry_id', id).update({ first_response_at: knex.raw('COALESCE(first_response_at, NOW())') });
  if (row.status === 'New') await knex('contacts').where('contact_id', row.contact_id).update({ status: 'Contacted' });
  if (row.ai_draft_reply && body !== row.ai_draft_reply.trim()) {
    await knex('ai_overrides').insert({ inquiry_id: id, field_name: 'draft_reply', ai_value: 'edited', staff_value: 'edited', user_id: req.session.user.user_id });
  }
  await knex('contact_notes').insert({ contact_id: row.contact_id, user_id: req.session.user.user_id, body: `Sent reply:\n${body}` });
  await audit(req, 'send_reply', 'inquiry', id);
  req.session.flash = 'Reply sent.';
  res.redirect(`/admin/inquiries/${id}${filterQuery}`);
});

router.post('/contacts/:id/notes', requireRole('editor'), async (req, res) => {
  const contactId = Number(req.params.id);
  const body = String(req.body.note || '').trim();
  // Unknown contact id used to fail the foreign key with a 500.
  if (body && await knex('contacts').where('contact_id', contactId).first('contact_id')) {
    await knex('contact_notes').insert({ contact_id: contactId, user_id: req.session.user.user_id, body: body.slice(0, 4000) });
    await audit(req, 'add_note', 'contact', contactId);
  }
  res.redirect(safeBack(req));
});

router.post('/contacts/:id/people', requireRole('editor'), async (req, res) => {
  const contactId = Number(req.params.id);
  // Text is cut to the column widths in db/schema.sql (longer values used to fail with a 500),
  // and an unknown contact id is ignored instead of failing the foreign key.
  const cut = (v, max) => String(v || '').trim().slice(0, max) || null;
  if (cut(req.body.full_name, 120) && await knex('contacts').where('contact_id', contactId).first('contact_id')) {
    await knex('contact_people').insert({
      contact_id: contactId, full_name: cut(req.body.full_name, 120),
      email: cut(req.body.email, 255), phone: cut(req.body.phone, 40), org_role: cut(req.body.org_role, 120),
    });
    await audit(req, 'add_person', 'contact', contactId);
  }
  res.redirect(safeBack(req));
});

// CSV export: admins only, and every export is written to the audit log.
router.get('/export.csv', requireRole('admin'), async (req, res) => {
  const rows = await knex('contacts as c').leftJoin('staff_users as u', 'u.user_id', 'c.owner_user_id')
    .select('c.contact_id', 'c.full_name', 'c.email', 'c.phone', 'c.organization', 'c.country', 'c.contact_type', 'c.status',
      'u.full_name as owner', 'c.newsletter_opt_in', 'c.created_at')
    .orderBy('c.contact_id');
  const cols = Object.keys(rows[0] || { contact_id: '' });
  // Prefix cells starting with = + - @ so spreadsheets don't run them as formulas (CSV injection).
  const cell = v => { let s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const csv = [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n');
  await audit(req, 'export', 'contacts', null, `Exported ${rows.length} contacts to CSV`);
  res.attachment(`srca-contacts-${new Date().toISOString().slice(0, 10)}.csv`).type('text/csv').send(csv);
});

// ---------- field entry review ----------
router.get('/field-entries', async (req, res) => {
  const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
  const photoCount = knex('photos as ph').whereRaw('ph.entry_id = e.entry_id').select(knex.raw('COUNT(*)::int'));
  const noConsent = knex('photos as ph').whereRaw('ph.entry_id = e.entry_id')
    .whereNotExists(knex('photo_consents as pc').whereRaw('pc.photo_id = ph.photo_id')).select(knex.raw('COUNT(*)::int'));
  const entries = await knex('field_entries as e')
    .join('projects as p', 'p.project_id', 'e.project_id')
    .join('staff_users as u', 'u.user_id', 'e.recorded_by')
    .leftJoin('entry_metrics as m', 'm.entry_id', 'e.entry_id')
    .where('e.review_status', status)
    .select('e.*', 'p.name as project', 'u.full_name as recorded_by_name',
      'm.people_served', 'm.employees', 'm.hours_worked', 'm.monthly_revenue',
      photoCount.as('photo_count'), noConsent.as('photos_without_consent'))
    .orderBy([{ column: 'e.entry_date', order: 'desc' }, { column: 'e.entry_id', order: 'desc' }])
    .limit(100);
  const photos = await knex('photos').whereIn('entry_id', entries.map(e => e.entry_id))
    .select('photo_id', 'entry_id', 'caption').orderBy('photo_id');
  const photosByEntry = new Map();
  for (const photo of photos) {
    if (!photosByEntry.has(photo.entry_id)) photosByEntry.set(photo.entry_id, []);
    photosByEntry.get(photo.entry_id).push(photo);
  }
  // Conflicts: load the other version of each entry so staff can compare them side by side.
  const otherIds = new Set();
  for (const e of entries) if (e.conflict_of) otherIds.add(e.conflict_of);
  const children = await knex('field_entries').whereIn('conflict_of', entries.map(e => e.entry_id)).where('review_status', 'pending').select('entry_id', 'conflict_of');
  const childOf = new Map(children.map(c => [c.conflict_of, c.entry_id]));
  children.forEach(c => otherIds.add(c.entry_id));
  const others = otherIds.size ? await knex('field_entries as e').leftJoin('entry_metrics as m', 'm.entry_id', 'e.entry_id')
    .whereIn('e.entry_id', [...otherIds])
    .select('e.entry_id', 'e.entry_date', 'e.note', 'e.review_status', 'm.people_served', 'm.employees', 'm.hours_worked', 'm.monthly_revenue') : [];
  const otherById = new Map(others.map(o => [o.entry_id, o]));
  for (const e of entries) {
    const otherId = e.conflict_of || childOf.get(e.entry_id);
    if (otherId) e.otherVersion = otherById.get(otherId) || null;
  }
  res.render('admin/field-entries', { title: 'Field entries', entries, status, photosByEntry });
});

router.post('/field-entries/:id/review', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  if (!['approve', 'reject'].includes(req.body.decision)) return res.redirect('/admin/field-entries');
  const decision = req.body.decision === 'approve' ? 'approved' : 'rejected';
  const reviewer = req.session.user.user_id;
  await knex('field_entries').where('entry_id', id).update({ review_status: decision, reviewed_by: reviewer, reviewed_at: knex.fn.now() });
  // When staff pick one version of a conflict, the other version is rejected so nothing is counted twice.
  if (decision === 'approved') {
    await knex('field_entries')
      .where('review_status', 'pending')
      .where(w => w.where('conflict_of', id).orWhere('entry_id', knex('field_entries').where('entry_id', id).select('conflict_of')))
      .update({ review_status: 'rejected', reviewed_by: reviewer, reviewed_at: knex.fn.now() });
  }
  await audit(req, decision === 'approved' ? 'approve' : 'reject', 'field_entry', id);
  req.session.flash = decision === 'approved' ? 'Entry approved. It now counts in public results.' : 'Entry rejected.';
  res.redirect('/admin/field-entries');
});

router.post('/field-entries/:id/metrics', requireRole('editor'), async (req, res, next) => {
  const id = Number(req.params.id);
  const entry = await knex('field_entries').where({ entry_id: id }).first('entry_type', 'version');
  if (!entry) return next();
  const fields = entry.entry_type === 'people served' ? { people_served: [2147483647, 0] }
    : entry.entry_type === 'business metrics' ? {
      employees: [2147483647, 0], hours_worked: [999999.9, 1], monthly_revenue: [9999999999.99, 2],
    } : null;
  if (!fields) return next();
  const metrics = {};
  for (const [field, [max, places]] of Object.entries(fields)) {
    const input = String(req.body[field] ?? '').trim();
    const pattern = places ? new RegExp(`^\\d+(?:\\.\\d{1,${places}})?$`) : /^\d+$/;
    if (input && (!pattern.test(input) || Number(input) > max)) {
      req.session.flash = 'Enter valid nonnegative numbers for results.';
      return res.redirect('/admin/field-entries');
    }
    metrics[field] = input === '' ? null : Number(input);
  }
  const saved = await knex.transaction(async trx => {
    const updated = await trx('field_entries').where({ entry_id: id, version: Number(req.body.version) || 0 })
      .update({ review_status: 'pending', reviewed_by: null, reviewed_at: null, version: trx.raw('version + 1') });
    if (!updated) return false;
    await trx('entry_metrics').insert({ entry_id: id, ...metrics }).onConflict('entry_id').merge(metrics);
    await trx('audit_log').insert({
      user_id: req.session.user.user_id, action: 'update_metrics', entity: 'field_entry', entity_id: String(id),
    });
    return true;
  });
  req.session.flash = saved ? 'Results saved. Review and approve the corrected entry to publish them.'
    : 'This field entry changed. Reload the entry before editing it.';
  res.redirect('/admin/field-entries');
});

// Staff can view any field photo (public visitors only see consented, approved ones).
router.get('/photos/:id', async (req, res, next) => {
  const p = await knex('photos').where('photo_id', Number(req.params.id) || 0).select('mime_type', 'image_data').first();
  if (!p) return next();
  res.type(p.mime_type).set('Cache-Control', 'private, max-age=600').send(p.image_data);
});

router.post('/photos/:id/caption', requireRole('editor'), async (req, res, next) => {
  const id = Number(req.params.id) || 0;
  const caption = String(req.body.caption || '').trim().slice(0, 300);
  const saved = await knex('photos').where('photo_id', id).update({ caption: caption || null });
  if (!saved) return next();
  await audit(req, 'update_caption', 'photo', id);
  req.session.flash = 'Photo caption saved.';
  const status = ['pending', 'approved', 'rejected'].includes(req.body.status) ? req.body.status : 'pending';
  res.redirect(`/admin/field-entries?status=${status}#photo-${id}`);
});

// ---------- stories and consent ----------
router.get('/stories', async (req, res) => {
  const [stories, consents, projects] = await Promise.all([
    knex('stories as s')
      .join('projects as p', 'p.project_id', 's.project_id')
      .join('consents as c', 'c.consent_id', 's.consent_id')
      .select('s.story_id', 's.title', 's.body', 's.status', 's.published_at', 'p.name as project', 'c.person_name', 'c.withdrawn_at')
      .orderBy('s.story_id', 'desc'),
    knex('consents as c')
      .join('staff_users as u', 'u.user_id', 'c.recorded_by')
      .select('c.*', 'u.full_name as recorded_by_name',
        knex('photo_consents as pc').whereRaw('pc.consent_id = c.consent_id').select(knex.raw('COUNT(*)::int')).as('photos'),
        knex('stories as s').whereRaw('s.consent_id = c.consent_id').select(knex.raw('COUNT(*)::int')).as('stories'))
      .orderBy('c.given_on', 'desc'),
    knex('projects').select('project_id', 'name').orderBy('name'),
  ]);
  res.render('admin/stories', { title: 'Stories and consent', stories, consents, projects });
});

router.post('/stories/draft', requireRole('editor'), async (req, res) => {
  const id = Number(req.body.story_id) || 0;
  const title = String(req.body.title || '').trim();
  const body = String(req.body.body || '').trim();
  if (!title || title.length > 160 || !body || body.length > 20000) {
    req.session.flash = 'Enter a title and story text.';
    return res.redirect('/admin/stories');
  }
  if (id) {
    const saved = await knex('stories').where({ story_id: id, status: 'draft' }).update({ title, body });
    if (saved) await audit(req, 'save_draft', 'story', id);
    req.session.flash = saved ? 'Story draft saved.' : 'Unpublish the story before editing it.';
  } else {
    const projectId = Number(req.body.project_id) || 0;
    const consentId = Number(req.body.consent_id) || 0;
    const [project, consent] = await Promise.all([
      knex('projects').where('project_id', projectId).first('project_id'),
      knex('consents').where('consent_id', consentId).whereNull('withdrawn_at').first('consent_id'),
    ]);
    if (!project || !consent) {
      req.session.flash = 'Choose an existing project and active consent record.';
      return res.redirect('/admin/stories');
    }
    const [story] = await knex('stories').insert({ project_id: projectId, consent_id: consentId, title, body }).returning('story_id');
    await audit(req, 'save_draft', 'story', story.story_id);
    req.session.flash = 'Story draft created.';
  }
  res.redirect('/admin/stories');
});

router.post('/stories/:id/publish', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const publish = req.body.action === 'publish';
  if (!publish && req.body.action !== 'unpublish') return res.redirect('/admin/stories');
  const query = knex('stories').where('story_id', id);
  if (publish) query.whereIn('consent_id', knex('consents').whereNull('withdrawn_at').select('consent_id'));
  const changed = await query
    .update(publish ? { status: 'published', published_at: knex.fn.now() } : { status: 'draft' });
  if (changed) await audit(req, publish ? 'publish' : 'unpublish', 'story', id);
  res.redirect('/admin/stories');
});

// Withdrawing consent removes every photo and story linked to that person from the public site at once.
router.post('/consents/:id/withdraw', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  await knex.transaction(async trx => {
    await trx('consents').where('consent_id', id).whereNull('withdrawn_at').update({ withdrawn_at: knex.fn.now() });
    await trx('stories').where('consent_id', id).update({ status: 'draft' });
  });
  await audit(req, 'withdraw_consent', 'consent', id, 'Linked photos and stories removed from public site');
  req.session.flash = 'Consent withdrawn. Linked photos and stories are no longer public.';
  res.redirect('/admin/stories');
});

// ---------- site content: drafts, publish, version history ----------
router.get('/pages', async (req, res) => {
  const slug = typeof req.query.page === 'string' && Object.hasOwn(sections, req.query.page) ? req.query.page : 'home-intro';
  const section = sections[slug];
  const versions = await knex('page_versions as v')
    .join('staff_users as a', 'a.user_id', 'v.created_by')
    .leftJoin('staff_users as p', 'p.user_id', 'v.published_by')
    .where('v.page_slug', slug)
    .select('v.*', 'a.full_name as author', 'p.full_name as publisher')
    .orderBy('v.version_id', 'desc');
  const published = versions.find(v => v.status === 'published');
  const current = (req.session.user.role !== 'viewer' && versions.find(v => v.status === 'draft' && v.version_id > (published?.version_id || 0)))
    || published || { title: section.label, body: '' };
  res.render('admin/pages', { title: 'Site pages', sections, slug, versions, current, fields: sectionFields(section, current.body) });
});

router.post('/pages/:slug/draft', requireRole('editor'), async (req, res) => {
  const slug = req.params.slug;
  if (!Object.hasOwn(sections, slug)) return res.redirect('/admin/pages');
  const section = sections[slug];
  const fields = section.fields && Object.fromEntries(Object.keys(section.fields).map(key => [
    key, String(req.body[key] || '').trim().slice(0, 6000),
  ]));
  if (slug === 'home-details' && fields.heroPhotoId &&
      (!/^[1-9]\d*$/.test(fields.heroPhotoId) || Number(fields.heroPhotoId) > 2147483647)) {
    req.session.flash = 'Enter a valid photo ID or leave it empty to use the team photo.';
    return res.redirect('/admin/pages?page=home-details');
  }
  if (slug === 'contact') {
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(fields.email) || fields.email.length > 254) {
      req.session.flash = 'Enter one valid organization email address before saving the draft.';
      return res.redirect('/admin/pages?page=contact');
    }
    fields.email = fields.email.toLowerCase();
  }
  if (slug === 'accountability' && lines(fields.spendingBreakdown).some(line => !/^.+\|\s*(?:100|\d{1,2})\s*$/.test(line))) {
    req.session.flash = 'Enter each spending row as category | percentage, between 0 and 100.';
    return res.redirect('/admin/pages?page=accountability');
  }
  if (slug === 'accountability' && [fields.annualReportUrl, fields.governanceUrl].some(value => {
    if (!value) return false;
    try {
      const url = new URL(value);
      return url.protocol !== 'https:' || !!url.username || !!url.password;
    } catch { return true; }
  })) {
    req.session.flash = 'Use a valid HTTPS link for reports and governance documents.';
    return res.redirect('/admin/pages?page=accountability');
  }
  await knex('page_versions').insert({
    page_slug: slug, title: fields ? section.label : String(req.body.title || section.label).slice(0, 160),
    body: fields ? JSON.stringify(fields) : String(req.body.body || '').slice(0, 20000),
    status: 'draft', created_by: req.session.user.user_id,
  });
  await audit(req, 'save_draft', 'page', slug);
  req.session.flash = 'Draft saved. It is not public until an editor or admin publishes it.';
  res.redirect(`/admin/pages?page=${slug}`);
});

router.post('/pages/versions/:id/publish', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const v = await knex('page_versions').where('version_id', id).select('page_slug').first();
  if (!v) return res.redirect('/admin/pages');
  // Archive the old published version and publish the new one together, so there is never zero or two live versions.
  await knex.transaction(async trx => {
    await trx('page_versions').where({ page_slug: v.page_slug, status: 'published' }).update({ status: 'archived' });
    await trx('page_versions').where('version_id', id)
      .update({ status: 'published', published_by: req.session.user.user_id, published_at: knex.fn.now() });
  });
  await audit(req, 'publish', 'page', v.page_slug, `Published version ${id}`);
  req.session.flash = 'Published. The public page now shows this version.';
  res.redirect(`/admin/pages?page=${v.page_slug}`);
});

// ---------- users and audit log (admins) ----------
router.get('/users', requireRole('admin'), async (req, res) => {
  const users = await knex('staff_users').select('user_id', 'full_name', 'email', 'role', 'is_active').orderBy('full_name');
  res.render('admin/users', { title: 'Users and roles', users });
});

router.post('/users/:id/role', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (['admin', 'editor', 'viewer'].includes(req.body.role) && id !== req.session.user.user_id) {
    await knex('staff_users').where('user_id', id).update({ role: req.body.role });
    await audit(req, 'change_role', 'staff_user', id, `Role set to ${req.body.role}`);
  }
  res.redirect('/admin/users');
});

router.get('/audit', requireRole('admin'), async (req, res) => {
  const rows = await knex('audit_log as a').leftJoin('staff_users as u', 'u.user_id', 'a.user_id')
    .select('a.*', 'u.full_name').orderBy('a.created_at', 'desc').limit(300);
  res.render('admin/audit', { title: 'Audit log', rows });
});

module.exports = router;
