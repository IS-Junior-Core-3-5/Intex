// Database connection.
// On AWS: connects to RDS PostgreSQL using the RDS_* environment variables that Elastic
// Beanstalk sets (values come from Secrets Manager, never from code).
// On a laptop with no database: starts PGlite, a real PostgreSQL engine that runs in memory,
// and loads schema.sql + seed.sql. That way anyone can run `npm start` and see a working site.
const fs = require('fs');
const path = require('path');

const usingRds = Boolean(process.env.RDS_HOSTNAME || process.env.DATABASE_URL);
let lite = null;
let ready = null;

function rdsConfig() {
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
    max: 10,
  };
}

// The pool is created right away (it connects lazily) so the session store can share it.
const pool = usingRds ? new (require('pg').Pool)(rdsConfig()) : null;

async function init() {
  if (usingRds) {
    await pool.query('SELECT 1');
    console.log('Database: connected to RDS PostgreSQL');
    return;
  }
  const { PGlite } = require('@electric-sql/pglite');
  lite = new PGlite();
  const dir = path.join(__dirname, '..', 'db');
  await lite.exec(fs.readFileSync(path.join(dir, 'schema.sql'), 'utf8'));
  await lite.exec(fs.readFileSync(path.join(dir, 'seed.sql'), 'utf8'));
  console.log('Database: no RDS settings found, using in-memory PostgreSQL with sample data');
}

// query(sql, params) returns rows. Always pass user input as $1, $2 params (prevents SQL injection).
async function query(sql, params = []) {
  if (!ready) ready = init();
  await ready;
  if (pool) return (await pool.query(sql, params)).rows;
  return (await lite.query(sql, params)).rows;
}

// Runs several statements as one all-or-nothing transaction.
async function transaction(fn) {
  if (!ready) ready = init();
  await ready;
  if (pool) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn((sql, params = []) => client.query(sql, params).then(r => r.rows));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
  return lite.transaction(tx => fn((sql, params = []) => tx.query(sql, params).then(r => r.rows)));
}

function getPool() { return pool; }

module.exports = { query, transaction, usingRds, getPool, ready: () => (ready ||= init()) };
