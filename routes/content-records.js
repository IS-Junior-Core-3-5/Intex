// Staff views and editor updates for normalized project and business records.
const express = require('express');
const { knex } = require('../src/db');
const { requireRole } = require('../src/auth');

const router = express.Router();
const boardStatuses = ['open', 'in progress', 'closed'];
const collections = {
  projects: { label: 'Projects', table: 'projects', id: 'project_id', name: 'name', fields: [
    ['name', 'Project name', 'text', 120],
    ['pillar_id', 'Pillar', 'pillars'],
    ['province_id', 'Province', 'provinces'],
    ['latitude', 'Latitude', 'number', -90, 90, '0.00001'],
    ['longitude', 'Longitude', 'number', -180, 180, '0.00001'],
    ['summary', 'Project summary', 'textarea', 6000],
    ['started_on', 'Start date', 'date'],
    ['is_active', 'Visible on the impact map', 'checkbox'],
  ] },
  businesses: { label: 'Business profiles', table: 'businesses', id: 'project_id', name: 'name', fields: [
    ['project_id', 'Project', 'projects'],
    ['what_it_does', 'What the business does', 'textarea', 6000],
    ['monthly_cost_to_run', 'Monthly operating cost in SBD', 'number', 0, 99999999.99, '0.01'],
  ] },
  'university-problems': { label: 'University project board', table: 'university_problems', id: 'problem_id', name: 'title', fields: [
    ['title', 'Problem title', 'text', 160],
    ['pillar_id', 'Pillar', 'pillars'],
    ['description', 'Problem description', 'textarea', 6000],
    ['funding_usd', 'Potential funding in USD', 'number', 0, 99999999.99, '0.01'],
    ['status', 'Status', 'statuses'],
  ] },
  // Stories shown on the pillar pages. Each needs an active consent from the person it is about;
  // publishing is blocked by the public queries if that consent is later withdrawn.
  stories: { label: 'Stories', table: 'stories', id: 'story_id', name: 'title', fields: [
    ['title', 'Story title', 'text', 160],
    ['project_id', 'Project', 'allProjects'],
    ['consent_id', 'Consent from the person in the story', 'consents'],
    ['body', 'Story', 'textarea', 6000],
    ['status', 'Status', 'storyStatuses'],
  ] },
};

async function loadEditor(collection, selected) {
  const isBusiness = collection.table === 'businesses';
  const table = collection.table;
  const records = isBusiness
    ? knex('businesses as b').join('projects as p', 'p.project_id', 'b.project_id').select('b.*', 'p.name').orderBy('p.name')
    : knex(table).select('*').orderBy(collection.name);
  const isStory = table === 'stories';
  const [rows, pillars, provinces, projects, allProjects, consents] = await Promise.all([
    records,
    knex('pillars').select('pillar_id as id', 'name').orderBy('pillar_id'),
    knex('provinces').select('province_id as id', 'name').orderBy('name'),
    isBusiness ? knex('projects as p').leftJoin('businesses as b', 'b.project_id', 'p.project_id')
      .where(q => q.whereNull('b.project_id').orWhere('p.project_id', selected || 0))
      .select('p.project_id as id', 'p.name').orderBy('p.name') : [],
    isStory ? knex('projects').select('project_id as id', 'name').orderBy('name') : [],
    // Only active consents can be chosen (plus the one a story already uses, so it still shows).
    isStory ? knex('consents as c').leftJoin('stories as s', q => q.on('s.consent_id', 'c.consent_id').andOn('s.story_id', knex.raw('?', [selected || 0])))
      .where(q => q.whereNull('c.withdrawn_at').orWhereNotNull('s.story_id'))
      .select('c.consent_id as id', knex.raw("c.person_name || CASE WHEN c.withdrawn_at IS NULL THEN '' ELSE ' (withdrawn)' END as name"))
      .orderBy('c.person_name') : [],
  ]);
  return { rows, choices: { pillars, provinces, projects, allProjects, consents,
    statuses: boardStatuses.map(value => ({ id: value, name: value })),
    storyStatuses: [{ id: 'draft', name: 'Draft (not public)' }, { id: 'published', name: 'Published' }] } };
}

function readFields(collection, body, choices, id) {
  const values = {};
  const errors = [];
  for (const [key, label, type, min, max, step] of collection.fields) {
    const input = String(body[key] ?? '').trim();
    if (type === 'checkbox') values[key] = input === 'yes';
    else if (key === 'project_id' && id && collection.table === 'businesses') values[key] = id; // a profile stays with its project
    else if (choices[type]) {
      const option = choices[type].find(item => String(item.id) === input);
      if (!option) errors.push(`Choose a valid value for ${label}.`);
      else values[key] = option.id;
    } else if (type === 'number') {
      const decimals = step.split('.')[1].length;
      const number = Number(input);
      if (!new RegExp(`^-?\\d+(?:\\.\\d{1,${decimals}})?$`).test(input) || number < min || number > max) {
        errors.push(`Enter ${label} between ${min} and ${max}, with up to ${decimals} decimal places.`);
      } else values[key] = number;
    } else if (type === 'date') {
      const date = new Date(input);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== input || input < '0001-01-01') {
        errors.push('Enter a valid start date.');
      } else values[key] = input;
    } else if (!input || input.length > min) errors.push(`Enter ${label} (up to ${min} characters).`);
    else values[key] = input;
  }
  return { values, errors };
}

router.get('/content-records/:kind', async (req, res, next) => {
  const kind = req.params.kind;
  if (!Object.hasOwn(collections, kind)) return next();
  const collection = collections[kind];
  const id = Number(req.query.record) || 0;
  const data = await loadEditor(collection, id);
  const record = data.rows.find(row => row[collection.id] === id);
  if (id && !record) return next();
  res.render('admin/content-records', { title: collection.label, kind, collections, collection, ...data,
    id, record: record || {}, errors: [] });
});

router.post('/content-records/:kind', requireRole('editor'), async (req, res, next) => {
  const kind = req.params.kind;
  if (!Object.hasOwn(collections, kind)) return next();
  const collection = collections[kind];
  const id = Number(req.body.id) || 0;
  const data = await loadEditor(collection, id);
  if (id && !data.rows.some(row => row[collection.id] === id)) return next();
  const { values, errors } = readFields(collection, req.body, data.choices, id);
  if (collection.table === 'stories' && !errors.length) {
    // Keep the first publish date; clear it when a story goes back to draft.
    const current = id ? data.rows.find(row => row.story_id === id) : null;
    values.published_at = values.status === 'published' ? (current?.published_at || new Date()) : null;
    const consent = await knex('consents').where({ consent_id: values.consent_id }).first('withdrawn_at');
    if (values.status === 'published' && consent?.withdrawn_at) errors.push('That consent was withdrawn, so the story cannot be published.');
  }
  if (!errors.length) {
    try {
      const recordId = await knex.transaction(async trx => {
        const query = trx(collection.table);
        if (id) {
          const updated = await query.where(collection.id, id).update(values);
          if (!updated) return null;
        }
        const target = id || (await query.insert(values).returning(collection.id))[0][collection.id];
        await trx('audit_log').insert({
          user_id: req.session.user.user_id, action: id ? 'update' : 'create',
          entity: collection.table, entity_id: String(target),
        });
        return target;
      });
      if (!recordId) return next();
      req.session.flash = 'Record saved.';
      return res.redirect(`/admin/content-records/${kind}?record=${recordId}`);
    } catch (err) {
      if (err.code !== '23505' && err.code !== '23503') throw err;
      errors.push('That name or business profile already exists, or a selected record is no longer available.');
    }
  }
  return res.status(422).render('admin/content-records', { title: collection.label, kind, collections, collection, ...data,
    id, record: req.body, errors });
});

module.exports = router;
