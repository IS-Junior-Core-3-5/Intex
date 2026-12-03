// Packages only the reviewed runtime paths from the exact approved main commit.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

const [sha, output, ...extraPaths] = process.argv.slice(2);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const required = ['package.json', 'package-lock.json', 'db/pillar-content.js'];
const unsafe = /(^|\/)(\.env[^/]*|\.npmrc|\.git|\.aws|node_modules|private-resources|secrets?)(\/|$)|\.(pem|pfx|key|kdbx|zip)$/i;
let temporary;

try {
  if (!/^[0-9a-f]{40}$/.test(sha ?? '') || !output || !isAbsolute(output)) {
    throw new Error('Usage: node package-release.mjs <approved-main-sha> <absolute-output-directory> [reviewed-runtime-paths...]');
  }
  const origin = git('remote', 'get-url', 'origin').trim();
  if (!/^(https:\/\/github\.com\/|git@github\.com:)IS-Junior-Core-3-5\/Intex(?:\.git)?$/i.test(origin)) {
    throw new Error('Origin must be the INTEX GitHub repository.');
  }
  const main = git('rev-parse', '--verify', 'refs/remotes/origin/main^{commit}').trim();
  if (sha !== main) throw new Error(`Approved SHA must equal freshly fetched origin/main (${main}).`);
  const tracked = new Set(git('ls-tree', '-r', '-t', '--name-only', '-z', sha).split('\0').filter(Boolean));
  const optional = ['index.js', 'Procfile', 'public', 'views', 'routes', 'src', 'db/us-east-1-rds-ca.crt', '.platform', '.ebextensions'];
  const paths = [...required, ...optional.filter(path => tracked.has(path)), ...extraPaths];
  for (const path of paths) {
    if (!/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(path) ||
        path.split('/').some(part => part === '.' || part === '..') ||
        unsafe.test(path)) throw new Error(`Rejected runtime path: ${path}`);
    git('cat-file', '-e', `${sha}:${path}`);
  }
  const packageJson = JSON.parse(git('show', `${sha}:package.json`));
  if (!packageJson.scripts?.start?.trim()) throw new Error('Approved commit has no npm start script.');

  const records = git('ls-tree', '-r', '-z', sha, '--', ...paths).split('\0').filter(Boolean);
  for (const record of records) {
    const split = record.indexOf('\t');
    const mode = record.slice(0, split).split(' ')[0];
    const path = record.slice(split + 1);
    if (!['100644', '100755'].includes(mode) || unsafe.test(path)) {
      throw new Error(`Rejected archive entry: ${JSON.stringify(path)}`);
    }
  }

  mkdirSync(output, { recursive: true });
  const zip = join(output, `git-${sha}.zip`);
  temporary = join(output, `.git-${sha}-${process.pid}.zip`);
  execFileSync('git', ['archive', '--format=zip', '-o', temporary, sha, '--', ...paths]);
  const digest = createHash('sha256').update(readFileSync(temporary)).digest('hex');
  try {
    linkSync(temporary, zip);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const previousDigest = createHash('sha256').update(readFileSync(zip)).digest('hex');
    if (previousDigest !== digest) throw new Error(`Different archive already exists at ${zip}.`);
  }
  console.log(`Version: git-${sha}\nSHA-256: ${digest}\nBundle: ${zip}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (temporary) rmSync(temporary, { force: true });
}
