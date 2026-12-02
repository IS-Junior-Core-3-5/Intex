// Field app page (installable PWA). Staff open it once online while signed in; after that the
// service worker caches it so it opens and records entries with no signal.
const express = require('express');
const { knex } = require('../src/db');
const { requireStaff } = require('../src/auth');

const router = express.Router();

router.get('/', requireStaff, async (req, res) => {
  const projects = await knex('projects as p')
    .join('pillars as pl', 'pl.pillar_id', 'p.pillar_id')
    .join('provinces as pv', 'pv.province_id', 'p.province_id')
    .where('p.is_active', true)
    .select('p.project_id', 'p.name', 'pl.slug as pillar', 'pv.name as province')
    .orderBy(['pv.name', 'p.name']);
  res.render('field/app', { title: 'SRCA field app', projects, canRecord: ['admin', 'editor'].includes(req.session.user.role) });
});

module.exports = router;
