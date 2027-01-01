/// <reference types="node" />
// Signing up, in and out, and everything that must be refused (docs/accounts.md).
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { beforeEach, test } from 'node:test';
import { txnId } from '../src/contract.ts';
import { ask, db, empty, ENV, newKey, OLD_KEY, PLACEHOLDER, realLimit, send, signUp, statement, txn } from './server.ts';

beforeEach(empty);
const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);
const me = (token: string) => ask('GET', '/auth/me', { token });
const signIn = (email: string, key: string) => ask('POST', '/auth/signin', { body: { email, key } });
const count = async (table: string, where = '1') => (await db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).first()).n;
const wrongSignIn = [401, { error: 'Wrong email or password' }];

test('sign up, in and out', async () => {
  const email = 'someone@example.com';
  const person = await signUp(email);
  assert.deepEqual(Object.keys(person).sort(), ['email', 'key', 'recoveryCode', 'token']);
  assert.match(person.token, /^[\w-]{43}$/);
  assert.match(person.recoveryCode, /^[0-9A-HJKMNP-TV-Z]{20}$/);
  assert.deepEqual(await me(person.token), [200, { email }]);

  const [status, again] = await signIn(email, person.key);
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(again).sort(), ['email', 'token']);
  assert.notEqual(again.token, person.token);
  // This phone only.
  assert.deepEqual(await ask('POST', '/auth/signout', { token: person.token }), [204, null]);
  assert.equal((await me(person.token))[0], 401);
  assert.equal((await ask('POST', '/auth/signout', { token: person.token }))[0], 401);
  assert.deepEqual(await me(again.token), [200, { email }]);
  assert.equal((await send('GET', '/data', { token: again.token })).headers.get('Cache-Control'), 'no-store');
});

test('a wrong password and an unknown address get the same answer and cause the same writes', async () => {
  const { email } = await signUp();
  const writes: number[][] = [];
  const counted = new Proxy(db, { get: (target, key) => (key !== 'batch' ? target[key].bind(target) : async (s: unknown[]) => {
    const results = await target.batch(s);
    writes.push(results.map((r: any) => r.meta.changes));
    return results;
  }) });
  for (const address of [email, 'nobody@example.com']) {
    assert.deepEqual(await ask('POST', '/auth/signin', { body: { email: address, key: newKey() }, env: { DB: counted } }), wrongSignIn);
    assert.deepEqual(await ask('POST', '/auth/reset', { body: { email: address, key: newKey(), recoveryCode: '0'.repeat(20) }, env: { DB: counted } }),
      [401, { error: 'Wrong email or recovery code' }]);
  }
  assert.equal(writes.length, 2); // one each: a wrong code is not counted
  assert.deepEqual(writes[0], writes[1]);
  // The placeholder that stands in for unknown addresses is never locked.
  for (let i = 0; i < 25; i++) assert.deepEqual(await signIn('nobody@example.com', newKey()), wrongSignIn);
});

test('an address belongs to one account, and there is room for so many', async () => {
  const { email } = await signUp();
  const attempt = (address: string, env = {}) => ask('POST', '/auth/signup', { body: { email: address, key: newKey() }, env });
  assert.equal((await attempt(email))[0], 409);
  assert.equal((await attempt('two@example.com', { MAX_USERS: '2' }))[0], 201);
  assert.equal((await attempt('three@example.com', { MAX_USERS: '2' }))[0], 403);
  assert.equal((await attempt(email, { MAX_USERS: '2' }))[0], 409);
  // At the same time as each other, too: one place, one address.
  const many = await Promise.all(Array.from({ length: 6 }, (_, i) => attempt(`p${i}@example.com`, { MAX_USERS: '3' })));
  assert.deepEqual(many.map(([s]) => s).sort(), [201, 403, 403, 403, 403, 403]);
  const twice = await Promise.all([1, 2, 3].map(() => attempt('same@example.com')));
  assert.deepEqual(twice.map(([s]) => s).sort(), [201, 409, 409]);
  // 1000 by default.
  await db.prepare(`WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
    INSERT INTO users (id, email, salt, key_hash, recovery_hash)
    SELECT printf('%08x-0000-4000-8000-000000000000', i), 'full' || i || '@example.com', ?, ?, ? FROM n`)
    .bind(999 - (await count('users', 'email IS NOT NULL')), 'a'.repeat(32), 'a'.repeat(64), 'a'.repeat(64)).run();
  assert.equal((await attempt('thousandth@example.com'))[0], 201);
  assert.equal((await attempt('last@example.com'))[0], 403);
  assert.equal(await count('sessions', 'user_id NOT IN (SELECT id FROM users)'), 0);
});

test('a recovery code sets a new password once, signs every phone out and is replaced', async () => {
  const person = await signUp();
  const other = await signUp();
  const [, second] = await signIn(person.email, person.key);
  const key = newKey();
  const reset = (recoveryCode: string) => ask('POST', '/auth/reset', { body: { email: person.email, recoveryCode, key } });
  assert.equal((await reset(other.recoveryCode))[0], 401);
  assert.equal((await me(person.token))[0], 200);
  // Sent twice at once, it works once.
  const [won, lost] = (await Promise.all([reset(person.recoveryCode), reset(person.recoveryCode)])).sort(([a], [b]) => a - b);
  assert.deepEqual([won[0], lost[0]], [200, 401]);
  assert.deepEqual(Object.keys(won[1]).sort(), ['email', 'recoveryCode', 'token']);
  assert.notEqual(won[1].recoveryCode, person.recoveryCode);
  assert.equal((await reset(person.recoveryCode))[0], 401);
  for (const token of [person.token, second.token]) assert.equal((await me(token))[0], 401);
  for (const token of [won[1].token, other.token]) assert.equal((await me(token))[0], 200);
  assert.deepEqual(await signIn(person.email, person.key), wrongSignIn);
  assert.equal((await signIn(person.email, key))[0], 200);
  assert.equal((await reset(won[1].recoveryCode))[0], 200);
});

test('ten wrong answers in a row lock an account for 15 minutes, even all at once', async () => {
  const person = await signUp();
  const other = await signUp();
  for (let i = 0; i < 9; i++) assert.equal((await signIn(person.email, newKey()))[0], 401);
  assert.equal((await signIn(person.email, person.key))[0], 200); // in a row: this starts again

  const guesses = await Promise.all(Array.from({ length: 25 }, () => signIn(person.email, newKey())));
  assert.deepEqual([401, 429].map((s) => guesses.filter(([status]) => status === s).length), [10, 15]);
  // Now the right password is refused too, wherever it is asked for, and the wait is said.
  const locked = await send('POST', '/auth/signin', { body: { email: person.email, key: person.key } });
  assert.equal(locked.status, 429);
  const wait = Number(locked.headers.get('Retry-After'));
  assert.ok(wait > 880 && wait <= 900, String(wait));
  assert.equal((await ask('DELETE', '/account', { token: person.token, body: { key: person.key } }))[0], 429);
  assert.equal((await ask('POST', '/auth/recovery', { token: person.token, body: { key: person.key } }))[0], 429);
  // Phones that are signed in, and everybody else, are not affected.
  assert.equal((await me(person.token))[0], 200);
  assert.equal((await signIn(other.email, other.key))[0], 200);

  const pass = () => db.prepare('UPDATE users SET locked_until = unixepoch() - 1 WHERE email = ?').bind(person.email).run();
  await pass();
  for (let i = 0; i < 9; i++) assert.equal((await signIn(person.email, newKey()))[0], 401); // ten more, not one
  assert.equal((await signIn(person.email, person.key))[0], 200);
  assert.deepEqual(await db.prepare('SELECT failed, locked_until FROM users WHERE email = ?').bind(person.email).first(), { failed: 0, locked_until: 0 });
  // Wrong passwords for deleting the account count as well.
  for (let i = 0; i < 10; i++) assert.equal((await ask('DELETE', '/account', { token: person.token, body: { key: newKey() } }))[0], 401);
  assert.equal((await signIn(person.email, person.key))[0], 429);
});

test('a recovery code is never counted, works on a locked account and unlocks it', async () => {
  const person = await signUp();
  const reset = (recoveryCode: string) => ask('POST', '/auth/reset', { body: { email: person.email, recoveryCode, key: person.key } });
  for (let i = 0; i < 12; i++) assert.equal((await reset('0'.repeat(20)))[0], 401);
  assert.equal((await signIn(person.email, person.key))[0], 200);
  for (let i = 0; i < 10; i++) await signIn(person.email, newKey());
  assert.equal((await reset('0'.repeat(20)))[0], 401);
  assert.equal((await signIn(person.email, person.key))[0], 429); // a wrong code unlocks nothing
  assert.equal((await reset(person.recoveryCode))[0], 200);
  assert.equal((await signIn(person.email, person.key))[0], 200);
});

test('a new recovery code for whoever knows the password replaces the old one', async () => {
  const [person, other] = [await signUp(), await signUp()];
  const ask4 = (token: string, body: object) => ask('POST', '/auth/recovery', { token, body });
  assert.equal((await ask4(person.token, { key: other.key }))[0], 401);
  assert.equal((await ask4(person.token, {}))[0], 400);
  assert.equal((await ask4('', { key: person.key }))[0], 401);
  assert.equal((await ask4(OLD_KEY, { key: person.key }))[0], 401); // the placeholder has no password
  const [status, answer] = await ask4(person.token, { key: person.key });
  assert.deepEqual([status, Object.keys(answer)], [200, ['recoveryCode']]);
  assert.match(answer.recoveryCode, /^[0-9A-HJKMNP-TV-Z]{20}$/);
  assert.equal((await me(person.token))[0], 200); // nobody is signed out
  const reset = (p: typeof person, recoveryCode: string) => ask('POST', '/auth/reset', { body: { email: p.email, recoveryCode, key: p.key } });
  assert.equal((await reset(person, person.recoveryCode))[0], 401);
  assert.equal((await reset(person, answer.recoveryCode))[0], 200);
  assert.equal((await reset(other, other.recoveryCode))[0], 200);
  // Wrong passwords here count for the lock.
  const again = (await signIn(person.email, person.key))[1].token;
  for (let i = 0; i < 10; i++) assert.equal((await ask4(again, { key: newKey() }))[0], 401);
  assert.equal((await signIn(person.email, person.key))[0], 429);
});

test('limits attempts per connecting address, before looking at them', async () => {
  const keys: string[] = [];
  const AUTH_LIMIT = { limit: async ({ key }: { key: string }) => ({ success: keys.push(key) > 99 }) };
  const headers = { 'CF-Connecting-IP': '203.0.113.7' };
  for (const route of ['signup', 'signin', 'reset']) { // signing up has a limit of its own
    const res = await send('POST', `/auth/${route}`, { headers, body: 'nonsense', env: { [route === 'signup' ? 'SIGNUP_LIMIT' : 'AUTH_LIMIT']: AUTH_LIMIT } });
    assert.deepEqual([res.status, res.headers.get('Retry-After'), await res.json()], [429, '60', { error: 'Too many attempts' }]);
  }
  assert.deepEqual(keys, Array(3).fill('203.0.113.7'));
  // Signed-in routes are not limited, and without the binding nobody gets in.
  const { token } = await signUp();
  assert.equal((await ask('GET', '/data', { token, env: { AUTH_LIMIT } }))[0], 200);
  assert.equal(keys.length, 3);
  assert.equal((await ask('POST', '/auth/signin', { body: {}, env: { AUTH_LIMIT: undefined } }))[0], 500);
  // One IPv6 connection has 2^64 addresses, and counts as one.
  const network = async (ip: string) => {
    let counted = '';
    await ask('POST', '/auth/signin', { headers: { 'CF-Connecting-IP': ip }, body: {}, env: { AUTH_LIMIT: { limit: async ({ key }: { key: string }) => ({ success: !(counted = key) }) } } });
    return counted;
  };
  for (const same of [['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::9', '2001:db8:1:2:ffff::'], ['2001:db8::1', '2001:db8:0:0:5::', '2001:db8::5:6:7:8'], ['::1', '::2:3']])
    assert.equal(new Set(await Promise.all(same.map(network))).size, 1, String(same));
  const apart = ['2001:db8:1:2::9', '2001:db8:1:3::9', '2001:db8::9', '2001:db8::a:5:6:7:8', '203.0.113.7', '203.0.113.8'];
  assert.equal(new Set(await Promise.all(apart.map(network))).size, apart.length);
  // The binding in wrangler.jsonc, as wrangler imitates it. Its minute may turn over in between, hence 21.
  const answers = [];
  for (let i = 0; i < 21; i++) answers.push((await ask('POST', '/auth/signin', { headers, body: {}, env: { AUTH_LIMIT: realLimit } }))[0]);
  assert.deepEqual(answers.slice(0, 10), Array(10).fill(400));
  assert.ok(answers.includes(429));
});

test('refuses anything outside the contract, and needs PEPPER', async () => {
  const good = { email: 'x@example.com', key: newKey() };
  const code = '0'.repeat(20);
  for (const [route, body] of [
    ['signup', { ...good, name: 'Ravi' }], ['signup', { ...good, email: 'X@example.com' }], ['signup', { ...good, email: 'räv@example.com' }],
    ['signup', { ...good, key: 'a password' }], ['signup', {}], ['signin', { ...good, recoveryCode: code }], ['signin', { email: good.email }],
    ['reset', good], ['reset', { ...good, recoveryCode: 'O'.repeat(20) }], ['reset', { ...good, recoveryCode: '00000-00000-00000-00000' }],
  ] as const) assert.deepEqual(await ask('POST', `/auth/${route}`, { body }), [400, { error: 'Invalid request' }], JSON.stringify(body));
  const person = await signUp();
  for (const PEPPER of [undefined, '', 'short', 'A'.repeat(64)]) {
    for (const [route, body] of [['signup', good], ['signin', { email: person.email, key: person.key }], ['reset', { ...good, recoveryCode: code }]] as const)
      assert.deepEqual(await ask('POST', `/auth/${route}`, { body, env: { PEPPER } }), [500, { error: 'Server is not set up' }]);
    assert.equal((await ask('DELETE', '/account', { token: person.token, body: { key: person.key }, env: { PEPPER } }))[0], 500);
  }
  assert.equal(await count('users', 'email IS NOT NULL'), 1);
  // Another PEPPER opens nothing.
  assert.deepEqual(await ask('POST', '/auth/signin', { body: { email: person.email, key: person.key }, env: { PEPPER: 'cd'.repeat(32) } }), wrongSignIn);
  // Only these methods, and everything else asks for a token first.
  for (const [method, url] of [['GET', '/auth/signup'], ['GET', '/auth/signin'], ['POST', '/auth/signin/'], ['GET', '/auth/me'], ['POST', '/auth/claim'], ['POST', '/auth/signout'], ['DELETE', '/account']] as const)
    assert.equal((await ask(method, url))[0], 401, url);
});

test('a session lasts 90 days from last use, is renewed at most daily, and is cleared out once expired', async () => {
  const person = await signUp();
  const hash = createHash('sha256').update(person.token).digest('hex');
  const expiry = async () => (await db.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?').bind(hash).first())?.expires_at;
  const expire = (at: number) => db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(at, hash).run();
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 60, `${a} ${b}`);
  near(await expiry(), now() + 90 * DAY);

  const recent = now() + 89 * DAY + 3600;
  await expire(recent);
  assert.equal((await me(person.token))[0], 200);
  assert.equal(await expiry(), recent); // used less than a day ago: nothing is written
  for (const left of [89 * DAY - 60, 5]) {
    await expire(now() + left);
    assert.equal((await me(person.token))[0], 200);
    near(await expiry(), now() + 90 * DAY);
  }
  await expire(now() - 1);
  for (const url of ['/auth/me', '/data']) assert.deepEqual(await ask('GET', url, { token: person.token }), [401, { error: 'Unauthorized' }]);
  assert.equal(await count('sessions'), 1);
  const [, { token }] = await signIn(person.email, person.key); // anybody's sign-in clears them
  assert.equal(await count('sessions'), 1);
  assert.equal((await me(token))[0], 200);
});

test('the database holds no password, code or token', async () => {
  const person = await signUp();
  const stored = JSON.stringify([(await db.prepare('SELECT * FROM users').all()).results, (await db.prepare('SELECT * FROM sessions').all()).results]);
  for (const secret of [person.key, person.recoveryCode, person.token]) assert.ok(!stored.includes(secret));
  assert.ok(stored.includes(createHash('sha256').update(person.token).digest('hex')));
});

test('deleting an account takes its password, and leaves nothing of it', async () => {
  const [person, other] = [await signUp(), await signUp()];
  for (const { token } of [person, other]) await ask('POST', '/imports', { token, body: statement(randomUUID(), [txn(1), txn(2)]) });
  await signIn(person.email, person.key);
  assert.equal((await ask('DELETE', '/account', { token: person.token, body: { key: other.key } }))[0], 401);
  assert.equal((await ask('DELETE', '/account', { token: person.token, body: {} }))[0], 400);
  assert.equal((await ask('GET', '/data', { token: person.token }))[1].txns.length, 2);
  assert.deepEqual(await ask('DELETE', '/account', { token: person.token, body: { key: person.key } }), [204, null]);
  assert.equal((await me(person.token))[0], 401);
  assert.deepEqual(await signIn(person.email, person.key), wrongSignIn);
  assert.deepEqual(await Promise.all(['sessions', 'accounts_v3', 'imports_v3', 'transactions_v3', 'import_rows_v3'].map((t) => count(t))), [1, 1, 1, 2, 2]);
  assert.equal((await ask('GET', '/data', { token: other.token }))[1].txns.length, 2);
  assert.notEqual((await signUp(person.email)).token, person.token); // the address is free again
});

const claim = (token: string, accessKey = OLD_KEY, env = {}) => ask('POST', '/auth/claim', { token, body: { accessKey }, env });
const data = async (token: string) => (await ask('GET', '/data', { token }))[1];
/** History of the app from before accounts: one account, two statements that share a payment. */
async function oldHistory(accountId = randomUUID()) {
  for (const days of [[1, 2], [2, 3]]) assert.equal((await ask('POST', '/imports', { token: OLD_KEY, body: statement(accountId, days.map((d) => txn(d))) }))[0], 200);
  await db.prepare("INSERT INTO accounts_v2 VALUES (?, 'HDFC')").bind(accountId).run();
  await db.prepare("INSERT INTO accounts VALUES (?, 'HDFC')").bind(accountId).run();
  return { accountId, before: await data(OLD_KEY) };
}

test('a new account claims the history from before accounts, and the old key then opens nothing', async () => {
  const { accountId, before } = await oldHistory();
  assert.deepEqual(await me(OLD_KEY), [200, { email: null }]);
  assert.equal((await ask('DELETE', '/account', { token: OLD_KEY, body: { key: newKey() } }))[0], 401);
  assert.equal((await claim(OLD_KEY))[0], 401); // the old key is not an account to move it to
  const [person, late] = [await signUp(), await signUp()];

  assert.deepEqual(await claim(person.token, newKey()), [401, { error: 'Wrong access key' }]);
  assert.equal((await ask('POST', '/auth/claim', { token: person.token, body: { accessKey: 'x' } }))[0], 400);
  assert.equal((await claim(person.token, OLD_KEY, { TOKEN_HASH: undefined }))[0], 401);
  assert.deepEqual((await data(person.token)).txns, []);
  // Twice at once, as an impatient phone would.
  assert.deepEqual(await Promise.all([claim(person.token), claim(person.token)]), [[204, null], [204, null]]);
  assert.deepEqual(await claim(person.token), [204, null]);
  assert.deepEqual(await data(person.token), before);
  assert.equal(await count('accounts_v3', `user_id = '${PLACEHOLDER}'`), 0);

  // From now on the old key opens nothing, and can only be used to ask the same again.
  for (const [method, url, body] of [['GET', '/auth/me'], ['GET', '/data'], ['DELETE', '/data'], ['POST', '/imports', statement(accountId, [txn(9)])],
    ['POST', '/auth/claim', { accessKey: OLD_KEY }]] as const) assert.deepEqual(await ask(method, url, { token: OLD_KEY, body }), [401, { error: 'Unauthorized' }], url);
  assert.deepEqual(await claim(person.token), [204, null]);
  assert.deepEqual(await data(person.token), before);

  // Too late, even for something the old app managed to add while the history moved.
  await db.prepare('INSERT INTO accounts_v3 VALUES (?, ?, ?)').bind(PLACEHOLDER, accountId, 'HDFC').run();
  assert.equal((await claim(late.token))[0], 409);
  assert.deepEqual((await data(late.token)).accounts, []);
  assert.equal((await claim(late.token, newKey()))[0], 401); // and without the key, not even that is said
  assert.deepEqual((await data(late.token)).txns, []);

  // Erasing by anybody else leaves the old tables alone. Deleting the account that claimed them does not.
  assert.equal((await ask('DELETE', '/data', { token: late.token }))[0], 204);
  assert.deepEqual([await count('accounts'), await count('accounts_v2')], [1, 1]);
  assert.equal((await ask('DELETE', '/account', { token: person.token, body: { key: person.key } }))[0], 204);
  assert.deepEqual([await count('accounts'), await count('accounts_v2')], [0, 0]);
  assert.equal((await claim(late.token))[0], 401); // now there is nothing to claim
});

test('only one of several accounts gets the history', async () => {
  const { before } = await oldHistory();
  const people = await Promise.all([signUp(), signUp(), signUp()]);
  const answers = await Promise.all(people.map((p) => claim(p.token)));
  assert.deepEqual(answers.map(([s]) => s).sort(), [204, 409, 409]);
  for (const [i, p] of people.entries())
    assert.deepEqual(await data(p.token), answers[i][0] === 204 ? before : { accounts: [], imports: [], txns: [] });
});

test('claiming adds to what the account already has, even under the same account id', async () => {
  const { accountId, before } = await oldHistory();
  await ask('PATCH', '/transactions', { token: OLD_KEY, body: { id: txnId(accountId, txn(1)), category: 'Rent' } });
  await ask('PATCH', '/transactions', { token: OLD_KEY, body: { id: txnId(accountId, txn(2)), category: 'Bills' } });
  const person = await signUp();
  const own = randomUUID();
  await ask('POST', '/imports', { token: person.token, body: statement(own, [txn(1), txn(20)]) });
  const { importId } = (await ask('POST', '/imports', { token: person.token, body: statement(accountId, [txn(1, { category: 'Other' }), txn(2), txn(8)]) }))[1];
  assert.deepEqual(await claim(person.token), [204, null]);
  const merged = await data(person.token);
  assert.deepEqual(merged.accounts.map((a: { id: string }) => a.id).sort(), [own, accountId].sort());
  assert.equal(merged.imports.length, 4);
  const categories = Object.fromEntries(merged.txns.map((t: { id: string; category: string }) => [t.id, t.category]));
  assert.equal(Object.keys(categories).length, 6);
  assert.equal(categories[txnId(accountId, txn(1))], 'Rent'); // replaces Other
  assert.equal(categories[txnId(accountId, txn(2))], 'Food'); // and nothing else
  // Each statement still knows its rows: undoing one keeps what the others contain.
  assert.equal((await ask('DELETE', `/imports/${importId}`, { token: person.token }))[0], 204);
  assert.equal((await data(person.token)).txns.length, 5);
  for (const i of before.imports) assert.equal((await ask('DELETE', `/imports/${i.id}`, { token: person.token }))[0], 204);
  assert.deepEqual((await data(person.token)).accounts.map((a: { id: string }) => a.id), [own]);
});

test('old sessions and keys are worth nothing when sent as each other', async () => {
  const person = await signUp();
  const hash = createHash('sha256').update(person.token).digest('hex');
  for (const token of [hash, ENV.TOKEN_HASH, ENV.PEPPER, person.key, person.recoveryCode, person.email]) assert.equal((await me(token))[0], 401);
});

test('an import with the old key that loses the race against the claim stores nothing', async () => {
  const { accountId, before } = await oldHistory();
  const person = await signUp();
  let claimed = false;
  const slow = new Proxy(db, { get: (target, key) => (key !== 'batch' ? target[key].bind(target) : async (s: unknown[]) => {
    if (!claimed) { claimed = true; assert.equal((await claim(person.token))[0], 204); } // after the key was checked
    return target.batch(s);
  }) });
  for (const account of [accountId, randomUUID()]) {
    claimed = account !== accountId;
    assert.equal((await ask('POST', '/imports', { token: OLD_KEY, body: statement(account, [txn(1), txn(9)]), env: { DB: slow } }))[0], 401);
  }
  for (const t of ['accounts_v3', 'imports_v3', 'transactions_v3', 'import_rows_v3']) assert.equal(await count(t, `user_id = '${PLACEHOLDER}'`), 0);
  assert.deepEqual(await data(person.token), before);
});

test('6000 imported rows a day and 50 000 stored ones, for each person', async () => {
  const [person, other] = [await signUp(), await signUp()];
  const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => txn((i % 31) + 1, { amountPaise: 1e6 + from + i }));
  const post = (token: string, n: number, accountId = randomUUID()) => send('POST', '/imports', { token, body: statement(accountId, rows(n)) });
  const sent = await Promise.all([1, 2, 3].map(() => post(person.token, 3000)));
  assert.deepEqual(sent.map((r) => r.status).sort(), [200, 200, 429]);
  const refused = await post(person.token, 1);
  assert.equal(refused.status, 429);
  const midnight = DAY - (now() % DAY);
  assert.ok(Math.abs(Number(refused.headers.get('Retry-After')) - midnight) < 30);
  assert.equal(await count('transactions_v3'), 6000);
  assert.equal((await post(other.token, 1)).status, 200);
  await db.prepare('UPDATE users SET imported_day = imported_day - 1 WHERE email = ?').bind(person.email).run(); // tomorrow
  assert.equal((await post(person.token, 1)).status, 200);

  const userId = (await db.prepare('SELECT id FROM users WHERE email = ?').bind(other.email).first()).id;
  const [account, statementId] = [randomUUID(), randomUUID()];
  const many = `WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 49997)`;
  await db.batch([
    db.prepare("INSERT INTO accounts_v3 VALUES (?, ?, 'SBI')").bind(userId, account),
    db.prepare("INSERT INTO imports_v3 (user_id, id, account_id, period_start, period_end, reconciled) VALUES (?, ?, ?, '2026-01-01', '2026-01-31', 1)").bind(userId, statementId, account),
    db.prepare(`INSERT INTO transactions_v3 ${many} SELECT ?1, ?2 || '|2026-01-01|' || i || '|debit|0', ?2, '2026-01-01', i, 'debit', 'Food', 0 FROM n`).bind(userId, account),
    db.prepare(`INSERT INTO import_rows_v3 SELECT user_id, ?2, id FROM transactions_v3 WHERE user_id = ?1 AND account_id = ?3`).bind(userId, statementId, account),
  ]);
  const full = await post(other.token, 3);
  assert.deepEqual([full.status, await full.json()], [403, { error: 'No room for more history' }]);
  assert.equal((await post(other.token, 2)).status, 200);
  assert.equal((await ask('DELETE', `/imports/${statementId}`, { token: other.token }))[0], 204);
  assert.equal((await post(other.token, 3)).status, 200);
});
