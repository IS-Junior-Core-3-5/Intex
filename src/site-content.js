const pillarContent = require('../db/pillar-content');

// New installations get this starter copy. Published database versions are authoritative.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const sections = {
  'home-intro': { label: 'Home: mission text', title: 'Home introduction',
    body: 'We help families access education, safe housing, clean water, and humanitarian assistance. Our work is guided by faith and a commitment to helping families build lasting self-reliance.' },
  about: { label: 'About: team introduction', title: 'About SRCA',
    body: 'Our team is based in Honiara. We work with families and local volunteers on educational sponsorships, housing repairs, clean water and sanitation, and emergency relief.' },
  'about-profile': { label: 'About: organization profile', fields: {
    heading: 'About Solomon Rise & Care',
    introduction: 'Who we are, who leads us, and who we work with.',
    history: "Corey and Janis Lindley founded Solomon Rise & Care with support from Solomon Islanders. The idea grew out of the needs they saw while living in the Solomon Islands on an 18-month mission for The Church of Jesus Christ of Latter-day Saints. They continue to support the association's work.",
    leadership: 'Corey held senior leadership roles at Nu Skin and doTERRA. Janis has founded and supported charities including Bridle Up Hope Mapleton.\n\nA committee guides decisions in consultation with donors and partners. Local Church leaders, Relief Society members, and volunteers help identify families who need assistance.',
    legalStatus: 'Registered under the Solomon Islands Charitable Trust Act (CT 134 of 2026).',
    partnerAcknowledgments: 'SRCA acknowledges support from the Lindley family and works with local leaders of The Church of Jesus Christ of Latter-day Saints to identify needs and coordinate humanitarian assistance.',
  } },
  'home-details': { label: 'Home: additional copy', fields: {
    heading: 'School. Water. Work.',
    visionHeading: 'Vision',
    vision: 'To uplift families in the Solomon Islands by bridging the gap between need and opportunity, empowering lives of dignity, faith, and self-reliance.',
    missionHeading: 'Mission',
    missionIntroduction: 'Solomon Rise and Care exists to serve vulnerable families and communities through:',
    missionEducation: 'Educational support from nursery to Form 7, ensuring every child has the chance to learn and grow.',
    missionHousing: 'Housing repair and improvement, transforming shelters into safe and dignified homes.',
    missionWater: 'Clean water initiatives, providing tanks, sinks, and sanitation facilities for healthier living.',
    missionAid: 'Humanitarian aid, extending assistance in partnership with The Church of Jesus Christ of Latter-day Saints and charitable donors.',
    missionClosing: 'Our mission is guided by gospel principles, humility, and a commitment to sustainable change, one family at a time.',
    pillarsIntro: 'Our mission advances our vision through these three pillars:',
    heroPhotoId: '',
    heroImageData: '',
    heroZoom: '1',
    heroPositionX: '50',
    heroPositionY: '50',
    involvementHeading: '',
    involvementText: '',
  } },
  contact: { label: 'Contact and footer', fields: {
    introduction: 'Reach the Solomon Rise & Care team in Honiara.',
    contactName: 'SRCA team',
    email: 'solomonriseandcare@gmail.com',
    phone: '+677 715 0132',
    alternatePhone: '+677 756 6868',
    streetAddress: 'Unit F, Ace Compound, Kukum Highway, Honiara, Solomon Islands',
    postalAddress: 'PO Box 739, Honiara, Solomon Islands',
    footerDescription: 'A registered charitable association in Honiara, Solomon Islands, working on education, clean water and shelter, and local jobs.',
  } },
  accountability: { label: 'Accountability', fields: {
    introduction: 'Where the money goes, how we are governed, and how we count our results.',
    spending: 'Donations support education, housing repairs, clean water and sanitation, and humanitarian assistance. SRCA reviews expenditures and provides monthly financial reports to donors and authorities.',
    sampleSpendingNote: 'Sample breakdown for layout. SRCA staff replace it with audited figures each year.',
    spendingBreakdown: 'Education (school fees and supplies) | 38\nClean water and shelter | 31\nStarting local businesses | 21\nStaff training and administration | 10',
    methodology: 'Our field staff record visits, people served and business numbers on their phones, often with no signal. A staff member reviews each report before it counts toward the public results.',
    annualReports: 'Contact our team for information about available annual reports.',
    annualReportUrl: '',
    governance: 'SRCA’s registration reference is CT 134 of 2026 under the Charitable Trust Act. Contact our team to request registration and governance documents.',
    governanceUrl: '',
  } },
  'get-involved': { label: 'Get involved', fields: {
    introduction: 'Choose how you would like to help, then tell us a little more in the form below.',
    formIntroduction: 'Send the SRCA team an inquiry about getting involved.',
    donorsTitle: 'Give to SRCA', donorsLead: 'Your gift pays school fees, builds water stations and starts businesses that hire local people.',
    universitiesTitle: 'Partner as a university', universitiesLead: 'Student teams take on real problems our staff face, with funding released at milestones.',
    businessesTitle: 'Partner as a business', businessesLead: 'Donate equipment, share expertise, or mentor the managers of our small businesses.',
  } },
  'our-work': { label: 'Our work overview', fields: { introduction: 'Three pillars, one goal: families who can provide for themselves.' } },
  'impact-map': { label: 'Impact map', fields: { introduction: 'Explore our projects and the latest figures from approved field reports.' } },
  businesses: { label: 'Business profiles overview', fields: { introduction: 'Each business hires local people, teaches them to hold a job, and works toward paying its own way.' } },
  'university-projects': { label: 'University project board', fields: {
    introduction: 'Explore problems proposed for student teams and tell us how your team could help.',
    applicationGuidance: 'In your inquiry, tell us which problem your team wants to tackle. Describe your skills, timeline, and estimated costs.',
  } },
  privacy: { label: 'Privacy policy', fields: {
    introduction: 'What we collect, why, and how to ask us to remove it.',
    whatWeCollect: 'The general message form collects your name, email, and message. The partnership inquiry form also asks for information about your interests and how to follow up. These details are stored in the staff CRM so we can respond. For suggested replies, the configured AI provider receives only the locally derived inquiry type, pillar categories, and standard reply text; it does not receive your message or contact details. Staff review and send replies. Newsletter opt-ins are recorded, but this site does not currently send newsletters.',
    photoAndStoryConsent: 'We publish stories and photos only when we have a record of consent. Children need consent from a parent or guardian. You can ask us to withdraw consent at any time.',
    access: 'Authorized SRCA staff can access records through the staff site. The site logs changes and exports.',
    cookies: 'The site uses a session cookie to protect forms and keep staff signed in.',
    choices: 'Contact us to ask about seeing, correcting, or deleting your information.',
  } },
  thanks: { label: 'Form confirmations', fields: {
    message: 'Thank you. Your message was received by the SRCA team.',
    inquiry: 'Thank you. The SRCA team received your inquiry.',
  } },
};

for (const [slug, pillar] of Object.entries(pillarContent)) {
  const fields = {
    name: pillar.name,
    goal: pillar.goal,
    program: pillar.program,
    goals: pillar.goals.join('\n'),
    results: pillar.results.join('\n'),
    storyTitle: pillar.story.title,
    storyBody: pillar.story.body,
    photoCaption: pillar.photoCaption,
  };
  pillar.projects.forEach((project, i) => {
    const prefix = `sampleProject${i + 1}`;
    fields[`${prefix}Name`] = project.name;
    fields[`${prefix}Location`] = project.place;
    fields[`${prefix}Description`] = project.detail;
  });
  sections[`pillar-${slug}`] = { label: `Pillar: ${pillar.name}`, fields };
}

async function seedSiteContent(knex) {
  const author = await knex('staff_users').where({ role: 'admin', is_active: true }).orderBy('user_id').first('user_id');
  if (!author) return;
  const published = await knex('page_versions').where({ status: 'published' }).pluck('page_slug');
  const missing = Object.entries(sections).filter(([slug]) => !published.includes(slug));
  if (missing.length) {
    await knex('page_versions').insert(missing.map(([slug, section]) => ({
      page_slug: slug, title: section.title || section.label,
      body: section.fields ? JSON.stringify(section.fields) : section.body,
      status: 'published', created_by: author.user_id, published_by: author.user_id,
      published_at: knex.fn.now(),
    }))).onConflict(knex.raw("(page_slug) WHERE status = 'published'")).ignore();
  }

  const photoData = name => {
    const file = path.join(__dirname, '..', 'public', 'img', 'photos', `${name}.jpg`);
    return `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`;
  };
  const savePublishedBody = async (slug, title, body, current) => knex.transaction(async trx => {
    if (current) await trx('page_versions').where({ version_id: current.version_id }).update({ status: 'archived' });
    await trx('page_versions').insert({
      page_slug: slug, title, body: JSON.stringify(body), status: 'published',
      created_by: author.user_id, published_by: author.user_id, published_at: trx.fn.now(),
    });
  });

  // Keep the initial home banner in the same database field used by uploaded banners.
  const home = await knex('page_versions').where({ page_slug: 'home-details', status: 'published' })
    .orderBy('version_id', 'desc').first('version_id', 'body');
  if (home) {
    let body = {};
    try { body = JSON.parse(home.body); } catch { /* repair with seeded fields below */ }
    if (!body.heroImageData && !body.heroPhotoId) {
      const defaults = sections['home-details'].fields;
      body = { ...defaults, ...body, heroImageData: photoData('hero') };
      await savePublishedBody('home-details', 'Home: additional copy', body, home);
    }
  }

  // Page headers use the same published inline image value as the edit workflow.
  // Seed the initial photos once, so rendered HTML never needs a static src fallback.
  const headerPhotos = {
    '/about': 'team', '/businesses': 'cafe', '/contact': 'team', '/impact': 'water',
    '/our-work': 'work', '/our-work/education': 'kids', '/our-work/basic-needs': 'water',
    '/our-work/jobs': 'build', '/university-projects': 'work', '/get-involved': 'kids',
    '/get-involved/donors': 'kids', '/get-involved/universities': 'kids', '/get-involved/businesses': 'kids',
  };
  for (const [page, image] of Object.entries(headerPhotos)) {
    const slug = `inline-${crypto.createHash('sha256').update(page).digest('hex').slice(0, 32)}`;
    const current = await knex('page_versions').where({ page_slug: slug, status: 'published' })
      .orderBy('version_id', 'desc').first('version_id', 'title', 'body');
    let body = {};
    try { body = current?.body ? JSON.parse(current.body) : {}; } catch { /* repair with seeded image */ }
    if (body['element-1']?.src) continue;
    body['element-1'] = { src: photoData(image), zoom: 1, x: 50, y: page === '/about' ? 30 : 50 };
    await savePublishedBody(slug, `Inline edits: ${page}`, body, current);
  }
}

function sectionFields(section, body) {
  if (!section.fields || !body) return {};
  const data = JSON.parse(body);
  return Object.fromEntries(Object.keys(section.fields).map(key => [
    key, typeof data[key] === 'string' ? data[key] : '',
  ]));
}

async function publishedPages(knex, ...slugs) {
  const rows = await knex('page_versions').where({ status: 'published' }).whereIn('page_slug', slugs)
    .select('page_slug', 'title', 'body');
  const pages = new Map(rows.map(row => [row.page_slug, row]));
  return slugs.map(slug => {
    const section = sections[slug];
    const row = pages.get(slug);
    if (!section.fields) return row || { title: '', body: '' };
    return sectionFields(section, row?.body);
  });
}

const lines = value => String(value || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);

module.exports = { sections, seedSiteContent, sectionFields, publishedPages, lines };
