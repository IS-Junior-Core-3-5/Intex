// Compares AI inquiry triage with the expected outcomes in the evaluation fixtures.
const assert = require('node:assert/strict');
const { aiTriage, modelTriage, ruleTriage, ownerRole, aiProvider } = require('../src/ai');
const { draftNarrative } = require('../src/donor-updates');
const fixtures = require('./ai-inquiry-fixtures');

const live = process.argv.includes('--provider');
const compare = process.argv.includes('--compare');
const showSamples = process.argv.includes('--samples');
const samePillars = (a, b) => [...a].sort().join(',') === [...b].sort().join(',');
const expectedRole = { donor: 'admin', funder: 'admin', university: 'editor', business: 'editor', volunteer: 'editor', other: 'editor' };

async function main() {
  assert.ok(fixtures.length >= 30, 'The course brief requires at least 30 inquiries');
  const provider = live ? aiProvider() : null;
  if (live && !provider) throw new Error('Configure AI_PROVIDER=bedrock with AWS credentials, or set AI_API_KEY for Claude.');
  const fields = { type: 0, pillars: 0, value: 0, spam: 0, owner: 0, draft: 0 };
  let falsePositives = 0;
  let missedSpam = 0;
  let fromProvider = 0;
  const usage = { input: 0, output: 0 };
  const misses = [];
  const results = [];
  const classify = ([inquiry_type, pillars, message, , , , , giving_range]) => {
    const input = { inquiry_type, pillars, message, giving_range };
    if (!live) return ruleTriage(input);
    return compare ? modelTriage(input) : aiTriage(input);
  };
  for (let i = 0; i < fixtures.length; i += 4) {
    results.push(...await Promise.all(fixtures.slice(i, i + 4).map(classify)));
  }
  for (const [i, row] of fixtures.entries()) {
    const [, , , type, pillars, value, spam] = row;
    const actual = results[i];
    const source = compare ? actual.source : actual.replySource;
    if (provider && source === provider) {
      fromProvider++;
      const tokens = compare ? actual.usage : actual.replyUsage;
      usage.input += tokens?.inputTokens || 0;
      usage.output += tokens?.outputTokens || 0;
    }
    const checks = {
      type: actual.type === type,
      pillars: samePillars(actual.pillars, pillars),
      value: actual.value === value,
      spam: actual.isSpam === spam,
      owner: ownerRole(actual.type) === expectedRole[type],
      draft: typeof actual.draft === 'string' && actual.draft.length >= 20 &&
        actual.draft.length <= 1800 && !/https?:\/\/|\b(guarantee|approved your funding)\b/i.test(actual.draft),
    };
    if (actual.isSpam && !spam) falsePositives++;
    if (!actual.isSpam && spam) missedSpam++;
    const failed = Object.keys(checks).filter(key => !checks[key]);
    if (failed.length) misses.push(`#${i + 1}: ${failed.join(', ')}`);
    Object.keys(checks).filter(key => checks[key]).forEach(key => fields[key]++);
  }
  console.log(`Inquiry evaluation: ${fixtures.length} fictional cases (${live && compare ? 'model classification benchmark' : 'rule triage'})`);
  for (const [label, count] of Object.entries(fields)) {
    const name = label === 'draft' ? 'draft basic checks' : label === 'owner' ? 'owner role' : label;
    console.log(`${name.padEnd(20)} ${count}/${fixtures.length} (${(100 * count / fixtures.length).toFixed(1)}%)`);
  }
  console.log(`Spam false positives: ${falsePositives}. Missed spam: ${missedSpam}.`);
  if (misses.length) console.log(`Cases to review: ${misses.join('; ')}`);
  if (live) {
    const eligible = compare ? fixtures.length : results.filter(result => !result.isSpam).length;
    console.log(`${fromProvider}/${eligible} eligible inquiries received a validated ${provider} ${compare ? 'classification' : 'first reply'}.`);
    console.log(`Tokens from accepted provider results: ${usage.input} input, ${usage.output} output.`);
    if (compare) {
      assert.equal(fromProvider, eligible, 'Some classification requests fell back to rules');
      return;
    }
    assert.ok(fromProvider > 0, 'At least one live first reply should pass the application validator');
    const donorScenarios = [
      [['basic-needs'], 'water'], [['education'], 'education'], [['jobs'], 'work'],
      [['education', 'jobs', 'basic-needs'], null], [[], 'community'],
    ];
    const donors = await Promise.all(donorScenarios.map(([pillars, theme]) => draftNarrative(pillars.map(pillar => ({
      pillar, entry_type: pillar === 'jobs' ? 'business metrics' : 'people served',
    })), theme)));
    const accepted = donors.filter(donor => donor.source === provider);
    console.log(`${accepted.length}/${donors.length} fictional donor openings passed the provider output validator.`);
    assert.ok(accepted.length, 'At least one live donor opening should pass the application validator');
    if (showSamples) {
      for (const i of [0, 6, 12, 18, 24, 30]) console.log(`Reply case ${i + 1}: ${results[i].draft}`);
      for (const [i, donor] of donors.entries()) console.log(`Donor case ${i + 1} (${donor.source}): ${donor.subject}\n${donor.opening}`);
    }
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
