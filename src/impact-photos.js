'use strict';

// These images give context when a project has no approved field photo.
const boxPhoto = (file, alt) => ({
  url: `/img/photos/${file}.jpg`,
  alt,
  caption: 'Illustrative photo from SR&C',
});

const waterStation = boxPhoto('impact/auki-wash-station-box', 'Three people beside a water tank and concrete wash basin');
const businessClass = boxPhoto('cafe-md', 'Participants seated around a table at an SR&C small-business class');
const classroom = boxPhoto('impact/gizo-education-box', 'Children in green uniforms seated at classroom desks');
const schoolGroup = boxPhoto('kids-md', 'Students in green uniforms gathered outside a school');

const projectPhotos = new Map([
  ['Auki water station', waterStation],
  ['Buala sanitation block', boxPhoto('impact/buala-bathroom', 'A bathroom with a toilet, shower, and louvered window')],
  ['Gizo primary support', classroom],
  ['Honiara shave ice cafe', businessClass],
  ['Kirakira water tanks', boxPhoto('impact/kirakira-tank-box', 'A group gathered in front of a blue rainwater tank')],
  ["Malu'u farm business", boxPhoto('impact/maluu-garden-box', 'A woman beside red flowering plants in a garden')],
  ["Malu'u secondary fees", classroom],
  ['White River school fees', schoolGroup],
]);

const pillarPhotos = new Map([
  ['education', schoolGroup],
  ['basic-needs', waterStation],
  ['jobs', businessClass],
]);

function impactIllustration(project) {
  return projectPhotos.get(project.name) || pillarPhotos.get(project.pillar) || null;
}

module.exports = { impactIllustration };
