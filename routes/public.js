// Public site for donors, funders and partners. Every number shown comes from approved field data.
const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../src/db');
const { aiTriage } = require('../src/ai');
const { sendEmail } = require('../src/services');

const router = express.Router();

// ---- shared data loaders ----
async function results() {
  const [r] = await db.query('SELECT * FROM public_results');
  const [b] = await db.query('SELECT COALESCE(SUM(employees),0) AS employed FROM business_latest');
  return { ...r, employed: Number(b.employed) };
}
const pillars = () => db.query('SELECT * FROM pillars ORDER BY pillar_id');
async function pageText(slug) {
  const [p] = await db.query("SELECT title, body FROM page_versions WHERE page_slug = $1 AND status = 'published'", [slug]);
  return p || { title: '', body: '' };
}
// Only stories whose consent is still in force are public.
const publicStories = (where = 'TRUE', params = []) => db.query(`
  SELECT s.story_id, s.title, s.body, s.published_at, p.name AS project, pv.name AS province, pl.slug AS pillar
  FROM stories s JOIN consents c ON c.consent_id = s.consent_id
  JOIN projects p ON p.project_id = s.project_id JOIN provinces pv ON pv.province_id = p.province_id
  JOIN pillars pl ON pl.pillar_id = p.pillar_id
  WHERE s.status = 'published' AND c.withdrawn_at IS NULL AND ${where}
  ORDER BY s.published_at DESC`, params);

// Projects with their latest approved numbers (used by the map and pillar pages).
const projectsWithResults = (where = 'TRUE', params = []) => db.query(`
  SELECT p.project_id, p.name, p.summary, p.latitude, p.longitude, p.started_on, pv.name AS province, pl.slug AS pillar, pl.name AS pillar_name,
    (SELECT m.people_served FROM field_entries e JOIN entry_metrics m ON m.entry_id = e.entry_id
       WHERE e.project_id = p.project_id AND e.review_status = 'approved' AND m.people_served IS NOT NULL
       ORDER BY e.entry_date DESC LIMIT 1) AS people_served,
    (SELECT MAX(e.reviewed_at) FROM field_entries e WHERE e.project_id = p.project_id AND e.review_status = 'approved') AS last_report
  FROM projects p JOIN provinces pv ON pv.province_id = p.province_id JOIN pillars pl ON pl.pillar_id = p.pillar_id
  WHERE p.is_active AND ${where} ORDER BY p.name`, params);

// ---- pages ----
router.get('/', async (req, res) => {
  const [r, ps, stories, intro] = await Promise.all([results(), pillars(), publicStories(), pageText('home-intro')]);
  res.render('public/home', { title: 'Solomon Rise & Care', r, pillars: ps, story: stories[0], intro });
});

router.get('/about', async (req, res) => {
  const [about, partners] = await Promise.all([
    pageText('about'),
    db.query("SELECT organization, full_name FROM contacts WHERE list_as_partner AND status = 'Partner/Donor' ORDER BY organization"),
  ]);
  res.render('public/about', { title: 'About us', about, partners });
});

router.get('/our-work', async (req, res) => {
  res.render('public/work', { title: 'Our work', pillars: await pillars(), r: await results() });
});

router.get('/our-work/:slug', async (req, res, next) => {
  const [pillar] = await db.query('SELECT * FROM pillars WHERE slug = $1', [req.params.slug]);
  if (!pillar) return next();
  const [projects, stories] = await Promise.all([
    projectsWithResults('pl.slug = $1', [pillar.slug]),
    publicStories('pl.slug = $1', [pillar.slug]),
  ]);
  res.render('public/pillar', { title: pillar.name, pillar, projects, stories, r: await results() });
});

router.get('/stories/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  const [story] = await publicStories('s.story_id = $1', [id]);
  if (!story) return next();
  res.render('public/story', { title: story.title, story });
});

router.get('/impact-map', async (req, res) => {
  const filter = ['education', 'basic-needs', 'jobs'].includes(req.query.pillar) ? req.query.pillar : null;
  const projects = await projectsWithResults(filter ? 'pl.slug = $1' : 'TRUE', filter ? [filter] : []);
  res.render('public/map', { title: 'Impact map', projects, filter, r: await results() });
});

router.get('/businesses', async (req, res) => {
  const businesses = await db.query(`
    SELECT p.project_id, p.name, p.started_on, pv.name AS province, b.what_it_does, b.monthly_cost_to_run,
           bl.employees, bl.hours_worked, bl.monthly_revenue, bl.entry_date
    FROM businesses b JOIN projects p ON p.project_id = b.project_id
    JOIN provinces pv ON pv.province_id = p.province_id
    LEFT JOIN business_latest bl ON bl.project_id = b.project_id ORDER BY p.started_on`);
  res.render('public/businesses', { title: 'Our businesses', businesses });
});

router.get('/accountability', (req, res) => res.render('public/accountability', { title: 'Accountability' }));
router.get('/privacy', (req, res) => res.render('public/privacy', { title: 'Privacy policy' }));

const paths = {
  donors: { type: 'donor', title: 'Give to SRCA', lead: 'Your gift pays school fees, builds water stations and starts businesses that hire local people.' },
  universities: { type: 'university', title: 'Partner as a university', lead: 'Student teams take on real problems our staff face, with funding released at milestones.' },
  businesses: { type: 'business', title: 'Partner as a business', lead: 'Donate equipment, share expertise, or mentor the managers of our small businesses.' },
};
router.get('/get-involved', (req, res) => res.render('public/involved', { title: 'Get involved', paths, active: null }));
router.get('/get-involved/:path', (req, res, next) => {
  const p = paths[req.params.path];
  if (!p) return next();
  res.render('public/involved', { title: p.title, paths, active: req.params.path });
});

router.get('/university-projects', async (req, res) => {
  const problems = await db.query(`SELECT u.*, p.name AS pillar FROM university_problems u JOIN pillars p ON p.pillar_id = u.pillar_id WHERE u.status = 'open' ORDER BY u.problem_id`);
  res.render('public/university', { title: 'University project board', problems });
});

// ---- inquiry form ----
const TYPES = ['donor', 'funder', 'university', 'business', 'volunteer', 'other'];
const RANGES = ['Under $1k', '$1k to $5k', '$5k to $25k', '$25k to $50k', 'Over $50k'];
const SUPPORT = ['funding', 'student projects', 'mentoring', 'expertise', 'in-kind'];
const formMeta = { TYPES, RANGES, SUPPORT };

router.get('/contact', async (req, res) => {
  const type = TYPES.includes(req.query.type) ? req.query.type : '';
  res.render('public/contact', { title: 'Contact us', values: { inquiry_type: type, source_page: req.get('referer') ? new URL(req.get('referer')).pathname : '/contact' }, errors: {}, pillars: await pillars(), ...formMeta });
});

// Rate limit: 5 submissions per IP per 15 minutes, to stop spam floods.
const formLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).render('error', { title: 'Too many messages', message: 'Please wait 15 minutes before sending another message.' }) });

const asArray = v => (v == null ? [] : Array.isArray(v) ? v : [v]);

router.post('/contact', formLimiter, async (req, res) => {
  const v = { ...req.body, pillars: asArray(req.body.pillars).map(Number), support: asArray(req.body.support) };
  // Honeypot: a hidden field people never see. Bots fill it in; we quietly drop those.
  if (v.website) return res.redirect('/thanks');

  const errors = {};
  const email = String(v.email || '').trim().toLowerCase();
  if (!TYPES.includes(v.inquiry_type)) errors.inquiry_type = 'Choose what kind of inquiry this is.';
  if (!String(v.full_name || '').trim()) errors.full_name = 'Enter your name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Enter an email address like name@example.com.';
  if (!String(v.country || '').trim()) errors.country = 'Enter your country.';
  if (!v.pillars.length) errors.pillars = 'Choose at least one area you are interested in.';
  if (!v.support.length) errors.support = 'Choose at least one way you would like to help.';
  if (['funder', 'university', 'business'].includes(v.inquiry_type) && !String(v.organization || '').trim()) errors.organization = 'Enter your organization.';
  if (['donor', 'funder'].includes(v.inquiry_type) && !RANGES.includes(v.giving_range)) errors.giving_range = 'Choose a giving range.';
  if (v.inquiry_type === 'university' && !String(v.university_program || '').trim()) errors.university_program = 'Enter your university and program.';
  if (String(v.message || '').trim().length < 10) errors.message = 'Tell us a little more (at least 10 characters).';
  if (v.consent !== 'yes') errors.consent = 'Check this box so we are allowed to contact you.';
  if (Object.keys(errors).length) {
    return res.status(422).render('public/contact', { title: 'Contact us', values: v, errors, pillars: await pillars(), ...formMeta });
  }

  const triage = await aiTriage({ inquiry_type: v.inquiry_type, message: v.message, giving_range: v.giving_range });
  const clean = s => (String(s || '').trim() || null);

  const inquiryId = await db.transaction(async q => {
    // Repeat submitters are matched by email to one contact record.
    const [contact] = await q(`
      INSERT INTO contacts (full_name, email, phone, organization, org_role, country, state_region, contact_type, newsletter_opt_in, owner_user_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name, phone = COALESCE(EXCLUDED.phone, contacts.phone),
        organization = COALESCE(EXCLUDED.organization, contacts.organization), newsletter_opt_in = contacts.newsletter_opt_in OR EXCLUDED.newsletter_opt_in
      RETURNING contact_id`,
      [clean(v.full_name), email, clean(v.phone), clean(v.organization), clean(v.org_role), clean(v.country), clean(v.state_region), v.inquiry_type, v.newsletter === 'yes', triage.isSpam ? null : triage.ownerId]);
    const [inq] = await q(`
      INSERT INTO inquiries (contact_id, inquiry_type, message, giving_range, university_program, source_page, consent_to_contact, is_spam, ai_value, ai_owner_user_id, ai_draft_reply)
      VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7,$8,$9,$10) RETURNING inquiry_id`,
      [contact.contact_id, v.inquiry_type, String(v.message).trim().slice(0, 5000), clean(v.giving_range), clean(v.university_program),
       String(v.source_page || '/contact').slice(0, 200), triage.isSpam, triage.value, triage.ownerId, triage.draft]);
    for (const pid of v.pillars) await q('INSERT INTO inquiry_pillars VALUES ($1,$2) ON CONFLICT DO NOTHING', [inq.inquiry_id, pid]);
    for (const s of v.support) {
      await q(`INSERT INTO inquiry_support_types SELECT $1, support_type_id FROM support_types WHERE name = $2 ON CONFLICT DO NOTHING`, [inq.inquiry_id, s]);
    }
    return inq.inquiry_id;
  });

  if (!triage.isSpam) {
    // Auto-reply to the person, and a heads-up to the suggested owner. Neither blocks the page.
    sendEmail({ to: email, subject: 'We received your message', text: `Hi ${v.full_name},\n\nThank you for contacting Solomon Rise & Care. A member of our team will reply within 5 business days.\n\nSolomon Rise & Care Association` });
    const [owner] = await db.query('SELECT email FROM staff_users WHERE user_id = $1', [triage.ownerId]);
    if (owner) sendEmail({ to: owner.email, subject: `New ${v.inquiry_type} inquiry`, text: `A new inquiry was assigned to you. Open the admin inbox: /admin/inquiries/${inquiryId}` });
  }
  res.redirect('/thanks');
});

router.get('/thanks', (req, res) => res.render('public/thanks', { title: 'Message sent' }));

// Photos are served only while consent stands and the entry is approved.
router.get('/photos/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  const [p] = await db.query(`SELECT ph.mime_type, ph.image_data FROM photos ph
    JOIN field_entries e ON e.entry_id = ph.entry_id LEFT JOIN consents c ON c.consent_id = ph.consent_id
    WHERE ph.photo_id = $1 AND e.review_status = 'approved' AND ph.consent_id IS NOT NULL AND c.withdrawn_at IS NULL`, [id]);
  if (!p) return next();
  res.type(p.mime_type).set('Cache-Control', 'public, max-age=3600').send(p.image_data);
});

module.exports = router;
