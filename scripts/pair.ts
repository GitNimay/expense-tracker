// npm run pair -- <production's address>                      a new access key, and DISCONNECTS the phone that is in use
//                                                             (for the app from before accounts; the others sign in)
// npm run pair -- --local                                     token for `npm run worker:dev`
// The token is only ever shown here. Cloudflare and .dev.vars get its SHA-256 hash.
/// <reference types="node" />
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { toQR } from 'toqr';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const fail = (message: string) => {
  console.error(message);
  process.exit(1);
};

const arg = process.argv[2] ?? '';
const local = arg === '--local';
const url = local ? 'http://localhost:8787' : URL.canParse(arg) ? new URL(arg).origin : '';
// The key is always written to production, so no other address may pass for it.
const { production } = JSON.parse(readFileSync(path('../environments.json'), 'utf8')) as { production: { url: string } };
if (!local && url !== production.url) fail(`Usage: npm run pair -- ${production.url}   (or --local)
This makes a new access key for production, the only server that has one, and disconnects the phone that uses the present key.`);

const token = randomBytes(32).toString('base64url');
const hash = createHash('sha256').update(token).digest('hex');

if (local) {
  const file = path('../worker/.dev.vars');
  const current = existsSync(file) ? readFileSync(file, 'utf8') : 'DEV_ORIGIN=http://localhost:8081\n';
  const kept = current.split(/\r?\n/).filter((line) => line && !line.startsWith('TOKEN_HASH='));
  writeFileSync(file, [...kept, `TOKEN_HASH=${hash}`, ''].join('\n'));
} else {
  console.log('This disconnects the phone that uses the present access key: it must be paired again with the new one.\n');
  // Runs wrangler's own file with node: no shell, no .cmd shim, and the hash goes in through stdin.
  const { status } = spawnSync(
    process.execPath,
    [path('../node_modules/wrangler/bin/wrangler.js'), 'secret', 'put', 'TOKEN_HASH', '-c', path('../worker/wrangler.jsonc'), '-e', ''],
    { input: hash, stdio: ['pipe', 'inherit', 'inherit'] },
  );
  if (status !== 0) fail('\nThe key was not saved, so nothing changed. Run `npx wrangler login`, deploy the Worker, then try again.');

  const link = `expensetracker://setup?url=${encodeURIComponent(url)}&token=${token}`;
  const modules = toQR(link, 1); // 1 = low error correction, which keeps it small
  const size = Math.sqrt(modules.length);
  const dark = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && modules[y * size + x] === 1;
  console.log('\nScan with the iPhone Camera:\n');
  // Two rows per line, with a 4-module white border and fixed colours so dark terminals scan too.
  for (let y = -4; y < size + 4; y += 2) {
    let line = '';
    for (let x = -4; x < size + 4; x++) line += ' ▀▄█'[Number(dark(x, y)) + 2 * Number(dark(x, y + 1))];
    console.log(`\x1b[38;2;0;0;0;48;2;255;255;255m${line}\x1b[0m`);
  }
}
console.log(`\nOr enter these in the app:\n  Server address  ${url}\n  Access key      ${token}\n`);
console.log('The key is not saved anywhere on this computer. Clear the terminal when you are done.');
