// End-to-end test via the real Express routes, session, two-step sign-in, EJS and PGlite.
// Claude and SMTP are simulated. --bedrock-live also exercises the live AWS model with fictional data.
const assert = require('node:assert/strict');
process.env.NODE_ENV = 'test';
process.env.PORT = '0';
for (const key of ['RDS_HOSTNAME', 'DATABASE_URL', 'LOCAL_DB_DIR', 'SMTP_HOST', 'AI_API_KEY', 'AI_PROVIDER']) delete process.env[key];

const { knex, runMigrations } = require('../src/db');
const services = require('../src/services');
const mail = [];
let mailReady = false;
services.sendEmail = async message => {
  mail.push(message);
  return mailReady && message.subject === 'Reply from Solomon Rise & Care';
};
services.fieldWeather = async () => null;

const realFetch = globalThis.fetch;
const modelRequests = [];
let mockProvider = () => new Response(null, { status: 503 });
globalThis.fetch = async (url, options) => {
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  const body = JSON.parse(options.body);
  modelRequests.push(JSON.parse(body.messages[0].content));
  return mockProvider();
};

const app = require('../index');
const listen = app.listen.bind(app);
let server;
const ready = new Promise((resolve, reject) => {
  app.listen = (...args) => {
    server = listen(...args);
    server.once('listening', () => resolve(`http://127.0.0.1:${server.address().port}`));
    server.once('error', reject);
    return server;
  };
});

function browser(base) {
  const cookies = new Map();
  let csrf = '';
  async function visit(path, fields, includeToken = true) {
    const headers = { cookie: [...cookies.values()].join('; ') };
    const options = { redirect: 'manual', headers };
    if (fields) {
      const body = new URLSearchParams();
      if (includeToken) body.set('_csrf', csrf);
      for (const [key, value] of Object.entries(fields)) {
        for (const item of [value].flat()) body.append(key, item);
      }
      Object.assign(options, { method: 'POST', body });
    }
    const res = await realFetch(base + path, options);
    for (const cookie of res.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      cookies.set(pair.split('=')[0], pair);
    }
    const html = await res.text();
    csrf = html.match(/name="_csrf" value="([^"]+)"/)?.[1] || csrf;
    return { status: res.status, html, location: res.headers.get('location') };
  }
  async function signIn(email) {
    await visit('/admin/login');
    const password = await visit('/admin/login', { email, password: 'ChangeMe!2026' });
    assert.equal(password.location, '/admin/verify');
    const codePage = await visit('/admin/verify');
    const code = codePage.html.match(/the code is <b>(\d{6})<\/b>/)?.[1];
    assert.ok(code);
    assert.equal((await visit('/admin/verify', { code })).status, 302);
    await visit('/admin/inquiries');
  }
  return { visit, signIn };
}

function providerJson(value) {
  return Response.json({ content: [{ type: 'text', text: JSON.stringify(value) }] });
}

const donor = '/admin/donor-updates';
const reportingPeriod = { start: '2026-10-01', end: '2026-11-30' };
const story = {
  story_id: '1', story_theme: 'water', story_excerpt: 'Local volunteers help care for the community water station.', screened: 'yes',
};

function donorApproval(page) {
  const id = page.html.match(/name="draft_id" value="([^"]+)"/)?.[1];
  assert.ok(id, 'Draft ID should be rendered for approval');
  return { draft_id: id, subject: 'Field work update', opening: 'Thanks for helping our projects serve local communities.', reviewed: 'yes' };
}

async function run() {
  const base = await ready;
  const visitor = browser(base);
  const editor = browser(base);
  const signedOut = browser(base);
  assert.equal((await visitor.visit(donor)).location, '/admin/login');

  const priorInquiries = await knex('inquiries').count('* as total').first();
  await knex.raw('ALTER TABLE inquiries DROP COLUMN ai_spam, DROP COLUMN spam_reviewed, DROP COLUMN ai_inquiry_type, DROP COLUMN ai_pillar_slugs, DROP COLUMN ai_source, DROP COLUMN reply_source, DROP COLUMN staff_value');
  await runMigrations();
  await runMigrations();
  assert.deepEqual(await knex('inquiries').count('* as total').first(), priorInquiries);
  assert.ok(Object.hasOwn(await knex('inquiries').first(), 'ai_inquiry_type'));
  console.log('PASS existing schema migrates twice without losing inquiries');

  await Promise.all([editor.signIn('editor@srca.org'), signedOut.visit('/admin/login')]);
  assert.equal((await signedOut.visit(donor)).location, '/admin/login');
  assert.equal((await signedOut.visit(donor + '/generate', reportingPeriod)).location, '/admin/login');
  assert.equal((await signedOut.visit(donor + '/entries/1')).location, '/admin/login');
  assert.equal((await editor.visit(donor + '/generate', reportingPeriod, false)).status, 403);

  await visitor.visit('/get-involved');
  process.env.AI_API_KEY = 'synthetic-key-for-local-mock';
  mockProvider = () => providerJson({
    draft: 'Thanks for contacting us. Please tell us when your student team is available.',
  });
  const inquiry = {
    inquiry_type: 'other', full_name: 'Fixture Contact', email: 'fixture-contact@example.test', country: 'Solomon Islands',
    pillars: '1', support: 'student projects', consent: 'yes',
    message: 'Our university team wants to help with water access. Beneficiary: Sample Person, private-name@example.test, +677 1234567.',
  };
  const intake = await visitor.visit('/get-involved', inquiry);
  assert.equal(intake.location, '/thanks?kind=inquiry');
  const { standardReply, ...providerFields } = modelRequests[0];
  assert.deepEqual(providerFields, { type: 'university', pillars: ['education', 'basic-needs'] });
  assert.match(standardReply, /share your team’s interests and timeline/);
  assert.doesNotMatch(JSON.stringify(modelRequests[0]), /Sample Person|private-name|677 1234567/);
  const stored = await knex('inquiries as i').join('contacts as c', 'c.contact_id', 'i.contact_id').where('c.email', inquiry.email).first('i.*');
  assert.equal(stored.ai_source, 'rules');
  assert.equal(stored.reply_source, 'claude');
  assert.equal(stored.ai_inquiry_type, 'university');
  assert.deepEqual(stored.ai_pillar_slugs, ['education', 'basic-needs']);
  assert.equal(stored.ai_spam, false);
  assert.equal(stored.is_spam, false);
  assert.equal(stored.ai_value, 'medium');
  assert.equal((await knex('staff_users').where('user_id', stored.ai_owner_user_id).first('role')).role, 'editor');
  assert.ok(mail.some(m => m.to === inquiry.email && m.subject === 'We received your message'));
  assert.ok(!mail.some(m => m.to === inquiry.email && m.subject === 'Reply from Solomon Rise & Care'));
  const inbox = '/admin/inquiries/' + stored.inquiry_id;
  assert.match((await editor.visit(inbox)).html, /Suggestions from intake rules[\s\S]+Drafted with Claude[\s\S]+student team is available/);
  assert.equal((await signedOut.visit(inbox + '/update', { inquiry_type: 'business' })).location, '/admin/login');
  console.log('PASS rule triage and provider drafts use safe input and send only a fixed acknowledgment to the submitter');

  const contactEmail = 'general-contact-ai@example.test';
  const contactMessage = 'Could you tell me more about your programs?';
  await visitor.visit('/contact');
  mockProvider = () => providerJson({
    draft: 'Thank you for reaching out. Please let us know what information would be helpful.',
  });
  const contactResponse = await visitor.visit('/contact', {
    name: 'General Contact Fixture',
    email: contactEmail,
    message: contactMessage,
    consent: 'yes',
    form_extra_trap: '',
  });
  assert.match(contactResponse.location, /^\/thanks\?kind=contact(?:&notification=failed)?$/);
  const general = await knex('inquiries as i').join('contacts as c', 'c.contact_id', 'i.contact_id')
    .where('c.email', contactEmail).first('i.*');
  assert.equal(general.inquiry_type, 'general');
  assert.equal(general.reply_source, 'claude');
  assert.equal(general.ai_draft_reply, 'Thank you for reaching out. Please let us know what information would be helpful.');
  assert.ok(!JSON.stringify(modelRequests.at(-1)).includes(contactMessage));
  assert.match(modelRequests.at(-1).standardReply, /Thank you for contacting Solomon Rise & Care/);
  const generalDetail = await editor.visit(`/admin/inquiries/${general.inquiry_id}`);
  assert.match(generalDetail.html, /Drafted with Claude/);
  assert.match(generalDetail.html, /Thank you for reaching out\. Please let us know what information would be helpful\./);
  assert.ok(!mail.some(message => message.to === contactEmail && message.subject === 'Reply from Solomon Rise & Care'));
  console.log('PASS Contact Us stores a provider-drafted reply for staff review without sending it automatically');

  const admin = await knex('staff_users').where('role', 'admin').first('user_id');
  assert.equal((await editor.visit(inbox + '/update', {
    inquiry_type: 'business', edit_pillars: 'yes', pillars: '3', staff_value: 'high', owner: admin.user_id, status: 'New',
  })).status, 302);
  const after = await knex('inquiries').where('inquiry_id', stored.inquiry_id).first();
  assert.equal(after.inquiry_type, 'business');
  assert.equal(after.staff_value, 'high');
  assert.equal(after.ai_value, 'medium');
  const changes = await knex('ai_overrides').where('inquiry_id', stored.inquiry_id).orderBy('field_name');
  assert.deepEqual(changes.map(x => [x.field_name, x.staff_value]), [
    ['owner', String(admin.user_id)], ['pillar', 'jobs'], ['type', 'business'], ['value', 'high'],
  ]);
  assert.deepEqual(await knex('inquiry_pillars').where('inquiry_id', stored.inquiry_id).pluck('pillar_id'), [3]);
  const apiCallCount = modelRequests.length;
  const flagged = { ...inquiry, full_name: 'Legitimate Test Contact', email: 'flagged@example.test', message: 'Our university is researching misleading SEO services to help local businesses.' };
  assert.equal((await visitor.visit('/get-involved', flagged)).status, 302);
  assert.equal(modelRequests.length, apiCallCount);
  const flaggedRecord = await knex('inquiries as i').join('contacts as c', 'c.contact_id', 'i.contact_id').where('c.email', flagged.email).first('i.*');
  assert.equal(flaggedRecord.is_spam, false);
  assert.equal(flaggedRecord.ai_spam, true);
  assert.match((await editor.visit('/admin/inquiries?tab=flagged')).html, /Legitimate Test Contact/);
  assert.ok(mail.some(m => m.to === flagged.email && m.subject === 'We received your message'));
  assert.equal((await editor.visit(`/admin/inquiries/${flaggedRecord.inquiry_id}/spam`, { spam: 'yes', decision: 'legitimate' })).status, 302);
  assert.ok(await knex('ai_overrides').where({ inquiry_id: flaggedRecord.inquiry_id, field_name: 'spam', staff_value: 'false' }).first());
  assert.ok(!(await editor.visit('/admin/inquiries?tab=flagged')).html.includes('Legitimate Test Contact'));
  console.log('PASS editors override type, pillar, value, owner and spam with audit records');

  const replyPath = inbox + '/reply';
  const editedReply = 'Thank you. Please send your proposed partnership schedule.';
  const replyFields = { reply: editedReply, reviewed: 'yes', initial_reply: 'yes' };
  assert.equal((await signedOut.visit(replyPath, { reply: editedReply, reviewed: 'yes' })).location, '/admin/login');
  assert.equal((await editor.visit(replyPath, { reply: editedReply })).status, 302);
  assert.ok(!mail.some(m => m.subject === 'Reply from Solomon Rise & Care'));
  assert.equal((await editor.visit(replyPath, replyFields)).status, 302);
  assert.equal((await knex('inquiries').where('inquiry_id', stored.inquiry_id).first('first_response_at')).first_response_at, null);
  assert.match((await editor.visit(inbox)).html, /Could not send the email[\s\S]+proposed partnership schedule/);
  mailReady = true;
  assert.equal((await editor.visit(replyPath, replyFields)).status, 302);
  assert.ok((await knex('inquiries').where('inquiry_id', stored.inquiry_id).first('first_response_at')).first_response_at);
  assert.ok(await knex('ai_overrides').where({ inquiry_id: stored.inquiry_id, field_name: 'draft_reply', staff_value: 'edited' }).first());
  assert.equal(mail.filter(m => m.subject === 'Reply from Solomon Rise & Care').at(-1).text, editedReply);
  const sentCount = mail.length;
  assert.equal((await editor.visit(replyPath, replyFields)).status, 302);
  assert.equal(mail.length, sentCount);
  assert.match((await editor.visit(inbox)).html, /A first reply was already sent/);
  console.log('PASS edited replies require staff approval and preserve the draft on delivery failure');

  mockProvider = () => providerJson({ draft: 5 });
  assert.equal((await visitor.visit('/get-involved', {
    ...inquiry, email: 'rules-fallback@example.test', message: 'I would like to volunteer with your education work.',
  })).status, 302);
  const fallback = await knex('inquiries as i').join('contacts as c', 'c.contact_id', 'i.contact_id')
    .where('c.email', 'rules-fallback@example.test').first('i.ai_source', 'i.reply_source', 'i.ai_inquiry_type', 'i.inquiry_id');
  assert.equal(fallback.ai_source, 'rules');
  assert.equal(fallback.reply_source, 'rules');
  assert.equal(fallback.ai_inquiry_type, 'volunteer');
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal((await editor.visit(`/admin/inquiries/${fallback.inquiry_id}/update`, { inquiry_type: 'other' })).status, 302);
  }
  const decisions = await knex('ai_overrides').where({ inquiry_id: fallback.inquiry_id, field_name: 'type' }).pluck('staff_value');
  assert.deepEqual(decisions, ['other'], 'Confirming the original type over the suggestion is logged once');
  console.log('PASS an invalid provider reply falls back to the rule-selected template');

  assert.equal((await editor.visit(donor + '/generate', { start: '2026-02-30', end: '2026-03-01' })).status, 422);
  assert.equal((await editor.visit(donor + '/generate', { ...reportingPeriod, ...story, screened: 'no' })).status, 422);
  mockProvider = () => providerJson({ subject: 'Field updates for our supporters', opening: 'Thank you for supporting the work of local teams across the Solomon Islands.' });
  assert.equal((await editor.visit(donor + '/generate', { ...reportingPeriod, ...story })).location, donor);
  const draft = await editor.visit(donor);
  assert.equal(draft.status, 200);
  assert.match(draft.html, /Opening drafted with Claude/);
  assert.match(draft.html, /Local volunteers help care for the community water station/);
  assert.match((await editor.visit(donor + '/stories/1')).html, /the village water committee/i);
  assert.equal((await signedOut.visit(donor + '/stories/1')).location, '/admin/login');
  assert.ok(!draft.html.includes('Approved donor update'));
  assert.match(draft.html, /href="\/admin\/donor-updates\/entries\/1"[^>]*>46 people served/);
  assert.match(draft.html, /href="\/admin\/donor-updates\/entries\/8"[^>]*>4 employees reported/);
  assert.ok(!draft.html.includes(donor + '/entries/10'));
  assert.deepEqual(modelRequests.at(-1), { pillars: ['basic-needs', 'jobs'], metrics: ['people served', 'employees reported'], storyTheme: 'Clean water' });
  const source = await editor.visit(donor + '/entries/1');
  assert.match(source.html, /Approved field entry[\s\S]+46 people served/);
  assert.ok(!source.html.includes('Opening day'));
  assert.equal((await editor.visit(donor + '/entries/10')).status, 404);
  assert.equal((await editor.visit(donor + '/approve', { ...donorApproval(draft), subject: '999 people served' })).status, 422);
  assert.equal((await editor.visit(donor + '/approve', { ...donorApproval(draft), reviewed: 'no' })).status, 422);
  assert.equal((await signedOut.visit(donor + '/approve', donorApproval(draft))).location, '/admin/login');
  assert.equal((await editor.visit(donor + '/approve', donorApproval(draft))).location, donor);
  assert.match((await editor.visit(donor)).html, /Approved donor update[\s\S]+Field work update/);
  assert.ok(await knex('audit_log').where({ entity_id: donorApproval(draft).draft_id, action: 'approve_donor_update' }).first());
  await knex('consents').where('consent_id', 1).update({ withdrawn_at: knex.fn.now() });
  const invalidated = await editor.visit(donor);
  assert.match(invalidated.html, /The source records changed/);
  assert.ok(!invalidated.html.includes(story.story_excerpt));
  assert.equal((await editor.visit(donor + '/stories/1')).status, 404);
  assert.equal((await editor.visit(donor + '/generate', { ...reportingPeriod, ...story })).status, 422);
  console.log('PASS donor draft cites approved figures and hides the story when consent is withdrawn');

  mockProvider = () => new Response(null, { status: 503 });
  assert.equal((await editor.visit(donor + '/generate', reportingPeriod)).status, 302);
  const template = await editor.visit(donor);
  assert.match(template.html, /Opening supplied by the standard template/);
  await knex('entry_metrics').where('entry_id', 1).update({ people_served: 55 });
  assert.equal((await editor.visit(donor + '/approve', donorApproval(template))).status, 409);
  delete process.env.AI_API_KEY;
  assert.equal((await editor.visit(donor + '/generate', reportingPeriod)).status, 302);
  assert.match((await editor.visit(donor)).html, /55 people served/);
  assert.equal((await editor.visit(donor + '/generate', { start: '2030-01-01', end: '2030-01-31' })).status, 422);
  console.log('PASS donor draft handles outages, changed source figures and empty periods');

  if (process.argv.includes('--bedrock-live')) {
    process.env.AI_PROVIDER = 'bedrock';
    const email = 'live-provider-fixture@example.test';
    assert.equal((await visitor.visit('/get-involved', { ...inquiry, email })).status, 302);
    const live = await knex('inquiries as i').join('contacts as c', 'c.contact_id', 'i.contact_id')
      .where('c.email', email).first('i.inquiry_id', 'i.reply_source');
    assert.equal(live.reply_source, 'bedrock');
    assert.match((await editor.visit('/admin/inquiries/' + live.inquiry_id)).html, /Drafted with Amazon Bedrock/);
    const bedrockPeriod = { start: '2026-10-01', end: '2026-10-31' };
    assert.equal((await editor.visit(donor + '/generate', bedrockPeriod)).status, 302);
    const liveDraft = await editor.visit(donor);
    assert.match(liveDraft.html, /Opening drafted with Amazon Bedrock/);
    assert.match(liveDraft.html, /55 people served/);
    assert.equal((await editor.visit(donor + '/approve', donorApproval(liveDraft))).status, 302);
    assert.match((await editor.visit(donor)).html, /Approved donor update/);
    console.log('PASS actual Bedrock first reply stored in CRM and official donor draft generated and approved');
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  await knex.destroy();
});
