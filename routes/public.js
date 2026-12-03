// Public site for donors, funders and partners. Every number shown comes from approved field data.
const { partnerLogo, foundersPhoto } = require('../src/partner-logos');
const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { knex } = require('../src/db');
const { aiTriage, ownerRole, TYPES, RANGES } = require('../src/ai');
const { sendEmail } = require('../src/services');
const { publishedPages, lines } = require('../src/site-content');
const { impactIllustration } = require('../src/impact-photos');
const { renderPublishedImages } = require('../src/inline-page-images');

const router = express.Router();
const pillarSlugs = ['education', 'basic-needs', 'jobs'];
const aukiPlaceholderHash = 'a855b4327ebecb7c41b549ef62197165';
const pageContent = (...slugs) => publishedPages(knex, ...slugs);
const inlinePageSlug = page => `inline-${crypto.createHash('sha256').update(page).digest('hex').slice(0, 32)}`;

router.use(async (req, res, next) => {
  if (/^\/(admin|field|api|photos)(\/|$)/.test(req.path)) return next();
  const [contact, ...pillars] = await pageContent('contact', ...pillarSlugs.map(slug => `pillar-${slug}`));
  res.locals.contact = contact;
  res.locals.pillarPages = Object.fromEntries(pillarSlugs.map((slug, i) => [slug, pillars[i]]));
  const path = req.path;
  if (/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(path)) {
    const published = await knex('page_versions').where({ page_slug: inlinePageSlug(path), status: 'published' }).first('body');
    try { res.locals.pageEditValues = published?.body ? JSON.parse(published.body) : {}; }
    catch { res.locals.pageEditValues = {}; }
  } else res.locals.pageEditValues = {};
  const render = res.render.bind(res);
  res.render = (view, options, callback) => {
    if (typeof view !== 'string' || !view.startsWith('public/')) return render(view, options, callback);
    const locals = { ...res.locals, ...(options || {}) };
    return render(view, options, (error, html) => {
      if (error) return callback ? callback(error) : next(error);
      const output = renderPublishedImages(html, locals.pageEditValues);
      if (callback) return callback(null, output);
      res.send(output);
    });
  };
  next();
});

// ---- shared data loaders ----
// Headline numbers come from the public_results and business_latest views (db/schema.sql),
// which only count approved field entries.
async function results() {
  const r = await knex('public_results').first();
  const b = await knex('business_latest').sum({ employed: 'employees' }).first();
  return { ...r, employed: Number(b.employed || 0) };
}
const pillars = () => knex('pillars').orderBy('pillar_id');

// Only stories whose consent is still in force are public.
// `filter` is an optional function that adds .where() clauses, e.g. q => q.where('pl.slug', slug).
const publicStories = (filter = q => q) => filter(knex('stories as s')
  .join('consents as c', 'c.consent_id', 's.consent_id')
  .join('projects as p', 'p.project_id', 's.project_id')
  .join('provinces as pv', 'pv.province_id', 'p.province_id')
  .join('pillars as pl', 'pl.pillar_id', 'p.pillar_id')
  .where('s.status', 'published')
  .whereNull('c.withdrawn_at')
  .select('s.story_id', 's.title', 's.body', 's.published_at', 'p.name as project', 'pv.name as province', 'pl.slug as pillar')
  .orderBy('s.published_at', 'desc'));

const publicFieldPhotos = () => knex('photos as ph')
  .join('field_entries as e', 'e.entry_id', 'ph.entry_id')
  .join('projects as p', 'p.project_id', 'e.project_id')
  .join('pillars as pl', 'pl.pillar_id', 'p.pillar_id')
  .where({ 'e.review_status': 'approved' })
  .whereExists(knex('photo_consents as pc').whereRaw('pc.photo_id = ph.photo_id'))
  .whereNotExists(knex('photo_consents as pc').join('consents as c', 'c.consent_id', 'pc.consent_id')
    .whereRaw('pc.photo_id = ph.photo_id').whereNotNull('c.withdrawn_at'))
  .select('ph.photo_id', 'ph.caption', 'p.name as project', 'p.project_id');

// Projects with their latest approved numbers (used by the map and pillar pages).
// The two sub-queries are written with knex too, so they stay parameter-safe.
const projectsWithResults = (filter = q => q) => {
  const latestPeople = knex('field_entries as e')
    .join('entry_metrics as m', 'm.entry_id', 'e.entry_id')
    .whereRaw('e.project_id = p.project_id')
    .where('e.review_status', 'approved')
    .whereNotNull('m.people_served')
    .select('m.people_served').orderBy('e.entry_date', 'desc').limit(1);
  const lastReport = knex('field_entries as e')
    .whereRaw('e.project_id = p.project_id')
    .where('e.review_status', 'approved')
    .max('e.reviewed_at');
  return filter(knex('projects as p')
    .join('provinces as pv', 'pv.province_id', 'p.province_id')
    .join('pillars as pl', 'pl.pillar_id', 'p.pillar_id')
    .leftJoin('businesses as b', 'b.project_id', 'p.project_id')
    .leftJoin('business_latest as bl', 'bl.project_id', 'p.project_id')
    .where('p.is_active', true)
    .select('p.project_id', 'p.name', 'p.summary', 'p.latitude', 'p.longitude', 'p.started_on',
      'pv.name as province', 'pl.slug as pillar', 'pl.name as pillar_name',
      latestPeople.as('people_served'), lastReport.as('last_report'),
      'b.project_id as business_project_id', 'bl.employees', 'bl.monthly_revenue')
    .orderBy('p.name'));
};

// ---- pages ----
router.get('/', async (req, res) => {
  const [r, [intro, copy]] = await Promise.all([results(), pageContent('home-intro', 'home-details')]);
  const photoId = Number(copy.heroPhotoId);
  const photo = Number.isInteger(photoId) && photoId > 0 && photoId <= 2147483647
    ? await publicFieldPhotos().where({ 'p.is_active': true, 'ph.photo_id': photoId }).first()
    : null;
  res.render('public/home', { title: 'Solomon Rise & Care', r, intro, copy, photo });
});

router.get('/about', async (req, res) => {
  const [[about, copy], partners] = await Promise.all([
    pageContent('about', 'about-profile'),
    knex('contacts').where({ list_as_partner: true, status: 'Partner/Donor' }).select('organization', 'full_name').orderBy('organization'),
  ]);
  // Each partner shows its logo when public/img/partners/ has one (src/partner-logos.js), else its name.
  const withLogos = partners.map(p => ({ name: p.organization || p.full_name, logo: partnerLogo(p.organization || p.full_name) }));
  res.render('public/about', { title: copy.heading || 'About us', about, copy, partners: withLogos, foundersPhoto, lines });
});

router.get('/our-work', async (req, res) => {
  const [[copy], r] = await Promise.all([pageContent('our-work'), results()]);
  res.render('public/work', { title: 'Our work', copy, r });
});

router.get('/our-work/:slug', async (req, res, next) => {
  const slug = req.params.slug;
  if (!pillarSlugs.includes(slug)) return next();
  const copy = res.locals.pillarPages[slug];
  const pillar = { slug, name: copy.name || slug, goal: copy.goal };
  const demo = {
    program: copy.program,
    goals: lines(copy.goals),
    results: lines(copy.results),
    story: { title: copy.storyTitle, body: copy.storyBody },
    photoCaption: copy.photoCaption,
    projects: [1, 2].map(n => ({
      name: copy[`sampleProject${n}Name`],
      place: copy[`sampleProject${n}Location`],
      detail: copy[`sampleProject${n}Description`],
    })).filter(project => project.name),
  };

  // Show the pillar page even when a deployment has not been seeded yet or a data query fails.
  // Sample copy is clearly labeled in the view and never presented as verified impact.
  let projects = [];
  let stories = [];
  let photos = [];
  let r = null;
  try {
    [projects, stories, photos, r] = await Promise.all([
      projectsWithResults(q => q.where('pl.slug', pillar.slug)),
      publicStories(q => q.where('pl.slug', pillar.slug)),
      publicFieldPhotos().where('pl.slug', pillar.slug)
        .whereNot(q => q.where('ph.photo_id', 1).whereRaw('md5(ph.image_data) = ?', [aukiPlaceholderHash]))
        .orderBy('ph.created_at', 'desc')
        .limit(12),
      results(),
    ]);
  } catch (err) {
    console.error(`Pillar page data unavailable for ${req.params.slug}:`, err.message);
  }
  res.render('public/pillar', { title: pillar.name, pillar, projects, stories, photos, r, demo,
    fallbackPhoto: pillar.slug === 'basic-needs' ? impactIllustration({ name: 'Auki water station', pillar: 'basic-needs' }) : null });
});

async function impactMapProjects(filter) {
  const projectsQuery = projectsWithResults(q => (filter ? q.where('pl.slug', filter) : q));
  // Auki's report contains a solid-green placeholder under photo 1.
  const photosQuery = publicFieldPhotos().where('p.is_active', true)
    .whereNot(q => q.where('ph.photo_id', 1).whereRaw('md5(ph.image_data) = ?', [aukiPlaceholderHash]))
    .distinctOn('p.project_id')
    .orderBy('p.project_id').orderBy('ph.created_at', 'desc').orderBy('ph.photo_id', 'desc');
  if (filter) photosQuery.where('pl.slug', filter);
  const [rows, photos] = await Promise.all([projectsQuery, photosQuery]);
  const photoByProject = new Map(photos.map(photo => [photo.project_id, photo]));
  return rows.map(project => {
    const photo = photoByProject.get(project.project_id);
    return { ...project, photo, illustrativePhoto: photo ? null : impactIllustration(project) };
  });
}

// Impact: key indicators, the project map and where the money goes, on one page.
// Text still comes from the 'impact-map' and 'accountability' entries in Site pages.
router.get('/impact', async (req, res) => {
  const filter = pillarSlugs.includes(req.query.pillar) ? req.query.pillar : null;
  const [projects, r, [mapCopy], [moneyCopy]] = await Promise.all([
    impactMapProjects(filter), results(), pageContent('impact-map'), pageContent('accountability')]);
  const breakdown = lines(moneyCopy.spendingBreakdown).map(line => {
    const boundary = line.lastIndexOf('|');
    return [line.slice(0, boundary).trim(), Number(line.slice(boundary + 1))];
  });
  res.render('public/impact', { title: 'Impact & Accountability', projects, filter, r, mapCopy, moneyCopy, breakdown });
});

// Old addresses keep working.
router.get('/impact-map', (req, res) => {
  const pillar = pillarSlugs.includes(req.query.pillar) ? `?pillar=${req.query.pillar}` : '';
  res.redirect(301, `/impact${pillar}#map`);
});
router.get('/accountability', (req, res) => res.redirect(301, '/impact#money'));

router.get('/api/impact-map', async (req, res) => {
  const filter = req.query.pillar;
  res.set('Cache-Control', 'no-store');
  if (filter !== undefined && !pillarSlugs.includes(filter)) {
    return res.status(400).json({ error: 'invalid_pillar' });
  }
  const projects = await impactMapProjects(filter);
  const features = projects.map(project => ({
    type: 'Feature',
    id: project.project_id,
    geometry: { type: 'Point', coordinates: [Number(project.longitude), Number(project.latitude)] },
    properties: {
      name: project.name,
      pillar: project.pillar,
      province: project.province,
      summary: project.summary,
      lastReport: project.last_report,
      peopleServed: project.people_served,
      employees: project.employees,
      photo: project.photo ? { url: `/photos/${project.photo.photo_id}`, caption: project.photo.caption } : null,
      illustrativePhoto: project.illustrativePhoto,
      businessUrl: project.business_project_id == null ? null : `/businesses#business-${project.business_project_id}`,
    },
  }));
  res.type('application/geo+json').json({ type: 'FeatureCollection', features });
});

router.get('/businesses', async (req, res) => {
  const businesses = await knex('businesses as b')
    .join('projects as p', 'p.project_id', 'b.project_id')
    .join('provinces as pv', 'pv.province_id', 'p.province_id')
    .leftJoin('business_latest as bl', 'bl.project_id', 'b.project_id')
    .select('p.project_id', 'p.name', 'p.started_on', 'pv.name as province', 'b.what_it_does', 'b.monthly_cost_to_run',
      'bl.employees', 'bl.hours_worked', 'bl.monthly_revenue', 'bl.entry_date')
    .orderBy('p.started_on');
  const [copy] = await pageContent('businesses');
  res.render('public/businesses', { title: 'Our businesses', businesses, copy });
});

router.get('/privacy', async (req, res) => {
  const [copy] = await pageContent('privacy');
  res.render('public/privacy', { title: 'Privacy policy', copy });
});

const pathTypes = { donors: 'donor', universities: 'university', businesses: 'business' };
async function involvedContent() {
  const [copy] = await pageContent('get-involved');
  const paths = Object.fromEntries(Object.entries(pathTypes).map(([key, type]) => [key, {
    type, title: copy[key + 'Title'], lead: copy[key + 'Lead'],
  }]));
  return { copy, paths };
}
router.get('/get-involved', async (req, res) => {
  const type = TYPES.includes(req.query.type) ? req.query.type : '';
  res.render('public/involved', {
    title: 'Get Involved', ...await involvedContent(), active: null,
    values: { inquiry_type: type, source_page: '/get-involved', pillars: [], support: [] },
    errors: {}, pillars: await pillars(), ...formMeta,
  });
});
router.get('/get-involved/:path', async (req, res, next) => {
  if (!Object.hasOwn(pathTypes, req.params.path)) return next();
  const { copy, paths } = await involvedContent();
  const p = paths[req.params.path];
  if (!p) return next();
  res.render('public/involved', {
    title: p.title || 'Get involved', copy, paths, active: req.params.path,
    values: { inquiry_type: p.type, source_page: `/get-involved/${req.params.path}`, pillars: [], support: [] },
    errors: {}, pillars: await pillars(), ...formMeta,
  });
});

router.get('/university-projects', async (req, res) => {
  const problems = await knex('university_problems as u')
    .join('pillars as p', 'p.pillar_id', 'u.pillar_id')
    .where('u.status', 'open')
    .select('u.*', 'p.name as pillar')
    .orderBy('u.problem_id');
  const [copy] = await pageContent('university-projects');
  res.render('public/university', { title: 'University project board', problems, copy });
});

// ---- inquiry form ----
const SUPPORT = ['funding', 'student projects', 'mentoring', 'expertise', 'in-kind'];
const formMeta = { TYPES, RANGES, SUPPORT };

router.get('/contact', (req, res) => res.render('public/contact', { title: 'Contact us', values: {}, errors: {} }));

// Rate limit: 5 submissions per IP per 15 minutes, to stop spam floods.
const formLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).render('error', { title: 'Too many messages', message: 'Please wait 15 minutes before sending another message.' }) });

const asArray = v => (v == null ? [] : Array.isArray(v) ? v : [v]);

router.post('/get-involved', formLimiter, async (req, res) => {
  const v = { ...req.body, pillars: asArray(req.body.pillars).map(Number), support: asArray(req.body.support) };
  // Honeypot: a hidden field people never see. Bots fill it in; we quietly drop those.
  if (v.form_extra_trap) return res.redirect('/thanks?kind=inquiry');

  // Only pillars and support types that exist count. An unknown pillar id used to fail the foreign key
  // with a 500, and made-up values could pass the "choose at least one" checks below.
  const allPillars = await pillars();
  v.pillars = v.pillars.filter(id => allPillars.some(p => p.pillar_id === id));
  v.support = v.support.filter(s => SUPPORT.includes(s));

  const errors = {};
  const email = String(v.email || '').trim().toLowerCase();
  if (!TYPES.includes(v.inquiry_type)) errors.inquiry_type = 'Choose what kind of inquiry this is.';
  if (!String(v.full_name || '').trim()) errors.full_name = 'Enter your name.';
  if (email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Enter an email address like name@example.com.';
  if (!String(v.country || '').trim()) errors.country = 'Enter your country.';
  if (!v.pillars.length) errors.pillars = 'Choose at least one area you are interested in.';
  if (!v.support.length) errors.support = 'Choose at least one way you would like to help.';
  if (['funder', 'university', 'business'].includes(v.inquiry_type) && !String(v.organization || '').trim()) errors.organization = 'Enter your organization.';
  if (['donor', 'funder'].includes(v.inquiry_type) && !RANGES.includes(v.giving_range)) errors.giving_range = 'Choose a giving range.';
  if (v.inquiry_type === 'university' && !String(v.university_program || '').trim()) errors.university_program = 'Enter your university and program.';
  if (String(v.message || '').trim().length < 10) errors.message = 'Tell us a little more (at least 10 characters).';
  if (v.consent !== 'yes') errors.consent = 'Check this box so we are allowed to contact you.';
  if (Object.keys(errors).length) {
    const { copy, paths } = await involvedContent();
    const sourceParts = String(v.source_page || '/get-involved').split('/').filter(Boolean);
    const active = sourceParts[0] === 'get-involved' && Object.prototype.hasOwnProperty.call(paths, sourceParts[1]) ? sourceParts[1] : null;
    return res.status(422).render('public/involved', {
      title: active ? paths[active].title : 'Get Involved', copy, paths, active, values: v, errors,
      pillars: allPillars, ...formMeta,
    });
  }

  const triage = await aiTriage({
    inquiry_type: v.inquiry_type, message: v.message, giving_range: v.giving_range,
    pillars: allPillars.filter(p => v.pillars.includes(p.pillar_id)).map(p => p.slug),
  });
  // `max` matches the column width in db/schema.sql; longer text used to fail the insert with a 500.
  const clean = (s, max = 1000) => (String(s || '').trim().slice(0, max) || null);

  // All-or-nothing: the contact, inquiry, pillars and support types save together or not at all.
  const { inquiryId, assignedOwner } = await knex.transaction(async trx => {
    const eligibleOwners = trx('staff_users').where({ is_active: true, approval_status: 'approved' });
    const owner = await eligibleOwners.clone().where('role', ownerRole(triage.type)).orderBy('user_id').first('user_id')
      || await eligibleOwners.whereIn('role', ['admin', 'editor']).orderBy('user_id').first('user_id');
    // Repeat submitters are matched by email to one contact record (upsert on the unique email).
    const [contact] = await trx('contacts')
      .insert({
        full_name: clean(v.full_name, 120), email, phone: clean(v.phone, 40), organization: clean(v.organization, 160), org_role: clean(v.org_role, 120),
        country: clean(v.country, 60), state_region: clean(v.state_region, 60), contact_type: v.inquiry_type,
        newsletter_opt_in: v.newsletter === 'yes', owner_user_id: triage.isSpam ? null : owner?.user_id ?? null,
      })
      .onConflict('email')
      .merge({
        full_name: knex.raw('EXCLUDED.full_name'),
        phone: knex.raw('COALESCE(EXCLUDED.phone, contacts.phone)'),
        organization: knex.raw('COALESCE(EXCLUDED.organization, contacts.organization)'),
        newsletter_opt_in: knex.raw('contacts.newsletter_opt_in OR EXCLUDED.newsletter_opt_in'),
      })
      .returning(['contact_id', 'owner_user_id']);
    const [inq] = await trx('inquiries')
      .insert({
        contact_id: contact.contact_id, inquiry_type: v.inquiry_type, message: String(v.message).trim().slice(0, 5000),
        giving_range: clean(v.giving_range, 30), university_program: clean(v.university_program, 160),
        source_page: String(v.source_page || '/get-involved').slice(0, 200), consent_to_contact: true,
        ai_spam: triage.isSpam, ai_inquiry_type: triage.type, ai_pillar_slugs: JSON.stringify(triage.pillars),
        ai_source: triage.source, reply_source: triage.replySource, ai_value: triage.value,
        ai_owner_user_id: owner?.user_id ?? null, ai_draft_reply: triage.draft,
      })
      .returning('inquiry_id');
    const pillarRows = v.pillars.filter(Number.isInteger).map(pillar_id => ({ inquiry_id: inq.inquiry_id, pillar_id }));
    if (pillarRows.length) await trx('inquiry_pillars').insert(pillarRows).onConflict().ignore();
    const supportIds = await trx('support_types').whereIn('name', v.support).pluck('support_type_id');
    if (supportIds.length) {
      await trx('inquiry_support_types')
        .insert(supportIds.map(support_type_id => ({ inquiry_id: inq.inquiry_id, support_type_id })))
        .onConflict().ignore();
    }
    return { inquiryId: inq.inquiry_id, assignedOwner: contact.owner_user_id };
  });

  // The fixed acknowledgment never depends on a model's guess. Suspected spam remains visible for staff review.
  void sendEmail({
    to: email, subject: 'We received your message',
    text: 'Thank you for contacting Solomon Rise & Care. A member of our team will reply within 5 business days.',
  });
  if (!triage.isSpam) {
    const owner = assignedOwner ? await knex('staff_users').where({ user_id: assignedOwner, is_active: true, approval_status: 'approved' })
      .whereIn('role', ['admin', 'editor']).first('email') : null;
    if (owner) void sendEmail({
      to: owner.email, subject: `New ${v.inquiry_type} inquiry`,
      text: 'A new inquiry was assigned to you.',
      action: { path: `/admin/inquiries/${inquiryId}`, label: 'Open the inquiry' },
    });
  }
  res.redirect('/thanks?kind=inquiry');
});

router.post('/contact', formLimiter, async (req, res) => {
  const values = {
    name: String(req.body.name || '').trim(), email: String(req.body.email || '').trim().toLowerCase(),
    message: String(req.body.message || '').trim(), consent: req.body.consent === 'yes' ? 'yes' : '',
  };
  if (req.body.form_extra_trap) return res.redirect('/thanks');
  const errors = {};
  if (!values.name || values.name.length > 120) errors.name = 'Enter your name (up to 120 characters).';
  if (values.email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errors.email = 'Enter an email address like name@example.com.';
  if (values.message.length < 10 || values.message.length > 5000) errors.message = 'Write a message between 10 and 5,000 characters.';
  // Consent on every form (client brief): nothing is stored unless the visitor agrees.
  if (values.consent !== 'yes') errors.consent = 'Check this box so we are allowed to store your message and reply.';
  if (Object.keys(errors).length) return res.status(422).render('public/contact', { title: 'Contact us', values, errors });

  const reply = await aiTriage({ inquiry_type: 'other', message: values.message, giving_range: null, pillars: [] });
  await knex.transaction(async trx => {
    const [contact] = await trx('contacts')
      .insert({
        full_name: values.name,
        email: values.email,
        country: 'Not provided',
        contact_type: 'other',
      })
      .onConflict('email')
      .merge({ full_name: knex.raw('EXCLUDED.full_name') })
      .returning('contact_id');
    await trx('inquiries').insert({
      contact_id: contact.contact_id,
      inquiry_type: 'general',
      message: values.message,
      source_page: '/contact',
      consent_to_contact: true,
      reply_source: reply.replySource,
      ai_draft_reply: reply.draft,
    });
  });

  const recipient = res.locals.contact.email;
  const sent = recipient && await sendEmail({
    to: recipient,
    replyTo: values.email,
    subject: `Website message from ${values.name.slice(0, 100)}`,
    text: `From: ${values.name} <${values.email}>\n\n${values.message}`,
  });
  res.redirect(sent ? '/thanks?kind=contact' : '/thanks?kind=contact&notification=failed');
});

router.get('/thanks', async (req, res) => {
  const [copy] = await pageContent('thanks');
  res.render('public/thanks', {
    title: 'Message sent',
    confirmation: req.query.kind === 'inquiry' ? copy.inquiry : copy.message,
    notificationFailed: req.query.kind === 'contact' && req.query.notification === 'failed',
  });
});

// Photos are served only while consent stands and the entry is approved.
router.get('/photos/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  const p = await knex('photos as ph')
    .join('field_entries as e', 'e.entry_id', 'ph.entry_id')
    .where({ 'ph.photo_id': id, 'e.review_status': 'approved' })
    // Needs at least one consent, and no person in the photo may have withdrawn.
    .whereExists(knex('photo_consents as pc').whereRaw('pc.photo_id = ph.photo_id'))
    .whereNotExists(knex('photo_consents as pc').join('consents as c', 'c.consent_id', 'pc.consent_id')
      .whereRaw('pc.photo_id = ph.photo_id').whereNotNull('c.withdrawn_at'))
    .select('ph.mime_type', 'ph.image_data')
    .first();
  if (!p) return next();
  // Recheck consent on each request so a withdrawn photo stops being served.
  res.type(p.mime_type).set('Cache-Control', 'no-store').send(p.image_data);
});

module.exports = router;
