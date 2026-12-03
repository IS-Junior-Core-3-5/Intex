// Staff admin site: login, inquiry inbox (Lite CRM), field entry review, stories and
// consent, page drafts with version history, users and the audit log.
// Roles: editor = change records, review entries, publish; admin = everything + CSV export + users.
const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { knex } = require('../src/db');
const auth = require('../src/auth');
const { audit, businessDaysSince } = require('../src/helpers');
const { fieldWeather, sendEmail } = require('../src/services');
const { TYPES: INQUIRY_TYPES, VALUES } = require('../src/ai');
const { sections } = require('../src/site-content');

const router = express.Router();
const { requireStaff, requireRole } = auth;
const STATUSES = ['New', 'Contacted', 'In conversation', 'Partner/Donor', 'Closed'];
const TYPES = [...INQUIRY_TYPES, 'general'];
const ROLES = ['admin', 'editor'];

// ---------- login ----------
// Two-step sign-in: email + password, then a 6-digit code sent to the person's email or phone.
// New staff can request an account; they confirm their email/phone with a code, and an admin
// must approve the request (and pick the role) before they can sign in.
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

// Limits code checks and resends per browser address, on top of the 5-tries-per-code limit.
const codeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).render('error', { title: 'Too many tries', message: 'Wait 15 minutes and try again.' }) });
const signupLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).render('error', { title: 'Too many requests', message: 'Too many account requests from this network. Try again in an hour.' }) });

const PENDING_MINUTES = 15;
const pendingFresh = p => p && Date.now() - p.at < PENDING_MINUTES * 60 * 1000;

function renderCode(res, status, pending, { error = null } = {}) {
  return res.status(status).render('admin/verify-code', {
    title: pending.purpose === 'signup' ? 'Confirm your account' : 'Enter your code',
    purpose: pending.purpose,
    sentTo: pending.sentTo,
    devCode: pending.devCode || null,
    error,
  });
}

// Sends a code and remembers (in the session) whose code is waiting. Returns false if nothing could be sent.
async function startCode(req, user, purpose, extra = {}) {
  const result = await auth.sendCode(user, purpose);
  if (!result.sent && !result.devCode) return false;
  req.session.pendingCode = { userId: user.user_id, purpose, sentTo: result.to, devCode: result.devCode, at: Date.now(), ...extra };
  return true;
}
const sendFailedMessage = 'We could not send your code right now. Try again in a few minutes, or ask an admin to switch your code to email.';

router.get('/login', (req, res) => renderLogin(res, 200, { returnNotice: loginNotice(req) }));

router.post('/login', loginLimiter, async (req, res) => {
  const email = String(req.body.email || '').trim();
  const password = String(req.body.password || '');
  const errors = {};
  if (!email) errors.email = 'Enter your staff email address.';
  else if (!auth.validEmail(email)) errors.email = 'Enter a valid email address, like name@srca.org.';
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
  if (!ROLES.includes(user.role)) return renderLogin(res, 403, { error: 'This account type is no longer available. Ask an admin for access.', email });
  // Only someone with the right password learns the account's status.
  const state = auth.accountState(user);
  if (state === 'inactive') return renderLogin(res, 403, { error: 'This account is not active. Ask an SR&C admin for access.', email });
  if (state === 'pending') return renderLogin(res, 403, { error: 'Your account request is waiting for an admin to approve it. You will get an email when it is approved.', email });
  if (state === 'unverified') {
    if (!(await startCode(req, user, 'signup'))) return renderLogin(res, 503, { error: sendFailedMessage, email });
    return res.redirect('/admin/verify');
  }

  if (!(await startCode(req, user, 'login', { returnTo: req.session.returnTo }))) {
    return renderLogin(res, 503, { error: sendFailedMessage, email });
  }
  res.redirect('/admin/verify');
});

router.get('/verify', (req, res) => {
  const pending = req.session.pendingCode;
  if (!pendingFresh(pending)) return res.redirect('/admin/login');
  renderCode(res, 200, pending);
});

router.post('/verify', codeLimiter, async (req, res, next) => {
  const pending = req.session.pendingCode;
  if (!pendingFresh(pending)) {
    delete req.session.pendingCode;
    req.session.flash = 'That code request timed out. Sign in again.';
    return res.redirect('/admin/login');
  }
  const result = await auth.verifyCode(pending.userId, pending.purpose, req.body.code);
  if (result !== 'ok') {
    await audit(req, 'code_failed', 'staff_user', pending.userId, `Wrong ${pending.purpose} code (${result})`);
    return renderCode(res, 400, pending, { error: auth.codeMessages[result] });
  }

  if (pending.purpose === 'signup') {
    delete req.session.pendingCode;
    const user = await knex('staff_users').where({ user_id: pending.userId }).first();
    await audit(req, 'signup_verified', 'staff_user', user.user_id, 'Confirmed contact details; waiting for admin approval');
    // Tell every active admin there is a request to review (no password or code in the email).
    const admins = await knex('staff_users').where({ role: 'admin', is_active: true, approval_status: 'approved' }).pluck('email');
    const link = `${req.protocol}://${req.get('host')}/admin/users`;
    await Promise.all(admins.map(to => sendEmail({
      to, subject: 'New SR&C staff account request',
      text: `${user.full_name} (${user.email}) asked for a staff account.\n\nApprove or reject it here: ${link}`,
    })));
    return res.render('admin/request-sent', { title: 'Request sent', name: user.full_name });
  }

  // Login: the password and the code are both right, so start a fresh signed-in session.
  const user = await knex('staff_users').where({ user_id: pending.userId, is_active: true, approval_status: 'approved' }).first();
  if (!user || !ROLES.includes(user.role)) {
    delete req.session.pendingCode;
    return renderLogin(res, 403, { error: 'This account is not active. Ask an SR&C admin for access.' });
  }
  const returnTo = pending.returnTo;
  // Regenerate the session on login so an old session id can't be reused (session fixation).
  // Errors inside this callback are outside Express's promise handling, so pass them to next().
  req.session.regenerate(async err => {
    if (err) return next(err);
    try {
      req.session.user = { user_id: user.user_id, full_name: user.full_name, email: user.email, role: user.role };
      await audit(req, 'login', 'staff_user', user.user_id, `Signed in (password + ${user.mfa_method === 'sms' ? 'text' : 'email'} code)`);
      // Signing in from the field app (its home-screen shortcut) always returns to the field app, for every role.
      const safeReturn = returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : null;
      const destination = safeReturn === '/field' ? '/field' : '/';
      res.redirect(destination);
    } catch (e) { next(e); }
  });
});

router.post('/verify/resend', codeLimiter, async (req, res) => {
  const pending = req.session.pendingCode;
  if (!pendingFresh(pending)) return res.redirect('/admin/login');
  if (Date.now() - (pending.resentAt || 0) < 30 * 1000) {
    return renderCode(res, 429, pending, { error: 'Wait 30 seconds before asking for another code.' });
  }
  const user = await knex('staff_users').where({ user_id: pending.userId }).first();
  if (!user || !(await startCode(req, user, pending.purpose, { returnTo: pending.returnTo, resentAt: Date.now() }))) {
    return renderCode(res, 503, pending, { error: sendFailedMessage });
  }
  req.session.flash = `We sent a new code to your ${req.session.pendingCode.sentTo}.`;
  res.redirect('/admin/verify');
});

// ---------- request an account (self sign-up, needs admin approval) ----------
function renderRegister(res, status, { error = null, errors = {}, values = {} } = {}) {
  return res.status(status).render('admin/register', { title: 'Request a staff account', error, errors, values, minPassword: auth.MIN_PASSWORD });
}

router.get('/register', (req, res) => renderRegister(res, 200));

router.post('/register', signupLimiter, async (req, res) => {
  const values = {
    full_name: String(req.body.full_name || '').trim().slice(0, 120),
    email: String(req.body.email || '').trim(),
    phone: String(req.body.phone || '').trim(),
    mfa_method: req.body.mfa_method === 'sms' ? 'sms' : 'email',
  };
  const password = String(req.body.password || '');
  const phone = auth.normPhone(values.phone);
  const errors = {};
  if (!values.full_name) errors.full_name = 'Enter your full name.';
  if (!auth.validEmail(values.email)) errors.email = 'Enter a valid email address, like name@srca.org.';
  if (values.phone && !phone) errors.phone = 'Enter the phone number with its country code, like +677 7412345.';
  if (values.mfa_method === 'sms' && !values.phone) errors.phone = 'Enter a mobile number to get codes by text.';
  if (password.length < auth.MIN_PASSWORD) errors.password = `Use at least ${auth.MIN_PASSWORD} characters.`;
  else if (password !== String(req.body.password_confirm || '')) errors.password_confirm = "The passwords don't match.";
  if (Object.keys(errors).length) return renderRegister(res, 400, { error: 'Check the highlighted fields and try again.', errors, values });

  const existing = await auth.findUserByEmail(values.email);
  if (existing) {
    return renderRegister(res, 409, { error: 'An account with that email already exists. Sign in, or ask an admin to reset it.', errors: { email: 'This email already has an account.' }, values });
  }
  const [user] = await knex('staff_users').insert({
    email: auth.normEmail(values.email), full_name: values.full_name, role: 'editor',
    password_hash: await auth.hashPassword(password), is_active: false, approval_status: 'pending',
    phone, mfa_method: values.mfa_method,
  }).returning('*');
  await audit(req, 'signup_requested', 'staff_user', user.user_id, `Account requested (code by ${values.mfa_method})`);
  if (!(await startCode(req, user, 'signup'))) {
    return renderRegister(res, 503, { error: 'Your request was saved, but we could not send a code. Sign in later to get a new code.', values });
  }
  res.redirect('/admin/verify');
});

router.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/')));

// Everything below needs a signed-in staff member.
router.use(requireStaff);
router.use(require('./content-records'));

const inlinePageSlug = path => `inline-${crypto.createHash('sha256').update(path).digest('hex').slice(0, 32)}`;
const validInlineEditSession = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
const inlineEditSessionSuffix = id => ` [edit-session:${id}]`;
router.get('/inline-edit/page-values', async (req, res) => {
  const page = String(req.query.path || '');
  if (!/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(page) || /^\/(admin|field)(\/|$)/.test(page)) return res.status(400).json({ error: 'invalid_page' });
  const query = knex('page_versions').where({ page_slug: inlinePageSlug(page) }).where('status', 'published');
  const sessionId = req.query.sessionId;
  if (req.query.preview === '1' && validInlineEditSession(sessionId) && req.session.user && ['editor', 'admin'].includes(req.session.user.role)) {
    query.orWhere({ page_slug: inlinePageSlug(page), status: 'draft', title: `Inline edits: ${page}${inlineEditSessionSuffix(sessionId)}` });
  }
  const current = await query.orderBy('version_id', 'desc').first('body');
  let values = {}; try { values = current?.body ? JSON.parse(current.body) : {}; } catch { /* empty page edits */ }
  res.json(values);
});
router.get('/inline-edit/section-values', requireRole('editor'), async (req, res) => {
  const slug = String(req.query.section || '');
  const schema = sections[slug];
  if (!schema) return res.status(400).json({ error: 'invalid_section' });
  const query = knex('page_versions').where({ page_slug: slug }).where('status', 'published');
  const sessionId = req.query.sessionId;
  if (validInlineEditSession(sessionId)) query.orWhere({ page_slug: slug, status: 'draft', title: `${schema.label}${inlineEditSessionSuffix(sessionId)}` });
  const current = await query.orderBy('version_id', 'desc').first('body');
  if (!current) return res.json({});
  if (slug === 'home-intro') return res.json({ body: current.body });
  try { res.json(JSON.parse(current.body)); } catch { res.json({}); }
});
router.post('/inline-edit/page-draft', requireRole('editor'), async (req, res) => {
  const { path, key, value, sessionId } = req.body || {};
  if (typeof path !== 'string' || !/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(path) || /^\/(admin|field)(\/|$)/.test(path) ||
      !validInlineEditSession(sessionId) || typeof key !== 'string' || !/^element-\d+$/.test(key) || (typeof value !== 'string' && (!value || typeof value !== 'object')) || JSON.stringify(value).length > 3000000) return res.status(400).json({ error: 'invalid_edit' });
  if (value && typeof value === 'object') {
    const dataImage = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(value.src || '');
    const siteImage = /^\/(?:photos\/\d+|img\/photos\/[a-z0-9-]+(?:-sm)?\.jpg)$/.test(value.src || '');
    if ((!dataImage && !siteImage) || (dataImage && Buffer.from(value.src.split(',')[1], 'base64').length > 2 * 1024 * 1024) || !Number.isFinite(value.zoom) || value.zoom < 1 || value.zoom > 2 || !Number.isFinite(value.x) || value.x < 0 || value.x > 100 || !Number.isFinite(value.y) || value.y < 0 || value.y > 100) return res.status(400).json({ error: 'invalid_image_edit' });
  }
  const slug = inlinePageSlug(path);
  const latest = await knex('page_versions').where({ page_slug: slug }).where(q => q.where('status', 'published').orWhere({ status: 'draft', title: `Inline edits: ${path}${inlineEditSessionSuffix(sessionId)}` })).orderBy('version_id', 'desc').first('body');
  let values = {}; try { values = latest?.body ? JSON.parse(latest.body) : {}; } catch { /* empty page edits */ }
  values[key] = value;
  const [version] = await knex('page_versions').insert({ page_slug: slug, title: `Inline edits: ${path}${inlineEditSessionSuffix(sessionId)}`, body: JSON.stringify(values), status: 'draft', created_by: req.session.user.user_id }).returning('version_id');
  await audit(req, 'save_draft', 'page', slug, `Inline page edit ${key}`);
  res.json({ ok: true, version: version.version_id });
});
router.post('/inline-edit/publish-page', requireRole('editor'), async (req, res) => {
  const page = String(req.body.path || '');
  const sessionId = req.body.sessionId;
  if (!/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(page) || /^\/(admin|field)(\/|$)/.test(page) || !validInlineEditSession(sessionId)) return res.status(400).json({ error: 'invalid_page' });
  const slugs = [inlinePageSlug(page)];
  const pageSections = {
    '/': ['home-intro', 'home-details'], '/about': ['about', 'about-profile'], '/our-work': ['our-work'],
    '/impact': ['impact-map', 'accountability'], '/privacy': ['privacy'], '/university-projects': ['university-projects'],
    '/businesses': ['businesses'], '/contact': ['contact'],
  };
  slugs.push(...(pageSections[page] || []));
  const pillar = page.match(/^\/our-work\/(education|basic-needs|jobs)$/);
  if (pillar) slugs.push(`pillar-${pillar[1]}`);
  if (page.startsWith('/get-involved')) slugs.push('get-involved');
  const drafts = await knex('page_versions').whereIn('page_slug', slugs).where('status', 'draft').where('title', 'like', `%${inlineEditSessionSuffix(sessionId)}`)
    .distinctOn('page_slug').orderBy('page_slug').orderBy('version_id', 'desc').select('version_id', 'page_slug');
  if (!drafts.length) return res.status(404).json({ error: 'no_draft' });
  await knex.transaction(async trx => {
    for (const draft of drafts) {
      await trx('page_versions').where({ page_slug: draft.page_slug, status: 'published' }).update({ status: 'archived' });
      await trx('page_versions').where('version_id', draft.version_id).update({ status: 'published', published_by: req.session.user.user_id, published_at: knex.fn.now() });
    }
  });
  await Promise.all(drafts.map(draft => audit(req, 'publish', 'page', draft.page_slug, `Published inline edits for ${page}`)));
  res.json({ ok: true, count: drafts.length });
});

router.post('/inline-edit', requireRole('editor'), async (req, res) => {
  const { section: slug, field, value, sessionId } = req.body || {};
  const schema = sections[slug];
  const plainBody = slug === 'home-intro' && field === 'body';
  const imageUpload = slug === 'home-details' && field === 'heroImageData';
  if (!schema || !validInlineEditSession(sessionId) || (!plainBody && (!schema.fields || !Object.hasOwn(schema.fields, field))) || typeof value !== 'string' || (!imageUpload && value.length > 6000)) {
    return res.status(400).json({ error: 'invalid_content_field' });
  }
  if (imageUpload) {
    const match = value.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$/);
    if (!match || Buffer.from(match[2], 'base64').length > 2 * 1024 * 1024) return res.status(400).json({ error: 'invalid_or_large_image' });
  }
  if (slug === 'home-details' && field === 'heroPhotoId') {
    if (!/^[1-9]\d*$/.test(value) || Number(value) > 2147483647) return res.status(400).json({ error: 'invalid_photo' });
    const allowed = await knex('photos as ph').join('field_entries as e', 'e.entry_id', 'ph.entry_id')
      .where({ 'ph.photo_id': Number(value), 'e.review_status': 'approved' })
      .whereExists(knex('photo_consents as pc').whereRaw('pc.photo_id = ph.photo_id'))
      .whereNotExists(knex('photo_consents as pc').join('consents as c', 'c.consent_id', 'pc.consent_id')
        .whereRaw('pc.photo_id = ph.photo_id').whereNotNull('c.withdrawn_at')).first('ph.photo_id');
    if (!allowed) return res.status(400).json({ error: 'photo_requires_active_consent' });
  }
  if (slug === 'home-details' && field === 'heroZoom' && (!/^(?:1(?:\.\d{1,2})?|2(?:\.0{1,2})?)$/.test(value) || Number(value) < 1 || Number(value) > 2)) {
    return res.status(400).json({ error: 'invalid_zoom' });
  }
  if (slug === 'home-details' && ['heroPositionX', 'heroPositionY'].includes(field) && (!/^\d{1,3}$/.test(value) || Number(value) > 100)) {
    return res.status(400).json({ error: 'invalid_crop_position' });
  }
  const latest = await knex('page_versions').where({ page_slug: slug }).where(q => q.where('status', 'published').orWhere({ status: 'draft', title: `${schema.label}${inlineEditSessionSuffix(sessionId)}` }))
    .orderBy('version_id', 'desc').first('body');
  let body;
  if (plainBody) body = value.trim();
  else {
    let fields = { ...schema.fields };
    try { if (latest?.body) fields = { ...fields, ...JSON.parse(latest.body) }; } catch { /* use schema defaults */ }
    fields[field] = value.trim();
    if (imageUpload) fields.heroPhotoId = '';
    if (slug === 'home-details' && field === 'heroPhotoId') fields.heroImageData = '';
    body = JSON.stringify(fields);
  }
  const [version] = await knex('page_versions').insert({
    page_slug: slug, title: `${schema.label}${inlineEditSessionSuffix(sessionId)}`, body, status: 'draft',
    created_by: req.session.user.user_id,
  }).returning('version_id');
  await audit(req, 'save_draft', 'page', slug, `Inline edit: ${field}; version ${version.version_id}`);
  res.json({ ok: true, version: version.version_id });
});

router.get('/inline-edit/photos', requireRole('editor'), async (req, res) => {
  const photos = await knex('photos as ph')
    .join('field_entries as e', 'e.entry_id', 'ph.entry_id')
    .join('projects as p', 'p.project_id', 'e.project_id')
    .where('e.review_status', 'approved')
    .whereExists(knex('photo_consents as pc').whereRaw('pc.photo_id = ph.photo_id'))
    .whereNotExists(knex('photo_consents as pc').join('consents as c', 'c.consent_id', 'pc.consent_id')
      .whereRaw('pc.photo_id = ph.photo_id').whereNotNull('c.withdrawn_at'))
    .select('ph.photo_id', 'ph.caption', 'p.name as project').orderBy('ph.photo_id', 'desc').limit(200);
  res.json(photos);
});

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
    .select('i.inquiry_id', 'i.inquiry_type', 'i.message', 'i.received_at', 'i.first_response_at', 'i.ai_spam', 'i.spam_reviewed',
      'c.contact_id', 'c.full_name', 'c.organization', 'c.status', 'u.full_name as owner')
    .where('i.is_spam', f.tab === 'spam')
    .orderBy('i.received_at', 'desc')
    .limit(200);
  if (f.tab === 'mine') q.where('c.owner_user_id', userId);
  if (f.tab === 'flagged') q.where({ 'i.ai_spam': true, 'i.spam_reviewed': false });
  if (f.tab === 'needs-reply') q.whereNull('i.first_response_at').whereNotIn('c.status', ['Closed', 'Partner/Donor']);
  if (f.tab === 'general') q.where('i.inquiry_type', 'general');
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
const INBOX_TABS = ['needs-reply', 'mine', 'all', 'general', 'flagged', 'spam'];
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
    knex('pillars').select('pillar_id', 'slug', 'name').orderBy('pillar_id'),
    knex('staff_users').where({ is_active: true, approval_status: 'approved' }).whereIn('role', ROLES).select('user_id', 'full_name').orderBy('full_name'),
    knex('inquiries').select(
      knex.raw('COUNT(*) FILTER (WHERE is_spam)::int AS spam'),
      knex.raw('COUNT(*) FILTER (WHERE NOT is_spam AND first_response_at IS NULL)::int AS needs'),
      knex.raw('COUNT(*) FILTER (WHERE NOT is_spam AND ai_spam AND NOT spam_reviewed)::int AS flagged'),
      knex.raw("COUNT(*) FILTER (WHERE NOT is_spam AND inquiry_type = 'general')::int AS general"),
    ).first(),
  ]);
  const filterQuery = buildFilterQuery(f);
  const tabQuery = tab => buildFilterQuery(f, { tab });
  return { f, filterQuery, tabQuery, rows, pillars, staff, counts, STATUSES, TYPES, VALUES };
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
  const [notes, people, history, selectedPillars] = await Promise.all([
    knex('contact_notes as n').leftJoin('staff_users as u', 'u.user_id', 'n.user_id')
      .where('n.contact_id', selected.contact_id)
      .select('n.body', 'n.created_at', knex.raw("COALESCE(u.full_name, 'Former staff member') as full_name"))
      .orderBy('n.created_at', 'desc'),
    knex('contact_people').where('contact_id', selected.contact_id).orderBy('full_name'),
    knex('inquiries').where('contact_id', selected.contact_id).whereNot('inquiry_id', id)
      .select('inquiry_id', 'inquiry_type', 'received_at').orderBy('received_at', 'desc'),
    knex('inquiry_pillars').where('inquiry_id', id).pluck('pillar_id'),
  ]);
  const ctx = await inboxContext(req, res);
  const unsent = req.session.unsentReply;
  const replyDraft = unsent?.id === id ? unsent.body : (selected.first_response_at ? '' : selected.ai_draft_reply || '');
  res.render('admin/inbox', { title: selected.full_name, ...ctx, selected: {
    ...selected, notes, people, history, selectedPillars, replyDraft,
    waitDays: selected.first_response_at ? null : businessDaysSince(selected.received_at),
  } });
});

async function recordOverrides(trx, req, id, changes) {
  const differing = changes.filter(([, suggested, prior, next, confirmed]) => suggested != null && suggested !== next && (prior !== next || confirmed));
  const confirmedInPlace = differing.filter(([, , prior, next]) => prior === next).map(([field]) => field);
  const history = confirmedInPlace.length ? await trx('ai_overrides').where('inquiry_id', id)
    .whereIn('field_name', confirmedInPlace).select('field_name', 'staff_value') : [];
  const rows = differing.filter(([field, , prior, next]) => prior !== next ||
    !history.some(record => record.field_name === field && record.staff_value === (next == null ? null : String(next))))
    .map(([field, suggested, , next]) => ({
      inquiry_id: id, field_name: field, ai_value: String(suggested), staff_value: next == null ? null : String(next),
      user_id: req.session.user.user_id,
    }));
  return rows.length ? trx('ai_overrides').insert(rows) : undefined;
}

// Save the staff decision alongside the original suggestions so both remain comparable.
router.post('/inquiries/:id/update', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const filterQuery = buildFilterQuery(readFilters(req, res));
  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) return res.redirect(`/admin/inquiries${filterQuery}`);
  const contactId = await knex.transaction(async trx => {
    const row = await trx('inquiries').where('inquiry_id', id).forUpdate().first();
    if (!row) return null;
    const contact = await trx('contacts').where('contact_id', row.contact_id).forUpdate().first('status', 'owner_user_id');
    const type = TYPES.includes(req.body.inquiry_type) ? req.body.inquiry_type : row.inquiry_type;
    const priority = VALUES.includes(req.body.staff_value) ? req.body.staff_value
      : req.body.staff_value === '' ? row.ai_value : row.staff_value ?? row.ai_value;
    const status = STATUSES.includes(req.body.status) ? req.body.status : contact.status;
    let owner = req.body.owner === '' ? null : contact.owner_user_id;
    const requestedOwner = Number(req.body.owner);
    if (Number.isInteger(requestedOwner) && requestedOwner > 0 && requestedOwner <= 2147483647 &&
      await trx('staff_users').where({ user_id: requestedOwner, is_active: true, approval_status: 'approved' }).whereIn('role', ROLES).first('user_id')) {
      owner = requestedOwner;
    }

    const currentPillars = await trx('inquiry_pillars as ip').join('pillars as p', 'p.pillar_id', 'ip.pillar_id')
      .where('ip.inquiry_id', id).orderBy('p.slug').pluck('p.slug');
    const requested = [req.body.pillars].flat().map(Number).filter(n => Number.isInteger(n) && n > 0 && n <= 2147483647);
    const picked = req.body.edit_pillars === 'yes' && requested.length
      ? await trx('pillars').whereIn('pillar_id', requested).orderBy('slug').select('pillar_id', 'slug') : [];
    const nextPillars = picked.length ? picked.map(p => p.slug) : currentPillars;
    if (currentPillars.join(',') !== nextPillars.join(',')) {
      await trx('inquiry_pillars').where('inquiry_id', id).del();
      await trx('inquiry_pillars').insert(picked.map(p => ({ inquiry_id: id, pillar_id: p.pillar_id })));
    }
    await trx('inquiries').where('inquiry_id', id).update({ inquiry_type: type, staff_value: priority === row.ai_value ? null : priority });
    await trx('contacts').where('contact_id', row.contact_id).update({ status, owner_user_id: owner });
    await recordOverrides(trx, req, id, [
      ['type', row.ai_inquiry_type, row.inquiry_type, type, TYPES.includes(req.body.inquiry_type)],
      ['pillar', row.ai_pillar_slugs?.slice().sort().join(','), currentPillars.join(','), nextPillars.join(','), picked.length > 0],
      ['value', row.ai_value, row.staff_value ?? row.ai_value, priority],
      ['owner', row.ai_owner_user_id, contact.owner_user_id, owner, req.body.owner === '' || requestedOwner === owner],
    ]);
    return row.contact_id;
  });
  if (!contactId) return res.redirect(`/admin/inquiries${filterQuery}`);
  await audit(req, 'update', 'contact', contactId, `Updated inquiry #${id}`);
  req.session.flash = 'Saved.';
  res.redirect(`/admin/inquiries/${id}${filterQuery}`);
});

router.post('/inquiries/:id/spam', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const filterQuery = buildFilterQuery(readFilters(req, res));
  if (!Number.isInteger(id) || id <= 0 || id > 2147483647 || !['yes', 'no'].includes(req.body.spam)) {
    return res.redirect(`/admin/inquiries${filterQuery}`);
  }
  const isSpam = req.body.spam === 'yes' && req.body.decision !== 'legitimate';
  const found = await knex.transaction(async trx => {
    const row = await trx('inquiries').where('inquiry_id', id).forUpdate().first('is_spam', 'ai_spam', 'spam_reviewed');
    if (!row) return false;
    await trx('inquiries').where('inquiry_id', id).update({ is_spam: isSpam, spam_reviewed: true });
    await recordOverrides(trx, req, id, [['spam', row.ai_spam, row.spam_reviewed ? row.is_spam : row.ai_spam, isSpam]]);
    return true;
  });
  if (!found) return res.redirect(`/admin/inquiries${filterQuery}`);
  await audit(req, isSpam ? 'mark_spam' : 'not_spam', 'inquiry', id);
  req.session.flash = isSpam ? 'Moved to spam.' : 'Marked as legitimate.';
  res.redirect(`/admin/inquiries/${id}${filterQuery}`);
});

// Staff send the (edited) reply. Nothing is ever sent without this click.
router.post('/inquiries/:id/reply', requireRole('editor'), async (req, res) => {
  const id = Number(req.params.id);
  const filterQuery = buildFilterQuery(readFilters(req, res));
  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) return res.redirect(`/admin/inquiries${filterQuery}`);
  const body = String(req.body.reply || '').trim();
  if (body.length < 5 || body.length > 4000 || req.body.reviewed !== 'yes') {
    req.session.unsentReply = { id, body: body.slice(0, 4000) };
    req.session.flash = 'Write and confirm a reviewed reply before sending.';
    return res.redirect(`/admin/inquiries/${id}${filterQuery}`);
  }
  const delivery = await knex.transaction(async trx => {
    const row = await trx('inquiries').where('inquiry_id', id).forUpdate().first('contact_id', 'ai_draft_reply', 'first_response_at');
    if (!row) return 'missing';
    if (req.body.initial_reply === 'yes' && row.first_response_at) return 'already answered';
    const contact = await trx('contacts').where('contact_id', row.contact_id).first('email');
    if (!await sendEmail({ to: contact.email, subject: 'Reply from Solomon Rise & Care', text: body })) return 'failed';
    if (!row.first_response_at) await trx('inquiries').where('inquiry_id', id).update({ first_response_at: trx.fn.now() });
    await trx('contacts').where({ contact_id: row.contact_id, status: 'New' }).update({ status: 'Contacted' });
    if (!row.first_response_at && row.ai_draft_reply && body !== row.ai_draft_reply.trim()) {
      await recordOverrides(trx, req, id, [['draft_reply', 'original', 'original', 'edited']]);
    }
    await trx('contact_notes').insert({ contact_id: row.contact_id, user_id: req.session.user.user_id, body: `Sent reply:\n${body}` });
    return 'sent';
  });
  if (delivery === 'missing') return res.redirect(`/admin/inquiries${filterQuery}`);
  if (delivery === 'failed') {
    req.session.unsentReply = { id, body };
    req.session.flash = 'Could not send the email. Your draft is still here.';
    return res.redirect(`/admin/inquiries/${id}${filterQuery}`);
  }
  if (req.session.unsentReply?.id === id) delete req.session.unsentReply;
  if (delivery === 'already answered') {
    req.session.flash = 'A first reply was already sent. Check the notes before sending a follow-up.';
    return res.redirect(`/admin/inquiries/${id}${filterQuery}`);
  }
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
    .leftJoin('staff_users as u', 'u.user_id', 'e.recorded_by')
    .leftJoin('entry_metrics as m', 'm.entry_id', 'e.entry_id')
    .where('e.review_status', status)
    .select('e.*', 'p.name as project', knex.raw("COALESCE(u.full_name, 'Former staff member') as recorded_by_name"),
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

// ---------- consent ----------
router.get('/stories', async (req, res) => {
  const consents = await knex('consents as c')
      .leftJoin('staff_users as u', 'u.user_id', 'c.recorded_by')
      .select('c.*', knex.raw("COALESCE(u.full_name, 'Former staff member') as recorded_by_name"),
        knex('photo_consents as pc').whereRaw('pc.consent_id = c.consent_id').select(knex.raw('COUNT(*)::int')).as('photos'))
      .orderBy('c.given_on', 'desc');
  res.render('admin/stories', { title: 'Consent', consents });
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

// ---------- users and audit log (admins) ----------
router.get('/users', requireRole('admin'), async (req, res) => {
  const all = await knex('staff_users')
    .select('user_id', 'full_name', 'email', 'phone', 'role', 'is_active', 'mfa_method', 'approval_status', 'contact_verified_at', 'created_at')
    .orderBy('full_name');
  res.render('admin/users', {
    title: 'Users and roles',
    pending: all.filter(u => u.approval_status === 'pending'),
    users: all.filter(u => u.approval_status === 'approved'),
    rejected: all.filter(u => u.approval_status === 'rejected'),
    errors: req.session.userFormErrors || {},
    values: req.session.userFormValues || {},
    minPassword: auth.MIN_PASSWORD,
  });
  delete req.session.userFormErrors;
  delete req.session.userFormValues;
});

// Admin creates an account directly. It is approved at once; the person signs in with the
// temporary password and a code sent to the email/phone given here.
router.post('/users', requireRole('admin'), async (req, res) => {
  const requestedRole = String(req.body.role || 'editor');
  const values = {
    full_name: String(req.body.full_name || '').trim().slice(0, 120),
    email: String(req.body.email || '').trim(),
    phone: String(req.body.phone || '').trim(),
    mfa_method: req.body.mfa_method === 'sms' ? 'sms' : 'email',
    role: ROLES.includes(requestedRole) ? requestedRole : 'editor',
  };
  const password = String(req.body.password || '');
  const phone = auth.normPhone(values.phone);
  const errors = {};
  if (!ROLES.includes(requestedRole)) errors.role = 'Choose admin or editor.';
  if (!values.full_name) errors.full_name = 'Enter the full name.';
  if (!auth.validEmail(values.email)) errors.email = 'Enter a valid email address.';
  else if (await auth.findUserByEmail(values.email)) errors.email = 'That email already has an account.';
  if (values.phone && !phone) errors.phone = 'Enter the phone number with its country code, like +677 7412345.';
  if (values.mfa_method === 'sms' && !values.phone) errors.phone = 'Enter a mobile number to send codes by text.';
  if (password.length < auth.MIN_PASSWORD) errors.password = `Use at least ${auth.MIN_PASSWORD} characters.`;
  if (Object.keys(errors).length) {
    req.session.userFormErrors = errors;
    req.session.userFormValues = values;
    return res.redirect('/admin/users#new-user');
  }
  const [user] = await knex('staff_users').insert({
    email: auth.normEmail(values.email), full_name: values.full_name, role: values.role,
    password_hash: await auth.hashPassword(password), is_active: true, approval_status: 'approved',
    phone, mfa_method: values.mfa_method, approved_by: req.session.user.user_id, approved_at: knex.fn.now(),
  }).returning('user_id');
  await audit(req, 'create_user', 'staff_user', user.user_id, `Created by admin as ${values.role}`);
  req.session.flash = `Created ${values.full_name}'s account. Give them the temporary password in person or by phone, not by email.`;
  res.redirect('/admin/users');
});

router.post('/users/:id/approve', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  const role = String(req.body.role || '');
  if (!ROLES.includes(role)) {
    req.session.flash = 'Choose admin or editor before approving this request.';
    return res.redirect('/admin/users');
  }
  const user = await knex('staff_users').where({ user_id: id, approval_status: 'pending' }).first();
  if (user) {
    await knex('staff_users').where({ user_id: id }).update({
      approval_status: 'approved', is_active: true, role, approved_by: req.session.user.user_id, approved_at: knex.fn.now(),
    });
    await audit(req, 'approve_user', 'staff_user', id, `Approved as ${role}`);
    await sendEmail({
      to: user.email, subject: 'Your SR&C staff account is approved',
      text: `Hi ${user.full_name},\n\nAn admin approved your SR&C staff account (${role}). Sign in here: ${req.protocol}://${req.get('host')}/admin/login`,
    });
    req.session.flash = `Approved ${user.full_name} as ${role}.`;
  }
  res.redirect('/admin/users');
});

router.post('/users/:id/reject', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  const n = await knex('staff_users').where({ user_id: id, approval_status: 'pending' }).update({ approval_status: 'rejected', is_active: false });
  if (n) {
    await audit(req, 'reject_user', 'staff_user', id, 'Account request rejected');
    req.session.flash = 'Request rejected. That person cannot sign in.';
  }
  res.redirect('/admin/users');
});

router.post('/users/:id/role', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (ROLES.includes(req.body.role) && id !== req.session.user.user_id) {
    await knex('staff_users').where('user_id', id).update({ role: req.body.role });
    await audit(req, 'change_role', 'staff_user', id, `Role set to ${req.body.role}`);
  } else if (id !== req.session.user.user_id) {
    req.session.flash = 'Choose admin or editor.';
  }
  res.redirect('/admin/users');
});

// Turn an account off (it is signed out on its next click) or back on. Admins can't turn themselves off.
router.post('/users/:id/active', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  const active = req.body.active === 'true';
  if (id !== req.session.user.user_id) {
    await knex('staff_users').where({ user_id: id, approval_status: 'approved' }).update({ is_active: active });
    await audit(req, active ? 'activate_user' : 'deactivate_user', 'staff_user', id, active ? 'Account turned on' : 'Account turned off');
  }
  res.redirect('/admin/users');
});

router.get('/audit', requireRole('admin'), async (req, res) => {
  const rows = await knex('audit_log as a').leftJoin('staff_users as u', 'u.user_id', 'a.user_id')
    .select('a.*', knex.raw('COALESCE(u.full_name, a.actor_name) as full_name'))
    .orderBy('a.created_at', 'desc').limit(300);
  res.render('admin/audit', { title: 'Audit log', rows });
});

module.exports = router;
