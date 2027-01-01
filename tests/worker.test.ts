/// <reference types="node" />
// Runs the real handler against wrangler's local, in-memory D1. Nothing here contacts Cloudflare.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getPlatformProxy } from 'wrangler';
import { CATEGORIES, txnId } from '../src/contract.ts';
import type { ImportRequest, ImportResult, Snapshot, Txn } from '../src/contract.ts';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
// A variable path keeps the worker out of this tsconfig, which has DOM types; `tsc -p worker` checks it.
const workerPath = '../worker/index.ts';
const worker: { fetch(req: Request, env: unknown): Promise<Response> } = (await import(workerPath)).default;

const TOKEN = 'test-token';
const TOKEN_HASH = createHash('sha256').update(TOKEN).digest('hex');
// The server of these tests is the one from before accounts: the old access key, which still works.
const ENV = { TOKEN_HASH, PEPPER: 'ab'.repeat(32) };
const proxy = await getPlatformProxy<{ DB: any }>({
  configPath: path('../worker/wrangler.jsonc'), persist: false, remoteBindings: false,
});
const db = proxy.env.DB;
after(() => proxy.dispose());

const TABLES = { accounts: 'id', imports: 'id', transactions: 'id', import_rows: 'import_id, txn_id' };
const contents = async (suffix: string) => Object.fromEntries(await Promise.all(Object.entries(TABLES)
  .map(async ([table, key]) => [table, (await db.prepare(`SELECT * FROM ${table}${suffix} ORDER BY ${key}`).all()).results])));
let migrated: { before: object; old: object; copied: object; people: object };
before(async () => {
  const migrate = (name: string) => {
    const sql = readFileSync(path(`../worker/migrations/${name}.sql`), 'utf8').replace(/^--.*$/gm, '');
    return db.batch(sql.split(';').filter((s) => s.trim()).map((s) => db.prepare(s)));
  };
  await migrate('0001_init');
  // History from before the second migration: two statements that share a payment.
  const [a, x, y] = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
  const row = (day: number, category: string) => db.prepare("INSERT INTO transactions VALUES (?1 || '|' || ?2 || '|100|debit|0', ?1, ?2, 100, 'debit', ?3, 0)").bind(a, `2026-01-0${day}`, category);
  const link = (id: string, day: number) => db.prepare('INSERT INTO import_rows VALUES (?, ?)').bind(id, `${a}|2026-01-0${day}|100|debit|0`);
  await db.batch([
    db.prepare("INSERT INTO accounts VALUES (?, 'HDFC')").bind(a),
    ...[x, y].map((id) => db.prepare("INSERT INTO imports VALUES (?, ?, '2026-01-01', '2026-01-31', 1, '2026-02-01T00:00:00.000Z')").bind(id, a)),
    row(1, 'Food'), row(2, 'Other'), row(3, 'Transfers'), link(x, 1), link(x, 2), link(y, 2), link(y, 3),
  ]);
  const old = await contents('');
  await migrate('0002_categories');
  const copied = await contents('_v2');
  await migrate('0003_accounts');
  assert.deepEqual(await contents('_v2'), copied);
  await migrate('0004_limits');
  migrated = { before: old, old: await contents(''), copied, people: await contents('_v3') };
});
beforeEach(() => db.batch(['_v3', '_v2', ''].map((suffix) => db.prepare(`DELETE FROM accounts${suffix}`))));

const raw = (method: string, url: string, init: RequestInit = {}, env: object = {}) =>
  worker.fetch(
    new Request('https://worker.test' + url, { method, headers: { Authorization: `Bearer ${TOKEN}` }, ...init }),
    { DB: db, ...ENV, ...env },
  );
const send = (method: string, url: string, body?: unknown) =>
  raw(method, url, body === undefined ? {} : { body: JSON.stringify(body) });
const snapshot = async (): Promise<Snapshot> => (await send('GET', '/data')).json();
const importOk = async (r: ImportRequest): Promise<ImportResult> => {
  const res = await send('POST', '/imports', r);
  assert.equal(res.status, 200);
  return res.json();
};

const account = { id: randomUUID(), bank: 'HDFC' } as const;
const txn = (day: number, over: Partial<Txn> = {}): Txn => ({
  date: `2026-01-${String(day).padStart(2, '0')}`, amountPaise: day * 100, direction: 'debit', category: 'Food', seq: 0, ...over,
});
const request = (txns: Txn[], over: Partial<ImportRequest> = {}): ImportRequest => ({
  account, periodStart: '2026-01-01', periodEnd: '2026-01-31', reconciled: true, txns, ...over,
});

test('the second migration copies every row and leaves the old tables as they were', () => {
  assert.deepEqual(migrated.old, migrated.before);
  assert.deepEqual(migrated.copied, migrated.before);
  assert.deepEqual(Object.values(migrated.copied).map((rows) => rows.length), [1, 2, 3, 4]);
});

test('the third migration copies every row to the placeholder user', () => {
  const user_id = '00000000-0000-0000-0000-000000000000';
  const owned = Object.entries(migrated.before).map(([table, rows]) => [table, rows.map((row: object) => ({ user_id, ...row }))]);
  assert.deepEqual(migrated.people, Object.fromEntries(owned));
});

test('many categories change together or not at all', async () => {
  await importOk(request([txn(1), txn(2), txn(3)]));
  const change = (day: number, category: string) => ({ id: txnId(account.id, txn(day)), category });
  const categories = async () => (await snapshot()).txns.map((t) => t.category).reverse();
  assert.equal((await send('PATCH', '/transactions', { changes: [change(1, 'Card bills'), change(2, 'People'), { id: 'gone', category: 'Food' }] })).status, 204);
  assert.deepEqual(await categories(), ['Card bills', 'People', 'Food']);
  for (const bad of [{ changes: [] }, { changes: [change(1, 'Rent'), change(2, 'Ravi')] }, { changes: [{ ...change(1, 'Rent'), merchant: 'x' }] }, { changes: [change(1, 'Rent')], note: 'x' }, { ...change(1, 'Rent'), changes: [change(1, 'Rent')] }, { changes: Array(3001).fill(change(1, 'Rent')) }])
    assert.equal((await send('PATCH', '/transactions', bad)).status, 400);
  assert.deepEqual(await categories(), ['Card bills', 'People', 'Food']);
});

test('every category can be stored, and erasing also empties the tables from before the migration', async () => {
  await importOk(request(CATEGORIES.map((category, i) => txn(i + 1, { category }))));
  assert.deepEqual((await snapshot()).txns.map((t) => t.category).reverse(), [...CATEGORIES]);
  for (const table of ['accounts', 'accounts_v2']) await db.prepare(`INSERT INTO ${table} VALUES (?, 'HDFC')`).bind(account.id).run();
  assert.equal((await send('DELETE', '/data')).status, 204);
  for (const suffix of ['', '_v2', '_v3']) assert.deepEqual(await contents(suffix), { accounts: [], imports: [], transactions: [], import_rows: [] });
});

test('rejects a missing or wrong token before anything else, and fails closed without the secret', async () => {
  const attempts: Record<string, string>[] = [{}, { Authorization: 'Bearer wrong' }, { Authorization: TOKEN }, { Authorization: `Bearer ${TOKEN_HASH}` }];
  for (const headers of attempts) {
    assert.equal((await raw('GET', '/data', { headers })).status, 401);
    assert.equal((await raw('GET', '/nope', { headers })).status, 401);
    assert.equal((await raw('OPTIONS', '/data', { headers })).status, 401);
    assert.equal((await raw('POST', '/imports', { headers, body: 'x'.repeat(600_000) })).status, 401);
  }
  assert.equal((await raw('GET', '/data')).status, 200);
  for (const bad of ['', 'short', TOKEN_HASH.toUpperCase()])
    assert.equal((await raw('GET', '/data', {}, { TOKEN_HASH: bad })).status, 500);
  // Deleted on purpose, or an environment that never had one: the key opens nothing.
  assert.equal((await raw('GET', '/data', {}, { TOKEN_HASH: undefined })).status, 401);
});

test('sets safe headers, and CORS only when DEV_ORIGIN is set', async () => {
  const res = await raw('GET', '/data');
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
  const dev = { DEV_ORIGIN: 'http://localhost:8081' };
  const preflight = await raw('OPTIONS', '/data', { headers: {} }, dev);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), dev.DEV_ORIGIN);
  assert.equal((await raw('GET', '/data', { headers: {} }, dev)).status, 401);
});

test('rejects anything outside the contract and stores nothing', async () => {
  const bad = [
    request([{ ...txn(1), merchant: 'Secret Shop' } as Txn]),
    { ...request([txn(1)]), accountNumber: '50100123456789' },
    request([txn(1)], { account: { ...account, nickname: 'Salary' } as typeof account }),
    request([txn(1, { amountPaise: 1.5 })]),
    request([txn(1, { date: '2026-02-30' })]),
    request([]),
    request([txn(1)], { periodStart: '2026-02-01' }),
  ];
  for (const body of bad) {
    const res = await send('POST', '/imports', body);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Invalid request' });
  }
  const res = await raw('POST', '/imports', { body: '{oops' });
  assert.deepEqual([res.status, await res.json()], [400, { error: 'Invalid JSON' }]);
  assert.deepEqual(await snapshot(), { accounts: [], imports: [], txns: [] });
});

test('imports and returns exactly the contract shape', async () => {
  const { importId, ...counts } = await importOk(request([txn(1), txn(2, { direction: 'credit', category: 'Income', seq: 1 })], { reconciled: false }));
  assert.deepEqual(counts, { inserted: 2, duplicates: 0 });
  const data = await snapshot();
  assert.deepEqual(data.accounts, [account]);
  const [{ importedAt, ...record }] = data.imports;
  assert.ok(Math.abs(Date.parse(importedAt) - Date.now()) < 60_000);
  assert.deepEqual(record, {
    id: importId, accountId: account.id, periodStart: '2026-01-01', periodEnd: '2026-01-31', reconciled: false, txnCount: 2,
  });
  const second = txn(2, { direction: 'credit', category: 'Income', seq: 1 });
  assert.deepEqual(data.txns[0], { ...second, id: txnId(account.id, second), accountId: account.id });
});

test('re-import adds nothing, lists the statement once, and keeps a corrected category', async () => {
  await importOk(request([txn(1), txn(2)]));
  const id = txnId(account.id, txn(1));
  assert.equal((await send('PATCH', '/transactions', { id, category: 'Groceries' })).status, 204);
  assert.equal((await send('PATCH', '/transactions', { id, category: 'Nonsense' })).status, 400);
  assert.equal((await send('PATCH', '/transactions', { id: 'unknown', category: 'Food' })).status, 404);

  assert.deepEqual(await importOk(request([txn(1), txn(2)])), { importId: '', inserted: 0, duplicates: 2 });
  const data = await snapshot();
  assert.deepEqual(data.imports.map((i) => i.txnCount), [2]);
  assert.equal(data.txns.find((t) => t.id === id)?.category, 'Groceries');
});

test('importing again fills in only what was Other, updates reconciled and adds no rows', async () => {
  const [a, b, c, d] = [1, 2, 3, 4].map((day) => txn(day, { category: 'Other' }));
  await importOk(request([a, b, { ...c, category: 'Food' }, d], { reconciled: false }));
  await send('PATCH', '/transactions', { id: txnId(account.id, b), category: 'Rent' });
  const again = [a, b, c, d].map((t) => ({ ...t, category: 'Investments' as const }));
  assert.deepEqual(await importOk(request([...again.slice(0, 3), d])), { importId: '', inserted: 0, duplicates: 4 });
  const data = await snapshot();
  assert.deepEqual(data.txns.map((t) => t.category), ['Other', 'Food', 'Rent', 'Investments']); // newest first
  assert.deepEqual(data.imports.map((i) => [i.reconciled, i.txnCount]), [[true, 4]]);
});

test('overlapping statements add only the new rows, and identical payments stay separate by seq', async () => {
  await importOk(request([txn(1), txn(2)]));
  const { inserted, duplicates } = await importOk(request([txn(2), txn(2, { seq: 1 }), txn(3)]));
  assert.deepEqual([inserted, duplicates], [2, 1]);
  const data = await snapshot();
  assert.equal(data.txns.length, 4);
  assert.deepEqual(data.imports.map((i) => i.txnCount).sort(), [2, 3]);
});

test('undo removes only that import, and the account once nothing is left', async () => {
  const a = await importOk(request([txn(1)]));
  const b = await importOk(request([txn(1), txn(2)]));
  assert.equal((await send('DELETE', `/imports/${b.importId}`)).status, 204);
  let data = await snapshot();
  assert.deepEqual([data.accounts.length, data.imports.length, data.txns.length], [1, 1, 1]);
  assert.equal((await send('DELETE', `/imports/${b.importId}`)).status, 404);
  assert.equal((await send('DELETE', '/imports/')).status, 404);
  assert.equal((await send('DELETE', `/imports/${a.importId}`)).status, 204);
  data = await snapshot();
  assert.deepEqual(data, { accounts: [], imports: [], txns: [] });
});

test('undoing either of two overlapping imports keeps what the other contains, with corrections', async () => {
  const april = await importOk(request([txn(1), txn(2), txn(9)], { periodEnd: '2026-01-30' }));
  await importOk(request([txn(1), txn(2), txn(3)]));
  const id = txnId(account.id, txn(1));
  await send('PATCH', '/transactions', { id, category: 'Rent' });
  await send('DELETE', `/imports/${april.importId}`);
  const data = await snapshot();
  assert.deepEqual(data.txns.map((t) => t.date.slice(8)), ['03', '02', '01']);
  assert.equal(data.txns[2].category, 'Rent');
  assert.deepEqual(data.imports.map((i) => i.txnCount), [3]);
});

test('a clean import whose rows were all known still protects them', async () => {
  const bad = await importOk(request([txn(1), txn(2), txn(3)], { reconciled: false }));
  assert.equal((await importOk(request([txn(1), txn(2)]))).importId, '');
  await send('DELETE', `/imports/${bad.importId}`);
  assert.equal((await snapshot()).txns.length, 2);
});

test('a failure part-way stores nothing and reveals nothing', async () => {
  await db.prepare(`CREATE TRIGGER boom BEFORE INSERT ON transactions_v3 WHEN NEW.amount_paise = 300
    BEGIN SELECT RAISE(ABORT, 'secret detail'); END`).run();
  try {
    const res = await send('POST', '/imports', request([txn(1), txn(2), txn(3)]));
    assert.deepEqual([res.status, await res.json()], [500, { error: 'Server error' }]);
    assert.deepEqual(await snapshot(), { accounts: [], imports: [], txns: [] });
  } finally {
    await db.prepare('DROP TRIGGER boom').run();
  }
});

test('imports 3000 rows in one batch, then erases everything', async () => {
  let calls = 0;
  const counted = new Proxy(db, {
    get: (target, key) => (key !== 'batch' ? target[key].bind(target) : (s: unknown[]) => (calls++, target.batch(s))),
  });
  const txns = Array.from({ length: 3000 }, (_, i) => txn((i % 31) + 1, { amountPaise: 1e12 - i, category: 'Entertainment' }));
  const res = await raw('POST', '/imports', { body: JSON.stringify(request(txns)) }, { DB: counted });
  assert.equal(((await res.json()) as ImportResult).inserted, 3000);
  assert.equal(calls, 1);
  assert.equal((await snapshot()).txns.length, 3000);
  assert.equal((await send('POST', '/imports', request([...txns, txn(1)]))).status, 400);
  assert.equal((await send('DELETE', '/data')).status, 204);
  assert.deepEqual(await snapshot(), { accounts: [], imports: [], txns: [] });
});

test('stops reading an oversized body, with or without Content-Length', async () => {
  assert.equal((await raw('POST', '/imports', { body: 'x'.repeat(600_000) })).status, 413);
  let sent = 0;
  const endless = new ReadableStream({
    pull(controller) {
      sent += 65_536;
      controller.enqueue(new Uint8Array(65_536));
    },
  });
  const res = await raw('POST', '/imports', { body: endless, duplex: 'half' } as RequestInit);
  assert.deepEqual([res.status, await res.json()], [413, { error: 'Request is too large' }]);
  assert.ok(sent < 1_000_000, `read ${sent} bytes`);
});

test('the database has no free-text column', async () => {
  const columns = {
    users: ['id', 'email', 'salt', 'key_hash', 'recovery_hash', 'failed', 'locked_until', 'created_at', 'imported_day', 'imported_rows'],
    before_accounts: ['only_row', 'user_id'],
    sessions: ['token_hash', 'user_id', 'expires_at'],
    accounts_v3: ['user_id', 'id', 'bank'],
    imports_v3: ['user_id', 'id', 'account_id', 'period_start', 'period_end', 'reconciled', 'imported_at'],
    import_rows_v3: ['user_id', 'import_id', 'txn_id'],
    transactions_v3: ['user_id', 'id', 'account_id', 'date', 'amount_paise', 'direction', 'category', 'seq'],
  };
  const { results } = await db.prepare(`SELECT m.name AS tbl, c.name AS col FROM sqlite_master m, pragma_table_info(m.name) c
    WHERE m.type = 'table' AND (m.name LIKE '%_v3' OR m.name IN ('users', 'before_accounts', 'sessions')) ORDER BY m.name, c.cid`).all();
  const found = Object.groupBy(results as { tbl: string; col: string }[], (r) => r.tbl);
  assert.deepEqual(Object.fromEntries(Object.entries(found).map(([t, rows]) => [t, rows!.map((r) => r.col)])), columns);
  // The database itself refuses text in every column, whatever the Worker does.
  await importOk(request([txn(1)]));
  await db.prepare("INSERT INTO sessions SELECT ?, id, 0 FROM users").bind('a'.repeat(64)).run();
  for (const [table, names] of Object.entries(columns))
    for (const column of names)
      await assert.rejects(db.prepare(`UPDATE ${table} SET ${column} = 'SWIGGY'`).run(), /constraint|cannot store|mismatch/i, `${table}.${column}`);
  // A category is letters, short, one or two words. Anything that could be a number, an ID or a sentence is refused.
  for (const text of ['swiggy', 'Ravi1', 'Ravi Testwala', 'a@b', 'Rent for april', 'Rent  x', 'Rent ', '', 'Ra', 'Rent\n'])
    await assert.rejects(db.prepare('UPDATE transactions_v3 SET category = ?').bind(text).run(), /constraint/i, text);
  // An address looks like one, and only the placeholder has none.
  const add = (email: string | null) => db.prepare("INSERT INTO users (id, email, salt, key_hash, recovery_hash) VALUES (?, ?, ?, ?, ?)")
    .bind(randomUUID(), email, 'a'.repeat(32), 'a'.repeat(64), 'a'.repeat(64)).run();
  for (const email of [null, '', 'ravi', 'Ravi@example.com', 'ravi@example', 'a b@example.com', 'a@b@example.com', 'r\u00e4vi@example.com', `${'a'.repeat(250)}@b.co`])
    await assert.rejects(add(email), /constraint/i, String(email));
});
