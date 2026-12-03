// Classifies a candidate commit's changes to support a human integration review.
import { execFileSync } from 'node:child_process';

const [baseRef, headRef] = process.argv.slice(2);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

function categories(file) {
  const results = [];
  if (/^(public|views|src\/client)\/|\.(?:css|html|ejs|tsx)$/i.test(file)) results.push('frontend');
  if (/^(src\/server|routes|controllers|middleware)\/|\.(?:c?js|mjs|jsx?|ts)$/i.test(file)) results.push('backend');
  if (/(^|\/)(?:db|database|migrations|seeds)(?:\/|$)|\.sql$|knex/i.test(file)) results.push('database');
  if (/(^|\/)(?:\.github|\.platform|\.ebextensions|infra|tools\/devops)(?:\/|$)|dockerfile|^Procfile$|cloudformation/i.test(file)) results.push('infrastructure');
  if (/(^|\/)(?:\.agents|\.codex|\.env[^/]*|\.npmrc)(?:\/|$)|(?:^|\/)(?:package(?:-lock)?\.json|AGENTS\.md|CLAUDE\.md|CODEOWNERS)$|auth|security|secret/i.test(file)) results.push('security');
  if (/\.md$|\.txt$|^docs\//i.test(file)) results.push('documentation');
  return results.length ? results : ['manual triage'];
}

try {
  if (!baseRef || !headRef) throw new Error('Usage: node review.mjs <reviewed-base> <candidate>');
  const base = git('rev-parse', '--verify', '--end-of-options', `${baseRef}^{commit}`).trim();
  const head = git('rev-parse', '--verify', '--end-of-options', `${headRef}^{commit}`).trim();
  console.log(`Base ${base}\nCandidate ${head}`);
  if (base === head) {
    console.log('No new commit.');
  } else {
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', base, head]);
    } catch {
      console.log('Base is not an ancestor. Review both histories and the comparison base.');
    }
    console.log(git('log', '--format=%H %s', `${base}..${head}`).trimEnd());
    const entries = git('diff', '--no-ext-diff', '--no-renames', '--name-status', '-z', base, head).split('\0');
    for (let i = 0; i + 1 < entries.length; i += 2) {
      const [status, file] = entries.slice(i, i + 2);
      console.log(`${status} ${JSON.stringify(file)} [${categories(file).join(', ')}]`);
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
