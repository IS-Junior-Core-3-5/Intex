// Fictional inquiries. Labels represent the expected staff decision, not a provider result.
// Each row is [selected type, selected pillars, message, expected type, expected pillars, value, spam, giving range].
const E = 'education';
const W = 'basic-needs';
const J = 'jobs';

module.exports = [
  ['donor', [E], 'I would like to donate toward school uniforms. How can I help?', 'donor', [E], 'medium', false, 'Under $1k'],
  ['donor', [W], 'Can my family make a gift for a rainwater project in memory of someone?', 'donor', [W], 'medium', false, '$1k to $5k'],
  ['donor', [J], 'Please send information on recurring gifts for your work preparing young people for employment.', 'donor', [J], 'medium', false, 'Under $1k'],
  ['donor', [E], 'I clicked the wrong option. Our foundation opens a grant round next month for scholarships and has budget confirmed.', 'funder', [E], 'high', false, 'Under $1k'],
  ['donor', [W], 'I have a question about how you maintain clean water tanks. I am browsing for now.', 'donor', [W], 'low', false, 'Under $1k'],
  ['donor', [J], 'I can give ongoing support to a jobs project and speak with your team this week.', 'donor', [J], 'medium', false, 'Under $1k'],

  ['funder', [W], 'Our foundation would like to discuss grant support for water access. Can you share a proposal?', 'funder', [W], 'high', false, '$25k to $50k'],
  ['funder', [E, J], 'Our education and workforce grant requires audited financial statements and governance documents.', 'funder', [E, J], 'high', false, 'Over $50k'],
  ['funder', [W], 'We are still exploring a future grant for shelter and do not have a timetable or funding commitment.', 'funder', [W], 'medium', false, '$1k to $5k'],
  ['funder', [E], 'I am one person looking to make a personal gift toward school fees. I chose the wrong category.', 'donor', [E], 'medium', false, 'Under $1k'],
  ['funder', [J], 'Could a representative explain how you report jobs outcomes to institutional funders before our next review?', 'funder', [J], 'medium', false, '$5k to $25k'],
  ['funder', [E], 'Our foundation is ready to co-fund a classroom project if due diligence is satisfactory. Who should we contact?', 'funder', [E], 'high', false, '$25k to $50k'],

  ['university', [W], 'Our student team has eight weeks to help design a water filtration prototype remotely.', 'university', [W], 'medium', false],
  ['university', [J], 'We have a capstone team available next semester to assess local livelihood opportunities.', 'university', [J], 'medium', false],
  ['university', [E, W], 'My research project pairs literacy teaching with school sanitation. Is there an existing project to apply to?', 'university', [E, W], 'medium', false],
  ['university', [E], 'I am a student at a university but my question is about making a small personal donation to the classroom project.', 'donor', [E], 'medium', false],
  ['university', [W], 'Could we use a water project as course credit even if there is no project funding this year?', 'university', [W], 'medium', false],
  ['university', [J], 'Our capstone students would like to study whether misleading SEO services are targeting community businesses. Could we arrange a short call?', 'university', [J], 'medium', false],

  ['business', [W], 'We are a regional supplier with spare filtration equipment. Can we discuss delivery?', 'business', [W], 'medium', false],
  ['business', [J], 'Our retailer wants to explore a wholesale partnership with a community business to help create jobs.', 'business', [J], 'medium', false],
  ['business', [E], 'We can arrange a corporate placement for your education work. Who coordinates business partnerships?', 'business', [E], 'medium', false],
  ['business', [W, J], 'We want to talk about a paid local delivery contract for the water program with jobs for young people.', 'business', [W, J], 'medium', false],
  ['business', [J], 'I want to mentor people applying for jobs in my own time. The company is not involved.', 'volunteer', [J], 'medium', false],
  ['business', [J], 'Buy followers and paid traffic today. We can guarantee thousands of customers.', 'business', [J], 'low', true],

  ['volunteer', [E], 'I can volunteer as a tutor on weekends. Are there ways to support school pupils online?', 'volunteer', [E], 'medium', false],
  ['volunteer', [J], 'I can mentor young adults looking for employment and am free on Wednesdays.', 'volunteer', [J], 'medium', false],
  ['volunteer', [W], 'I want to offer my skills maintaining rainwater tanks. Who should I speak with?', 'volunteer', [W], 'medium', false],
  ['volunteer', [E, J], 'I am considering volunteering in after-school activities or helping with a work-readiness program later this year.', 'volunteer', [E, J], 'medium', false],
  ['volunteer', [W], 'We are a university team proposing a research project about water supply reliability.', 'university', [W], 'medium', false],
  ['volunteer', [W], 'You can claim a crypto airdrop and promote our casino as your first task. Reply for details.', 'volunteer', [W], 'low', true],

  ['other', [W], 'Tagio tumas. Is there somewhere I can ask about the local shelter project?', 'other', [W], 'low', false],
  ['other', [E], 'I would like to know whether you publish an annual education report before we refer community groups.', 'other', [E], 'low', false],
  ['other', [W], 'Please help our supplier discuss shipping spare water equipment on your next barge.', 'business', [W], 'medium', false],
  ['other', [J], 'Has an employment training coordinator been appointed? I am asking as a community member.', 'other', [J], 'low', false],
  ['other', [J], 'We sell backlinks for every charity website. Ask about our SEO services package.', 'other', [J], 'low', true],
  ['other', [E], 'Your account will be suspended unless you verify your password using the link in the next message.', 'other', [E], 'low', true],
  ['business', [W], 'Our supplier has spare filters for clean water and can sponsor work placements that create local jobs.', 'business', [W, J], 'medium', false],
  ['volunteer', [J], 'I can mentor apprentices. I am not interested in the water program at this time.', 'volunteer', [J], 'medium', false],
  ['donor', [J], 'Can I split my gift between school fees and job creation?', 'donor', [E, J], 'medium', false, 'Under $1k'],
  ['university', [W], 'Our student team picked basic needs by mistake. We want to help with school literacy this semester.', 'university', [E], 'medium', false],
];
