// Shared email rendering helpers keep staff messages consistent with site templates.
const path = require('node:path');
const ejs = require('ejs');
const { publishedPages, sections } = require('./site-content');

const template = path.join(__dirname, '../views/email/message.ejs');
const defaultSite = 'https://solomonrise.3-05.is404.net';
const organization = 'Solomon Rise & Care Association';

function siteOrigin() {
  try {
    const url = new URL(process.env.PUBLIC_SITE_URL);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.origin;
  } catch {
    // The documented public site also serves as the default for local mail.
  }
  return defaultSite;
}

function mailbox(value) {
  const address = value?.trim();
  return /^[^\s@<>,:;"]+@[a-z0-9.-]+\.[a-z0-9-]+$/i.test(address) ? address : '';
}

async function emailContact(db) {
  try {
    const [published] = await publishedPages(db, 'contact');
    if (typeof published.email === 'string') return published;
  } catch (error) {
    // An invalid published page should not interrupt sign-in or inquiry email.
    if (!(error instanceof SyntaxError)) throw error;
  }
  return sections.contact.fields;
}

async function emailContent({ subject, text, replyTo, verification, action }, db) {
  const contact = await emailContact(db);
  const supportEmail = mailbox(process.env.MAIL_REPLY_TO) || mailbox(contact.email);
  const responseAddress = replyTo || supportEmail;
  const origin = siteOrigin();
  const contactUrl = new URL('/contact', origin).href;
  const actionUrl = action && new URL(action.path, origin).href;
  const details = [contact.footerDescription, contact.postalAddress].filter(Boolean);
  const replyHint = supportEmail && !replyTo ? 'You can reply to this email to reach our team.' : '';
  const codeNote = verification
    ? `This code expires in ${verification.minutes} minutes. If you didn’t request it, you can ignore this email. Never share your code.`
    : '';

  const view = {
    subject, organization, details, contactUrl, supportEmail, replyHint, verification, codeNote,
    phone: contact.phone,
    phoneHref: contact.phone.replace(/[^+0-9]/g, ''),
    emailHref: supportEmail && `mailto:${encodeURIComponent(supportEmail).replace('%40', '@')}`,
    logoUrl: new URL('/img/srca-logo-email.png', origin).href,
    paragraphs: text.split(/\r?\n[ \t]*\r?\n/).map(paragraph => paragraph.split(/\r?\n/)),
    action: action && { url: actionUrl, label: action.label },
  };
  let html;
  try {
    html = await ejs.renderFile(template, view, { cache: true });
  } catch (error) {
    console.error('Email layout unavailable:', error.name);
  }
  const footer = [organization, ...details, supportEmail, contact.phone, contactUrl].filter(Boolean).join('\n');
  return {
    html,
    text: [text, verification?.code, codeNote, action && `${action.label}: ${actionUrl}`, replyHint, footer].filter(Boolean).join('\n\n'),
    replyTo: responseAddress,
  };
}

module.exports = { emailContent };
