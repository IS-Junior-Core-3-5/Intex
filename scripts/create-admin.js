// Creates (or resets) a staff admin account, so someone can sign in to a brand-new database.
// db:setup no longer loads the sample data, so a fresh RDS database has no staff logins at all.
//
// Usage (from CloudShell or a laptop that can reach RDS; same settings as db:setup):
//   RDS_HOSTNAME=... RDS_USERNAME=... RDS_PASSWORD=... ADMIN_PASSWORD='a long passphrase' \
//     npm run db:create-admin -- admin@yourdomain.org "Full Name" [admin|editor|viewer]
//
// The optional third argument sets the role (default admin), so the editor/field/viewer
// test accounts from README.md can be created on RDS the same way.
//
// - The password comes from the ADMIN_PASSWORD environment variable, never the command line,
//   so it does not end up in shell history or process lists. It is never printed.
// - Passwords shorter than 12 characters are refused.
// - If the email already exists, that account is updated: name, role, new password, active again.
//   So this is also how to reset a forgotten admin password.
// - The password is stored only as a bcrypt hash (same library the login uses in src/auth.js).
const bcrypt = require('bcryptjs');

const MIN_LENGTH = 12;
const BCRYPT_ROUNDS = 12; // higher = slower to crack; 12 takes about a quarter second
const ROLES = ['admin', 'editor', 'viewer']; // must match the role check in db/schema.sql

// Checks the inputs and returns a list of problems (empty list = all good).
function validate({ email, fullName, password, role = 'admin' }) {
  const problems = [];
  if (!ROLES.includes(role)) problems.push(`Role must be one of: ${ROLES.join(', ')}.`);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim())) problems.push('Give a valid email address as the first argument.');
  if (!String(fullName || '').trim()) problems.push('Give the full name (in quotes) as the second argument.');
  if (!password) problems.push('Set the ADMIN_PASSWORD environment variable (it is not taken from the command line).');
  else if (password.length < MIN_LENGTH) problems.push(`ADMIN_PASSWORD must be at least ${MIN_LENGTH} characters.`);
  return problems;
}

// Inserts the admin, or updates the existing row with the same email ("upsert").
// Exported so it can be tested against the in-memory database. Returns { user_id, created }.
async function upsertAdmin(knex, { email, fullName, password, role = 'admin' }) {
  const problems = validate({ email, fullName, password, role });
  if (problems.length) throw new Error(problems.join(' '));
  const cleanEmail = email.trim().toLowerCase(); // login looks emails up in lower case
  const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  return knex.transaction(async trx => {
    const existed = await trx('staff_users').where({ email: cleanEmail }).first('user_id');
    const [row] = await trx('staff_users')
      .insert({ email: cleanEmail, full_name: fullName.trim(), role, password_hash, is_active: true })
      .onConflict('email')
      .merge({ full_name: fullName.trim(), role, password_hash, is_active: true })
      .returning('user_id');
    // Leave a trace in the audit log (no password or hash in the detail).
    await trx('audit_log').insert({
      user_id: null, action: existed ? 'admin reset' : 'admin created', entity: 'staff_user',
      entity_id: String(row.user_id), detail: `Set by scripts/create-admin.js (role ${role})`,
    });
    return { user_id: row.user_id, created: !existed };
  });
}

// Command-line entry point. Only runs when started with node/npm, not when required by a test.
async function cli() {
  const [email, fullName, role = 'admin'] = process.argv.slice(2);
  const password = process.env.ADMIN_PASSWORD;
  const problems = validate({ email, fullName, password, role });
  if (problems.length) {
    problems.forEach(p => console.error(p));
    console.error('Usage: ADMIN_PASSWORD=... npm run db:create-admin -- admin@yourdomain.org "Full Name" [admin|editor|viewer]');
    process.exit(1);
  }
  // Without RDS settings the app uses a throwaway in-memory database, so saving there is pointless.
  if (!process.env.RDS_HOSTNAME && !process.env.DATABASE_URL) {
    console.error('Set RDS_HOSTNAME, RDS_USERNAME and RDS_PASSWORD (or DATABASE_URL) first. Locally, use the demo accounts in README.md.');
    process.exit(1);
  }
  const { knex } = require('../src/db');
  try {
    const { user_id, created } = await upsertAdmin(knex, { email, fullName, password, role });
    await require('../src/site-content').seedSiteContent(knex);
    console.log(`${created ? 'Created' : 'Updated'} ${role} ${email.trim().toLowerCase()} (user_id ${user_id}). The password was not printed.`);
  } catch (err) {
    console.error('Could not save the admin:', err.message);
    if (/permission denied/i.test(err.message)) console.error('Run it as srca_app or the master user (needs INSERT/UPDATE on staff_users and INSERT on audit_log).');
    if (/does not exist/i.test(err.message)) console.error('The tables are missing. Run npm run db:setup first.');
    process.exitCode = 1;
  } finally {
    await knex.destroy();
  }
}

if (require.main === module) cli();

module.exports = { upsertAdmin, validate, MIN_LENGTH, ROLES };
