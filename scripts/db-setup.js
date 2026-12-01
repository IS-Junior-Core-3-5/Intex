// Creates tables on RDS using Knex. Sample data is for disposable test databases.
// Run once from your laptop or CloudShell, with the master user (NOT the app user):
//   RDS_HOSTNAME=... RDS_USERNAME=postgres RDS_PASSWORD=... npm run db:setup
// Then run db/roles.sql to create the least-privilege app and read-only roles.
// WARNING: schema.sql drops and recreates every table. Do not run it on live data.
const fs = require('fs');
const path = require('path');

(async () => {
  if (!process.env.RDS_HOSTNAME && !process.env.DATABASE_URL) {
    console.error('Set RDS_HOSTNAME, RDS_USERNAME and RDS_PASSWORD first.');
    process.exit(1);
  }
  const { knex } = require('../src/db');
  // knex.raw with no bindings sends the whole file, so multi-statement SQL files run as-is.
  const run = async f => { await knex.raw(fs.readFileSync(path.join(__dirname, '..', 'db', f), 'utf8')); console.log(`Ran ${f}`); };
  try {
    await run('schema.sql');
    if (process.argv.includes('--seed')) await run('seed.sql');
  } catch (err) {
    console.error('Database setup failed:', err.message);
    process.exitCode = 1;
  } finally {
    await knex.destroy();
  }
})();
