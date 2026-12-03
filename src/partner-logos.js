// Partner logos for the About page. A logo is an image file in public/img/partners/ named after the
// partner's organization as it appears in the CRM, in lower case with dashes
// ("Orchard Charities" -> orchard-charities.svg or .png). Partners without a file show their name.
// Files are read once at startup; add a logo, deploy, and it appears.
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'public', 'img', 'partners');
const slug = name => String(name || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const logos = {};
for (const file of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
  const m = file.match(/^(.+)\.(svg|png|webp|jpe?g)$/i);
  if (m && !logos[m[1].toLowerCase()]) logos[m[1].toLowerCase()] = `/img/partners/${file}`;
}

// The founders' photo shows on About only once the file exists (with the family's permission).
const foundersFile = ['founders.jpg', 'founders.webp', 'founders.png']
  .find(f => fs.existsSync(path.join(__dirname, '..', 'public', 'img', 'photos', f)));

module.exports = {
  partnerLogo: name => logos[slug(name)] || null,
  foundersPhoto: foundersFile ? `/img/photos/${foundersFile}` : null,
  slug,
};
