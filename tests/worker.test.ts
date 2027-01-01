/// <reference types="node" />
// Runs the real handler against wrangler's local, in-memory D1. Nothing here contacts Cloudflare.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getPlatformProxy } from 'wrangler';
import { txnId } from '../src/contract.ts';
import type { ImportRequest, ImportResult, Snapshot, Txn } from '../src/contract.ts';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
// A variable path keeps the worker out of this tsconfig, which has DOM types; `tsc -p worker` checks it.
const workerPath = '../worker/index.ts';
const worker: { fetch(req: Request, env: unknown): Promise<Response> } = (await import(workerPath)).default;

const TOKEN = 'test-token';
const TOKEN_HASH = createHash('sha256').update(TOKEN).digest('hex');
const proxy = await getPlatformProxy<{ DB: any }>({
  configPath: path('../worker/wrangler.jsonc'), persist: false, remoteBindings: false,
});
const db = proxy.env.DB;
after(() => proxy.dispose());

before(async () => {
  const sql = readFileSync(path('../worker/migrations/0001_init.sql'), 'utf8').replace(/^--.*$/gm, '');
  await db.batch(sql.split(';').filter((s) => s.trim()).map((s) => db.prepare(s)));
});
beforeEach(() => db.prepare('DELETE FROM accounts').run());

const raw = (method: string, url: string, init: RequestInit = {}, env: object = {}) =>
  worker.fetch(
    new Request('https://worker.test' + url, { method, headers: { Authorization: `Bearer ${TOKEN}` }, ...init }),
    { DB: db, TOKEN_HASH, ...env },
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

test('rejects a missing or wrong token before anything else, and fails closed without the secret', async () => {
  const attempts: Record<string, string>[] = [{}, { Authorization: 'Bearer wrong' }, { Authorization: TOKEN }, { Authorization: `Bearer ${TOKEN_HASH}` }];
  for (const headers of attempts) {
    assert.equal((await raw('GET', '/data', { headers })).status, 401);
    assert.equal((await raw('GET', '/nope', { headers })).status, 401);
    assert.equal((await raw('OPTIONS', '/data', { headers })).status, 401);
    assert.equal((await raw('POST', '/imports', { headers, body: 'x'.repeat(600_000) })).status, 401);
  }
  assert.equal((await raw('GET', '/data')).status, 200);
  for (const bad of [undefined, '', 'short', TOKEN_HASH.toUpperCase()])
    assert.equal((await raw('GET', '/data', {}, { TOKEN_HASH: bad })).status, 500);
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
  await db.prepare(`CREATE TRIGGER boom BEFORE INSERT ON transactions WHEN NEW.amount_paise = 300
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
  const { results } = await db.prepare(`SELECT m.name || '.' || c.name AS col FROM sqlite_master m, pragma_table_info(m.name) c
    WHERE m.type = 'table' AND m.name IN ('accounts', 'imports', 'import_rows', 'transactions') ORDER BY m.name, c.cid`).all();
  assert.deepEqual(results.map((r: { col: string }) => r.col), [
    'accounts.id', 'accounts.bank',
    'import_rows.import_id', 'import_rows.txn_id',
    'imports.id', 'imports.account_id', 'imports.period_start', 'imports.period_end', 'imports.reconciled', 'imports.imported_at',
    'transactions.id', 'transactions.account_id', 'transactions.date', 'transactions.amount_paise',
    'transactions.direction', 'transactions.category', 'transactions.seq',
  ]);
  // The database itself refuses text in every other column, whatever the Worker does.
  await importOk(request([txn(1)]));
  for (const [table, columns] of Object.entries({
    accounts: ['id', 'bank'],
    imports: ['id', 'account_id', 'period_start', 'period_end', 'reconciled', 'imported_at'],
    import_rows: ['import_id', 'txn_id'],
    transactions: ['id', 'account_id', 'date', 'amount_paise', 'direction', 'category', 'seq'],
  }))
    for (const column of columns)
      await assert.rejects(db.prepare(`UPDATE ${table} SET ${column} = 'SWIGGY'`).run(), /constraint|cannot store/i, `${table}.${column}`);
});
