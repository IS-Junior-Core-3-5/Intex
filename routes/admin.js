// Staff admin site: login + MFA, inquiry inbox (Lite CRM), field entry review, stories and
// consent, page drafts with version history, users and the audit log.
// Roles: viewer = read only; editor = change records, review entries, publish; admin = everything + CSV export + users.
const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../src/db');
const auth = require('../src/auth');
const { audit, businessDaysSince } = require('../src/helpers');
const { fieldWeather, sendEmail } = require('../src/services');

const router = express.Router();
const { requireStaff, requireRole } = auth;
const STATUSES = ['New', 'Contacted', 'In conversation', 'Partner/Donor', 'Closed'];
const TYPES = ['donor', 'funder', 'university', 'business', 'volunteer', 'other'];

// ---------- login and MFA ----------
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).render('admin/login', { title: 'Staff sign in', error: 'Too many attempts. Wait 15 minutes and try again.' }) });

router.get('/login', (req, res) => res.render('admin/login', { title: 'Staff sign in', error: null }));

router.post('/login', loginLimiter, async (req, res) => {
  const user = await auth.findUserByEmail(req.body.email || '');
  if (!(await auth.checkPassword(user, req.body.password || ''))) {
    return res.status(401).render('admin/login', { title: 'Staff sign in', error: 'That email and password don\'t match. Check both and try again.' });
  }
  // Regenerate the session on login so an old session id can't be reused (session fixation).
  const returnTo = req.session.returnTo;
  req.session.regenerate(() => {
    req.session.pendingUserId = user.user_id;
    req.session.returnTo = returnTo;
    res.redirect(user.mfa_enabled ? '/admin/mfa' : '/admin/mfa/setup');
  });
});

async function pendingUser(req) {
  if (!req.session.pendingUserId) return null;
  const [u] = await db.query('SELECT * FROM staff_users WHERE user_id = $1 AND is_active', [req.session.pendingUserId]);
  return u || null;
}

function finishLogin(req, res, user) {
  req.session.user = { user_id: user.user_id, full_name: user.full_name, email: user.email, role: user.role };
  req.session.mfaPassed = true;
  delete req.session.pendingUserId;
  const to = req.session.returnTo && req.session.returnTo.startsWith('/') ? req.session.returnTo : '/admin';
  delete req.session.returnTo;
  res.redirect(to);
}

router.get('/mfa', async (req, res) => {
  if (!(await pendingUser(req))) return res.redirect('/admin/login');
  res.render('admin/mfa', { title: 'Enter your code', error: null });
});

router.post('/mfa', loginLimiter, async (req, res) => {
  const user = await pendingUser(req);
  if (!user || !user.mfa_enabled) return res.redirect('/admin/login');
  if (!auth.verifyCode(user.mfa_secret, req.body.code || '')) {
    return res.status(401).render('admin/mfa', { title: 'Enter your code', error: 'That code didn\'t work. Use the newest 6-digit code from your authenticator app.' });
  }
  await audit({ session: { user } }, 'login', 'staff_user', user.user_id, 'Signed in with MFA');
  finishLogin(req, res, user);
});

// First sign-in: every staff member must set up an authenticator app before they get in.
router.get('/mfa/setup', async (req, res) => {
  const user = await pendingUser(req);
  if (!user) return res.redirect('/admin/login');
  if (user.mfa_enabled) return res.redirect('/admin/mfa');
  if (!req.session.mfaSetup) req.session.mfaSetup = await auth.newMfaSetup(user);
  res.render('admin/mfa-setup', { title: 'Set up two-step sign in', qr: req.session.mfaSetup.qr, secret: req.session.mfaSetup.secret, error: null });
});

router.post('/mfa/setup', loginLimiter, async (req, res) => {
  const user = await pendingUser(req);
  const setup = req.session.mfaSetup;
  if (!user || !setup) return res.redirect('/admin/login');
  if (!auth.verifyCode(setup.secret, req.body.code || '')) {
    return res.status(401).render('admin/mfa-setup', { title: 'Set up two-step sign in', qr: setup.qr, secret: setup.secret, error: 'That code didn\'t match. Scan the QR code again and enter the newest code.' });
  }
  await db.query('UPDATE staff_users SET mfa_secret = $1, mfa_enabled = TRUE WHERE user_id = $2', [setup.secret, user.user_id]);
  delete req.session.mfaSetup;
  await audit({ session: { user } }, 'enable_mfa', 'staff_user', user.user_id, 'Set up authenticator app');
  finishLogin(req, res, user);
});

router.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/')));

// Everything below needs a signed-in staff member.
router.use(requireStaff);

// Forms send back the page they came from (helmet hides the Referer header). Only allow admin paths.
const safeBack = req => (/^\/admin\/[\w\-/?=&]*$/.test(req.body.back || '') ? req.body.back : '/admin/inquiries');

// ---------- overview (the "meaningful metric" for logged-in users) ----------
router.get('/', async (req, res) => {
  const open = await db.query(`SELECT i.received_at, i.first_response_at FROM inquiries i JOIN contacts c ON c.contact_id = i.contact_id
    WHERE NOT i.is_spam AND c.status NOT IN ('Closed','Partner/Donor')`);
  const overdue = open.filter(i => !i.first_response_at && businessDaysSince(i.received_at) >= 5).length;
  const [pending] = await db.query("SELECT COUNT(*)::int AS n FROM field_entries WHERE review_status = 'pending'");
  const [avg] = await db.query(`SELECT ROUND(AVG(EXTRACT(EPOCH FROM (first_response_at - received_at)) / 86400)::numeric, 1) AS days
    FROM inquiries WHERE first_response_at IS NOT NULL AND received_at > NOW() - INTERVAL '90 days'`);
  const [r] = await db.query('SELECT * FROM public_results');
  res.render('admin/overview', { title: 'Overview', open: open.length, overdue, pending: pending.n, avgDays: avg.days, r, weather: await fieldWeather() });
});

// ---------- inquiries inbox (Lite CRM) ----------
async function inboxRows(f, userId) {
  const where = ['TRUE'];
  const params = [];
  const add = (sql, val) => { params.push(val); where.push(sql.replace('?', `$${params.length}`)); };
  if (f.tab === 'spam') where.push('i.is_spam'); else where.push('NOT i.is_spam');
  if (f.tab === 'mine') add('c.owner_user_id = ?', userId);
  if (f.tab === 'needs-reply') where.push("i.first_response_at IS NULL AND c.status NOT IN ('Closed','Partner/Donor')");
  if (TYPES.includes(f.type)) add('i.inquiry_type = ?', f.type);
  if (STATUSES.includes(f.status)) add('c.status = ?', f.status);
  if (/^\d+$/.test(f.pillar || '')) add('EXISTS (SELECT 1 FROM inquiry_pillars ip WHERE ip.inquiry_id = i.inquiry_id AND ip.pillar_id = ?)', Number(f.pillar));
  if (/^\d+$/.test(f.owner || '')) add('c.owner_user_id = ?', Number(f.owner));
  if (f.q) {
    params.push(`%${f.q}%`);
    const n = params.length; // same parameter used twice: name OR organization
    where.push(`(c.full_name ILIKE $${n} OR COALESCE(c.organization,'') ILIKE $${n})`);
  }
  const rows = await db.query(`
    SELECT i.inquiry_id, i.inquiry_type, i.message, i.received_at, i.first_response_at, i.ai_value,
           c.contact_id, c.full_name, c.organization, c.status, u.full_name AS owner
    FROM inquiries i JOIN contacts c ON c.contact_id = i.contact_id LEFT JOIN staff_users u ON u.user_id = c.owner_user_id
    WHERE ${where.join(' AND ')} ORDER BY i.received_at DESC LIMIT 200`, params);
  return rows.map(r => ({ ...r, waitDays: r.first_response_at ? null : businessDaysSince(r.received_at) }));
}

// Filters are remembered in a cookie so staff return to the same view.
function readFilters(req, res) {
  const keys = ['tab', 'type', 'status', 'pillar', 'owner', 'q'];
  let f = {};
  if (keys.some(k => k in req.query)) {
    keys.forEach(k => { if (req.query[k]) f[k] = String(req.query[k]).slice(0, 60); });
    res.cookie('inbox_filters', JSON.stringify(f), { httpOnly: true, sameSite: 'lax', maxAge: 30 * 864e5 });
  } else {
    const raw = (req.headers.cookie || '').match(/(?:^|;\s*)inbox_filters=([^;]+)/);
    try { f = JSON.parse(decodeURIComponent(raw ? raw[1] : '{}')); } catch { f = {}; }
  }
  f.tab = f.tab || 'needs-reply';
  return f;
}

async function inboxContext(req, res) {
  const f = readFilters(req, res);
  const [rows, pillars, staff, counts] = await Promise.all([
    inboxRows(f, req.session.user.user_id),
    db.query('SELECT pillar_id, name FROM pillars ORDER BY pillar_id'),
    db.query('SELECT user_id, full_name FROM staff_users WHERE is_active ORDER BY full_name'),
    db.query("SELECT COUNT(*) FILTER (WHERE is_spam)::int AS spam, COUNT(*) FILTER (WHERE NOT is_spam AND first_response_at IS NULL)::int AS needs FROM inquiries"),
  ]);
  return { f, rows, pillars, staff, counts: counts[0], STATUSES, TYPES };
}

router.get('/inquiries', async (req, res) => {
  const ctx = await inboxContext(req, res);
  res.render('admin/inbox', { title: 'Inbox', ...ctx, selected: null });
});

router.get('/inquiries/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  const [selected] = await db.query(`
    SELECT i.*, c.full_name, c.email, c.phone, c.organization, c.org_role, c.country, c.state_region, c.status, c.owner_user_id, c.newsletter_opt_in,
      ao.full_name AS ai_owner_name,
      (SELECT string_agg(p.name, ', ') FROM inquiry_pillars ip JOIN pillars p ON p.pillar_id = ip.pillar_id WHERE ip.inquiry_id = i.inquiry_id) AS pillars,
      (SELECT string_agg(s.name, ', ') FROM inquiry_support_types ist JOIN support_types s ON s.support_type_id = ist.support_type_id WHERE ist.inquiry_id = i.inquiry_id) AS support
    FROM inquiries i JOIN contacts c ON c.contact_id = i.contact_id LEFT JOIN staff_users ao ON ao.user_id = i.ai_owner_user_id
    WHERE i.inquiry_id = $1`, [id]);
  if (!selected) return next();
  const [notes, people, history] = await Promise.all([
    db.query('SELECT n.body, n.created_at, u.full_name FROM contact_notes n JOIN staff_users u ON u.user_id = n.user_id WHERE n.contact_id = $1 ORDER BY n.created_at DESC', [selected.contact_id]),
    db.query('SELECT * FROM contact_people WHERE contact_id = $1 ORDER BY full_name', [selected.contact_id]),
    db.query('SELECT inquiry_id, inquiry_type, received_at FROM inquiries WHERE contact_id = $1 AND inquiry_id <> $2 ORDER BY received_at DESC', [selected.contact_id, id]),
  ]);
  const ctx = await inboxContext(req, res);
  res.render('admin/inbox', { title: selected.full_name, ...ctx, selected: { ...selected, notes, people, history, waitDays: selected.first_response_at ? null : businessDaysSince(selected.received_at) } });
});

// Change status or owner. If staff override the AI's suggested owner, log it to measure accuracy.
router.post('/inquiries/:id/update', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const [row] = await db.query('SELECT i.contact_id, i.ai_owner_user_id, c.status, c.owner_user_id FROM inquiries i JOIN contacts c ON c.contact_id = i.contact_id WHERE i.inquiry_id = $1', [id]);
  if (!row) return res.redirect('/admin/inquiries');
  const status = STATUSES.includes(req.body.status) ? req.body.status : row.status;
  const owner = /^\d+$/.test(req.body.owner || '') ? Number(req.body.owner) : null;
  await db.query('UPDATE contacts SET status = $1, owner_user_id = $2 WHERE contact_id = $3', [status, owner, row.contact_id]);
  if (owner !== row.ai_owner_user_id && owner !== row.owner_user_id) {
    await db.query('INSERT INTO ai_overrides (inquiry_id, field_name, ai_value, staff_value, user_id) VALUES ($1,$2,$3,$4,$5)',
      [id, 'owner', String(row.ai_owner_user_id), String(owner), req.session.user.user_id]);
  }
  await audit(req, 'update', 'contact', row.contact_id, `Status ${row.status} -> ${status}; owner ${row.owner_user_id} -> ${owner}`);
  req.session.flash = 'Saved.';
  res.redirect(`/admin/inquiries/${id}`);
});

router.post('/inquiries/:id/spam', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const isSpam = req.body.spam === 'yes';
  await db.query('UPDATE inquiries SET is_spam = $1 WHERE inquiry_id = $2', [isSpam, id]);
  await audit(req, isSpam ? 'mark_spam' : 'not_spam', 'inquiry', id);
  req.session.flash = isSpam ? 'Moved to spam.' : 'Moved back to the inbox.';
  res.redirect(`/admin/inquiries/${id}`);
});

// Staff send the (edited) reply. Nothing is ever sent without this click.
router.post('/inquiries/:id/reply', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const body = String(req.body.reply || '').trim();
  const [row] = await db.query('SELECT i.contact_id, i.ai_draft_reply, c.email, c.status FROM inquiries i JOIN contacts c ON c.contact_id = i.contact_id WHERE i.inquiry_id = $1', [id]);
  if (!row || body.length < 5) { req.session.flash = 'Write a reply before sending.'; return res.redirect(`/admin/inquiries/${id}`); }
  await sendEmail({ to: row.email, subject: 'Reply from Solomon Rise & Care', text: body });
  await db.query('UPDATE inquiries SET first_response_at = COALESCE(first_response_at, NOW()) WHERE inquiry_id = $1', [id]);
  if (row.status === 'New') await db.query("UPDATE contacts SET status = 'Contacted' WHERE contact_id = $1", [row.contact_id]);
  if (row.ai_draft_reply && body !== row.ai_draft_reply.trim()) {
    await db.query("INSERT INTO ai_overrides (inquiry_id, field_name, ai_value, staff_value, user_id) VALUES ($1,'draft_reply','edited','edited',$2)", [id, req.session.user.user_id]);
  }
  await db.query('INSERT INTO contact_notes (contact_id, user_id, body) VALUES ($1,$2,$3)', [row.contact_id, req.session.user.user_id, `Sent reply:\n${body}`]);
  await audit(req, 'send_reply', 'inquiry', id);
  req.session.flash = 'Reply sent.';
  res.redirect(`/admin/inquiries/${id}`);
});

router.post('/contacts/:id/notes', requireRole('editor'), async (req, res) => {
  const contactId = Number(req.params.id);
  const body = String(req.body.note || '').trim();
  if (body) {
    await db.query('INSERT INTO contact_notes (contact_id, user_id, body) VALUES ($1,$2,$3)', [contactId, req.session.user.user_id, body.slice(0, 4000)]);
    await audit(req, 'add_note', 'contact', contactId);
  }
  res.redirect(safeBack(req));
});

router.post('/contacts/:id/people', requireRole('editor'), async (req, res) => {
  const contactId = Number(req.params.id);
  if (String(req.body.full_name || '').trim()) {
    await db.query('INSERT INTO contact_people (contact_id, full_name, email, phone, org_role) VALUES ($1,$2,$3,$4,$5)',
      [contactId, req.body.full_name.trim(), req.body.email || null, req.body.phone || null, req.body.org_role || null]);
    await audit(req, 'add_person', 'contact', contactId);
  }
  res.redirect(safeBack(req));
});

// CSV export: admins only, and every export is written to the audit log.
router.get('/export.csv', requireRole('admin'), async (req, res) => {
  const rows = await db.query(`SELECT c.contact_id, c.full_name, c.email, c.phone, c.organization, c.country, c.contact_type, c.status,
      u.full_name AS owner, c.newsletter_opt_in, c.created_at FROM contacts c LEFT JOIN staff_users u ON u.user_id = c.owner_user_id ORDER BY c.contact_id`);
  const cols = Object.keys(rows[0] || { contact_id: '' });
  // Prefix cells starting with = + - @ so spreadsheets don't run them as formulas (CSV injection).
  const cell = v => { let s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v); if (/^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const csv = [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n');
  await audit(req, 'export', 'contacts', null, `Exported ${rows.length} contacts to CSV`);
  res.attachment(`srca-contacts-${new Date().toISOString().slice(0, 10)}.csv`).type('text/csv').send(csv);
});

// ---------- field entry review ----------
router.get('/field-entries', async (req, res) => {
  const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
  const entries = await db.query(`
    SELECT e.*, p.name AS project, u.full_name AS recorded_by_name, m.people_served, m.employees, m.hours_worked, m.monthly_revenue,
      (SELECT COUNT(*)::int FROM photos ph WHERE ph.entry_id = e.entry_id) AS photo_count,
      (SELECT COUNT(*)::int FROM photos ph WHERE ph.entry_id = e.entry_id AND ph.consent_id IS NULL) AS photos_without_consent
    FROM field_entries e JOIN projects p ON p.project_id = e.project_id JOIN staff_users u ON u.user_id = e.recorded_by
    LEFT JOIN entry_metrics m ON m.entry_id = e.entry_id
    WHERE e.review_status = $1 ORDER BY e.entry_date DESC, e.entry_id DESC LIMIT 100`, [status]);
  res.render('admin/field-entries', { title: 'Field entries', entries, status });
});

router.post('/field-entries/:id/review', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const decision = req.body.decision === 'approve' ? 'approved' : 'rejected';
  await db.query('UPDATE field_entries SET review_status = $1, reviewed_by = $2, reviewed_at = NOW() WHERE entry_id = $3', [decision, req.session.user.user_id, id]);
  // When staff pick one version of a conflict, the other version is rejected so nothing is counted twice.
  if (decision === 'approved') {
    await db.query(`UPDATE field_entries SET review_status = 'rejected', reviewed_by = $1, reviewed_at = NOW()
      WHERE review_status = 'pending' AND (conflict_of = $2 OR entry_id = (SELECT conflict_of FROM field_entries WHERE entry_id = $2))`, [req.session.user.user_id, id]);
  }
  await audit(req, decision === 'approved' ? 'approve' : 'reject', 'field_entry', id);
  req.session.flash = decision === 'approved' ? 'Entry approved. It now counts in public results.' : 'Entry rejected.';
  res.redirect('/admin/field-entries');
});

// Staff can view any field photo (public visitors only see consented, approved ones).
router.get('/photos/:id', async (req, res, next) => {
  const [p] = await db.query('SELECT mime_type, image_data FROM photos WHERE photo_id = $1', [Number(req.params.id)]);
  if (!p) return next();
  res.type(p.mime_type).set('Cache-Control', 'private, max-age=600').send(p.image_data);
});

// ---------- stories and consent ----------
router.get('/stories', async (req, res) => {
  const [stories, consents] = await Promise.all([
    db.query(`SELECT s.story_id, s.title, s.status, s.published_at, p.name AS project, c.person_name, c.withdrawn_at
      FROM stories s JOIN projects p ON p.project_id = s.project_id JOIN consents c ON c.consent_id = s.consent_id ORDER BY s.story_id DESC`),
    db.query(`SELECT c.*, u.full_name AS recorded_by_name,
      (SELECT COUNT(*)::int FROM photos ph WHERE ph.consent_id = c.consent_id) AS photos,
      (SELECT COUNT(*)::int FROM stories s WHERE s.consent_id = c.consent_id) AS stories
      FROM consents c JOIN staff_users u ON u.user_id = c.recorded_by ORDER BY c.given_on DESC`),
  ]);
  res.render('admin/stories', { title: 'Stories and consent', stories, consents });
});

router.post('/stories/:id/publish', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const publish = req.body.action === 'publish';
  await db.query(`UPDATE stories SET status = $1, published_at = CASE WHEN $1 = 'published' THEN NOW() ELSE published_at END WHERE story_id = $2`, [publish ? 'published' : 'draft', id]);
  await audit(req, publish ? 'publish' : 'unpublish', 'story', id);
  res.redirect('/admin/stories');
});

// Withdrawing consent removes every photo and story linked to that person from the public site at once.
router.post('/consents/:id/withdraw', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  await db.query('UPDATE consents SET withdrawn_at = NOW() WHERE consent_id = $1 AND withdrawn_at IS NULL', [id]);
  await db.query("UPDATE stories SET status = 'draft' WHERE consent_id = $1", [id]);
  await audit(req, 'withdraw_consent', 'consent', id, 'Linked photos and stories removed from public site');
  req.session.flash = 'Consent withdrawn. Linked photos and stories are no longer public.';
  res.redirect('/admin/stories');
});

// ---------- site content: drafts, publish, version history ----------
const PAGES = { 'home-intro': 'Home introduction', about: 'About page' };

router.get('/pages', async (req, res) => {
  const slug = PAGES[req.query.page] ? req.query.page : 'home-intro';
  const versions = await db.query(`SELECT v.*, a.full_name AS author, p.full_name AS publisher FROM page_versions v
    JOIN staff_users a ON a.user_id = v.created_by LEFT JOIN staff_users p ON p.user_id = v.published_by
    WHERE v.page_slug = $1 ORDER BY v.version_id DESC`, [slug]);
  const current = versions.find(v => v.status === 'draft') || versions.find(v => v.status === 'published') || { title: PAGES[slug], body: '' };
  res.render('admin/pages', { title: 'Site pages', PAGES, slug, versions, current });
});

router.post('/pages/:slug/draft', requireRole('editor'), async (req, res) => {
  const slug = req.params.slug;
  if (!PAGES[slug]) return res.redirect('/admin/pages');
  await db.query("INSERT INTO page_versions (page_slug, title, body, status, created_by) VALUES ($1,$2,$3,'draft',$4)",
    [slug, String(req.body.title || PAGES[slug]).slice(0, 160), String(req.body.body || '').slice(0, 20000), req.session.user.user_id]);
  await audit(req, 'save_draft', 'page', slug);
  req.session.flash = 'Draft saved. It is not public until an editor or admin publishes it.';
  res.redirect(`/admin/pages?page=${slug}`);
});

router.post('/pages/versions/:id/publish', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const [v] = await db.query('SELECT page_slug FROM page_versions WHERE version_id = $1', [id]);
  if (!v) return res.redirect('/admin/pages');
  await db.transaction(async q => {
    await q("UPDATE page_versions SET status = 'archived' WHERE page_slug = $1 AND status = 'published'", [v.page_slug]);
    await q("UPDATE page_versions SET status = 'published', published_by = $1, published_at = NOW() WHERE version_id = $2", [req.session.user.user_id, id]);
  });
  await audit(req, 'publish', 'page', v.page_slug, `Published version ${id}`);
  req.session.flash = 'Published. The public page now shows this version.';
  res.redirect(`/admin/pages?page=${v.page_slug}`);
});

// ---------- users and audit log (admins) ----------
router.get('/users', requireRole('admin'), async (req, res) => {
  const users = await db.query('SELECT user_id, full_name, email, role, mfa_enabled, is_active FROM staff_users ORDER BY full_name');
  res.render('admin/users', { title: 'Users and roles', users });
});

router.post('/users/:id/role', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (['admin', 'editor', 'viewer'].includes(req.body.role) && id !== req.session.user.user_id) {
    await db.query('UPDATE staff_users SET role = $1 WHERE user_id = $2', [req.body.role, id]);
    await audit(req, 'change_role', 'staff_user', id, `Role set to ${req.body.role}`);
  }
  res.redirect('/admin/users');
});

router.get('/audit', requireRole('admin'), async (req, res) => {
  const rows = await db.query('SELECT a.*, u.full_name FROM audit_log a LEFT JOIN staff_users u ON u.user_id = a.user_id ORDER BY a.created_at DESC LIMIT 300');
  res.render('admin/audit', { title: 'Audit log', rows });
});

module.exports = router;
