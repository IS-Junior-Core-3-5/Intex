// Runs release smoke checks against a local or deployed site without changing its data.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

async function preflight() {
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  const lock = JSON.parse(await readFile('package-lock.json', 'utf8'));
  const start = pkg.scripts?.start?.trim();
  const test = pkg.scripts?.test?.trim();
  const failures = [];

  if (process.versions.node.split('.')[0] !== '24') failures.push('Use Node 24.');
  if (!lock.packages?.['']) failures.push('Commit an npm lockfile with a root package.');
  if (!start) failures.push('Define the production npm start script.');
  if (!test || /no test specified/i.test(test)) failures.push('Define an application test command.');
  if (failures.length) throw new Error(failures.join('\n'));
  console.log('Node version, lockfile, start script and test command checked.');
}

async function checkEndpoints(base, expectedDatabase) {
  const homepage = await fetch(new URL('/', base), {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(homepage.status, 200, 'Homepage must return 200.');
  assert.match(homepage.headers.get('content-type') ?? '', /^text\/html\b/i);
  assert.ok((await homepage.text()).trim(), 'Homepage must contain HTML.');

  const health = await fetch(new URL('/health', base), {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(health.status, 200, '/health must return 200.');
  if (expectedDatabase) {
    const body = await health.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.database, expectedDatabase);
  } else {
    await health.body?.cancel();
  }
  console.log('Homepage and /health returned HTTP 200.');
}

async function smoke() {
  const databasePort = process.argv[3];
  if (databasePort) {
    assert.match(databasePort, /^[1-9]\d{0,4}$/, 'Use a valid local PostgreSQL port.');
    assert.ok(Number(databasePort) <= 65535, 'Use a valid local PostgreSQL port.');
  }
  const listener = createServer();
  const port = await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', () => {
      const { port } = listener.address();
      listener.close(error => error ? reject(error) : resolve(port));
    });
  });
  const child = spawn('npm', ['start'], {
    detached: true,
    stdio: ['ignore', 'inherit', 'inherit'],
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NODE_ENV: 'development',
      PORT: String(port),
      ...(databasePort && {
        DATABASE_URL: `postgresql://intex_archive@127.0.0.1:${databasePort}/srca`,
        RDS_SSL: 'false',
      }),
    },
  });
  let startupError;
  child.once('error', error => { startupError = error; });
  const base = new URL(`http://127.0.0.1:${port}`);
  try {
    const deadline = Date.now() + 20000;
    let lastError;
    while (Date.now() < deadline) {
      if (startupError) throw startupError;
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`npm start exited early (${child.exitCode ?? child.signalCode}).`);
      }
      try {
        await checkEndpoints(base, databasePort ? 'rds' : undefined);
        return;
      } catch (error) {
        lastError = error;
        await delay(400);
      }
    }
    throw new Error(`Startup smoke failed on PORT=${port}: ${lastError?.message ?? 'timed out'}`);
  } finally {
    if (child.pid) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
  }
}

async function checkPublic() {
  const argument = process.argv[3];
  if (!argument) throw new Error('Supply an http:// or https:// site origin.');
  const base = new URL(argument);
  assert.equal(base.href, `${base.origin}/`, 'Supply the site origin only.');
  assert.ok(['http:', 'https:'].includes(base.protocol), 'Use HTTP or HTTPS.');
  await checkEndpoints(base);

  if (base.protocol === 'https:') {
    const insecure = new URL(base);
    insecure.protocol = 'http:';
    const response = await fetch(insecure, {
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    assert.ok([301, 302, 307, 308].includes(response.status), 'Expected HTTP-to-HTTPS redirect.');
    const location = response.headers.get('location');
    assert.ok(location, 'Redirect Location is required.');
    const destination = new URL(location, insecure);
    assert.equal(destination.origin, base.origin, 'Redirect must point to the approved HTTPS origin.');
    await response.body?.cancel();
    console.log('HTTPS certificate validated and HTTP redirects to the HTTPS origin.');
  }
}

try {
  switch (process.argv[2]) {
    case 'preflight': await preflight(); break;
    case 'smoke': await smoke(); break;
    case 'public': await checkPublic(); break;
    default: throw new Error('Usage: node verify.mjs preflight | smoke [local-postgres-port] | public <site-origin>');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
