// Database check (npm run check:db). Prints PASS, FAIL or WARN for each check and exits with
// code 1 if anything failed. It is READ-ONLY: every query runs inside a read-only transaction,
// so PostgreSQL itself refuses any change even if a query here were wrong.
//
// It connects exactly the way the app does: it reuses the Knex object from src/db.js, which uses
// src/rds-config.js, so the TLS certificate check and the RDS_* / DATABASE_URL settings match.
//
// Usage (from CloudShell or a laptop that can reach RDS):
//   RDS_HOSTNAME=... RDS_USERNAME=srca_app RDS_PASSWORD=... npm run check:db
// Optional: RDS_PORT (default 5432), RDS_DB_NAME (default srca).
// With no RDS settings it checks the local in-memory database instead (useful for testing this script).

const fs = require('fs');
const path = require('path');

const usingRdsEnv = Boolean(process.env.RDS_HOSTNAME || process.env.DATABASE_URL || process.env.NODE_ENV === 'production');

let passed = 0;
let failed = 0;
let warned = 0;
const pass = msg => { passed++; console.log(`PASS  ${msg}`); };
const fail = msg => { failed++; console.log(`FAIL  ${msg}`); };
const warn = msg => { warned++; console.log(`WARN  ${msg}`); };
const info = msg => console.log(`      ${msg}`);
const section = name => console.log(`\n== ${name} ==`);

// Table and view names come from db/schema.sql, so this check stays correct when the schema changes.
const schemaSql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
const tables = [...schemaSql.matchAll(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?"?(\w+)"?/gi)].map(m => m[1]);
const views = [...schemaSql.matchAll(/CREATE\s+(?:OR REPLACE\s+)?VIEW\s+"?(\w+)"?/gi)].map(m => m[1]);

// The app may add rows to the audit log but must never change or delete them.
const APPEND_ONLY = 'audit_log';
// Password hash of the demo password published in db/seed.sql (ChangeMe!2026).
const DEMO_HASH = '$2a$10$A9/gbCnx0aHD8MLJSylSheLeBdhh74LOQ0Ik0o5Dpl.PTjhY/x2iS';

let knex;

// Runs one query inside its own read-only transaction and returns the rows.
// A separate transaction per query means one failed check does not break the next one.
async function q(sql, bindings = []) {
  return knex.transaction(async trx => {
    await trx.raw('SET TRANSACTION READ ONLY');
    const result = await trx.raw(sql, bindings);
    return result.rows;
  });
}

async function main() {
  if (usingRdsEnv) {
    console.log(`Checking RDS database ${process.env.RDS_DB_NAME || 'srca'} on ${process.env.RDS_HOSTNAME || '(DATABASE_URL)'}`);
  } else {
    console.log('No RDS_HOSTNAME or DATABASE_URL set: checking the LOCAL in-memory database (schema.sql + seed.sql).');
    console.log('To check RDS, set RDS_HOSTNAME, RDS_USERNAME and RDS_PASSWORD (the same values Beanstalk uses).');
  }

  // ---------- 1. connect ----------
  section('Connection');
  let db;
  try {
    db = require('../src/db'); // throws here if production settings are missing
    knex = db.knex;
    const started = Date.now();
    await db.ready(); // RDS: SELECT 1. Local: loads schema.sql and seed.sql into memory.
    pass(`connected (${Date.now() - started} ms)`);
  } catch (err) {
    fail(`could not connect: ${err.message}`);
    hintForConnectError(err);
    return;
  }

  const [who] = await q('SELECT current_user AS usr, current_database() AS dbname, current_setting(\'server_version\') AS version');
  pass(`PostgreSQL ${who.version}, database "${who.dbname}", signed in as "${who.usr}"`);
  if (db.usingRds) {
    // pg_stat_ssl shows whether this connection is encrypted. rds-config.js always asks for TLS.
    try {
      const [ssl] = await q('SELECT ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid()');
      if (ssl?.ssl) pass(`connection is encrypted (${ssl.version})`);
      else warn('connection is NOT encrypted (RDS_SSL=false?). Production should always use TLS.');
    } catch { info('could not read pg_stat_ssl to confirm TLS'); }
  }

  // ---------- 2. tables and views ----------
  section(`Tables from db/schema.sql (${tables.length})`);
  const existing = new Set((await q(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
  )).map(r => r.table_name));
  const missing = tables.filter(t => !existing.has(t));
  if (!missing.length) pass(`all ${tables.length} tables exist (including sessions)`);
  for (const t of missing) fail(`table "${t}" is missing. Run npm run db:setup with the master user (on a NEW database only; it drops tables).`);

  section('Views');
  for (const v of ['public_results', 'business_latest']) {
    if (!views.includes(v)) warn(`view "${v}" is no longer in schema.sql; update this check`);
    try {
      const rows = await q(`SELECT * FROM "${v}" LIMIT 1`); // name comes from our own list, not user input
      pass(`view ${v} exists and can be queried (${rows.length ? 'has data' : 'no rows yet'})`);
    } catch (err) {
      fail(`view ${v}: ${err.message}`);
    }
  }

  // ---------- 3. row counts ----------
  section('Row counts');
  for (const t of tables.filter(t => existing.has(t))) {
    try {
      const [{ n }] = await q(`SELECT COUNT(*)::int AS n FROM "${t}"`);
      info(`${t.padEnd(24)} ${String(n).padStart(6)}`);
    } catch (err) {
      fail(`cannot count ${t}: ${err.message}`);
    }
  }

  // ---------- 4. data the site needs before anyone can use it ----------
  section('Required data');
  if (existing.has('staff_users')) {
    const [{ n }] = await q("SELECT COUNT(*)::int AS n FROM staff_users WHERE role = 'admin' AND is_active");
    if (n > 0) pass(`${n} active admin account(s) in staff_users`);
    else fail('no active admin in staff_users, so nobody can sign in. Run: ADMIN_PASSWORD=... npm run db:create-admin -- you@srca.org "Your Name"');
    const [{ demo }] = await q('SELECT COUNT(*)::int AS demo FROM staff_users WHERE password_hash = ? AND is_active', [DEMO_HASH]);
    if (demo > 0) (usingRdsEnv ? warn : info)(`${demo} demo account(s) still use the published sample password from db/seed.sql${usingRdsEnv ? '. Change or deactivate them before launch.' : ' (fine locally)'}`);
  }

  // The public site, the contact form and the results views all depend on these lookup tables.
  // db:setup does not load seed.sql by default, so a fresh RDS has them empty.
  const lookupHint = 'Load the lookup rows (the INSERT INTO pillars, provinces and support_types lines) from db/seed.sql.';
  if (existing.has('pillars')) {
    const slugs = (await q('SELECT slug FROM pillars ORDER BY pillar_id')).map(r => r.slug);
    if (slugs.length === 3) pass(`pillars has 3 rows (${slugs.join(', ')})`);
    else fail(`pillars has ${slugs.length} rows, expected 3. ${lookupHint}`);
    // public_results (schema.sql) adds up results by these exact slugs.
    const needed = ['education', 'basic-needs', 'jobs'].filter(s => !slugs.includes(s));
    if (slugs.length && needed.length) fail(`pillars is missing slug(s) ${needed.join(', ')}; public_results counts by these names`);
  }
  if (existing.has('support_types')) {
    const [{ n }] = await q('SELECT COUNT(*)::int AS n FROM support_types');
    if (n > 0) pass(`support_types has ${n} rows`);
    else fail(`support_types is empty, so contact form submissions lose their "type of support". ${lookupHint}`);
  }
  if (existing.has('provinces')) {
    const [{ n }] = await q('SELECT COUNT(*)::int AS n FROM provinces');
    if (n === 0) warn(`provinces is empty, so no projects can be added yet. ${lookupHint}`);
  }

  // ---------- 5. privileges of the user we connected as ----------
  await checkPrivileges(who.usr, existing);
}

// Checks what the connected database user may do. The app should connect as srca_app
// (db/roles.sql): read and add rows everywhere, but never edit or delete the audit log.
async function checkPrivileges(user, existing) {
  section(`Privileges for "${user}"`);
  // The master user (superuser, rds_superuser member or table owner) can do everything,
  // so the least-privilege checks below would not mean anything for it.
  const [role] = await q(`
    SELECT r.rolsuper
        OR EXISTS (SELECT 1 FROM pg_roles s WHERE s.rolname = 'rds_superuser' AND pg_has_role(current_user, s.oid, 'member'))
        OR EXISTS (SELECT 1 FROM pg_tables t WHERE t.schemaname = 'public' AND t.tablename = 'audit_log' AND t.tableowner = current_user)
        AS is_master
    FROM pg_roles r WHERE r.rolname = current_user`);
  const isMaster = Boolean(role?.is_master);
  if (isMaster) {
    warn(`"${user}" is the master/owner account. That is right for db:setup and roles.sql, but the app should connect as srca_app (db/roles.sql).`);
  } else if (user !== 'srca_app') {
    info(`connected as "${user}"; the app is expected to use srca_app`);
  }

  // has_table_privilege answers yes/no for the current user without changing anything.
  const priv = async (table, kind) => (await q('SELECT has_table_privilege(current_user, ?, ?) AS ok', [`public.${table}`, kind]))[0].ok;

  const noRead = [];
  const noInsert = [];
  for (const t of tables.filter(t => existing.has(t))) {
    if (!(await priv(t, 'SELECT'))) noRead.push(t);
    if (!(await priv(t, 'INSERT'))) noInsert.push(t);
  }
  if (!noRead.length && !noInsert.length) pass('can SELECT and INSERT on every table');
  if (noRead.length) fail(`cannot SELECT on: ${noRead.join(', ')}. Re-run the GRANT lines in db/roles.sql as the master user.`);
  if (noInsert.length) fail(`cannot INSERT on: ${noInsert.join(', ')}. Re-run the GRANT lines in db/roles.sql as the master user.`);

  // New rows get their id from a sequence, so INSERT also needs USAGE on every sequence.
  const seqs = await q(`
    SELECT c.relname AS name, has_sequence_privilege(current_user, c.oid, 'USAGE') AS ok
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'S' AND n.nspname = 'public'`);
  const noSeq = seqs.filter(s => !s.ok).map(s => s.name);
  if (!noSeq.length) pass(`can use all ${seqs.length} id sequences (needed to add rows)`);
  else fail(`cannot use sequences: ${noSeq.join(', ')}. Run: GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO srca_app;`);

  if (existing.has(APPEND_ONLY)) {
    const canUpdate = await priv(APPEND_ONLY, 'UPDATE');
    const canDelete = await priv(APPEND_ONLY, 'DELETE');
    if (!canUpdate && !canDelete) {
      pass('cannot UPDATE or DELETE audit_log (append-only, as designed)');
    } else if (isMaster) {
      info(`master account can ${[canUpdate && 'UPDATE', canDelete && 'DELETE'].filter(Boolean).join(' and ')} audit_log (expected for the owner)`);
    } else {
      fail(`"${user}" can ${[canUpdate && 'UPDATE', canDelete && 'DELETE'].filter(Boolean).join(' and ')} audit_log. Run: REVOKE UPDATE, DELETE ON audit_log FROM ${user};`);
    }
  }
}

// Turns common connection errors into a next step a teammate can act on.
function hintForConnectError(err) {
  const m = `${err.code || ''} ${err.message}`;
  if (/requires RDS_/.test(m)) info('NODE_ENV=production needs RDS_HOSTNAME, RDS_USERNAME and RDS_PASSWORD.');
  else if (/ENOTFOUND|EAI_AGAIN/.test(m)) info('Host name not found: check RDS_HOSTNAME (copy the endpoint from the RDS console).');
  else if (/ETIMEDOUT|timeout/i.test(m)) info('Timed out: RDS is in private subnets. Run this from CloudShell in the VPC or an EC2 instance, and check the security group.');
  else if (/ECONNREFUSED/.test(m)) info('Connection refused: wrong port, or the database is not running.');
  else if (/password authentication failed|28P01/.test(m)) info('Wrong RDS_USERNAME or RDS_PASSWORD.');
  else if (/does not exist|3D000/.test(m)) info('Database not found: create it, or set RDS_DB_NAME (default "srca").');
  else if (/certificate|self.signed|SSL|TLS/i.test(m)) info('TLS problem: db/us-east-1-rds-ca.crt only covers us-east-1 RDS.');
}

main()
  .catch(err => fail(`unexpected error: ${err.message}`))
  .finally(async () => {
    if (knex) await knex.destroy().catch(() => {});
    console.log(`\n${passed} passed, ${failed} failed, ${warned} warnings${usingRdsEnv ? '' : ' (local in-memory database)'}`);
    process.exitCode = failed ? 1 : 0;
  });
