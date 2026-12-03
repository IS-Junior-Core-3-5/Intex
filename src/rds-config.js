// Converts the app's RDS environment settings into a TLS-enabled PostgreSQL config.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

function rdsConfig({ required = false } = {}) {
  if (required) {
    for (const name of ['RDS_HOSTNAME', 'RDS_USERNAME', 'RDS_PASSWORD']) {
      if (!process.env[name]?.trim()) throw new Error(`RDS configuration requires ${name}.`);
    }
  }

  const ssl = !required && process.env.RDS_SSL === 'false' ? false : {
    ca: readFileSync(join(__dirname, '..', 'db', 'us-east-1-rds-ca.crt'), 'utf8'),
    rejectUnauthorized: true,
  };

  if (!required && process.env.DATABASE_URL) {
    return { connectionString: process.env.DATABASE_URL, ssl };
  }
  return {
    host: process.env.RDS_HOSTNAME,
    port: Number(process.env.RDS_PORT || 5432),
    database: process.env.RDS_DB_NAME || 'srca',
    user: process.env.RDS_USERNAME,
    password: process.env.RDS_PASSWORD,
    ssl,
    max: 10,
  };
}

module.exports = rdsConfig;
