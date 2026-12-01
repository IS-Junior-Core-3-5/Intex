// Database connection, built on Knex (https://knexjs.org).
// On AWS: Knex uses the `pg` driver to connect to RDS PostgreSQL with the RDS_* environment
// variables that Elastic Beanstalk sets (values come from Secrets Manager, never from code).
// On a laptop with no database settings: Knex uses PGlite, a real PostgreSQL engine that runs in
// memory, and loads schema.sql + seed.sql. That way anyone can run `npm start` and see a working site.
// Every route uses the same `knex` object either way, so code written locally works on RDS.
const fs = require('fs');
const path = require('path');
const createKnex = require('knex');

const usingRds = Boolean(process.env.RDS_HOSTNAME || process.env.DATABASE_URL);
let lite = null;

function rdsConnection() {
  if (process.env.DATABASE_URL) {
    return { connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } };
  }
  return {
    host: process.env.RDS_HOSTNAME,
    port: Number(process.env.RDS_PORT || 5432),
    database: process.env.RDS_DB_NAME || 'srca',
    user: process.env.RDS_USERNAME,
    password: process.env.RDS_PASSWORD,
    // RDS requires TLS by default. AWS's CA is trusted by the platform; we don't pin it here.
    ssl: process.env.RDS_SSL === 'false' ? false : { rejectUnauthorized: false },
  };
}

function makeKnex() {
  if (usingRds) {
    return createKnex({ client: 'pg', connection: rdsConnection(), pool: { min: 0, max: 10 } });
  }
  // Local: one in-memory PGlite database shared through Knex.
  const { PGlite } = require('@electric-sql/pglite');
  const ClientPgLite = require('knex-pglite').default || require('knex-pglite');
  lite = new PGlite();
  return createKnex({ client: ClientPgLite, dialect: 'postgres', connection: () => ({ pglite: lite }) });
}

const knex = makeKnex();

let ready = null;
async function init() {
  if (usingRds) {
    await knex.raw('SELECT 1');
    console.log('Database: Knex connected to RDS PostgreSQL');
    return;
  }
  // schema.sql and seed.sql contain many statements, so PGlite runs them directly once at startup.
  const dir = path.join(__dirname, '..', 'db');
  await lite.exec(fs.readFileSync(path.join(dir, 'schema.sql'), 'utf8'));
  await lite.exec(fs.readFileSync(path.join(dir, 'seed.sql'), 'utf8'));
  console.log('Database: no RDS settings found, Knex is using in-memory PostgreSQL with sample data');
}

// Knex escapes every value passed to .where(), .insert(), .update() and raw `?` bindings,
// so user input never becomes part of the SQL text (prevents SQL injection).
module.exports = { knex, usingRds, ready: () => (ready ||= init()) };
