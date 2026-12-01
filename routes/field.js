// Field app page (installable PWA). Staff open it once online while signed in; after that the
// service worker caches it so it opens and records entries with no signal.
const express = require('express');
const db = require('../src/db');
const { requireStaff } = require('../src/auth');

const router = express.Router();

router.get('/', requireStaff, async (req, res) => {
  const projects = await db.query(`SELECT p.project_id, p.name, pl.slug AS pillar, pv.name AS province
    FROM projects p JOIN pillars pl ON pl.pillar_id = p.pillar_id JOIN provinces pv ON pv.province_id = p.province_id
    WHERE p.is_active ORDER BY pv.name, p.name`);
  res.render('field/app', { title: 'SRCA field app', projects, canRecord: req.session.user.role !== 'viewer' });
});

module.exports = router;
