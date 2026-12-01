// Sync API for the offline field app.
// Rules that make the airplane-mode test pass:
//  - Every entry and photo gets a UUID on the phone. The server ignores a UUID it already has,
//    so re-sending after a dropped connection never creates a duplicate.
//  - The phone only deletes its copy after the server confirms the UUID.
//  - If an entry was changed on the server since the phone last saw it, the phone's version is
//    stored as a separate "conflict" entry linked to the original. Staff see both and choose.
const express = require('express');
const db = require('../src/db');
const { audit } = require('../src/helpers');

const router = express.Router();
const TYPES = ['visit', 'people served', 'business metrics', 'story'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Math.max(0, Number(v)));

router.use((req, res, next) => {
  if (!req.session.user || !req.session.mfaPassed) return res.status(401).json({ error: 'signed_out' });
  if (req.session.user.role === 'viewer') return res.status(403).json({ error: 'viewer_cannot_record' });
  next();
});

router.get('/projects', async (req, res) => {
  res.json(await db.query('SELECT project_id, name FROM projects WHERE is_active ORDER BY name'));
});

// Receives one entry (with its photos) at a time, so a big upload can resume entry by entry.
router.post('/entries', async (req, res) => {
  const e = req.body || {};
  if (!UUID.test(e.client_uuid || '') || !TYPES.includes(e.entry_type) || !/^\d{4}-\d{2}-\d{2}$/.test(e.entry_date || '')) {
    return res.status(422).json({ error: 'invalid_entry' });
  }
  const userId = req.session.user.user_id;

  const result = await db.transaction(async q => {
    const [existing] = await q('SELECT entry_id, version FROM field_entries WHERE client_uuid = $1', [e.client_uuid]);
    let entryId;
    let status = 'created';
    if (existing && (e.base_version == null || Number(e.base_version) === existing.version)) {
      // Already have it (a retry). Nothing to add; report success so the phone can clear it.
      return { entry_id: existing.entry_id, status: 'already_saved', version: existing.version };
    }
    const values = [e.project_id, e.entry_type, e.entry_date, num(e.latitude), num(e.longitude), String(e.note || '').slice(0, 2000), userId];
    if (existing) {
      // Edited on the phone, but someone changed the server copy too: keep both.
      const [row] = await q(`INSERT INTO field_entries (client_uuid, project_id, entry_type, entry_date, latitude, longitude, note, recorded_by, conflict_of)
        VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,$8) RETURNING entry_id`, [...values, existing.entry_id]);
      entryId = row.entry_id;
      status = 'conflict';
    } else {
      const [row] = await q(`INSERT INTO field_entries (client_uuid, project_id, entry_type, entry_date, latitude, longitude, note, recorded_by)
        VALUES ($8,$1,$2,$3,$4,$5,$6,$7) RETURNING entry_id`, [...values, e.client_uuid]);
      entryId = row.entry_id;
    }
    const m = e.metrics || {};
    if ([m.people_served, m.employees, m.hours_worked, m.monthly_revenue].some(x => num(x) != null)) {
      await q('INSERT INTO entry_metrics VALUES ($1,$2,$3,$4,$5)', [entryId, num(m.people_served), num(m.employees), num(m.hours_worked), num(m.monthly_revenue)]);
    }
    // One consent record per named person; children need a guardian's name too.
    let consentId = null;
    if (e.consent && String(e.consent.person_name || '').trim()) {
      const minor = Boolean(e.consent.is_minor);
      if (minor && !String(e.consent.guardian_name || '').trim()) throw Object.assign(new Error('guardian_required'), { status: 422 });
      const [c] = await q('INSERT INTO consents (person_name, is_minor, guardian_name, given_on, recorded_by) VALUES ($1,$2,$3,$4,$5) RETURNING consent_id',
        [e.consent.person_name.trim().slice(0, 120), minor, minor ? e.consent.guardian_name.trim().slice(0, 120) : null, e.entry_date, userId]);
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
  const [entry] = await db.query('SELECT entry_id FROM field_entries WHERE client_uuid = $1', [p.entry_uuid]);
  if (!entry) return res.status(409).json({ error: 'entry_not_synced_yet' });
  const consentId = /^\d+$/.test(String(p.consent_id || '')) ? Number(p.consent_id) : null;
  await db.query(`INSERT INTO photos (client_uuid, entry_id, consent_id, mime_type, image_data, caption)
    VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (client_uuid) DO NOTHING`,
    [p.client_uuid, entry.entry_id, consentId, match[1], bytes, String(p.caption || '').slice(0, 300) || null]);
  res.json({ status: 'saved' });
});

module.exports = router;
