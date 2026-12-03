// Inquiry suggestions use fixed signals extracted locally. Free text stays in the CRM.
const { BedrockRuntimeClient, ConverseCommand } = require('@aws-sdk/client-bedrock-runtime');

const TYPES = ['donor', 'funder', 'university', 'business', 'volunteer', 'other'];
const PILLARS = ['education', 'basic-needs', 'jobs'];
const VALUES = ['low', 'medium', 'high'];
const RANGES = ['Under $1k', '$1k to $5k', '$5k to $25k', '$25k to $50k', 'Over $50k'];
const TRIAGE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['type', 'pillars', 'spam', 'value', 'draft'],
  properties: {
    type: { type: 'string', enum: TYPES },
    pillars: { type: 'array', items: { type: 'string', enum: PILLARS } },
    spam: { type: 'boolean' },
    value: { type: 'string', enum: VALUES },
    draft: { type: 'string' },
  },
};
const REPLY_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['draft'],
  properties: { draft: { type: 'string' } },
};
const SIGNALS = {
  funding: /\b(grants?|foundations?|governance|institutional funding|funding proposals?)\b/i,
  study: /\b(universit\w*|capstone|student teams?|research project|course credit)\b/i,
  commercial: /\b(business partner|supplier|corporate|wholesale|business partnership|retailer|bulk order)\b/i,
  volunteering: /\b(volunteer\w*|mentors?|mentoring|my time|offer my skills)\b/i,
  donating: /\b(donat\w*|gift|give|contribut\w*)\b/i,
  education: /\b(schools?|schooling|tuition|fees|scholarships?|classrooms?|uniforms?|literacy|education)\b/i,
  water: /\b(water|rainwater|sanitation|wells?|filtration|shelter|housing|basic needs)\b/i,
  employment: /\b(jobs?|employment|employ\w*|livelihoods?|workforce|training for work)\b/i,
  logistics: /\b(delivery|ship\w*|transport|supplies|equipment)\b/i,
  spam: /\b(backlinks?|casino|viagra|crypto ?airdrop|seo services|loan offer|buy followers|paid traffic)\b|https?:\/\/\S+\s+https?:\/\//i,
};

function inquirySignals(message) {
  return Object.keys(SIGNALS).filter(key => SIGNALS[key].test(String(message || '')));
}

function ruleDraft(type, signals) {
  const lines = {
    funder: 'Thank you for your interest in funding our work. Our reports and governance documents are on the Accountability page. Could we set up a call about your funding priorities?',
    donor: 'Thank you for wanting to support our work in the Solomon Islands. Which projects or areas of work would you like to learn more about?',
    university: 'Thank you for reaching out. Could you share your team’s interests and timeline so we can explore a fit with our university projects?',
    business: 'Thank you for getting in touch. Could you share a few details about what your organization would like to offer or explore?',
    volunteer: 'Thank you for offering your time. Could you tell us about the skills you’d like to share and when you’re available?',
    other: 'Thank you for contacting Solomon Rise & Care. We appreciate your message and would be glad to discuss how we can help.',
  };
  const followUp = signals.includes('logistics') ? '\n\nIf you already have a delivery timeline in mind, please include it.' : '';
  return `Hello,\n\n${lines[type]}${followUp}\n\nKind regards,\nSolomon Rise & Care`;
}

function safeInquiry(inquiry) {
  const range = String(inquiry.giving_range || '').trim();
  return {
    selectedType: TYPES.includes(inquiry.inquiry_type) ? inquiry.inquiry_type : 'other',
    selectedPillars: PILLARS.filter(slug => (inquiry.pillars || []).includes(slug)),
    givingRange: RANGES.includes(range) ? range : null,
    signals: inquirySignals(inquiry.message),
  };
}

function rulesFromSignals({ selectedType, selectedPillars, givingRange, signals }) {
  const has = signal => signals.includes(signal);
  const type = has('funding') ? 'funder'
    : has('study') ? 'university'
    : has('commercial') ? 'business'
    : has('volunteering') ? 'volunteer'
    : has('donating') ? 'donor'
    : selectedType;
  const pillars = PILLARS.filter(slug => selectedPillars.includes(slug) ||
    (slug === 'education' && has('education')) || (slug === 'basic-needs' && has('water')) ||
    (slug === 'jobs' && has('employment')));
  const value = has('spam') ? 'low' : type === 'funder' || /(?:25|50|100)k/i.test(givingRange || '') ? 'high'
    : ['university', 'business', 'volunteer'].includes(type) || has('donating') ? 'medium' : 'low';
  return { type, pillars, isSpam: has('spam'), value, draft: ruleDraft(type, signals), source: 'rules' };
}

// Owner selection stays in the app and is resolved against actual eligible staff records.
function ownerRole(type) {
  return ['donor', 'funder'].includes(type) ? 'admin' : 'editor';
}

function aiProvider() {
  if (process.env.AI_PROVIDER === 'bedrock') return 'bedrock';
  if ((!process.env.AI_PROVIDER || process.env.AI_PROVIDER === 'claude') && process.env.AI_API_KEY) return 'claude';
  return null;
}

let bedrock;
async function bedrockJson({ system, input, schema, maxTokens }) {
  bedrock ||= new BedrockRuntimeClient({ region: process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1', maxAttempts: 2 });
  const result = await bedrock.send(new ConverseCommand({
    modelId: process.env.BEDROCK_MODEL_ID || 'amazon.nova-micro-v1:0',
    system: [{ text: system }],
    messages: [{ role: 'user', content: [{ text: JSON.stringify(input) }] }],
    inferenceConfig: { maxTokens, temperature: 0 },
    // This tool is only a response format. The app never executes model tool calls.
    toolConfig: {
      tools: [{ toolSpec: { name: 'submit_result', description: 'Return the final result.', inputSchema: { json: schema } } }],
      toolChoice: { tool: { name: 'submit_result' } },
    },
  }), { abortSignal: AbortSignal.timeout(8000) });
  const data = result.output?.message?.content?.find(block => block.toolUse?.name === 'submit_result')?.toolUse.input;
  return result.stopReason === 'tool_use' && data ? { data, source: 'bedrock', usage: result.usage } : null;
}

async function claudeJson({ system, input, maxTokens, fetchImpl }) {
  const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.AI_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: process.env.AI_MODEL || 'claude-haiku-4-5',
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: JSON.stringify(input) }],
    }),
  });
  if (!res.ok) return null;
  const response = await res.json();
  const content = response.content?.find(block => block.type === 'text')?.text;
  if (response.stop_reason === 'max_tokens' || typeof content !== 'string') return null;
  return {
    data: JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')),
    source: 'claude',
    usage: { inputTokens: response.usage?.input_tokens, outputTokens: response.usage?.output_tokens },
  };
}

async function generateJson({ system, input, schema, maxTokens = 450, fetchImpl = globalThis.fetch }) {
  try {
    const source = aiProvider();
    if (source === 'bedrock') return await bedrockJson({ system, input, schema, maxTokens });
    if (source === 'claude') return await claudeJson({ system, input, maxTokens, fetchImpl });
    return null;
  } catch {
    // Avoid logging provider errors or their bodies, which may contain request details.
    return null;
  }
}

function validReply(draft) {
  return typeof draft === 'string' && draft.trim().length >= 20 && draft.length <= 1800 &&
    !/https?:\/\/|\b(?:intake signals?|selected type|classification|guarantee|approved your funding)\b/i.test(draft);
}

function validTriage(result) {
  return result && TYPES.includes(result.type) && Array.isArray(result.pillars) &&
    result.pillars.length <= PILLARS.length && result.pillars.every(slug => PILLARS.includes(slug)) &&
    typeof result.spam === 'boolean' && VALUES.includes(result.value) && typeof result.draft === 'string' &&
    result.draft.trim().length >= 20 && result.draft.length <= 1800;
}

// Test candidate model classifications on labeled examples without putting them in the staff queue.
async function modelTriage(inquiry) {
  const input = safeInquiry(inquiry);
  const fallback = rulesFromSignals(input);
  const response = await generateJson({
    schema: TRIAGE_SCHEMA,
    system: [
      'Classify a Solomon Rise & Care inquiry from the submitted choices and fixed signals. Return type, pillars, spam, value, and a short first-reply draft.',
      'Selected type is a starting point. Study usually means a university or student team, funding means an institutional funder, commercial means an organization offering business support, volunteering means a person offering time, and donating means a personal gift. Preserve a plausible selected type when the evidence is mixed. Infer education from education, basic-needs from water, and jobs from employment. Selected pillars are additional evidence.',
      'Flag possible spam when spam is present. Use high value for clear institutional funding or a major gift, medium for other concrete offers, and low for general questions or suspected spam.',
      'The reply should thank the person and ask a neutral follow-up suited to the suggested type. Avoid references to labels, signals, intake choices, names, links, exact facts, or commitments.',
    ].join('\n'),
    input,
  });
  const result = response?.data;
  if (!validTriage(result)) return fallback;
  return {
    type: result.type,
    pillars: PILLARS.filter(slug => result.pillars.includes(slug)),
    isSpam: result.spam,
    value: result.value,
    draft: result.draft.trim(),
    source: response.source,
    usage: response.usage,
  };
}

async function aiTriage(inquiry) {
  const input = safeInquiry(inquiry);
  const triage = rulesFromSignals(input);
  // The rules beat both tested models on classification. Use the provider for wording only.
  const response = triage.isSpam ? null : await generateJson({
    schema: REPLY_SCHEMA,
    maxTokens: 260,
    system: 'Rewrite the standard reply on behalf of Solomon Rise & Care in a warm, concise tone. Keep its specific follow-up question and use the work areas as background. Avoid invented details, names, links, commitments, and references to intake choices or classification. Return a JSON object with the draft field.',
    input: { type: triage.type, pillars: triage.pillars, standardReply: triage.draft },
  });
  if (!validReply(response?.data?.draft)) return { ...triage, replySource: 'rules' };
  return { ...triage, draft: response.data.draft.trim(), replySource: response.source, replyUsage: response.usage };
}

module.exports = { aiTriage, modelTriage, ruleTriage: inquiry => rulesFromSignals(safeInquiry(inquiry)), ownerRole, aiProvider, generateJson, TYPES, VALUES, RANGES };
