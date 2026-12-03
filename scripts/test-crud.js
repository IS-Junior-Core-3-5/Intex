// npm test (part): admins can delete every staff-managed record (with the confirm box), Board
// members can't delete, records others depend on are protected, and stories have full CRUD.
process.env.PORT = process.env.PORT_CRUD_TEST || '3994';
delete process.env.RDS_HOSTNAME;
delete process.env.DATABASE_URL;
require('../index');
const { knex } = require('../src/db');

const base = `http://localhost:${process.env.PORT}`;
let failed = 0;
const check = (ok, label) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`); };
const csrfOf = html => html.match(/name="_csrf" value="([^"]+)"/)?.[1];
const get = (path, cookie) => fetch(`${base}${path}`, { headers: { cookie }, redirect: 'manual' });
const post = (path, cookie, fields) => fetch(`${base}${path}`, {
  method: 'POST', redirect: 'manual', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields),
});
async function signIn(email) {
  const page = await fetch(`${base}/admin/login`);
  const cookie = page.headers.get('set-cookie')?.split(';')[0];
  await post('/admin/login', cookie, { _csrf: csrfOf(await page.text()), email, password: 'ChangeMe!2026' });
  const codeHtml = await (await get('/admin/verify', cookie)).text();
  const done = await post('/admin/verify', cookie, { _csrf: csrfOf(codeHtml), code: codeHtml.match(/the code is <b>(\d{6})<\/b>/)?.[1] || '' });
  const session = done.headers.get('set-cookie')?.split(';')[0] || cookie;
  return { cookie: session, csrf: csrfOf(await (await get('/admin/users', session)).text()) || csrfOf(await (await get('/', session)).text()) };
}
const count = async (table, where) => Number((await knex(table).where(where).count({ n: '*' }))[0].n);

(async () => {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${base}/health`)).ok) break; } catch (e) { /* not listening yet */ }
    await new Promise(r => setTimeout(r, 500));
  }
  try {
    const admin = await signIn('admin@srca.org');
    const board = await signIn('editor@srca.org');
    const a = (path, fields = {}) => post(path, admin.cookie, { _csrf: admin.csrf, confirm: 'yes', ...fields });

    // Stories: create, read, update, delete as a content record.
    const project = await knex('projects').first('project_id');
    const consent = await knex('consents').whereNull('withdrawn_at').first('consent_id');
    let res = await post('/admin/content-records/stories', board.cookie, { _csrf: board.csrf, title: 'CRUD test story', project_id: project.project_id,
      consent_id: consent.consent_id, body: 'A test story body.', status: 'published' });
    const story = await knex('stories').where({ title: 'CRUD test story' }).first();
    check(res.status === 302 && story && story.status === 'published' && story.published_at, 'Board can create and publish a story');
    check((await get(`/admin/content-records/stories?record=${story.story_id}`, admin.cookie)).status === 200, 'a story opens in Content records');
    await post('/admin/content-records/stories', board.cookie, { _csrf: board.csrf, id: story.story_id, title: 'CRUD test story', project_id: project.project_id,
      consent_id: consent.consent_id, body: 'Edited body.', status: 'draft' });
    const edited = await knex('stories').where({ story_id: story.story_id }).first();
    check(edited.body === 'Edited body.' && edited.status === 'draft' && !edited.published_at, 'Board can edit a story and move it back to draft');

    // Board members cannot delete.
    res = await post(`/admin/content-records/stories/${story.story_id}/delete`, board.cookie, { _csrf: board.csrf, confirm: 'yes' });
    check(res.status === 403 && await count('stories', { story_id: story.story_id }) === 1, 'Board members cannot delete');
    // The confirm box is required.
    await post(`/admin/content-records/stories/${story.story_id}/delete`, admin.cookie, { _csrf: admin.csrf });
    check(await count('stories', { story_id: story.story_id }) === 1, 'nothing is deleted without the confirm box');
    await a(`/admin/content-records/stories/${story.story_id}/delete`);
    check(await count('stories', { story_id: story.story_id }) === 0, 'admins can delete a story');

    // Projects: protected while field entries depend on them; deletable when unused (business goes too).
    const used = await knex('field_entries').first('project_id');
    await a(`/admin/content-records/projects/${used.project_id}/delete`);
    check(await count('projects', { project_id: used.project_id }) === 1, 'a project with field entries is protected');
    const [{ project_id: freshId }] = await knex('projects').insert({ name: 'CRUD test project', pillar_id: 1, province_id: 1, latitude: -9.4, longitude: 159.9, summary: 'x', started_on: '2026-01-01', is_active: false }).returning('project_id');
    await knex('businesses').insert({ project_id: freshId, what_it_does: 'x', monthly_cost_to_run: 1 });
    await a(`/admin/content-records/projects/${freshId}/delete`);
    check(await count('projects', { project_id: freshId }) === 0 && await count('businesses', { project_id: freshId }) === 0, 'admins can delete an unused project and its business profile');
    const problem = await knex('university_problems').first('problem_id');
    await a(`/admin/content-records/university-problems/${problem.problem_id}/delete`);
    check(await count('university_problems', { problem_id: problem.problem_id }) === 0, 'admins can delete a university problem');

    // CRM: edit a contact, delete a note, a person, a message and a whole contact.
    const inquiry = await knex('inquiries').first('inquiry_id', 'contact_id');
    res = await post(`/admin/contacts/${inquiry.contact_id}/edit`, board.cookie, { _csrf: board.csrf, full_name: 'Edited Name', email: 'edited@example.org', country: 'Fiji', list_as_partner: 'yes' });
    const contact = await knex('contacts').where({ contact_id: inquiry.contact_id }).first();
    check(contact.full_name === 'Edited Name' && contact.email === 'edited@example.org' && contact.list_as_partner, 'Board can edit contact details and the partner listing');
    const [{ note_id }] = await knex('contact_notes').insert({ contact_id: inquiry.contact_id, body: 'temp' }).returning('note_id');
    await a(`/admin/notes/${note_id}/delete`);
    check(await count('contact_notes', { note_id }) === 0, 'admins can delete a note');
    const [{ person_id }] = await knex('contact_people').insert({ contact_id: inquiry.contact_id, full_name: 'Temp Person' }).returning('person_id');
    await a(`/admin/people/${person_id}/delete`);
    check(await count('contact_people', { person_id }) === 0, 'admins can remove an extra person');
    await a(`/admin/inquiries/${inquiry.inquiry_id}/delete`);
    check(await count('inquiries', { inquiry_id: inquiry.inquiry_id }) === 0 && await count('contacts', { contact_id: inquiry.contact_id }) === 1, 'admins can delete one message and keep the contact');
    await a(`/admin/contacts/${inquiry.contact_id}/delete`);
    check(await count('contacts', { contact_id: inquiry.contact_id }) === 0 && await count('inquiries', { contact_id: inquiry.contact_id }) === 0, 'admins can delete a contact and everything about them');

    // Field entries and consents.
    const entry = await knex('field_entries').orderBy('entry_id', 'desc').first('entry_id');
    await a(`/admin/field-entries/${entry.entry_id}/delete`);
    check(await count('field_entries', { entry_id: entry.entry_id }) === 0 && await count('entry_metrics', { entry_id: entry.entry_id }) === 0, 'admins can delete a field entry with its numbers');
    const linked = await knex('photo_consents').first('consent_id');
    if (linked) {
      await a(`/admin/consents/${linked.consent_id}/delete`);
      check(await count('consents', { consent_id: linked.consent_id }) === 1, 'a consent linked to photos is kept as proof');
    }
    const [{ consent_id: unused }] = await knex('consents').insert({ person_name: 'Unused Consent', given_on: '2026-01-01' }).returning('consent_id');
    await a(`/admin/consents/${unused}/delete`);
    check(await count('consents', { consent_id: unused }) === 0, 'admins can delete an unused consent');

    // Staff accounts: delete keeps the name on their history; no deleting yourself; Board can't.
    const field = await knex('staff_users').where({ email: 'field@srca.org' }).first('user_id', 'full_name');
    await knex('audit_log').insert({ user_id: field.user_id, actor_name: field.full_name, action: 'test', entity: 'x' });
    res = await post(`/admin/users/${field.user_id}/delete`, board.cookie, { _csrf: board.csrf, confirm: 'yes' });
    check(res.status === 403 && await count('staff_users', { user_id: field.user_id }) === 1, 'Board members cannot delete staff accounts');
    await a(`/admin/users/${field.user_id}/delete`);
    const kept = await knex('audit_log').where({ action: 'test', actor_name: field.full_name }).first('user_id');
    check(await count('staff_users', { user_id: field.user_id }) === 0 && kept && kept.user_id === null, 'admins can delete a staff account; the audit log keeps the name');
    const me = await knex('staff_users').where({ email: 'admin@srca.org' }).first('user_id');
    await a(`/admin/users/${me.user_id}/delete`);
    check(await count('staff_users', { user_id: me.user_id }) === 1, 'admins cannot delete their own account');

    const audits = await knex('audit_log').where({ action: 'delete' }).count({ n: '*' });
    check(Number(audits[0].n) >= 9, 'every delete is written to the audit log');
  } catch (err) {
    failed++;
    console.error('FAIL CRUD test crashed:', err);
  }
  console.log(failed ? `${failed} CRUD checks failed` : 'All CRUD checks passed');
  await knex.destroy().catch(() => {});
  process.exit(failed ? 1 : 0);
})();
