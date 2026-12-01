// Email and the external weather API.
const nodemailer = require('nodemailer');

// Email: send through Amazon SES (SMTP) from SRCA's own domain, with SPF/DKIM/DMARC set up
// in DNS so messages don't land in spam. Without SMTP settings, emails are printed to the log.
let transport = null;
if (process.env.SMTP_HOST) {
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
}

async function sendEmail({ to, subject, text, replyTo }) {
  const from = process.env.MAIL_FROM || 'Solomon Rise & Care <hello@srca.org>';
  if (!transport) {
    console.log(`[email not sent: SMTP not configured] to=${to} subject="${subject}"`);
    return false;
  }
  try {
    const info = await transport.sendMail({ from, to, subject, text, ...(replyTo ? { replyTo } : {}) });
    return info.accepted.length > 0;
  } catch (err) {
    console.error('Email failed:', err.message); // a failed email must never break the form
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
