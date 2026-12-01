// Creates tables on RDS. Load sample data only for disposable test databases.
// Run once from your laptop or CloudShell, with the master user (NOT the app user):
//   RDS_HOSTNAME=... RDS_USERNAME=postgres RDS_PASSWORD=... npm run db:setup
// Then run db/roles.sql to create the least-privilege app and read-only roles.
// WARNING: schema.sql drops and recreates every table. Do not run it on live data.
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const rdsConfig = require('../src/rds-config');

(async () => {
  const pool = new Pool(rdsConfig({ required: true }));
  const run = async f => { await pool.query(fs.readFileSync(path.join(__dirname, '..', 'db', f), 'utf8')); console.log(`Ran ${f}`); };
  try {
    await run('schema.sql');
    if (process.argv.includes('--seed')) await run('seed.sql');
  } catch (err) {
    console.error('Database setup failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})().catch(err => {
  console.error('Database configuration failed:', err.message);
  process.exitCode = 1;
});
