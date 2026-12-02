// Database connection, built on Knex (https://knexjs.org).
// On AWS: Knex uses the `pg` driver to connect to RDS PostgreSQL with the RDS_* environment
// variables that Elastic Beanstalk sets (values come from Secrets Manager, never from code).
// On a laptop with no database settings: Knex uses PGlite, a real PostgreSQL engine that runs in
// memory, and loads schema.sql + seed.sql. That way anyone can run `npm start` and see a working site.
// Every route uses the same `knex` object either way, so code written locally works on RDS.
const fs = require('fs');
const path = require('path');
const createKnex = require('knex');
const rdsConfig = require('./rds-config');
const { seedSiteContent } = require('./site-content');

const isProduction = process.env.NODE_ENV === 'production';
const usingRds = isProduction || Boolean(process.env.RDS_HOSTNAME || process.env.DATABASE_URL);
const localDbDir = process.env.LOCAL_DB_DIR;
let lite = null;

function makeKnex() {
  if (usingRds) {
    return createKnex({ client: 'pg', connection: rdsConfig({ required: isProduction }), pool: { min: 0, max: 10 } });
  }
  // Local: one in-memory PGlite database shared through Knex.
  const { PGlite } = require('@electric-sql/pglite');
  const ClientPgLite = require('knex-pglite').default || require('knex-pglite');
  if (localDbDir) fs.mkdirSync(localDbDir, { recursive: true });
  lite = new PGlite(localDbDir);
  return createKnex({ client: ClientPgLite, dialect: 'postgres', connection: () => ({ pglite: lite }) });
}

const knex = makeKnex();

// Runs every db/migrations/*.sql file in name order. Each file is safe to run more than once,
// so existing RDS databases pick up new columns and tables on the next deploy.
async function runMigrations() {
  const dir = path.join(__dirname, '..', 'db', 'migrations');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort() : [];
  for (const f of files) {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    if (usingRds) await knex.raw(sql);
    else await lite.exec(sql);
  }
  return files;
}

let ready = null;
async function init() {
  if (usingRds) {
    await knex.raw('SELECT 1');
    try {
      await runMigrations();
    } catch (err) {
      // The least-privilege app user can't change tables. Sign-in needs the new columns, so say how to fix it.
      console.error(`Database migration skipped (${err.message}). Run "npm run db:migrate" once with the RDS master user.`);
    }
    await seedSiteContent(knex);
    console.log('Database: Knex connected to RDS PostgreSQL');
    return;
  }
  // schema.sql and seed.sql contain many statements, so PGlite runs them directly once at startup.
  const [{ rows: [existing] }] = await lite.exec("SELECT to_regclass('public.page_versions') AS name");
  if (!existing.name) {
    const [{ rows: tables }] = await lite.exec("SELECT tablename FROM pg_tables WHERE schemaname = 'public' LIMIT 1");
    if (tables.length) throw new Error('Choose an empty LOCAL_DB_DIR or an existing SRCA database.');
    const dir = path.join(__dirname, '..', 'db');
    const schema = fs.readFileSync(path.join(dir, 'schema.sql'), 'utf8');
    const seed = fs.readFileSync(path.join(dir, 'seed.sql'), 'utf8');
    await lite.exec(`BEGIN;\n${schema}\n${seed}\nCOMMIT;`);
  } else await runMigrations();
  await seedSiteContent(knex);
  console.log(localDbDir ? 'Database: local PostgreSQL saves changes to disk' : 'Database: in-memory PostgreSQL with sample data');
}

// Knex escapes every value passed to .where(), .insert(), .update() and raw `?` bindings,
// so user input never becomes part of the SQL text (prevents SQL injection).
module.exports = { knex, usingRds, runMigrations, ready: () => (ready ||= init()) };
