// Sync API for the offline field app.
// Rules that make the airplane-mode test pass:
//  - Every entry and photo gets a UUID on the phone. The server ignores a UUID it already has,
//    so re-sending after a dropped connection never creates a duplicate.
//  - The phone only deletes its copy after the server confirms the UUID.
//  - If an entry was changed on the server since the phone last saw it, the phone's version is
//    stored as a separate "conflict" entry linked to the original. Staff see both and choose.
const express = require('express');
const { knex } = require('../src/db');
const { audit } = require('../src/helpers');

const router = express.Router();
const TYPES = ['visit', 'people served', 'business metrics', 'story'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Math.max(0, Number(v)));

router.use((req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: 'signed_out' });
  if (req.session.user.role === 'viewer') return res.status(403).json({ error: 'viewer_cannot_record' });
  next();
});

router.get('/projects', async (req, res) => {
  res.json(await knex('projects').where('is_active', true).select('project_id', 'name').orderBy('name'));
});

// Receives one entry (with its photos) at a time, so a big upload can resume entry by entry.
router.post('/entries', async (req, res) => {
  const e = req.body || {};
  if (!UUID.test(e.client_uuid || '') || !TYPES.includes(e.entry_type) || !/^\d{4}-\d{2}-\d{2}$/.test(e.entry_date || '')) {
    return res.status(422).json({ error: 'invalid_entry' });
  }
  const userId = req.session.user.user_id;

  const result = await knex.transaction(async trx => {
    const existing = await trx('field_entries').where('client_uuid', e.client_uuid).select('entry_id', 'version').first();
    let entryId;
    let status = 'created';
    if (existing && (e.base_version == null || Number(e.base_version) === existing.version)) {
      // Already have it (a retry). Nothing to add; report success so the phone can clear it.
      return { entry_id: existing.entry_id, status: 'already_saved', version: existing.version };
    }
    const entry = {
      project_id: e.project_id, entry_type: e.entry_type, entry_date: e.entry_date,
      latitude: num(e.latitude), longitude: num(e.longitude), note: String(e.note || '').slice(0, 2000), recorded_by: userId,
    };
    if (existing) {
      // Edited on the phone, but someone changed the server copy too: keep both.
      const [row] = await trx('field_entries')
        .insert({ ...entry, client_uuid: knex.raw('gen_random_uuid()'), conflict_of: existing.entry_id })
        .returning('entry_id');
      entryId = row.entry_id;
      status = 'conflict';
    } else {
      const [row] = await trx('field_entries').insert({ ...entry, client_uuid: e.client_uuid }).returning('entry_id');
      entryId = row.entry_id;
    }
    const m = e.metrics || {};
    if ([m.people_served, m.employees, m.hours_worked, m.monthly_revenue].some(x => num(x) != null)) {
      await trx('entry_metrics').insert({
        entry_id: entryId, people_served: num(m.people_served), employees: num(m.employees),
        hours_worked: num(m.hours_worked), monthly_revenue: num(m.monthly_revenue),
      });
    }
    // One consent record per named person; children need a guardian's name too.
    let consentId = null;
    if (e.consent && String(e.consent.person_name || '').trim()) {
      const minor = Boolean(e.consent.is_minor);
      if (minor && !String(e.consent.guardian_name || '').trim()) throw Object.assign(new Error('guardian_required'), { status: 422 });
      const [c] = await trx('consents').insert({
        person_name: e.consent.person_name.trim().slice(0, 120), is_minor: minor,
        guardian_name: minor ? e.consent.guardian_name.trim().slice(0, 120) : null, given_on: e.entry_date, recorded_by: userId,
      }).returning('consent_id');
      consentId = c.consent_id;
    }
    return { entry_id: entryId, status, consentId };
  }).catch(err => {
    if (err.status === 422) return { error: err.message };
    throw err;
  });

  if (result.error) return res.status(422).json(result);
  if (result.status !== 'already_saved') await audit(req, 'field_sync', 'field_entry', result.entry_id, result.status);
  res.json({ entry_id: result.entry_id, status: result.status, consent_id: result.consentId || null });
});

// Photos upload separately and resume if interrupted. Images arrive already resized on the phone.
router.post('/photos', async (req, res) => {
  const p = req.body || {};
  if (!UUID.test(p.client_uuid || '') || !UUID.test(p.entry_uuid || '')) return res.status(422).json({ error: 'invalid_photo' });
  const match = /^data:(image\/(jpeg|webp|png));base64,(.+)$/.exec(p.data || '');
  if (!match) return res.status(422).json({ error: 'bad_image' });
  const bytes = Buffer.from(match[3], 'base64');
  if (bytes.length > 1.5 * 1024 * 1024) return res.status(413).json({ error: 'image_too_large' });
  const entry = await knex('field_entries').where('client_uuid', p.entry_uuid).select('entry_id').first();
  if (!entry) return res.status(409).json({ error: 'entry_not_synced_yet' });
  // Accept one consent_id or a list (consent_ids) for every person shown in the photo.
  const consentIds = [...new Set([].concat(p.consent_ids || [], p.consent_id ?? []).map(String).filter(x => /^\d+$/.test(x)).map(Number))];
  await knex.transaction(async trx => {
    // ON CONFLICT ... DO NOTHING: a re-sent photo (same UUID) is ignored, never duplicated.
    await trx('photos').insert({
      client_uuid: p.client_uuid, entry_id: entry.entry_id, mime_type: match[1],
      image_data: bytes, caption: String(p.caption || '').slice(0, 300) || null,
    }).onConflict('client_uuid').ignore();
    const photo = await trx('photos').where('client_uuid', p.client_uuid).select('photo_id').first();
    if (consentIds.length) {
      await trx('photo_consents').insert(consentIds.map(id => ({ photo_id: photo.photo_id, consent_id: id })))
        .onConflict(['photo_id', 'consent_id']).ignore();
    }
  });
  res.json({ status: 'saved' });
});

module.exports = router;
