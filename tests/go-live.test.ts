/// <reference types="node" />
// The switch to accounts, on a local database that holds invented history of the server from before.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { goLive } from '../scripts/go-live.ts';
import { ask, db, migrate, migrations, OLD_KEY, PLACEHOLDER, run, signUp } from './server.ts';

const account = '33333333-3333-4333-8333-333333333333';
let said: string[], did: string[], deployFails: number, answers: number, onDeploy: () => Promise<unknown>;
const text = () => said.join('\n');

/** What the old server does with a statement. */
const oldImport = (days: number[], id = randomUUID()) => run([
  `INSERT INTO accounts_v2 VALUES ('${account}', 'HDFC') ON CONFLICT DO NOTHING`,
  `INSERT INTO imports_v2 (id, account_id, period_start, period_end, reconciled) VALUES ('${id}', '${account}', '2026-01-01', '2026-01-31', 1)`,
  ...days.flatMap((day) => [
    `INSERT INTO transactions_v2 VALUES ('${account}|2026-01-0${day}|${day}23457|debit|0', '${account}', '2026-01-0${day}', ${day}23457, 'debit', 'Food', 0) ON CONFLICT DO NOTHING`,
    `INSERT INTO import_rows_v2 VALUES ('${id}', '${account}|2026-01-0${day}|${day}23457|debit|0')`]),
].join(';')).then(() => id);

const tools = {
  async wrangler(...args: string[]) {
    const what = args.filter((a) => !a.startsWith('-')).slice(0, 3).join(' ');
    did.push(args.includes('--dry-run') ? 'build' : what.startsWith('d1 execute') ? 'query' : what);
    if (args[0] === 'deploy') {
      if (args.includes('--dry-run')) return '';
      if (deployFails-- > 0) return null;
      answers = 400;
      await onDeploy();
      return '';
    }
    if (args[1] === 'time-travel') return JSON.stringify({ bookmark: 'before-it' });
    if (args[0] === 'deployments') return JSON.stringify([
      { created_on: new Date(Date.now() + 1000).toISOString(), versions: [{ version_id: 'new-one' }] },
      { created_on: '2026-12-01T00:00:00.000001Z', versions: [{ version_id: 'old-one' }] }]);
    if (args[1] === 'migrations') {
      if (!(await db.prepare("SELECT 1 FROM d1_migrations WHERE name LIKE '0003%'").first())) for (const name of migrations.slice(2)) {
        await migrate(name);
        await db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').bind(name).run();
      }
      return '';
    }
    assert.equal(args[1], 'execute');
    return JSON.stringify(await run(args.at(-1)!));
  },
  setPepper: () => did.push('pepper') > 0,
  probe: async () => answers,
  wait: async () => {},
  say: (line: string) => void said.push(line),
};

beforeEach(async () => {
  [said, did, deployFails, answers, onDeploy] = [[], [], 0, 401, async () => {}];
  const tables = ['import_rows_v3', 'transactions_v3', 'imports_v3', 'accounts_v3', 'sessions', 'before_accounts', 'users'];
  await run([...tables.map((t) => `DROP TABLE IF EXISTS ${t}`), 'DELETE FROM accounts_v2', 'DROP TABLE IF EXISTS d1_migrations',
    'CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)'].join(';'));
  await oldImport([1, 2]);
  await oldImport([2, 3]);
});
const history = async () => (await ask('GET', '/data', { token: OLD_KEY }))[1];

test('switches over, compares, and can be run again', async () => {
  assert.equal(await goLive('staging', tools), true);
  assert.deepEqual(did.filter((d) => d !== 'query'), ['build', 'd1 time-travel info', 'pepper', 'd1 migrations apply', 'deploy', 'deployments list']);
  assert.match(text(), /transactions: 3 before, 3 now, equal/);
  assert.match(text(), /import_rows: 4 before, 4 now, equal/);
  assert.match(text(), /total of all amounts: equal/);
  assert.match(text(), /wrangler rollback old-one -c worker\/wrangler.jsonc -e staging/);
  assert.match(text(), /--bookmark=before-it/);
  assert.ok(!/23457/.test(text()), 'an amount was printed');
  assert.equal((await history()).txns.length, 3);
  said = [];
  assert.equal(await goLive('staging', tools), true);
  assert.match(text(), /transactions: 3 before, 3 now, equal/);
});

test('what the old server stores between the migration and the deploy is copied', async () => {
  onDeploy = () => oldImport([3, 4, 5]);
  assert.equal(await goLive('production', tools), true);
  assert.match(text(), /Copying it/);
  assert.match(text(), /transactions: 5 before, 5 now, equal/);
  assert.match(text(), /-e ""/);
  assert.deepEqual((await history()).imports.map((i: { txnCount: number }) => i.txnCount).sort(), [2, 2, 3]);
});

test('a deploy that fails is tried again, then says what to do, and the next run finishes it', async () => {
  deployFails = 1;
  assert.equal(await goLive('staging', tools), true);
  deployFails = 3; said = []; answers = 401;
  assert.equal(await goLive('staging', tools), false);
  assert.match(text(), /NOT DONE: the database is ready[^]*run this again: node scripts\/go-live.ts staging[^]*rollback old-one/);
  await oldImport([6]); // the old server, still in use
  assert.equal(await goLive('staging', tools), true);
  assert.equal((await history()).txns.length, 4);
});

test('says when the new server does not answer, and when nothing could be changed', async () => {
  onDeploy = async () => { answers = 500; }; // no PEPPER
  assert.equal(await goLive('staging', tools), false);
  assert.match(text(), /does not answer as it should/);
  said = []; did = [];
  assert.equal(await goLive('staging', { ...tools, wrangler: async () => null }), false);
  assert.match(text(), /Nothing has changed/);
});

test('brings back nothing that was deleted since, and leaves claimed history alone', async () => {
  // History from before the switch, as it really is: not minutes old.
  await run("UPDATE imports_v2 SET imported_at = '2026-06-01T00:00:00.000Z'");
  assert.equal(await goLive('staging', tools), true);
  const [first] = (await history()).imports;
  assert.equal((await ask('DELETE', `/imports/${first.id}`, { token: OLD_KEY }))[0], 204);
  said = [];
  assert.equal(await goLive('staging', tools), false);
  assert.match(text(), /imports: 2 before, 1 now, NOT EQUAL/);
  assert.equal((await history()).imports.length, 1);

  const person = await signUp();
  assert.equal((await ask('POST', '/auth/claim', { token: person.token, body: { accessKey: OLD_KEY } }))[0], 204);
  await oldImport([7]);
  said = [];
  assert.equal(await goLive('staging', tools), true);
  assert.match(text(), /claimed the history/);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM accounts_v3 WHERE user_id = ?').bind(PLACEHOLDER).first()).n, 0);
});

test('scripts that write to production refuse anything else before they start', () => {
  // A useless token, so that even a mistake in the scripts could reach no real server from here.
  const env = { ...process.env, CLOUDFLARE_API_TOKEN: 'none', CLOUDFLARE_ACCOUNT_ID: 'none' };
  const start = (script: string, ...args: string[]) => spawnSync(process.execPath, [fileURLToPath(new URL(`../scripts/${script}.ts`, import.meta.url)), ...args], { encoding: 'utf8', env });
  for (const address of ['https://expense-tracker-staging.example.workers.dev', 'https://example.com', 'http://localhost:8787', '']) {
    const { status, stderr, stdout } = start('pair', address);
    assert.deepEqual([status, stdout], [1, ''], address);
    assert.match(stderr, /disconnects the phone/);
  }
  for (const args of [[], ['development'], ['staging', 'production']]) assert.match(start('go-live', ...args).stderr, /Usage/);
});
