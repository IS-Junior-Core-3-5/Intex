// Public site for donors, funders and partners. Every number shown comes from approved field data.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { knex } = require('../src/db');
const { aiTriage } = require('../src/ai');
const { sendEmail } = require('../src/services');
const { publishedPages, sectionFields, sections, lines } = require('../src/site-content');
const { getPreview } = require('../src/preview');

const router = express.Router();
const pillarSlugs = ['education', 'basic-needs', 'jobs'];

// Published content, with any valid session preview laid over the top. A preview only changes
// what this signed-in staff member sees; it never writes to page_versions.
async function pageContent(req, ...slugs) {
  const values = await publishedPages(knex, ...slugs);
  const overrides = req.preview ? req.preview.overrides : null;
  if (!overrides) return values;
  return slugs.map((slug, i) => {
    const override = overrides[slug];
    if (!override) return values[i];
    const section = sections[slug];
    if (section && section.fields) return sectionFields(section, override.body);
    return { title: override.title || '', body: override.body || '' };
  });
}

// A preview token in the URL only works inside the staff session that created it.
router.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  const preview = getPreview(req, req.query.preview);
  if (preview) {
    req.preview = preview;
    res.set('Cache-Control', 'no-store');
    res.locals.preview = { label: preview.label, back: `/admin/pages?page=${preview.slug}` };
  }
  next();
});

router.use(async (req, res, next) => {
  if (/^\/(admin|field|api|photos)(\/|$)/.test(req.path)) return next();
  const [contact, ...pillarCopies] = await pageContent(req, 'contact', ...pillarSlugs.map(slug => `pillar-${slug}`));
  res.locals.contact = contact;
  const pillarPages = Object.fromEntries(pillarSlugs.map((slug, i) => [slug, pillarCopies[i]]));
  // The Pillars editor owns names and goals; the site content editor owns the page body copy.
  try {
    const rows = await knex('pillars').select('slug', 'name', 'goal').orderBy('pillar_id');
    const bySlug = new Map(rows.map(row => [row.slug, row]));
    for (const [slug, copy] of Object.entries(pillarPages)) {
      const row = bySlug.get(slug);
      if (row) { copy.name = row.name; copy.goal = row.goal; }
    }
    res.locals.navPillars = rows;
  } catch {
    res.locals.navPillars = [];
  }
  res.locals.pillarPages = pillarPages;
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
  const [r, [intro, copy]] = await Promise.all([results(), pageContent(req, 'home-intro', 'home-details')]);
  const photoId = Number(copy.heroPhotoId);
  const photo = Number.isInteger(photoId) && photoId > 0 && photoId <= 2147483647
    ? await publicFieldPhotos().where({ 'p.is_active': true, 'ph.photo_id': photoId }).first()
    : null;
  res.render('public/home', { title: 'Solomon Rise & Care', r, intro, copy, photo });
});

router.get('/about', async (req, res) => {
  const [[about, copy], partners] = await Promise.all([
    pageContent(req, 'about', 'about-profile'),
    knex('contacts').where({ list_as_partner: true, status: 'Partner/Donor' }).select('organization', 'full_name').orderBy('organization'),
  ]);
  res.render('public/about', { title: copy.heading || 'About us', about, copy, partners, lines });
});

router.get('/our-work', async (req, res) => {
  const [[copy], r] = await Promise.all([pageContent(req, 'our-work'), results()]);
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
        .orderBy('ph.created_at', 'desc')
        .limit(12),
      results(),
    ]);
  } catch (err) {
    console.error(`Pillar page data unavailable for ${req.params.slug}:`, err.message);
  }
  res.render('public/pillar', { title: pillar.name, pillar, projects, stories, photos, r, demo });
});

async function impactMapProjects(filter) {
  const projectsQuery = projectsWithResults(q => (filter ? q.where('pl.slug', filter) : q));
  const photosQuery = publicFieldPhotos().where('p.is_active', true).distinctOn('p.project_id')
    .orderBy('p.project_id').orderBy('ph.created_at', 'desc').orderBy('ph.photo_id', 'desc');
  if (filter) photosQuery.where('pl.slug', filter);
  const [rows, photos] = await Promise.all([projectsQuery, photosQuery]);
  const photoByProject = new Map(photos.map(photo => [photo.project_id, photo]));
  return rows.map(project => ({ ...project, photo: photoByProject.get(project.project_id) }));
}

// Impact: key indicators, the project map and where the money goes, on one page.
// Text still comes from the 'impact-map' and 'accountability' entries in Site pages.
router.get('/impact', async (req, res) => {
  const filter = pillarSlugs.includes(req.query.pillar) ? req.query.pillar : null;
  const [projects, r, [mapCopy], [moneyCopy]] = await Promise.all([
    impactMapProjects(filter), results(), pageContent(req, 'impact-map'), pageContent(req, 'accountability')]);
  const breakdown = lines(moneyCopy.spendingBreakdown).map(line => {
    const boundary = line.lastIndexOf('|');
    return [line.slice(0, boundary).trim(), Number(line.slice(boundary + 1))];
  });
  res.render('public/impact', { title: 'Impact', projects, filter, r, mapCopy, moneyCopy, breakdown });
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
  const [copy] = await pageContent(req, 'businesses');
  res.render('public/businesses', { title: 'Our businesses', businesses, copy });
});

router.get('/privacy', async (req, res) => {
  const [copy] = await pageContent(req, 'privacy');
  res.render('public/privacy', { title: 'Privacy policy', copy });
});

const pathTypes = { donors: 'donor', universities: 'university', businesses: 'business' };
async function involvedContent(req) {
  const [copy] = await pageContent(req, 'get-involved');
  const paths = Object.fromEntries(Object.entries(pathTypes).map(([key, type]) => [key, {
    type, title: copy[key + 'Title'], lead: copy[key + 'Lead'],
  }]));
  return { copy, paths };
}
router.get('/get-involved', async (req, res) => {
  const type = TYPES.includes(req.query.type) ? req.query.type : '';
  res.render('public/involved', {
    title: 'Get involved', ...await involvedContent(req), active: null,
    values: { inquiry_type: type, source_page: '/get-involved', pillars: [], support: [] },
    errors: {}, pillars: await pillars(), ...formMeta,
  });
});
router.get('/get-involved/:path', async (req, res, next) => {
  if (!Object.hasOwn(pathTypes, req.params.path)) return next();
  const { copy, paths } = await involvedContent(req);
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
  const [copy] = await pageContent(req, 'university-projects');
  res.render('public/university', { title: 'University project board', problems, copy });
});

// ---- inquiry form ----
const TYPES = ['donor', 'funder', 'university', 'business', 'volunteer', 'other'];
const RANGES = ['Under $1k', '$1k to $5k', '$5k to $25k', '$25k to $50k', 'Over $50k'];
const SUPPORT = ['funding', 'student projects', 'mentoring', 'expertise', 'in-kind'];
const formMeta = { TYPES, RANGES, SUPPORT };

router.get('/contact', (req, res) => res.render('public/contact', { title: 'Contact us', values: {}, errors: {}, deliveryError: false }));

// Rate limit: 5 submissions per IP per 15 minutes, to stop spam floods.
const formLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).render('error', { title: 'Too many messages', message: 'Please wait 15 minutes before sending another message.' }) });

const asArray = v => (v == null ? [] : Array.isArray(v) ? v : [v]);

router.post('/get-involved', formLimiter, async (req, res) => {
  const v = { ...req.body, pillars: asArray(req.body.pillars).map(Number), support: asArray(req.body.support) };
  // Honeypot: a hidden field people never see. Bots fill it in; we quietly drop those.
  if (v.website) return res.redirect('/thanks?kind=inquiry');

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
    const { copy, paths } = await involvedContent(req);
    const sourceParts = String(v.source_page || '/get-involved').split('/').filter(Boolean);
    const active = sourceParts[0] === 'get-involved' && Object.prototype.hasOwnProperty.call(paths, sourceParts[1]) ? sourceParts[1] : null;
    return res.status(422).render('public/involved', {
      title: active ? paths[active].title : 'Get involved', copy, paths, active, values: v, errors,
      pillars: allPillars, ...formMeta,
    });
  }

  const triage = await aiTriage({ inquiry_type: v.inquiry_type, message: v.message, giving_range: v.giving_range });
  // The suggested owner is a fixed user id (src/ai.js). Only keep it if that person exists, is active and can
  // reply (editor/admin). Otherwise a fresh RDS database with one admin failed the foreign key (500 on the form),
  // and with the sample data "other"/"volunteer" inquiries went to the read-only viewer.
  if (triage.ownerId && !(await knex('staff_users').where({ user_id: triage.ownerId, is_active: true })
    .whereIn('role', ['admin', 'editor']).first('user_id'))) triage.ownerId = null;
  // `max` matches the column width in db/schema.sql; longer text used to fail the insert with a 500.
  const clean = (s, max = 1000) => (String(s || '').trim().slice(0, max) || null);

  // All-or-nothing: the contact, inquiry, pillars and support types save together or not at all.
  const inquiryId = await knex.transaction(async trx => {
    // Repeat submitters are matched by email to one contact record (upsert on the unique email).
    const [contact] = await trx('contacts')
      .insert({
        full_name: clean(v.full_name, 120), email, phone: clean(v.phone, 40), organization: clean(v.organization, 160), org_role: clean(v.org_role, 120),
        country: clean(v.country, 60), state_region: clean(v.state_region, 60), contact_type: v.inquiry_type,
        newsletter_opt_in: v.newsletter === 'yes', owner_user_id: triage.isSpam ? null : triage.ownerId,
      })
      .onConflict('email')
      .merge({
        full_name: knex.raw('EXCLUDED.full_name'),
        phone: knex.raw('COALESCE(EXCLUDED.phone, contacts.phone)'),
        organization: knex.raw('COALESCE(EXCLUDED.organization, contacts.organization)'),
        newsletter_opt_in: knex.raw('contacts.newsletter_opt_in OR EXCLUDED.newsletter_opt_in'),
      })
      .returning('contact_id');
    const [inq] = await trx('inquiries')
      .insert({
        contact_id: contact.contact_id, inquiry_type: v.inquiry_type, message: String(v.message).trim().slice(0, 5000),
        giving_range: clean(v.giving_range, 30), university_program: clean(v.university_program, 160),
        source_page: String(v.source_page || '/get-involved').slice(0, 200), consent_to_contact: true,
        is_spam: triage.isSpam, ai_value: triage.value, ai_owner_user_id: triage.ownerId, ai_draft_reply: triage.draft,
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
    return inq.inquiry_id;
  });

  if (!triage.isSpam) {
    // Auto-reply to the person, and a heads-up to the suggested owner. Neither blocks the page.
    sendEmail({ to: email, subject: 'We received your message', text: `Hi ${v.full_name},\n\nThank you for contacting Solomon Rise & Care. A member of our team will reply within 5 business days.\n\nSolomon Rise & Care Association` });
    const owner = triage.ownerId ? await knex('staff_users').where('user_id', triage.ownerId).select('email').first() : null;
    if (owner) sendEmail({ to: owner.email, subject: `New ${v.inquiry_type} inquiry`, text: `A new inquiry was assigned to you. Open the admin inbox: /admin/inquiries/${inquiryId}` });
  }
  res.redirect('/thanks?kind=inquiry');
});

router.post('/contact', formLimiter, async (req, res) => {
  const values = { name: String(req.body.name || '').trim(), email: String(req.body.email || '').trim().toLowerCase(), message: String(req.body.message || '').trim() };
  if (req.body.website) return res.redirect('/thanks');
  const errors = {};
  if (!values.name || values.name.length > 120) errors.name = 'Enter your name (up to 120 characters).';
  if (values.email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errors.email = 'Enter an email address like name@example.com.';
  if (values.message.length < 10 || values.message.length > 5000) errors.message = 'Write a message between 10 and 5,000 characters.';
  if (Object.keys(errors).length) return res.status(422).render('public/contact', { title: 'Contact us', values, errors, deliveryError: false });
  const recipient = res.locals.contact.email;
  const sent = recipient && await sendEmail({
    to: recipient,
    replyTo: values.email,
    subject: `Website message from ${values.name.slice(0, 100)}`,
    text: `From: ${values.name} <${values.email}>\n\n${values.message}`,
  });
  if (!sent) return res.status(503).render('public/contact', { title: 'Contact us', values, errors, deliveryError: true });
  res.redirect('/thanks');
});

router.get('/thanks', async (req, res) => {
  const [copy] = await pageContent(req, 'thanks');
  res.render('public/thanks', { title: 'Message sent', confirmation: req.query.kind === 'inquiry' ? copy.inquiry : copy.message });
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
