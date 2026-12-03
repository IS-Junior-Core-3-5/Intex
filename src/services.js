// Email and the external weather API.
const nodemailer = require('nodemailer');
const { SESv2Client, SendEmailCommand } = require('@aws-sdk/client-sesv2');
const { knex } = require('./db');
const { emailContent } = require('./email-content');

// Email uses the Amazon SES API or a configured SMTP server.
let transport = null;
if (process.env.SMTP_HOST) {
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
}

let ses;
async function sendEmail(message, db = knex) {
  const { to, subject } = message;
  const useSes = process.env.EMAIL_PROVIDER === 'ses';
  const sender = process.env.MAIL_FROM?.trim();
  if (useSes && !sender) {
    console.error('SES email unavailable: configure a verified MAIL_FROM address.');
    return false;
  }
  if (!useSes && !transport) {
    console.log(`[email not sent: SMTP not configured] to=${to} subject="${subject}"`);
    return false;
  }
  try {
    const { html, text, replyTo } = await emailContent(message, db);
    if (useSes) {
      ses ||= new SESv2Client({ region: process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1', maxAttempts: 1 });
      const response = await ses.send(new SendEmailCommand({
        FromEmailAddress: sender,
        Destination: { ToAddresses: [to] },
        Content: { Simple: {
          Subject: { Data: subject, Charset: 'UTF-8' },
          Body: {
            Text: { Data: text, Charset: 'UTF-8' },
            ...(html ? { Html: { Data: html, Charset: 'UTF-8' } } : {}),
          },
        } },
        ...(replyTo ? { ReplyToAddresses: [replyTo] } : {}),
      }), { abortSignal: AbortSignal.timeout(8000) });
      return Boolean(response.MessageId);
    }
    const address = sender || 'hello@srca.org';
    const from = address.includes('<') ? address : `Solomon Rise & Care <${address}>`;
    const info = await transport.sendMail({ from, to, subject, html, text, ...(replyTo ? { replyTo } : {}) });
    return info.accepted.length > 0;
  } catch (err) {
    console.error('Email failed:', useSes ? err.name : err.message);
    return false;
  }
}

// External API (IS 403): Open-Meteo weather forecast for field travel. Free, no key.
// Cached for 30 minutes so we don't call it on every page load.
const PLACES = { Honiara: [-9.43, 159.95], Auki: [-8.77, 160.70], Gizo: [-8.10, 156.84] };
let cache = { at: 0, data: null };

async function fieldWeather() {
  if (cache.data && Date.now() - cache.at < 30 * 60 * 1000) return cache.data;
  try {
    const results = await Promise.all(Object.entries(PLACES).map(async ([name, [lat, lon]]) => {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=precipitation_probability_max,temperature_2m_max&timezone=Pacific%2FGuadalcanal&forecast_days=1`;
      const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
      const j = await r.json();
      return { name, rain: j.daily.precipitation_probability_max[0], temp: Math.round(j.daily.temperature_2m_max[0]) };
    }));
    cache = { at: Date.now(), data: results };
    return results;
  } catch (err) {
    return null; // the dashboard shows "Weather unavailable" instead of failing
  }
}

module.exports = { sendEmail, fieldWeather };
