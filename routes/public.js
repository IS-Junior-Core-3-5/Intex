// Public site for donors, funders and partners. Every number shown comes from approved field data.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { knex } = require('../src/db');
const { aiTriage } = require('../src/ai');
const { sendEmail } = require('../src/services');
const pillarDemos = require('../src/pillar-demos');

const router = express.Router();

// ---- shared data loaders ----
// Headline numbers come from the public_results and business_latest views (db/schema.sql),
// which only count approved field entries.
async function results() {
  const r = await knex('public_results').first();
  const b = await knex('business_latest').sum({ employed: 'employees' }).first();
  return { ...r, employed: Number(b.employed || 0) };
}
const pillars = () => knex('pillars').orderBy('pillar_id');
async function pageText(slug) {
  const p = await knex('page_versions').where({ page_slug: slug, status: 'published' }).select('title', 'body').first();
  return p || { title: '', body: '' };
}

// Only stories whose consent is still in force are public.
// `filter` is an optional function that adds .where() clauses, e.g. q => q.where('pl.slug', slug).
const publicStories = (filter = q => q) => filter(knex('stories as s')
  .join('consents as c', 'c.consent_id', 's.consent_id')
  .join('projects as p', 'p.project_id', 's.project_id')
  .join('provinces as pv', 'pv.province_id', 'p.province_id')
  .join('pillars as pl', 'pl.pillar_id', 'p.pillar_id')
  .where('s.status', 'published')
  .where('p.is_active', true)
  .whereNull('c.withdrawn_at')
  .select('s.story_id', 's.title', 's.body', 's.published_at', 'p.name as project', 'pv.name as province', 'pl.slug as pillar')
  .orderBy('s.published_at', 'desc'));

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
    .leftJoin('business_latest as bl', 'bl.project_id', 'p.project_id')
    .where('p.is_active', true)
    .select('p.project_id', 'p.name', 'p.summary', 'p.latitude', 'p.longitude', 'p.started_on',
      'pv.name as province', 'pl.slug as pillar', 'pl.name as pillar_name',
      latestPeople.as('people_served'), lastReport.as('last_report'),
      'bl.employees', 'bl.monthly_revenue')
    .orderBy('p.name'));
};

// ---- pages ----
router.get('/', async (req, res) => {
  const [r, ps, stories, intro] = await Promise.all([results(), pillars(), publicStories(), pageText('home-intro')]);
  res.render('public/home', { title: 'Solomon Rise & Care', r, pillars: ps, story: stories[0], intro });
});

router.get('/about', async (req, res) => {
  const [about, partners] = await Promise.all([
    pageText('about'),
    knex('contacts').where({ list_as_partner: true, status: 'Partner/Donor' }).select('organization', 'full_name').orderBy('organization'),
  ]);
  res.render('public/about', { title: 'About us', about, partners });
});

router.get('/our-work', async (req, res) => {
  res.render('public/work', { title: 'Our work', pillars: await pillars(), r: await results() });
});

router.get('/our-work/:slug', async (req, res, next) => {
  const demo = pillarDemos[req.params.slug];
  if (!demo) return next();

  // Show the pillar page even when a deployment has not been seeded yet or a data query fails.
  // Sample copy is clearly labeled in the view and never presented as verified impact.
  let pillar = { slug: req.params.slug, name: demo.name, goal: demo.goal };
  let projects = [];
  let stories = [];
  let photos = [];
  let r = null;
  try {
    pillar = (await knex('pillars').where('slug', req.params.slug).first()) || pillar;
    [projects, stories, photos, r] = await Promise.all([
      projectsWithResults(q => q.where('pl.slug', pillar.slug)),
      publicStories(q => q.where('pl.slug', pillar.slug)),
      knex('photos as ph')
        .join('field_entries as e', 'e.entry_id', 'ph.entry_id')
        .join('projects as p', 'p.project_id', 'e.project_id')
        .join('pillars as pl', 'pl.pillar_id', 'p.pillar_id')
        .where({ 'pl.slug': pillar.slug, 'e.review_status': 'approved', 'p.is_active': true })
        .whereExists(knex('photo_consents as pc').whereRaw('pc.photo_id = ph.photo_id'))
        .whereNotExists(knex('photo_consents as pc').join('consents as c', 'c.consent_id', 'pc.consent_id')
          .whereRaw('pc.photo_id = ph.photo_id').whereNotNull('c.withdrawn_at'))
        .select('ph.photo_id', 'ph.caption', 'p.name as project')
        .orderBy('ph.created_at', 'desc')
        .limit(12),
      results(),
    ]);
  } catch (err) {
    console.error(`Pillar page data unavailable for ${req.params.slug}:`, err.message);
  }
  res.render('public/pillar', { title: pillar.name, pillar, projects, stories, photos, r, demo });
});

router.get('/stories/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  const [story] = await publicStories(q => q.where('s.story_id', id));
  if (!story) return next();
  res.render('public/story', { title: story.title, story });
});

router.get('/impact-map', async (req, res) => {
  const filter = ['education', 'basic-needs', 'jobs'].includes(req.query.pillar) ? req.query.pillar : null;
  const projects = await projectsWithResults(q => (filter ? q.where('pl.slug', filter) : q));
  res.render('public/map', { title: 'Impact map', projects, filter, r: await results() });
});

router.get('/businesses', async (req, res) => {
  const businesses = await knex('businesses as b')
    .join('projects as p', 'p.project_id', 'b.project_id')
    .join('provinces as pv', 'pv.province_id', 'p.province_id')
    .leftJoin('business_latest as bl', 'bl.project_id', 'b.project_id')
    .where('p.is_active', true)
    .select('p.project_id', 'p.name', 'p.started_on', 'pv.name as province', 'b.what_it_does', 'b.monthly_cost_to_run',
      'bl.employees', 'bl.hours_worked', 'bl.monthly_revenue', 'bl.entry_date')
    .orderBy('p.started_on');
  res.render('public/businesses', { title: 'Our businesses', businesses });
});

router.get('/accountability', (req, res) => res.render('public/accountability', { title: 'Accountability' }));
router.get('/privacy', (req, res) => res.render('public/privacy', { title: 'Privacy policy' }));

const paths = {
  donors: { type: 'donor', title: 'Give to SRCA', lead: 'Your gift pays school fees, builds water stations and starts businesses that hire local people.' },
  universities: { type: 'university', title: 'Partner as a university', lead: 'Student teams take on real problems our staff face, with funding released at milestones.' },
  businesses: { type: 'business', title: 'Partner as a business', lead: 'Donate equipment, share expertise, or mentor the managers of our small businesses.' },
};
router.get('/get-involved', async (req, res) => {
  const type = TYPES.includes(req.query.type) ? req.query.type : '';
  res.render('public/involved', {
    title: 'Get involved', paths, active: null,
    values: { inquiry_type: type, source_page: '/get-involved', pillars: [], support: [] },
    errors: {}, pillars: await pillars(), ...formMeta,
  });
});
router.get('/get-involved/:path', async (req, res, next) => {
  const p = paths[req.params.path];
  if (!p) return next();
  res.render('public/involved', {
    title: p.title, paths, active: req.params.path,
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
  res.render('public/university', { title: 'University project board', problems });
});

// ---- inquiry form ----
const TYPES = ['donor', 'funder', 'university', 'business', 'volunteer', 'other'];
const RANGES = ['Under $1k', '$1k to $5k', '$5k to $25k', '$25k to $50k', 'Over $50k'];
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
  if (v.website) return res.redirect('/thanks');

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
    const sourceParts = String(v.source_page || '/get-involved').split('/').filter(Boolean);
    const active = sourceParts[0] === 'get-involved' && Object.prototype.hasOwnProperty.call(paths, sourceParts[1]) ? sourceParts[1] : null;
    return res.status(422).render('public/involved', {
      title: active ? paths[active].title : 'Get involved', paths, active, values: v, errors,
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
  res.redirect('/thanks');
});

router.post('/contact', formLimiter, async (req, res) => {
  const values = { name: String(req.body.name || '').trim(), email: String(req.body.email || '').trim().toLowerCase(), message: String(req.body.message || '').trim() };
  if (req.body.website) return res.redirect('/thanks');
  const errors = {};
  if (!values.name || values.name.length > 120) errors.name = 'Enter your name (up to 120 characters).';
  if (values.email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errors.email = 'Enter an email address like name@example.com.';
  if (values.message.length < 10 || values.message.length > 5000) errors.message = 'Write a message between 10 and 5,000 characters.';
  if (Object.keys(errors).length) return res.status(422).render('public/contact', { title: 'Contact us', values, errors });
  await sendEmail({
    to: 'hello@srca.org',
    replyTo: values.email,
    subject: `Website message from ${values.name.slice(0, 100)}`,
    text: `From: ${values.name} <${values.email}>\n\n${values.message}`,
  });
  res.redirect('/thanks');
});

router.get('/thanks', (req, res) => res.render('public/thanks', { title: 'Message sent' }));

// Photos are served only while consent stands and the entry is approved.
router.get('/photos/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  const p = await knex('photos as ph')
    .join('field_entries as e', 'e.entry_id', 'ph.entry_id')
    .join('projects as p', 'p.project_id', 'e.project_id')
    .where({ 'ph.photo_id': id, 'e.review_status': 'approved', 'p.is_active': true })
    // Needs at least one consent, and no person in the photo may have withdrawn.
    .whereExists(knex('photo_consents as pc').whereRaw('pc.photo_id = ph.photo_id'))
    .whereNotExists(knex('photo_consents as pc').join('consents as c', 'c.consent_id', 'pc.consent_id')
      .whereRaw('pc.photo_id = ph.photo_id').whereNotNull('c.withdrawn_at'))
    .select('ph.mime_type', 'ph.image_data')
    .first();
  if (!p) return next();
  res.type(p.mime_type).set('Cache-Control', 'public, max-age=3600').send(p.image_data);
});

module.exports = router;
