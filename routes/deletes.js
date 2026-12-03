// Admin-only deletes for every staff-managed record. Mounted at /admin in index.js before
// routes/admin.js. Board members keep create, read and update; only admins can delete.
//
// Every delete:
// - needs a ticked "Yes, delete it permanently" box (confirm=yes), so one stray click can't remove data;
// - is written to the audit log by record type and id only (no names or personal details);
// - refuses, with a plain explanation, when deleting would break other records. A project with
//   field entries or stories, or a consent still linked to photos or stories, has to stay (hide it
//   or withdraw it instead).
const express = require('express');
const { knex } = require('../src/db');
const { requireStaff, requireRole } = require('../src/auth');
const { audit } = require('../src/helpers');

const router = express.Router();
const admin = [requireStaff, requireRole('admin')];

// Same-site paths only, so a form can't send the admin somewhere else after deleting.
const backTo = (req, fallback) => {
  const back = String(req.body.back || '');
  return back.startsWith('/admin/') && !back.startsWith('//') ? back : fallback;
};
const confirmed = req => req.body.confirm === 'yes';
const notConfirmed = (req, res, back) => {
  req.session.flash = 'Nothing was deleted. Tick "Yes, delete it permanently" first.';
  res.redirect(back);
};

// ---------- content records ----------
const contentTables = {
  projects: { table: 'projects', id: 'project_id', label: 'Project' },
  businesses: { table: 'businesses', id: 'project_id', label: 'Business profile' },
  'university-problems': { table: 'university_problems', id: 'problem_id', label: 'University problem' },
  stories: { table: 'stories', id: 'story_id', label: 'Story' },
};

router.post('/content-records/:kind/:id/delete', admin, async (req, res, next) => {
  const spec = contentTables[req.params.kind];
  const id = Number(req.params.id);
  if (!spec || !Number.isInteger(id)) return next();
  const list = `/admin/content-records/${req.params.kind}`;
  if (!confirmed(req)) return notConfirmed(req, res, `${list}?record=${id}#record-details`);
  if (spec.table === 'projects') {
    // Field entries and stories are the history behind the public results, so they are never deleted with a project.
    const [{ n: entries }] = await knex('field_entries').where({ project_id: id }).count({ n: '*' });
    const [{ n: stories }] = await knex('stories').where({ project_id: id }).count({ n: '*' });
    if (Number(entries) || Number(stories)) {
      req.session.flash = `This project can't be deleted: ${entries} field ${Number(entries) === 1 ? 'entry' : 'entries'} and ${stories} ${Number(stories) === 1 ? 'story' : 'stories'} belong to it. Untick "Visible on the impact map" to hide it instead.`;
      return res.redirect(`${list}?record=${id}#record-details`);
    }
  }
  const removed = await knex(spec.table).where(spec.id, id).del(); // a project's business profile goes with it (ON DELETE CASCADE)
  if (!removed) return next();
  await audit(req, 'delete', spec.table, id, `${spec.label} deleted`);
  req.session.flash = `${spec.label} deleted.`;
  res.redirect(list);
});

// ---------- CRM ----------
router.post('/inquiries/:id/delete', admin, async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  if (!confirmed(req)) return notConfirmed(req, res, backTo(req, `/admin/inquiries/${id}`));
  const removed = await knex('inquiries').where({ inquiry_id: id }).del(); // pillars, support types and AI overrides cascade
  if (!removed) return next();
  await audit(req, 'delete', 'inquiry', id, 'Inquiry deleted');
  req.session.flash = 'Inquiry deleted. The contact and their other messages are kept.';
  res.redirect('/admin/inquiries');
});

// Removes a person completely, for example when they ask SRCA to delete their information
// (the privacy policy promises this).
router.post('/contacts/:id/delete', admin, async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  if (!confirmed(req)) return notConfirmed(req, res, backTo(req, '/admin/inquiries'));
  const [{ n }] = await knex('inquiries').where({ contact_id: id }).count({ n: '*' });
  const removed = await knex('contacts').where({ contact_id: id }).del(); // inquiries, notes and extra people cascade
  if (!removed) return next();
  await audit(req, 'delete', 'contact', id, `Contact deleted with ${n} ${Number(n) === 1 ? 'inquiry' : 'inquiries'}, notes and extra people`);
  req.session.flash = 'Contact deleted, with all their messages, notes and extra people.';
  res.redirect('/admin/inquiries');
});

router.post('/notes/:id/delete', admin, async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  const back = backTo(req, '/admin/inquiries');
  if (!confirmed(req)) return notConfirmed(req, res, back);
  if (!(await knex('contact_notes').where({ note_id: id }).del())) return next();
  await audit(req, 'delete', 'contact_note', id, 'Note deleted');
  req.session.flash = 'Note deleted.';
  res.redirect(back);
});

router.post('/people/:id/delete', admin, async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  const back = backTo(req, '/admin/inquiries');
  if (!confirmed(req)) return notConfirmed(req, res, back);
  if (!(await knex('contact_people').where({ person_id: id }).del())) return next();
  await audit(req, 'delete', 'contact_person', id, 'Extra person deleted');
  req.session.flash = 'Person removed.';
  res.redirect(back);
});

// ---------- field data, stories and consent ----------
router.post('/field-entries/:id/delete', admin, async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  const back = backTo(req, '/admin/field-entries');
  if (!confirmed(req)) return notConfirmed(req, res, back);
  const removed = await knex.transaction(async trx => {
    // A conflict copy points at the entry it disagreed with; keep the copy, drop the link.
    await trx('field_entries').where({ conflict_of: id }).update({ conflict_of: null });
    return trx('field_entries').where({ entry_id: id }).del(); // metrics and photos cascade; stories keep their text
  });
  if (!removed) return next();
  await audit(req, 'delete', 'field_entry', id, 'Field entry deleted with its metrics and photos');
  req.session.flash = 'Field entry deleted, with its numbers and photos. Public results update straight away.';
  res.redirect(back);
});

// A consent record is proof of permission, so it can only be deleted when nothing uses it.
router.post('/consents/:id/delete', admin, async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  if (!confirmed(req)) return notConfirmed(req, res, '/admin/stories');
  const [{ n: photos }] = await knex('photo_consents').where({ consent_id: id }).count({ n: '*' });
  const [{ n: stories }] = await knex('stories').where({ consent_id: id }).count({ n: '*' });
  if (Number(photos) || Number(stories)) {
    req.session.flash = 'This consent is still linked to photos or stories, so it is kept as proof. Use Withdraw to take those items off the public site.';
    return res.redirect('/admin/stories');
  }
  if (!(await knex('consents').where({ consent_id: id }).del())) return next();
  await audit(req, 'delete', 'consent', id, 'Unused consent record deleted');
  req.session.flash = 'Consent record deleted.';
  res.redirect('/admin/stories');
});

// ---------- staff accounts ----------
// The person's name stays on everything they did (audit log, notes, approvals); only the account goes.
// Admins can't delete themselves or the last active admin. Turning an account off is the reversible option.
const staffLinks = [
  ['staff_users', 'approved_by'], ['contacts', 'owner_user_id'], ['inquiries', 'ai_owner_user_id'],
  ['contact_notes', 'user_id'], ['ai_overrides', 'user_id'], ['consents', 'recorded_by'],
  ['field_entries', 'recorded_by'], ['field_entries', 'reviewed_by'],
  ['page_versions', 'created_by'], ['page_versions', 'published_by'],
];

router.post('/users/:id/delete', admin, async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  if (!confirmed(req)) return notConfirmed(req, res, `/admin/users#edit-${id}`);
  const user = await knex('staff_users').where({ user_id: id }).first('user_id', 'role', 'is_active');
  if (!user) return next();
  if (id === req.session.user.user_id) {
    req.session.flash = "You can't delete your own account. Ask another admin.";
    return res.redirect('/admin/users');
  }
  if (user.role === 'admin' && user.is_active) {
    const [{ n }] = await knex('staff_users').where({ role: 'admin', is_active: true, approval_status: 'approved' }).count({ n: '*' });
    if (Number(n) <= 1) {
      req.session.flash = "This is the only active admin, so it can't be deleted.";
      return res.redirect('/admin/users');
    }
  }
  try {
    await knex.transaction(async trx => {
      for (const [table, column] of staffLinks) await trx(table).where(column, id).update({ [column]: null });
      await trx('sessions').whereRaw("(sess::jsonb -> 'user' ->> 'user_id') = ?", [String(id)]).del(); // signed out everywhere
      await trx('staff_users').where({ user_id: id }).del(); // sign-in codes cascade; audit rows keep actor_name
    });
  } catch (err) {
    if (err.code !== '23503') throw err;
    // The audit log still links to the account: migration 006 hasn't been run on this database yet.
    req.session.flash = 'This account could not be deleted until the database update (migration 006) is run. Turn it off instead for now.';
    return res.redirect('/admin/users');
  }
  await audit(req, 'delete', 'staff_user', id, 'Staff account deleted');
  req.session.flash = 'Staff account deleted. Their name stays on the audit log and records they worked on.';
  res.redirect('/admin/users');
});

module.exports = router;
