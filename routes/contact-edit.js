// Edit a CRM contact's details (Board and admins). Mounted at /admin in index.js before routes/admin.js.
// "Show on the About page as a partner" is set here: the About page lists contacts that are
// Partner/Donor and have it ticked.
const express = require('express');
const { knex } = require('../src/db');
const auth = require('../src/auth');
const { audit } = require('../src/helpers');

const router = express.Router();
const fields = { full_name: 120, email: 255, phone: 40, organization: 160, org_role: 120, country: 60, state_region: 60 };

router.post('/contacts/:id/edit', auth.requireStaff, auth.requireRole('editor'), async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  const contact = await knex('contacts').where({ contact_id: id }).first();
  if (!contact) return next();
  const back = String(req.body.back || '').startsWith('/admin/') ? String(req.body.back) : '/admin/inquiries';
  const values = {};
  for (const [key, max] of Object.entries(fields)) values[key] = String(req.body[key] ?? '').trim().slice(0, max) || null;
  values.email = values.email && values.email.toLowerCase();
  values.list_as_partner = req.body.list_as_partner === 'yes';
  const problems = [];
  if (!values.full_name) problems.push('Enter a name.');
  if (!auth.validEmail(values.email)) problems.push('Enter a valid email address.');
  else if (await knex('contacts').where({ email: values.email }).whereNot({ contact_id: id }).first('contact_id')) problems.push('Another contact already has that email.');
  if (!values.country) problems.push('Enter a country.');
  if (problems.length) {
    req.session.flash = `Contact not saved. ${problems.join(' ')}`;
    return res.redirect(back);
  }
  const changed = Object.keys(values).filter(k => String(values[k] ?? '') !== String(contact[k] ?? ''));
  if (changed.length) {
    await knex('contacts').where({ contact_id: id }).update(values);
    // Field names only, never the values (they are personal details).
    await audit(req, 'update', 'contact', id, `Changed: ${changed.join(', ')}`);
  }
  req.session.flash = changed.length ? 'Contact details saved.' : 'Nothing changed.';
  res.redirect(back);
});

module.exports = router;
