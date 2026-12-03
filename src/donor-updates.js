// Generates donor-ready drafts from approved, non-sensitive project information.
const { knex } = require('./db');
const { generateJson } = require('./ai');

const NARRATIVE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['subject', 'opening'],
  properties: { subject: { type: 'string' }, opening: { type: 'string' } },
};

const STORY_THEMES = {
  education: 'Education',
  water: 'Clean water',
  shelter: 'Shelter',
  work: 'Job creation',
  community: 'Community participation',
};
const MAX_FACTS = 40;

function validPeriod(start, end) {
  const parse = date => {
    if (typeof date !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date)) return NaN;
    const time = Date.parse(date);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? time : NaN;
  };
  const days = (parse(end) - parse(start)) / 86400000;
  return days >= 0 && days < 366;
}

function entryMetrics(db) {
  return db('field_entries as e')
    .join('entry_metrics as m', 'm.entry_id', 'e.entry_id')
    .join('projects as p', 'p.project_id', 'e.project_id')
    .join('pillars as pl', 'pl.pillar_id', 'p.pillar_id')
    .where('e.review_status', 'approved')
    .andWhere(q => q.where(w => w.where('e.entry_type', 'people served').whereNotNull('m.people_served'))
      .orWhere(w => w.where('e.entry_type', 'business metrics').whereNotNull('m.employees')))
    .select('e.entry_id', 'e.entry_type', 'p.name as project', 'pl.slug as pillar')
    .select(db.raw('CAST(e.entry_date AS TEXT) AS entry_date'))
    .select(db.raw("CASE WHEN e.entry_type = 'business metrics' THEN m.employees ELSE m.people_served END AS figure"));
}

async function periodFacts(db, start, end) {
  const ranked = entryMetrics(db).whereBetween('e.entry_date', [start, end])
    .select(db.raw('ROW_NUMBER() OVER (PARTITION BY e.project_id, e.entry_type ORDER BY e.entry_date DESC, e.reviewed_at DESC NULLS LAST, e.entry_id DESC) AS position'));
  const rows = await db.from(ranked.as('ranked')).where('position', 1).orderBy(['pillar', 'project', 'entry_type', 'entry_id']).limit(MAX_FACTS + 1);
  return rows.map(({ position, ...row }) => row);
}

const sourceEntry = id => entryMetrics(knex).where('e.entry_id', id).first();

function eligibleStories(db) {
  return db('stories as s').join('consents as c', 'c.consent_id', 's.consent_id')
    .leftJoin('field_entries as e', 'e.entry_id', 's.entry_id')
    .where('s.status', 'published').whereNull('c.withdrawn_at')
    .andWhere(q => q.whereNull('s.entry_id').orWhere('e.review_status', 'approved'))
    .whereNotNull('s.published_at')
    .select('s.story_id', 's.title', 's.entry_id')
    .select(db.raw('MD5(s.title || s.body) AS revision'));
}

const allStories = () => eligibleStories(knex).orderBy('s.published_at', 'desc').limit(50);

const sourceStory = id => eligibleStories(knex).where('s.story_id', id).select('s.body').first();

const storyInPeriod = (db, id, start, end) => eligibleStories(db).where('s.story_id', id)
  .whereBetween(db.raw('COALESCE(e.entry_date, CAST(s.published_at AT TIME ZONE ? AS DATE))', ['Pacific/Guadalcanal']), [start, end]).first();

function metricLabel(type) {
  return type === 'business metrics' ? 'employees reported' : 'people served';
}

// All reported quantities are added by the template with a source link.
function validProse(text, min, max) {
  return typeof text === 'string' && text.trim().length >= min && text.trim().length <= max &&
    !/[\p{N}@]|https?:\/\/|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|billions?|dozens?|half|first|second|third|quarter)\b/iu.test(text);
}

async function draftNarrative(facts, storyTheme) {
  const input = {
    pillars: [...new Set(facts.map(f => f.pillar))].filter(pillar => ['education', 'basic-needs', 'jobs'].includes(pillar)),
    metrics: [...new Set(facts.map(f => metricLabel(f.entry_type)))],
    storyTheme: STORY_THEMES[storyTheme] ?? null,
  };
  const response = await generateJson({
    schema: NARRATIVE_SCHEMA,
    system: 'Write a subject (up to 100 characters) and a short opening for a Solomon Rise & Care donor update. Thank readers and introduce the reporting topics. The app will insert the approved results and story below your opening. Refer to topics only. Do not claim that any outcomes occurred or that any donor action caused an outcome. Avoid quantities, dates, names of people, and links. Return a subject and opening in JSON.',
    input,
  });
  const generated = response?.data;
  if (generated && validProse(generated.subject, 5, 100) && validProse(generated.opening, 20, 900)) {
    return { subject: generated.subject.trim(), opening: generated.opening.trim(), source: response.source };
  }
  return {
    subject: 'An update from Solomon Rise & Care',
    opening: 'Thank you for supporting our work in the Solomon Islands. Here is what our field teams reported during this period.',
    source: 'template',
  };
}

module.exports = { validPeriod, periodFacts, sourceEntry, allStories, sourceStory, storyInPeriod, metricLabel, validProse, draftNarrative, STORY_THEMES, MAX_FACTS };
