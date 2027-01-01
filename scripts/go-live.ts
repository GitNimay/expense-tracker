// node scripts/go-live.ts staging|production   moves an environment from the access key to accounts, in one go
// Safe to run again at any point: every step looks at what is there, and the tables of the old server are only ever read.
// Between the migration and the deploy the old server still answers, and writes to the old tables (_v2). That gap is kept
// to seconds, and what was imported in it is copied. Prints counts, never amounts, addresses or secrets.
/// <reference types="node" />
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setPepper } from './secrets.ts';

export type Environment = 'staging' | 'production';
/** What tests replace. `wrangler` gets its arguments without config and environment, and answers null if it failed. */
export type Tools = {
  wrangler(...args: string[]): Promise<string | null>;
  setPepper(): boolean;
  /** Status of an empty POST /auth/signin: 400 from the new server with its PEPPER, 401 from the old one. */
  probe(): Promise<number>;
  wait(seconds: number): Promise<unknown>;
  say(line: string): void;
};

const MIGRATION = '0003_accounts.sql';
const PLACEHOLDER = "'00000000-0000-0000-0000-000000000000'";
const UNCLAIMED = `(SELECT user_id FROM before_accounts) = ${PLACEHOLDER}`;
const TABLES = { accounts: 'id', imports: 'id', transactions: 'id', import_rows: 'import_id, txn_id' };

/** Only imports from after the migration (five minutes early, which costs nothing): anything older that is missing was
 *  deleted by the person since, and must not come back. */
const GAP = `SELECT id FROM imports_v2 WHERE unixepoch(imported_at) >= (SELECT unixepoch(applied_at) - 300 FROM d1_migrations WHERE name = '${MIGRATION}')`;
const COPY = [
  `INSERT INTO accounts_v3 (user_id, id, bank) SELECT ${PLACEHOLDER}, id, bank FROM accounts_v2
    WHERE id IN (SELECT account_id FROM imports_v2 WHERE id IN (${GAP})) AND ${UNCLAIMED} ON CONFLICT DO NOTHING`,
  `INSERT INTO imports_v3 (user_id, id, account_id, period_start, period_end, reconciled, imported_at)
    SELECT ${PLACEHOLDER}, id, account_id, period_start, period_end, reconciled, imported_at FROM imports_v2
    WHERE id IN (${GAP}) AND ${UNCLAIMED} ON CONFLICT DO NOTHING`,
  `INSERT INTO transactions_v3 (user_id, id, account_id, date, amount_paise, direction, category, seq)
    SELECT ${PLACEHOLDER}, id, account_id, date, amount_paise, direction, category, seq FROM transactions_v2
    WHERE id IN (SELECT txn_id FROM import_rows_v2 WHERE import_id IN (${GAP})) AND ${UNCLAIMED} ON CONFLICT DO NOTHING`,
  `INSERT INTO import_rows_v3 (user_id, import_id, txn_id) SELECT ${PLACEHOLDER}, import_id, txn_id FROM import_rows_v2
    WHERE import_id IN (${GAP}) AND ${UNCLAIMED} ON CONFLICT DO NOTHING`,
].join(';\n');
const total = (from: string) => `(SELECT coalesce(sum(CASE direction WHEN 'debit' THEN -amount_paise ELSE amount_paise END), 0) || '|' || coalesce(sum(amount_paise), 0) FROM ${from})`;
const COMPARE = `SELECT ${[
  ...Object.entries(TABLES).flatMap(([table, key]) => {
    const [old, now] = [`SELECT ${key} FROM ${table}_v2`, `SELECT ${key} FROM ${table}_v3 WHERE user_id = ${PLACEHOLDER}`];
    return [`(SELECT count(*) FROM (${old})) AS ${table}_old`, `(SELECT count(*) FROM (${now})) AS ${table}_new`,
      `(SELECT count(*) FROM (${old} EXCEPT ${now})) AS ${table}_missing`];
  }),
  `${total('transactions_v2')} = ${total(`transactions_v3 WHERE user_id = ${PLACEHOLDER}`)} AS amounts`,
].join(',\n')}`;

/** Answers whether everything is as it should be. */
export async function goLive(environment: Environment, { wrangler, setPepper, probe, wait, say }: Tools): Promise<boolean> {
  const again = `node scripts/go-live.ts ${environment}`;
  const flags = `-c worker/wrangler.jsonc -e ${environment === 'production' ? '""' : environment}`;
  /** The rows of the last statement, or null. */
  const query = async (sql: string): Promise<Record<string, any>[] | null> => {
    const out = await wrangler('d1', 'execute', 'DB', '--remote', '--json', '--yes', '--command', sql);
    return out === null ? null : JSON.parse(out).at(-1).results;
  };
  const stop = (problem: string) => { say(problem); return false; };
  const appliedAt = async () => (await query(`SELECT strftime('%Y-%m-%dT%H:%M:%SZ', applied_at) AS at FROM d1_migrations WHERE name = '${MIGRATION}'`))?.map((r) => r.at as string);

  say(`1. Checking ${environment}`);
  if (await wrangler('deploy', '--dry-run') === null) return stop('The new server does not build. Nothing has changed.');
  const applied = await appliedAt();
  if (!applied) return stop('Could not read the database. Nothing has changed. Is wrangler signed in?');
  const info = await wrangler('d1', 'time-travel', 'info', 'DB', '--json',
    ...(applied.length ? ['--timestamp', new Date(Date.parse(applied[0]) - 60_000).toISOString()] : []));
  const bookmark = info && (JSON.parse(info).bookmark as string);
  if (!bookmark && !applied.length) return stop('Could not get a bookmark to go back to. Nothing has changed.');
  say(`   Bookmark of the database before the migration: ${bookmark ?? 'older than can be restored'}`);

  say('2. PEPPER');
  try {
    say(setPepper() ? '   Set.' : '   Is there already, and stays.');
  } catch (e) {
    return stop(`${(e as Error).message} The app in use is not affected. Run this again: ${again}`);
  }

  say('3. Migrating, and deploying at once');
  if (await wrangler('d1', 'migrations', 'apply', 'DB', '--remote') === null)
    return stop(`The migration failed. The old server goes on working with the old tables, which are never changed. Run this again: ${again}`);
  let deployed = false;
  for (let attempt = 1; attempt <= 3 && !deployed; attempt++) {
    if (attempt > 1) { say('   The deploy failed. Trying again.'); await wait(5); }
    deployed = await wrangler('deploy') !== null;
  }
  const at = (await appliedAt())?.[0];
  const list = at ? await wrangler('deployments', 'list', '--json') : null;
  const before = list && (JSON.parse(list) as { created_on: string; versions: { version_id: string }[] }[])
    .filter((d) => Date.parse(d.created_on) < Date.parse(at!)).sort((a, b) => Date.parse(a.created_on) - Date.parse(b.created_on)).at(-1);
  const rollback = () => {
    say('To go back to the server from before accounts, which finds its tables as it left them (later imports are not in them):');
    say(before ? `   npx wrangler rollback ${before.versions[0].version_id} ${flags}` : `   npx wrangler deployments list ${flags}   and then   npx wrangler rollback <version> ${flags}`);
    if (bookmark) {
      say('Only if the database itself is damaged, within 7 days. It also undoes everything stored since, by everybody:');
      say(`   npx wrangler d1 time-travel restore DB --bookmark=${bookmark} ${flags}`);
    }
  };
  if (!deployed) {
    say(`NOT DONE: the database is ready, but the new server could not be deployed.
The old server goes on working, and nothing is lost: what it stores meanwhile is copied by the next run.
See what is wrong with   npx wrangler deploy ${flags}   and then run this again: ${again}`);
    rollback();
    return false;
  }

  say('4. Waiting for the new server to answer');
  let seen = 0;
  for (let i = 0; i < 40 && seen < 3; i++) {
    if (i) await wait(2);
    const status = await probe().catch(() => 0);
    seen = status === 400 || status === 429 ? seen + 1 : 0; // 429: asked too often, which the old one never said
  }
  if (seen < 3) {
    rollback();
    return stop(`NOT DONE: it is deployed but does not answer as it should. Run this again in a few minutes: ${again}`);
  }
  await wait(10); // requests the old one is still working on

  say('5. Comparing the old tables with the new ones');
  const [state] = (await query(`SELECT ${UNCLAIMED} AS unclaimed`)) ?? [];
  if (!state) { rollback(); return stop(`Could not compare: the database did not answer. Run this again: ${again}`); }
  let good = true;
  if (!state.unclaimed) say('   An account has claimed the history (or deleted it) already, so nothing is copied or compared.');
  else {
    let [found] = (await query(COMPARE)) ?? [];
    const missing = () => Object.keys(TABLES).reduce((n, table) => n + found[`${table}_missing`], 0);
    if (found && missing()) {
      say('   The old server stored something in between. Copying it.');
      await query(COPY);
      [found] = (await query(COMPARE)) ?? [];
    }
    if (!found) { rollback(); return stop(`Could not compare: the database did not answer. Run this again: ${again}`); }
    for (const table of Object.keys(TABLES)) {
      const equal = found[`${table}_old`] === found[`${table}_new`] && !found[`${table}_missing`];
      good &&= equal;
      say(`   ${table}: ${found[`${table}_old`]} before, ${found[`${table}_new`]} now, ${equal ? 'equal' : 'NOT EQUAL'}`);
    }
    good &&= Boolean(found.amounts);
    say(`   total of all amounts: ${found.amounts ? 'equal' : 'NOT EQUAL'}`);
    if (!good) say('   Expected if the app has been used since the new server took over, or an import was undone in between. Otherwise go back, as below.');
  }
  say(good ? `Done. ${environment} has accounts.` : `${environment} has accounts, but look at the difference above.`);
  rollback();
  return good;
}

async function main() {
  const [environment, ...rest] = process.argv.slice(2);
  if ((environment !== 'staging' && environment !== 'production') || rest.length) {
    console.error('Usage: node scripts/go-live.ts staging|production');
    process.exit(1);
  }
  const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
  const { url } = JSON.parse(readFileSync(path('../environments.json'), 'utf8'))[environment] as { url: string };
  const good = await goLive(environment, {
    // Runs wrangler's own file with node: no shell, no .cmd shim. What it says is shown only when it fails.
    wrangler: (...args) => new Promise((done) => execFile(process.execPath,
      [path('../node_modules/wrangler/bin/wrangler.js'), ...args, '-c', path('../worker/wrangler.jsonc'), '-e', environment === 'production' ? '' : environment],
      { maxBuffer: 64 * 1024 * 1024, env: { ...process.env, CI: '1', WRANGLER_HIDE_BANNER: 'true' } },
      (error, stdout, stderr) => { if (error) console.error(`${stdout}\n${stderr}`.trim()); done(error ? null : stdout); })),
    setPepper: () => setPepper(environment),
    probe: async () => (await fetch(`${url}/auth/signin`, { method: 'POST', body: '{}' })).status,
    wait: (seconds) => new Promise((done) => setTimeout(done, seconds * 1000)),
    say: console.log,
  });
  if (!good) process.exitCode = 1;
}

if (import.meta.main) await main();
