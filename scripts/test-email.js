// Exercise both email transports with synthetic messages in memory.
const assert = require('node:assert/strict');
const { test } = require('node:test');

process.env.NODE_ENV = 'test';
for (const key of ['DATABASE_URL', 'RDS_HOSTNAME', 'LOCAL_DB_DIR', 'EMAIL_PROVIDER', 'MAIL_REPLY_TO', 'PUBLIC_SITE_URL']) {
  delete process.env[key];
}
process.env.SMTP_HOST = 'smtp.example.test';
process.env.MAIL_FROM = 'sender@example.test';

const nodemailer = require('nodemailer');
const { SESv2Client } = require('@aws-sdk/client-sesv2');
const { knex, ready } = require('../src/db');
const { publishedPages } = require('../src/site-content');

test('sends branded HTML, plain text and the correct reply address through SMTP and SES', async t => {
  t.after(() => knex.destroy());
  const smtp = t.mock.fn(async mail => ({ accepted: [mail.to] }));
  const ses = t.mock.method(SESv2Client.prototype, 'send', async () => ({ MessageId: 'test-message' }));
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: smtp }));
  const { sendEmail } = require('../src/services');

  await ready();
  const message = {
    to: 'recipient@example.test',
    subject: 'A reply from SR&C',
    text: 'Hi, <visitor>!\nThe next line.\n\nThanks for your message.',
  };
  assert.equal(await knex.transaction(trx => sendEmail(message, trx)), true);
  const [reply] = smtp.mock.calls[0].arguments;
  assert.equal(reply.from, 'Solomon Rise & Care <sender@example.test>');
  assert.equal(reply.replyTo, 'solomonriseandcare@gmail.com');
  assert.match(reply.html, /src="https:\/\/solomonrise\.3-05\.is404\.net\/img\/srca-logo-email\.png" width="340"/);
  assert.match(reply.html, /Hi, &lt;visitor&gt;!<br>The next line\./);
  assert.match(reply.html, /PO Box 739, Honiara, Solomon Islands/);
  assert.match(reply.html, /href="mailto:solomonriseandcare@gmail\.com"/);
  assert.ok(reply.text.includes(message.text));
  assert.match(reply.text, /https:\/\/solomonrise\.3-05\.is404\.net\/contact/);

  const [contact] = await publishedPages(knex, 'contact');
  const publishedContact = knex('page_versions').where({ page_slug: 'contact', status: 'published' });
  await publishedContact.clone().update({ body: JSON.stringify({ ...contact, email: 'team@example.test' }) });
  assert.equal(await sendEmail(message), true);
  assert.equal(smtp.mock.calls[1].arguments[0].replyTo, 'team@example.test');
  assert.equal(await sendEmail({ ...message, replyTo: '"visitor"@example.test' }), true);
  assert.equal(smtp.mock.calls[2].arguments[0].replyTo, '"visitor"@example.test');

  process.env.EMAIL_PROVIDER = 'ses';
  process.env.MAIL_REPLY_TO = 'help@example.test';
  process.env.PUBLIC_SITE_URL = 'https://preview.example.test';
  await publishedContact.clone().update({ body: 'invalid JSON' });
  const verificationEmail = {
    to: 'staff@example.test',
    subject: 'Your SR&C verification code',
    text: 'Enter this code to finish signing in.',
    verification: { code: '042817', minutes: 10 },
  };
  assert.equal(await sendEmail(verificationEmail), true);
  const { input } = ses.mock.calls[0].arguments[0];
  assert.equal(input.FromEmailAddress, process.env.MAIL_FROM);
  assert.deepEqual(input.ReplyToAddresses, ['help@example.test']);
  const { Body } = input.Content.Simple;
  for (const version of [Body.Html, Body.Text]) {
    assert.equal(version.Charset, 'UTF-8');
    assert.match(version.Data, /042817/);
    assert.match(version.Data, /expires in 10 minutes/);
    assert.match(version.Data, /Never share your code/);
    assert.match(version.Data, /PO Box 739, Honiara, Solomon Islands/);
    assert.match(version.Data, /https:\/\/preview\.example\.test\/contact/);
  }

  t.mock.method(require('ejs'), 'renderFile', async () => { throw new Error('Template unavailable'); });
  assert.equal(await sendEmail(verificationEmail), true);
  const fallback = ses.mock.calls[1].arguments[0].input.Content.Simple.Body;
  assert.equal(fallback.Html, undefined);
  assert.equal(fallback.Text.Data, Body.Text.Data);
});
