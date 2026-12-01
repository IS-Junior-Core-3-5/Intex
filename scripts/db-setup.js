// Creates the tables and loads sample data on RDS.
// Run once from your laptop or CloudShell, with the master user (NOT the app user):
//   RDS_HOSTNAME=... RDS_USERNAME=postgres RDS_PASSWORD=... npm run db:setup
// Then run db/roles.sql to create the least-privilege app and read-only roles.
// WARNING: schema.sql drops and recreates every table. Do not run it on live data.
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

(async () => {
  if (!process.env.RDS_HOSTNAME && !process.env.DATABASE_URL) {
    console.error('Set RDS_HOSTNAME, RDS_USERNAME and RDS_PASSWORD first.');
    process.exit(1);
  }
  const pool = new Pool(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } } : {
    host: process.env.RDS_HOSTNAME, port: Number(process.env.RDS_PORT || 5432), database: process.env.RDS_DB_NAME || 'srca',
    user: process.env.RDS_USERNAME, password: process.env.RDS_PASSWORD, ssl: { rejectUnauthorized: false },
  });
  const run = async f => { await pool.query(fs.readFileSync(path.join(__dirname, '..', 'db', f), 'utf8')); console.log(`Ran ${f}`); };
  try {
    await run('schema.sql');
    if (process.argv[2] !== '--no-seed') await run('seed.sql');
  } catch (err) {
    console.error('Database setup failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
