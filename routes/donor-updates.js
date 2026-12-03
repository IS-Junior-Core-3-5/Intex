// Staff routes for drafting, reviewing, and publishing donor-facing updates.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { randomUUID } = require('crypto');
const { knex } = require('../src/db');
const { requireStaff, requireRole } = require('../src/auth');
const {
  validPeriod, periodFacts, sourceEntry, allStories, sourceStory, storyInPeriod, metricLabel, validProse, draftNarrative, STORY_THEMES, MAX_FACTS,
} = require('../src/donor-updates');

const router = express.Router();
const editor = requireRole('editor');
const generateLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
const idValid = id => Number.isInteger(id) && id > 0 && id <= 2147483647;
const URL = '/admin/donor-updates';

router.use(requireStaff, editor);
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

async function render(req, res, { status = 200, error = null, values = {}, draft = req.session.donorUpdate || null } = {}) {
  const stories = await allStories();
  res.status(status).render('admin/donor-updates', {
    title: 'Donor updates', error, values, draft, stories, STORY_THEMES, metricLabel, url: URL,
  });
}

async function snapshot(db, draft) {
  const facts = await periodFacts(db, draft.start, draft.end);
  const story = draft.storyId ? await storyInPeriod(db, draft.storyId, draft.start, draft.end) : null;
  return { facts, story };
}

function sameSources(draft, current) {
  return JSON.stringify(draft.facts) === JSON.stringify(current.facts) &&
    (!draft.storyId || (current.story && draft.storyRevision === current.story.revision && draft.storyEntry === current.story.entry_id));
}

router.get('/', async (req, res) => {
  const draft = req.session.donorUpdate;
  if (draft && !sameSources(draft, await snapshot(knex, draft))) {
    // Remove generated content when approval, consent or a source figure changes.
    delete req.session.donorUpdate;
    return render(req, res, { error: 'The source records changed. Generate a fresh draft to continue.', values: { start: draft.start, end: draft.end }, draft: null });
  }
  return render(req, res);
});

router.post('/generate', generateLimit, async (req, res) => {
  const start = text(req.body.start).slice(0, 10);
  const end = text(req.body.end).slice(0, 10);
  const storyId = Number(req.body.story_id || 0);
  const storyTheme = text(req.body.story_theme);
  const excerpt = text(req.body.story_excerpt);
  const values = { start, end, storyId, storyTheme, excerpt: excerpt.slice(0, 700) };
  const fail = error => render(req, res, { status: 422, error, values, draft: null });
  if (![req.body.start, req.body.end].every(date => typeof date === 'string' && date.length === 10) || !validPeriod(start, end)) {
    return fail('Enter a valid date range of up to 366 days.');
  }
  if (storyId !== 0 && (!idValid(storyId) || !Object.hasOwn(STORY_THEMES, storyTheme) || !validProse(excerpt, 10, 700) ||
    req.body.screened !== 'yes')) {
    return fail('Choose a story theme and confirm the excerpt has no identifying information or figures.');
  }
  if (!storyId && (excerpt || storyTheme)) return fail('Choose a consented story to include its excerpt.');
  const { facts, story } = await snapshot(knex, { start, end, storyId });
  if (storyId && !story) return fail('That story is ineligible for this period. Check the date, consent and field entry approval.');
  if (!facts.length && !story) return fail('No approved results or eligible story are available for these dates.');
  if (facts.length > MAX_FACTS) return fail('Choose a shorter date range so you can review every figure.');
  const narrative = await draftNarrative(facts, story ? storyTheme : null);
  req.session.donorUpdate = {
    id: randomUUID(), start, end, facts, storyId, storyTheme, storyEntry: story?.entry_id ?? null,
    storyRevision: story?.revision ?? null, excerpt: story ? excerpt : '', ...narrative, approved: false,
  };
  res.redirect(URL);
});

router.post('/approve', async (req, res) => {
  const draft = req.session.donorUpdate;
  if (!draft || draft.id !== req.body.draft_id || draft.approved) return res.redirect(URL);
  const subject = text(req.body.subject);
  const opening = text(req.body.opening);
  if (req.body.reviewed !== 'yes' || !validProse(subject, 5, 100) || !validProse(opening, 20, 900)) {
    return render(req, res, {
      status: 422, error: 'Review and confirm the draft. Put figures in the linked results section and keep the subject and opening within their length limits.',
      draft: { ...draft, subject: subject.slice(0, 100), opening: opening.slice(0, 900) },
    });
  }
  const approved = await knex.transaction(async trx => {
    if (!sameSources(draft, await snapshot(trx, draft))) return false;
    await trx('audit_log').insert({
      user_id: req.session.user.user_id, action: 'approve_donor_update', entity: 'donor_update',
      entity_id: draft.id, detail: `${draft.start} through ${draft.end}`,
    });
    return true;
  });
  if (!approved) {
    delete req.session.donorUpdate;
    return render(req, res, { status: 409, error: 'The source records changed. Generate a fresh draft to continue.', values: { start: draft.start, end: draft.end }, draft: null });
  }
  req.session.donorUpdate = { ...draft, subject, opening, approved: true };
  res.redirect(URL);
});

router.get('/entries/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  const entry = idValid(id) ? await sourceEntry(id) : null;
  if (!entry) return next();
  res.render('admin/donor-source', { title: 'Donor update source', entry, metricLabel, url: URL });
});

router.get('/stories/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  const story = idValid(id) ? await sourceStory(id) : null;
  if (!story) return next();
  res.render('admin/donor-story', { title: 'Donor update story source', story, url: URL });
});

module.exports = router;
