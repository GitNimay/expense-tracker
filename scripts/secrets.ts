// npm run secrets -- development|staging|production   gives the server of an environment its PEPPER, once
// npm run secrets -- local                            the same for `npm run worker:dev`
// Every password hash is made with PEPPER. It is never shown, and a second one would lock every account, so this refuses
// when there is one already. Deploy the Worker first: a secret needs a Worker to belong to.
/// <reference types="node" />
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const environment = process.argv[2] ?? '';
if (!['local', 'development', 'staging', 'production'].includes(environment) || process.argv.length > 3)
  fail('Usage: npm run secrets -- development|staging|production   (or local)');
const pepper = randomBytes(32).toString('hex');

if (environment === 'local') {
  const file = path('../worker/.dev.vars');
  const current = existsSync(file) ? readFileSync(file, 'utf8') : 'DEV_ORIGIN=http://localhost:8081\n';
  if (/^\s*PEPPER\s*=/m.test(current)) fail('There is a PEPPER already. Nothing changed.');
  appendFileSync(file, `${existsSync(file) ? (current.endsWith('\n') || !current ? '' : '\n') : current}PEPPER=${pepper}\n`);
} else {
  // Runs wrangler's own file with node: no shell, no .cmd shim, and the secret goes in through stdin.
  const wrangler = (args: string[], input?: string) => spawnSync(process.execPath,
    [path('../node_modules/wrangler/bin/wrangler.js'), 'secret', ...args, '-c', path('../worker/wrangler.jsonc'),
      '-e', environment === 'production' ? '' : environment], // '' is the top level
    { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] });
  const list = wrangler(['list', '--format', 'json']);
  let names: string[] = [];
  try {
    if (list.status !== 0) throw new Error();
    names = (JSON.parse(list.stdout) as { name: string }[]).map((s) => s.name);
  } catch {
    fail(`Could not read which secrets ${environment} has, so nothing changed. Is its Worker deployed, and wrangler signed in?`);
  }
  if (names.includes('PEPPER')) fail(`${environment} has a PEPPER already. Nothing changed: another one would lock every account.`);
  if (wrangler(['put', 'PEPPER'], pepper).status !== 0) fail('PEPPER was not saved.');
}
console.log(`PEPPER is set for ${environment}.`);
