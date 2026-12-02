// Applies the files in db/migrations to an existing RDS database, in name order, without
// touching any data. Every migration is written to be safe to run more than once.
// Run with the master user (it changes tables):
//   RDS_HOSTNAME=... RDS_USERNAME=postgres RDS_PASSWORD=... npm run db:migrate
const fs = require('fs');
const path = require('path');

(async () => {
  if (!process.env.RDS_HOSTNAME && !process.env.DATABASE_URL) {
    console.error('Set RDS_HOSTNAME, RDS_USERNAME and RDS_PASSWORD first.');
    process.exit(1);
  }
  const { knex, runMigrations } = require('../src/db');
  try {
    const ran = await runMigrations();
    ran.forEach(f => console.log(`Ran ${f}`));
  } catch (err) {
    console.error('Migration failed:', err.message);
    process.exitCode = 1;
  } finally {
    await knex.destroy();
  }
})();
