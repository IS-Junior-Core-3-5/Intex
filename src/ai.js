// AI inquiry triage and draft replies.
// Privacy rules: only the inquiry's own text, type and pillars are sent. Never beneficiary
// details or photos. Nothing AI writes is sent automatically: staff edit and send.
// If no API key is set, or the AI service is down, simple keyword rules are used instead,
// so the inbox keeps working.
const SPAM = /\b(viagra|casino|crypto ?airdrop|seo services|backlinks|loan offer|bitcoin)\b|https?:\/\/\S+\s+https?:\/\//i;

function ruleTriage({ inquiry_type, message, giving_range }) {
  const text = String(message || '');
  const isSpam = SPAM.test(text);
  let value = 'low';
  if (inquiry_type === 'funder' || /\$?(25k|50k|100k)|grant/i.test(`${giving_range} ${text}`)) value = 'high';
  else if (['university', 'business'].includes(inquiry_type) || /partner|donat/i.test(text)) value = 'medium';
  // Suggested owner by type: funders to the director, universities/businesses to programs.
  const ownerByType = { funder: 1, donor: 1, university: 2, business: 2, volunteer: 3, other: 3 };
  return { isSpam, value, ownerId: ownerByType[inquiry_type] || 1, draft: ruleDraft(inquiry_type), source: 'rules' };
}

function ruleDraft(type) {
  const lines = {
    funder: 'Thank you for your interest in funding our work. Our annual report and governance documents are on our Accountability page. Could we set up a call to talk about your priorities?',
    donor: 'Thank you for wanting to support families in the Solomon Islands. I will send you details on how your gift is used and how to give.',
    university: 'Thank you for reaching out. Our university project board lists open problems for student teams. Could we set up a short call about fit and timing?',
    business: 'Thank you for your offer. Could you share a few more details so our team can see how it fits our work?',
    volunteer: 'Thank you for offering your time. I will share the ways volunteers and mentors currently help.',
  };
  return `Hi,\n\n${lines[type] || 'Thank you for contacting Solomon Rise & Care. A member of our team will reply soon.'}\n\nKind regards,\nSolomon Rise & Care`;
}

// Optional: Claude API (Anthropic). Set AI_API_KEY in Elastic Beanstalk to turn it on.
async function aiTriage(inquiry) {
  const fallback = ruleTriage(inquiry);
  if (!process.env.AI_API_KEY) return fallback;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.AI_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: process.env.AI_MODEL || 'claude-haiku-4-5',
        max_tokens: 400,
        messages: [{
          role: 'user',
          content: `You help a small Solomon Islands charity triage website inquiries. Reply with JSON only: {"spam":bool,"value":"high|medium|low","draft":"short friendly first reply, no promises of money"}.\nType: ${inquiry.inquiry_type}\nGiving range: ${inquiry.giving_range || 'n/a'}\nMessage: ${String(inquiry.message).slice(0, 2000)}`,
        }],
      }),
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`AI service ${res.status}`);
    const data = await res.json();
    const parsed = JSON.parse(data.content[0].text.match(/\{[\s\S]*\}/)[0]);
    return {
      isSpam: Boolean(parsed.spam),
      value: ['high', 'medium', 'low'].includes(parsed.value) ? parsed.value : fallback.value,
      ownerId: fallback.ownerId,
      draft: String(parsed.draft || fallback.draft).slice(0, 2000),
      source: 'ai',
    };
  } catch (err) {
    console.warn('AI triage unavailable, using rules:', err.message);
    return fallback;
  }
}

module.exports = { aiTriage, ruleTriage };
