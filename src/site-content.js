// Editable public page copy. Each section is stored as one row in page_versions.
// Public pages show the published row when there is one; otherwise they fall back to these
// defaults, so a fresh database still has complete pages. `fields` decides which parts staff
// can edit: title, body, or both. The stored row always has both columns filled.

const GROUPS = [
  {
    id: 'home',
    label: 'Home',
    sections: [
      {
        slug: 'home-headline',
        label: 'Home headline',
        hint: 'The large headline at the top of the home page.',
        fields: ['title'],
        defaults: { title: 'School. Water. Work.', body: '' },
      },
      {
        slug: 'home-intro',
        label: 'Home introduction',
        hint: 'The short paragraph under the headline. Leave a blank line between paragraphs.',
        fields: ['body'],
        defaults: {
          title: 'Home introduction',
          body: "Solomon Rise & Care works with villages on clean water, school fees, and small businesses that hire local people. Every result we share comes from our field team's reports.",
        },
      },
    ],
  },
  {
    id: 'about',
    label: 'About',
    sections: [
      {
        slug: 'about-head',
        label: 'Page heading',
        hint: 'The title and one-line summary at the top of the About page.',
        fields: ['title', 'body'],
        defaults: { title: 'About Solomon Rise & Care', body: 'Who we are, who leads us, and who we work with.' },
      },
      {
        slug: 'about',
        label: 'Our story',
        hint: 'The main story text. Leave a blank line between paragraphs.',
        fields: ['body'],
        defaults: {
          title: 'Our story',
          body: 'Solomon Rise & Care Association was founded in 2025 by a couple serving a mission in the Solomon Islands. It is a registered charitable association based in Honiara with about 115 local employees. Local church leaders and community members help us find the families most in need.',
        },
      },
      {
        slug: 'about-board',
        label: 'Board and leadership',
        hint: 'One line per role, in the form "Role | Description".',
        fields: ['body'],
        defaults: {
          title: 'Board and leadership',
          body: [
            'Founders and board chair | Name and photo added by SRCA staff in Site pages',
            'Country director, Honiara | Oversees programs and the local team of about 115 employees',
            'Board members | Listed in our governance documents on the Accountability page',
          ].join('\n'),
        },
      },
      {
        slug: 'about-legal',
        label: 'Legal status',
        hint: 'The legal status note in the sidebar of the About page. Use [text](/address) for a link.',
        fields: ['body'],
        defaults: {
          title: 'Legal status',
          body: 'Registered charitable association in the Solomon Islands, established 2025. Registration documents are on the [Accountability](/accountability) page.',
        },
      },
    ],
  },
  {
    id: 'work',
    label: 'Our work',
    sections: [
      {
        slug: 'work-head',
        label: 'Page heading',
        hint: 'The title and one-line summary at the top of the Our work page.',
        fields: ['title', 'body'],
        defaults: { title: 'Our work', body: 'Three pillars, one goal: families who can provide for themselves.' },
      },
    ],
  },
  {
    id: 'map',
    label: 'Impact map',
    sections: [
      {
        slug: 'map-head',
        label: 'Page heading',
        hint: 'The title and one-line summary at the top of the Impact map page.',
        fields: ['title', 'body'],
        defaults: { title: 'Impact map', body: 'Every place we work, with the latest numbers our staff have approved.' },
      },
    ],
  },
  {
    id: 'businesses',
    label: 'Businesses',
    sections: [
      {
        slug: 'businesses-head',
        label: 'Page heading',
        hint: 'The title and one-line summary at the top of the Businesses page.',
        fields: ['title', 'body'],
        defaults: { title: 'Our businesses', body: 'Each business hires local people, teaches them to hold a job, and works toward paying its own way.' },
      },
    ],
  },
  {
    id: 'accountability',
    label: 'Accountability',
    sections: [
      {
        slug: 'accountability-head',
        label: 'Page heading',
        hint: 'The title and one-line summary at the top of the Accountability page.',
        fields: ['title', 'body'],
        defaults: { title: 'Accountability', body: 'Where the money goes, how we are governed, and how we count our results.' },
      },
      {
        slug: 'accountability-money',
        label: 'Where the money goes',
        hint: 'One line per item, in the form "Label | percent". The percent must be from 0 to 100.',
        fields: ['body'],
        defaults: {
          title: 'Where the money goes',
          body: [
            'Education (school fees and supplies) | 38',
            'Clean water and shelter | 31',
            'Starting local businesses | 21',
            'Staff training and administration | 10',
          ].join('\n'),
        },
      },
      {
        slug: 'accountability-count',
        label: 'How we count results',
        hint: 'The explanation under "How we count results".',
        fields: ['body'],
        defaults: {
          title: 'How we count results',
          body: 'Our field staff record visits, people served and business numbers on their phones, often with no signal. Each report is reviewed by a staff member in Honiara or the United States before it counts. Headline numbers on this site are added up from approved reports only, and every figure shows the date it was last updated.',
        },
      },
      {
        slug: 'accountability-reports',
        label: 'Annual reports',
        hint: 'One line per report, in the form "Report | Availability".',
        fields: ['body'],
        defaults: {
          title: 'Annual reports',
          body: ['2026 annual report | Published in March', '2025 founding year summary | Available on request'].join('\n'),
        },
      },
      {
        slug: 'accountability-governance',
        label: 'Governance documents',
        hint: 'One document per line.',
        fields: ['body'],
        defaults: {
          title: 'Governance documents',
          body: [
            'Constitution and registration',
            'Board members and conflict-of-interest policy',
            'Child safeguarding and consent policy',
            'Financial controls policy',
          ].join('\n'),
        },
      },
    ],
  },
  {
    id: 'privacy',
    label: 'Privacy',
    sections: [
      {
        slug: 'privacy-head',
        label: 'Page heading',
        hint: 'The title and one-line summary at the top of the Privacy page.',
        fields: ['title', 'body'],
        defaults: { title: 'Privacy policy', body: 'What we collect, why, and how to ask us to remove it.' },
      },
      {
        slug: 'privacy',
        label: 'Policy text',
        hint: 'Leave a blank line between paragraphs. Start a line with ## to make a heading.',
        fields: ['body'],
        defaults: {
          title: 'Privacy policy',
          body: [
            '## What we collect',
            'When you use our contact form we collect your name, email, country, the areas you are interested in and your message. Phone, organization and giving range are only collected when you give them. We use this only to reply to you and, if you opt in, to send our newsletter.',
            '',
            '## People in our stories and photos',
            "We only publish a photo or story when the people in it have given consent, recorded with their name and date. Children need a parent or guardian's consent. Anyone can withdraw consent at any time and we remove the item from this site.",
            '',
            '## Who can see your information',
            'Only SRCA staff who sign in with their own account. We record who views exports and changes records. We never sell or share your information. Our AI tools never receive information about the people we serve.',
            '',
            '## Cookies',
            'This site uses one cookie to keep staff signed in and to protect forms. Staff pages also remember their inbox filters. We do not use advertising or tracking cookies.',
            '',
            '## Your choices',
            'Email privacy@srca.org to see, correct or delete the information we hold about you.',
          ].join('\n'),
        },
      },
    ],
  },
  {
    id: 'involved',
    label: 'Get involved',
    sections: [
      {
        slug: 'involved-head',
        label: 'Page heading',
        hint: 'The title and one-line summary on the main Get involved page.',
        fields: ['title', 'body'],
        defaults: { title: 'Get involved', body: 'Choose how you would like to help, then tell us a little more in the form below.' },
      },
      {
        slug: 'involved-donors',
        label: 'Donors path',
        hint: 'The card shown on the Donors path.',
        fields: ['title', 'body'],
        defaults: {
          title: 'Give to SRCA',
          body: 'Your gift pays school fees, builds water stations and starts businesses that hire local people.',
        },
      },
      {
        slug: 'involved-universities',
        label: 'Universities path',
        hint: 'The card shown on the Universities path.',
        fields: ['title', 'body'],
        defaults: {
          title: 'Partner as a university',
          body: 'Student teams take on real problems our staff face, with funding released at milestones.',
        },
      },
      {
        slug: 'involved-businesses',
        label: 'Businesses path',
        hint: 'The card shown on the Businesses path.',
        fields: ['title', 'body'],
        defaults: {
          title: 'Partner as a business',
          body: 'Donate equipment, share expertise, or mentor the managers of our small businesses.',
        },
      },
      {
        slug: 'involved-note',
        label: 'Contact note',
        hint: 'The note under the cards about who replies to messages.',
        fields: ['body'],
        defaults: {
          title: 'Contact note',
          body: 'Your message goes to Mere Tafe, our partnerships lead, who replies within 5 business days.',
        },
      },
    ],
  },
  {
    id: 'university',
    label: 'University board',
    sections: [
      {
        slug: 'university-head',
        label: 'Page heading',
        hint: 'The title and one-line summary at the top of the University project board.',
        fields: ['title', 'body'],
        defaults: {
          title: 'University project board',
          body: 'Real problems for student teams. Approved teams get funding released at milestones, with a short progress report at each one.',
        },
      },
      {
        slug: 'university-note',
        label: 'How applications are scored',
        hint: 'The note under the open problems.',
        fields: ['body'],
        defaults: {
          title: 'How applications are scored',
          body: 'Applications are scored by SRCA reviewers against a rubric: fit with the problem, team skills, plan and timeline, and cost.',
        },
      },
    ],
  },
  {
    id: 'contact',
    label: 'Contact',
    sections: [
      {
        slug: 'contact-head',
        label: 'Page heading',
        hint: 'The title and one-line summary at the top of the Contact page.',
        fields: ['title', 'body'],
        defaults: { title: 'Contact us', body: 'Email us at hello@srca.org, or send a message below.' },
      },
    ],
  },
  {
    id: 'thanks',
    label: 'Thank-you page',
    sections: [
      {
        slug: 'thanks-head',
        label: 'Page heading',
        hint: 'The message people see after sending a form.',
        fields: ['title', 'body'],
        defaults: {
          title: 'Message sent',
          body: 'Thank you. We emailed you a confirmation, and a named member of our team will reply within 5 business days.',
        },
      },
    ],
  },
];

// Flat lookup used by both the admin routes and the public data loader.
const SECTIONS = new Map();
for (const group of GROUPS) {
  for (const section of group.sections) {
    SECTIONS.set(section.slug, { ...section, group: group.id, groupLabel: group.label });
  }
}

function section(slug) {
  return SECTIONS.get(slug) || null;
}

function group(id) {
  return GROUPS.find(g => g.id === id) || GROUPS[0];
}

// Public page that shows each group's sections, used when previewing unpublished drafts.
const PREVIEW_PATHS = {
  home: '/', about: '/about', work: '/our-work', map: '/impact-map', businesses: '/businesses',
  accountability: '/accountability', privacy: '/privacy', involved: '/get-involved',
  university: '/university-projects', contact: '/contact', thanks: '/thanks',
};

function previewPath(id) {
  return PREVIEW_PATHS[id] || '/';
}

// A published row overrides the defaults. An empty stored value falls back to the default,
// so a blank save can never make a public page lose its words.
function pageContent(slug, row) {
  const def = SECTIONS.get(slug);
  if (!def) return { title: '', body: '' };
  const title = row && String(row.title || '').trim() ? String(row.title) : def.defaults.title;
  const body = row && String(row.body || '').trim() ? String(row.body) : def.defaults.body;
  return { title, body };
}

const pipeline = body => String(body || '').split('\n').map(line => line.trim()).filter(Boolean);
const pipeProblem = (lines, message) => (lines.every(line => {
  const parts = line.split('|');
  return parts.length >= 2 && parts[0].trim() && parts.slice(1).join('|').trim();
}) ? null : message);

// Server-side checks shared by the admin route. Returns an object of field -> message.
function validate(sectionDef, values) {
  const errors = {};
  if (sectionDef.fields.includes('title')) {
    if (!values.title) errors.title = 'Enter a title.';
    else if (values.title.length > 160) errors.title = 'Use 160 characters or fewer.';
  }
  if (sectionDef.fields.includes('body')) {
    if (!values.body) errors.body = 'Enter some text.';
    else if (values.body.length > 20000) errors.body = 'Use 20,000 characters or fewer.';
    else if (['about-board', 'accountability-reports'].includes(sectionDef.slug)) {
      const message = pipeProblem(pipeline(values.body), 'Use one line per item in the form "Label | Description".');
      if (message) errors.body = message;
    } else if (sectionDef.slug === 'accountability-money') {
      const lines = pipeline(values.body);
      const ok = lines.length && lines.every(line => {
        const [label, percent] = line.split('|');
        const n = Number(String(percent || '').trim());
        return String(label || '').trim() && Number.isFinite(n) && n >= 0 && n <= 100;
      });
      if (!ok) errors.body = 'Use one line per item in the form "Label | percent", with a percent from 0 to 100.';
    }
  }
  return errors;
}

module.exports = { GROUPS, SECTIONS, section, group, previewPath, pageContent, validate };
