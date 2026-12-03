'use strict';

// These images give context when a project has no approved field photo.
const boxPhoto = (file, alt) => ({
  url: `/img/photos/impact/${file}.jpg`,
  alt,
  caption: 'Illustrative photo from SR&C',
});

const waterStation = boxPhoto('auki-wash-station', 'A blue rainwater tank connected to a roof gutter');
const businessClass = boxPhoto('honiara-business-class', 'Workshop participants using phones and printed materials at a table');
const villageClassroom = {
  url: '/img/photos/impact/white-river-classroom.jpg',
  alt: 'A thatched classroom built by villagers in the Solomon Islands',
  caption: 'Illustrative photo of a village primary classroom',
  credit: {
    author: 'Grahamcole',
    source: 'https://commons.wikimedia.org/wiki/File:-new_classroom_for_a_village_primary_school.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
};

const projectPhotos = new Map([
  ['Auki water station', waterStation],
  ['Buala sanitation block', boxPhoto('buala-bathroom', 'A bathroom with a toilet, shower, and louvered window')],
  ['Gizo primary support', boxPhoto('gizo-education', 'School books and supplies on a classroom desk')],
  ['Honiara shave ice cafe', businessClass],
  ['Kirakira water tanks', boxPhoto('kirakira-tank', 'A blue rainwater tank connected to a white pipe')],
  ["Malu'u farm business", {
    url: '/img/photos/impact/maluu-farm.jpg',
    alt: 'A hand reaching toward a pineapple growing at Bina Pineapple Farm in Malaita',
    caption: 'Illustrative photo of Bina Pineapple Farm',
    credit: {
      author: 'Rob Maccoll / AusAID',
      source: 'https://commons.wikimedia.org/wiki/File:Solomon_Islands_(10721559996).jpg',
      license: 'CC BY 2.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
    },
  }],
  ["Malu'u secondary fees", {
    url: '/img/photos/impact/maluu-secondary-school.jpg',
    alt: 'Thatched school buildings at Halavo High School in the Solomon Islands',
    caption: 'Illustrative photo of Halavo High School',
    credit: {
      author: 'Jenny Scott',
      source: 'https://commons.wikimedia.org/wiki/File:Halavo_High_School.jpg',
      license: 'CC BY 2.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
    },
  }],
  ['White River school fees', villageClassroom],
]);

const pillarPhotos = new Map([
  ['education', villageClassroom],
  ['basic-needs', waterStation],
  ['jobs', businessClass],
]);

function impactIllustration(project) {
  return projectPhotos.get(project.name) || pillarPhotos.get(project.pillar) || null;
}

module.exports = { impactIllustration };
