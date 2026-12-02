// Sync API for the offline field app.
// Rules that make the airplane-mode test pass:
//  - Every entry and photo gets a UUID on the phone. The server ignores a UUID it already has,
//    so re-sending after a dropped connection never creates a duplicate.
//  - The phone only deletes its copy after the server confirms the UUID.
//  - If an entry was changed on the server since the phone last saw it, the phone's version is
//    stored as a separate "conflict" entry linked to the original. Staff see both and choose.
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { knex } = require('../src/db');
const { audit } = require('../src/helpers');
const auth = require('../src/auth');

const router = express.Router();
const TYPES = ['visit', 'people served', 'business metrics', 'story'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Math.max(0, Number(v)));
// GPS must NOT go through num(): it clamps to >= 0, and every Solomon Islands latitude is negative.
const coord = (v, limit) => (v === '' || v == null || !Number.isFinite(Number(v)) || Math.abs(Number(v)) > limit ? null : Number(v));
// Largest values the entry_metrics columns can hold (INT, NUMERIC(7,1), NUMERIC(12,2)); bigger numbers made the insert fail with a 500.
const METRIC_MAX = { people_served: 2147483647, employees: 2147483647, hours_worked: 999999.9, monthly_revenue: 9999999999.99 };
// A real calendar date in YYYY-MM-DD form (the regex alone let 2026-13-45 reach the database and fail with a 500).
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;

// True when an upload matches what the server already stores (a re-sent edit), so it is not saved twice.
async function sameContent(trx, row, entry, metrics = {}) {
  const day = d => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
  if (Number(row.project_id) !== Number(entry.project_id) || row.entry_type !== entry.entry_type
    || day(row.entry_date) !== entry.entry_date || (row.note || '') !== entry.note) return false;
  const m = (await trx('entry_metrics').where('entry_id', row.entry_id).first()) || {};
  return ['people_served', 'employees', 'hours_worked', 'monthly_revenue']
    .every(k => (m[k] == null ? null : Number(m[k])) === num(metrics[k]));
}

// ---------- Android app sign-in ----------
// The browser field app uses the staff HTML form. The native Android app needs JSON in and out,
// but it shares the same server-side session, role checks and audit log.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (req, res) => res.status(429).json({ error: 'too_many_attempts' }),
});

// Two steps, like the website: POST /login checks the password and sends a code (202 + where it went),
// then POST /verify with { code } signs in. The code is tied to this session's cookie.
router.post('/login', loginLimiter, async (req, res) => {
  const email = req.body && req.body.email;
  const password = req.body && req.body.password;
  const user = await auth.findUserByEmail(email || '');
  if (!(await auth.checkPassword(user, password || ''))) {
    return res.status(401).json({ error: 'invalid_credentials' });
  }
  const state = auth.accountState(user);
  if (state !== 'ok') return res.status(403).json({ error: state === 'inactive' ? 'account_inactive' : 'account_pending' });
  if (!['admin', 'editor'].includes(user.role)) return res.status(403).json({ error: 'unsupported_account_role' });
  const sent = await auth.sendCode(user, 'login');
  if (!sent.sent && !sent.devCode) return res.status(503).json({ error: 'code_not_sent' });
  req.session.pendingCode = { userId: user.user_id, purpose: 'login', sentTo: sent.to, at: Date.now() };
  res.status(202).json({ mfa_required: true, sent_to: sent.to, ...(sent.devCode ? { dev_code: sent.devCode } : {}) });
});

router.post('/verify', loginLimiter, async (req, res) => {
  const pending = req.session.pendingCode;
  if (!pending || pending.purpose !== 'login' || Date.now() - pending.at > 15 * 60 * 1000) {
    return res.status(401).json({ error: 'code_request_expired' });
  }
  const result = await auth.verifyCode(pending.userId, 'login', req.body && req.body.code);
  if (result !== 'ok') return res.status(401).json({ error: `code_${result}` });
  const user = await knex('staff_users').where({ user_id: pending.userId, is_active: true, approval_status: 'approved' }).first();
  if (!user || !['admin', 'editor'].includes(user.role)) return res.status(403).json({ error: 'account_inactive' });
  const sessionUser = { user_id: user.user_id, full_name: user.full_name, email: user.email, role: user.role };
  // Regenerate so an old session id can't be reused (same protection as the browser login).
  req.session.regenerate(async err => {
    if (err) return res.status(500).json({ error: 'session_failed' });
    req.session.user = sessionUser;
    try { await audit(req, 'login', 'staff_user', user.user_id, 'Signed in from the Android app (password + code)'); } catch (e) { /* login still succeeds */ }
    res.json({ user: sessionUser });
  });
});

router.get('/me', (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: 'signed_out' });
  res.json({ user: req.session.user });
});

router.post('/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));

router.use((req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: 'signed_out' });
  if (!['admin', 'editor'].includes(req.session.user.role)) return res.status(403).json({ error: 'unsupported_account_role' });
  next();
});

router.get('/projects', async (req, res) => {
  const projects = await knex('projects as p')
    .join('pillars as pl', 'pl.pillar_id', 'p.pillar_id')
    .join('provinces as pv', 'pv.province_id', 'p.province_id')
    .where('p.is_active', true)
    .select('p.project_id as id', 'p.name', 'pl.slug as pillar', 'pv.name as province')
    .orderBy(['pv.name', 'p.name']);
  res.json(projects);
});

// Receives one entry (with its photos) at a time, so a big upload can resume entry by entry.
router.post('/entries', async (req, res) => {
  const e = req.body || {};
  if (!UUID.test(e.client_uuid || '') || !TYPES.includes(e.entry_type) || !isDate(e.entry_date)) {
    return res.status(422).json({ error: 'invalid_entry' });
  }
  // Unknown or missing project used to hit the foreign key and return a 500 HTML page to the phone.
  if (!/^\d+$/.test(String(e.project_id ?? '')) || !(await knex('projects').where('project_id', Number(e.project_id)).first('project_id'))) {
    return res.status(422).json({ error: 'invalid_project' });
  }
  const mIn = e.metrics || {};
  if (Object.keys(METRIC_MAX).some(k => num(mIn[k]) != null && num(mIn[k]) > METRIC_MAX[k])) {
    return res.status(422).json({ error: 'metric_out_of_range' });
  }
  const userId = req.session.user.user_id;

  const result = await knex.transaction(async trx => {
    const existing = await trx('field_entries').where('client_uuid', e.client_uuid).first();
    let entryId;
    let status = 'created';
    const entry = {
      project_id: e.project_id, entry_type: e.entry_type, entry_date: e.entry_date,
      latitude: coord(e.latitude, 90), longitude: coord(e.longitude, 180), note: String(e.note || '').slice(0, 2000), recorded_by: userId,
    };
    // A first upload that is re-sent (no base_version): we already have it, so just confirm.
    if (existing && e.base_version == null) return { entry_id: existing.entry_id, status: 'already_saved', version: existing.version };
    // An edit that already arrived (re-sent after a dropped connection): same content, just confirm.
    if (existing && await sameContent(trx, existing, entry, e.metrics)) {
      return { entry_id: existing.entry_id, status: 'already_saved', version: existing.version };
    }
    if (existing && Number(e.base_version) === existing.version) {
      // Edited on the phone and nobody changed the office copy: apply the edit. It goes back
      // to "pending" so an editor reviews the new numbers before they count publicly.
      await trx('field_entries').where('entry_id', existing.entry_id).update({
        project_id: entry.project_id, entry_type: entry.entry_type, entry_date: entry.entry_date, note: entry.note,
        latitude: entry.latitude ?? existing.latitude, longitude: entry.longitude ?? existing.longitude,
        review_status: 'pending', reviewed_by: null, reviewed_at: null, version: trx.raw('version + 1'),
      });
      await trx('entry_metrics').where('entry_id', existing.entry_id).del();
      entryId = existing.entry_id;
      status = 'updated';
    } else if (existing) {
      // Edited on the phone, but someone changed the server copy too: keep both.
      // The conflict copy's UUID is derived from the payload, so a retried conflict upload
      // (same body re-sent after a dropped connection) is recognised instead of saved twice.
      const h = crypto.createHash('md5').update(JSON.stringify(e)).digest('hex');
      const conflictUuid = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
      const seen = await trx('field_entries').where('client_uuid', conflictUuid).first('entry_id');
      if (seen) return { entry_id: seen.entry_id, status: 'conflict', repeat: true };
      const [row] = await trx('field_entries')
        .insert({ ...entry, client_uuid: conflictUuid, conflict_of: existing.entry_id })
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
    // An edit naming the same person reuses that consent record instead of making a second one.
    const knownConsent = /^\d+$/.test(String(e.consent_id ?? '')) && await trx('consents').where('consent_id', Number(e.consent_id)).first('consent_id');
    if (knownConsent) consentId = knownConsent.consent_id;
    else if (e.consent && String(e.consent.person_name || '').trim()) {
      const minor = Boolean(e.consent.is_minor);
      if (minor && !String(e.consent.guardian_name || '').trim()) throw Object.assign(new Error('guardian_required'), { status: 422 });
      const [c] = await trx('consents').insert({
        person_name: e.consent.person_name.trim().slice(0, 120), is_minor: minor,
        guardian_name: minor ? e.consent.guardian_name.trim().slice(0, 120) : null, given_on: e.entry_date, recorded_by: userId,
      }).returning('consent_id');
      consentId = c.consent_id;
    }
    const { version } = await trx('field_entries').where('entry_id', entryId).first('version');
    return { entry_id: entryId, status, consentId, version };
  }).catch(err => {
    if (err.status === 422) return { error: err.message };
    throw err;
  });

  if (result.error) return res.status(422).json(result);
  if (result.status !== 'already_saved' && !result.repeat) await audit(req, 'field_sync', 'field_entry', result.entry_id, result.status);
  res.json({ entry_id: result.entry_id, status: result.status, consent_id: result.consentId || null, version: result.version });
});

// Lets the phone fetch the current server version before editing an entry it synced earlier.
// The version is required as base_version so an edit cannot silently overwrite an office change.
router.get('/entries/:uuid', async (req, res) => {
  if (!UUID.test(req.params.uuid || '')) return res.status(422).json({ error: 'invalid_entry' });
  const row = await knex('field_entries').where('client_uuid', req.params.uuid)
    .select('entry_id', 'version', 'recorded_by').first();
  if (!row) return res.status(404).json({ error: 'not_found' });
  if (row.recorded_by !== req.session.user.user_id && req.session.user.role !== 'admin') {
    return res.status(403).json({ error: 'forbidden' });
  }
  res.json({ entry_id: row.entry_id, version: row.version });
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
  const askedIds = [...new Set([].concat(p.consent_ids || [], p.consent_id ?? []).map(String).filter(x => /^\d+$/.test(x)).map(Number))];
  // Keep only consent ids that exist; an unknown id used to fail the foreign key with a 500.
  const consentIds = askedIds.length ? await knex('consents').whereIn('consent_id', askedIds).pluck('consent_id') : [];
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
