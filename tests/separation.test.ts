/// <reference types="node" />
// Nobody can read, change or even notice what belongs to somebody else, knowing every id they use.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, test } from 'node:test';
import { txnId } from '../src/contract.ts';
import { ask, db, empty, newKey, OLD_KEY, PLACEHOLDER, send, signUp, statement, txn } from './server.ts';
import type { Person } from './server.ts';

const TABLES = { accounts_v3: 'id', imports_v3: 'id', transactions_v3: 'id', import_rows_v3: 'import_id, txn_id' };
const idOf = async (email: string | null) => email === null ? PLACEHOLDER
  : (await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()).id;
/** Every row that belongs to one person, sessions and password included. */
const rowsOf = async (userId: string) => ({
  users: (await db.prepare('SELECT * FROM users WHERE id = ?').bind(userId).all()).results,
  sessions: (await db.prepare('SELECT * FROM sessions WHERE user_id = ? ORDER BY token_hash').bind(userId).all()).results,
  ...Object.fromEntries(await Promise.all(Object.entries(TABLES).map(async ([table, key]) =>
    [table, (await db.prepare(`SELECT * FROM ${table} WHERE user_id = ? ORDER BY ${key}`).bind(userId).all()).results]))),
});
const importAs = async (token: string, body: unknown) => {
  const [status, result] = await ask('POST', '/imports', { token, body });
  assert.equal(status, 200);
  return result;
};
const nothing = { accounts: [], imports: [], txns: [] };

let a: Person, b: Person, aId: string;
const accountId = randomUUID(); // of A, and known to B
const aTxns = [txn(1), txn(2, { category: 'Rent' }), txn(3)];
let aImports: string[];
beforeEach(async () => {
  await empty();
  [a, b] = [await signUp('a@example.com'), await signUp('b@example.com')];
  aId = await idOf(a.email);
  aImports = [(await importAs(a.token, statement(accountId, aTxns))).importId,
    (await importAs(a.token, statement(accountId, [txn(3), txn(4)], { periodEnd: '2026-02-10' }))).importId];
});
/** Runs something as B, and proves that it left every row of A as it was and A's own view the same. */
async function untouched(act: () => Promise<unknown>) {
  const [rows, view] = [await rowsOf(aId), await ask('GET', '/data', { token: a.token })];
  await act();
  assert.deepEqual(await rowsOf(aId), rows);
  assert.deepEqual(await ask('GET', '/data', { token: a.token }), view);
}
/** Status, body and headers: everything by which B could tell two answers apart. */
const whole = async (...args: Parameters<typeof send>) => {
  const res = await send(...args);
  return { status: res.status, body: await res.text(), headers: Object.fromEntries(res.headers) };
};

test('with nothing of their own, B sees nothing, and A\'s ids answer exactly like ids that never existed', () => untouched(async () => {
  assert.deepEqual(await ask('GET', '/data', { token: b.token }), [200, nothing]);
  const as = (method: string, url: string, body?: unknown) => whole(method, url, { token: b.token, body });
  for (const id of aImports) {
    const real = await as('DELETE', `/imports/${id}`);
    assert.equal(real.status, 404);
    assert.deepEqual(real, await as('DELETE', `/imports/${randomUUID()}`));
  }
  const unknown = txnId(randomUUID(), txn(1));
  for (const t of aTxns) {
    const real = await as('PATCH', '/transactions', { id: txnId(accountId, t), category: 'Gifts' });
    assert.equal(real.status, 404);
    assert.deepEqual(real, await as('PATCH', '/transactions', { id: unknown, category: 'Gifts' }));
  }
  const many = (ids: string[]) => as('PATCH', '/transactions', { changes: ids.map((id) => ({ id, category: 'Gifts' })) });
  const real = await many(aTxns.map((t) => txnId(accountId, t)));
  assert.equal(real.status, 204);
  assert.deepEqual(real, await many([unknown]));
  for (const url of [`/imports/${aImports[0]}`, `/data?user_id=${aId}`, `/accounts/${accountId}`, `/users/${aId}`]) {
    const { body } = await as('GET', url);
    for (const id of [aId, accountId, a.email, ...aImports]) assert.ok(!body.includes(id), url);
  }
  assert.deepEqual(await ask('GET', '/data', { token: b.token }), [200, nothing]);
}));

test('importing with A\'s account id makes an account of B\'s own, and says nothing about A\'s', () => untouched(async () => {
  // The very same statement: A has all of it, yet none of it counts as already there.
  const same = await importAs(b.token, statement(accountId, aTxns, { account: { id: accountId, bank: 'ICICI' } }));
  assert.deepEqual([same.inserted, same.duplicates], [3, 0]);
  assert.ok(!aImports.includes(same.importId));
  const mine = (await ask('GET', '/data', { token: b.token }))[1];
  assert.deepEqual(mine.accounts, [{ id: accountId, bank: 'ICICI' }]);
  assert.deepEqual(mine.imports.map((i: { id: string; txnCount: number }) => [i.id, i.txnCount]), [[same.importId, 3]]);
  assert.equal(mine.txns.length, 3);
  // Undone, B's account goes as well, although A still has imports into one with that id.
  assert.equal((await ask('DELETE', `/imports/${same.importId}`, { token: b.token }))[0], 204);
  assert.deepEqual(await ask('GET', '/data', { token: b.token }), [200, nothing]);
}));

test('with identical ids on both sides, each change, undo and deletion reaches only one\'s own', async () => {
  const mine = await importAs(b.token, statement(accountId, [...aTxns, txn(4)]));
  const id = txnId(accountId, txn(1));
  const ownCategory = async () => (await ask('GET', '/data', { token: b.token }))[1].txns.find((t: { id: string }) => t.id === id)?.category;
  await untouched(async () => {
    assert.equal((await ask('PATCH', '/transactions', { token: b.token, body: { id, category: 'Gifts' } }))[0], 204);
    assert.equal(await ownCategory(), 'Gifts');
    assert.equal((await ask('PATCH', '/transactions', { token: b.token, body: { changes: aTxns.map((t) => ({ id: txnId(accountId, t), category: 'Cash' })) } }))[0], 204);
    assert.equal(await ownCategory(), 'Cash');
  });
  // The same file again replaces only one's own earlier import of it.
  await untouched(async () => assert.equal((await importAs(b.token, statement(accountId, aTxns))).inserted, 0));
  await untouched(async () => assert.equal((await ask('DELETE', `/imports/${aImports[0]}`, { token: b.token }))[0], 404));
  // A's imports hold the same rows. That must neither protect B's from the undo, nor be undone with them.
  await untouched(async () => assert.equal((await ask('DELETE', `/imports/${mine.importId}`, { token: b.token }))[0], 204));
  const left = (await ask('GET', '/data', { token: b.token }))[1];
  assert.deepEqual([left.accounts.length, left.imports.length, left.txns.length], [1, 1, 3]);
  await untouched(async () => assert.equal((await ask('DELETE', '/data', { token: b.token }))[0], 204));
  assert.deepEqual(await ask('GET', '/data', { token: b.token }), [200, nothing]);
});

test('even an import that reuses A\'s import id cannot be made to touch A\'s', async () => {
  // Import ids come from the server, so this cannot be asked for. The keys would hold all the same.
  const bId = await idOf(b.email);
  await importAs(b.token, statement(accountId, [txn(1)]));
  await db.batch([
    db.prepare("INSERT INTO imports_v3 (user_id, id, account_id, period_start, period_end, reconciled) VALUES (?, ?, ?, '2026-01-01', '2026-01-31', 1)").bind(bId, aImports[0], accountId),
    db.prepare('INSERT INTO import_rows_v3 VALUES (?, ?, ?)').bind(bId, aImports[0], txnId(accountId, txn(1))),
  ]);
  await untouched(async () => assert.equal((await ask('DELETE', `/imports/${aImports[0]}`, { token: b.token }))[0], 204));
  // And a row can only ever point at rows of the same person.
  const c = await idOf((await signUp('c@example.com')).email);
  for (const [sql, ...values] of [
    ["INSERT INTO imports_v3 (user_id, id, account_id, period_start, period_end, reconciled) VALUES (?, ?, ?, '2026-01-01', '2026-01-31', 1)", c, randomUUID(), accountId],
    ["INSERT INTO transactions_v3 VALUES (?, ?, ?, '2026-01-01', 100, 'debit', 'Food', 0)", c, txnId(accountId, txn(1)), accountId],
    ['INSERT INTO import_rows_v3 VALUES (?, ?, ?)', c, aImports[0], txnId(accountId, txn(1))],
  ]) await assert.rejects(db.prepare(sql).bind(...values).run(), /FOREIGN KEY/);
});

test('signing out, resetting, wrong passwords and deleting an account stay one\'s own', async () => {
  await importAs(b.token, statement(accountId, aTxns));
  const second = (await ask('POST', '/auth/signin', { body: { email: b.email, key: b.key } }))[1].token;
  await untouched(async () => assert.equal((await ask('POST', '/auth/signout', { token: second }))[0], 204));
  // B's password and code are not A's, and do not delete A from B's phone.
  await untouched(async () => {
    assert.equal((await ask('DELETE', '/account', { token: b.token, body: { key: a.key } }))[0], 401);
    assert.equal((await ask('DELETE', '/account', { token: b.token, body: { key: b.key, email: a.email } }))[0], 400);
  });
  await untouched(async () => {
    const [status, again] = await ask('POST', '/auth/reset', { body: { email: b.email, recoveryCode: b.recoveryCode, key: b.key } });
    assert.equal(status, 200);
    b = { ...b, ...again };
  });
  for (const body of [{ email: a.email, key: b.key }]) assert.equal((await ask('POST', '/auth/signin', { body }))[0], 401);
  assert.equal((await ask('POST', '/auth/reset', { body: { email: a.email, recoveryCode: b.recoveryCode, key: newKey() } }))[0], 401);
  assert.equal((await ask('GET', '/auth/me', { token: a.token }))[1].email, a.email);
  await untouched(async () => assert.equal((await ask('DELETE', '/account', { token: b.token, body: { key: b.key } }))[0], 204));
});

test('neither a claim nor the old access key reaches anybody else', async () => {
  await untouched(async () => {
    // The old key has the same ids as A, and B then claims them.
    await importAs(OLD_KEY, statement(accountId, [txn(1), txn(9)]));
    assert.equal((await ask('GET', '/data', { token: OLD_KEY }))[1].txns.length, 2);
    for (const id of aImports) assert.equal((await ask('DELETE', `/imports/${id}`, { token: OLD_KEY }))[0], 404);
    assert.equal((await ask('PATCH', '/transactions', { token: OLD_KEY, body: { id: txnId(accountId, txn(2)), category: 'Gifts' } }))[0], 404);
    assert.equal((await ask('POST', '/auth/claim', { token: b.token, body: { accessKey: OLD_KEY } }))[0], 204);
    assert.equal((await ask('GET', '/data', { token: b.token }))[1].txns.length, 2);
    assert.equal((await ask('DELETE', '/data', { token: OLD_KEY }))[0], 401); // it opens nothing any more
    assert.equal((await ask('GET', '/data', { token: b.token }))[1].txns.length, 2);
  });
  // A cannot claim what is B's now.
  assert.equal((await ask('POST', '/auth/claim', { token: a.token, body: { accessKey: OLD_KEY } }))[0], 409);
});

test('requests at the same time do not mix people up', async () => {
  const people = await Promise.all(Array.from({ length: 6 }, (_, i) => signUp(`p${i}@example.com`)));
  await Promise.all(people.map((p, i) => importAs(p.token, statement(accountId, Array.from({ length: i + 1 }, (_, n) => txn(n + 1))))));
  const seen = await Promise.all(people.map((p) => ask('GET', '/data', { token: p.token })));
  assert.deepEqual(seen.map(([, d]) => d.txns.length), [1, 2, 3, 4, 5, 6]);
});
