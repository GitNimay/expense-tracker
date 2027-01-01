// Signing in, and the change-over from the key of before there were accounts, against a pretend server that follows
// docs/accounts.md. The app is cut off at every step, with and without the server having done what it was asked.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';
import { ApiError, authProblem, importProblem, cleanCode, cleanEmail, mayStay, passwordProblem, sameServer, showCode, stageOf, stretchInput } from '../src/account.ts';
import { Credentials, Reset } from '../src/schema.ts';
import { ask, OLD_KEY, send, statement, txn } from './server.ts';
import { stretch } from '../modules/stretch-key/index.web.ts';

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const OLD = { url: 'https://server.example', token: 'o'.repeat(43) };
const HISTORY = { accounts: [{ id: ACCOUNT, bank: 'HDFC' }], imports: [], txns: [] };
const NOTHING = { accounts: [], imports: [], txns: [] };
const A = 'a@example.com', B = 'b@example.com', PASSWORD = 'correct horse battery';

// --- the phone ---
/** Counts down with every step that could be the last one before the app is closed. */
let stepsLeft = Infinity;
const step = () => { if (stepsLeft-- <= 0) throw new Error('The app was closed'); };
const keychain = new Map<string, string>();
const disk = new Map<string, string>();
Object.assign(globalThis, {
  secureStore: {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
    getItemAsync: async (k: string) => { step(); return keychain.get(k) ?? null; },
    setItemAsync: async (k: string, v: string) => { step(); keychain.set(k, v); },
    deleteItemAsync: async (k: string) => { step(); keychain.delete(k); },
  },
  localStorage: {
    getItem: (k: string) => disk.get(k) ?? null,
    setItem: (k: string, v: string) => { step(); disk.set(k, v); },
    removeItem: (k: string) => { step(); disk.delete(k); },
  },
});

// --- the server ---
type User = { key: string; code: string; history: typeof HISTORY };
let users: Record<string, User>, sessions: Record<string, string>, before: { token: string | null; history: typeof HISTORY | null; owner: string | null };
let asked: { url: string; method: string; body: string; auth?: string }[];
/** 'before': no connection. 'after': the server did it, and its answer was lost. */
let cut: 'before' | 'after' | null;
let refuse: [number, string?] | null, n = 0;
/** Ask the real server instead of the pretend one. */
let real = false;

function serve(method: string, path: string, token: string | undefined, body: Record<string, string>): [number, unknown?] {
  const email = sessions[token ?? ''];
  const enter = (to: string, more = {}): [number, unknown] => { const t = `token-${++n}`; sessions[t] = to; return [200, { token: t, email: to, ...more }]; };
  const newCode = () => String(++n).padStart(20, '0');
  if (path === '/auth/signup') {
    if (users[body.email]) return [409];
    users[body.email] = { key: body.key, code: newCode(), history: structuredClone(NOTHING) as unknown as typeof HISTORY };
    return enter(body.email, { recoveryCode: users[body.email].code });
  }
  if (path === '/auth/signin') return users[body.email]?.key === body.key ? enter(body.email) : [401];
  if (path === '/auth/reset') {
    if (users[body.email]?.code !== body.recoveryCode) return [401];
    for (const [t, e] of Object.entries(sessions)) if (e === body.email) delete sessions[t];
    Object.assign(users[body.email], { key: body.key, code: newCode() });
    return enter(body.email, { recoveryCode: users[body.email].code });
  }
  if (!email) return [401];
  if (path === '/auth/signout') { delete sessions[token!]; return [204]; }
  if (path === '/auth/me') return [200, { email }];
  if (path === '/auth/claim') {
    if (!before.token || body.accessKey !== before.token) return [401];
    if (before.owner && before.owner !== email) return [409];
    if (!before.owner) { before.owner = email; users[email].history = before.history!; before.history = null; }
    return [204];
  }
  if (path === '/auth/recovery') return users[email].key === body.key ? [200, { recoveryCode: (users[email].code = newCode()) }] : [401];
  if (path === '/account') { if (users[email].key !== body.key) return [401]; delete users[email]; for (const t in sessions) if (sessions[t] === email) delete sessions[t]; return [204]; }
  if (path === '/data') { if (method === 'GET') return [200, users[email].history]; users[email].history = NOTHING as unknown as typeof HISTORY; return [204]; }
  return [404];
}
globalThis.fetch = (async (url: string, { method, body, headers }: { method: string; body?: string; headers: Record<string, string> }) => {
  step();
  asked.push({ url, method, body: body ?? '', auth: headers.Authorization });
  if (cut === 'before') throw new TypeError('Network request failed');
  if (real) {
    const answer = await send(method, new URL(url).pathname, { token: headers.Authorization?.slice(7), ...(body && { body: JSON.parse(body) }) });
    if (cut === 'after') throw new TypeError('Network request failed');
    return answer;
  }
  const [status, answer] = refuse ? [refuse[0], {}] : serve(method, new URL(url).pathname, headers.Authorization?.slice(7), body ? JSON.parse(body) : {});
  if (cut === 'after') throw new TypeError('Network request failed');
  step(); // closed before the answer arrived
  return new Response(status === 204 ? null : JSON.stringify(answer ?? {}), { status, headers: refuse?.[1] ? { 'Retry-After': refuse[1] } : {} });
}) as unknown as typeof fetch;

const stub = (code: string) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
const hooks = registerHooks({
  resolve: (name, context, next) =>
    name === 'expo-secure-store' ? stub('export const { WHEN_UNLOCKED_THIS_DEVICE_ONLY, getItemAsync, setItemAsync, deleteItemAsync } = globalThis.secureStore;')
      : name === 'react-native' ? stub("export const Platform = { OS: 'ios' };")
        : name === 'expo-crypto' ? stub("export const randomUUID = () => 'salt';")
          : name === 'expo-sqlite/localStorage/install' ? stub('')
            : name.endsWith('modules/pdf-text') ? stub('export const protectStorage = () => {}, clearPickedFiles = () => {};')
              : name.endsWith('modules/stretch-key') ? stub("export const stretch = async (p, s) => Buffer.from(p + s).toString('base64url').padEnd(43, '_').slice(0, 43);")
                : name.endsWith('environment.ts') ? stub(`export const SERVER = '${OLD.url}', LABEL = null;`) : next(name, context),
});
const phone = await import('../src/session.ts');
const { api } = await import('../src/api.ts');
const { local } = await import('../src/local.ts');
hooks.deregister();

const quietly = async (work: () => Promise<unknown>) => { try { return await work(); } catch (e) { return e; } };
const stage = async () => { const { session, old } = await phone.who(); return stageOf(session, old); };
/** What an installed older version leaves behind. */
function olderVersion() {
  keychain.set('connection', JSON.stringify(OLD));
  local.addMerchants({ [`${ACCOUNT}|2026-01-01|100|debit|0`]: 'Corner shop' });
  local.setName(ACCOUNT, 'Salary');
  local.addRule('Corner shop', 'Groceries');
  local.setSnapshot(HISTORY as never, 1);
}
const names = () => [Object.values(local.merchants())[0], local.names()[ACCOUNT], local.rules()['Corner shop'], local.snapshot()?.snapshot.accounts.length];
const KEPT = ['Corner shop', 'Salary', 'Groceries', 1], GONE = [undefined, undefined, undefined, undefined];

beforeEach(() => {
  keychain.clear(); disk.clear();
  users = {}; sessions = {}; before = { token: OLD.token, history: structuredClone(HISTORY), owner: null };
  asked = []; cut = refuse = null; stepsLeft = Infinity;
});

test('the key is the one both apps and the server expect', async () => {
  const made = (email: string, password: string) => stretch(...stretchInput(cleanEmail(email)!, password));
  assert.equal(await made(' Test.User@Example.com ', PASSWORD), '9jMHiACHwBBZ3ji0H9BYoeiNDs36IKC8q-Lvt-GcyNA');
  assert.equal(await made('a@b.co', 'pässwörd ₹ 1234'), 'Ci2pDvchPXUc5X6ce8R35KrdatYKzmVsibBf13jC2eI');
  assert.equal(await made('a@b.co', 'pässwörd ₹ 1234'.normalize('NFD')), 'Ci2pDvchPXUc5X6ce8R35KrdatYKzmVsibBf13jC2eI');
  assert.ok(Credentials.safeParse({ email: 'a@b.co', key: await made('a@b.co', PASSWORD) }).success);
});

test('emails, passwords and recovery codes as people type them', () => {
  for (const bad of ['', 'a', 'a@b', 'a b@c.de', 'a@b@c.de', 'ü@b.de', '\u212A@b.de' /* turns into k */, `${'a'.repeat(250)}@b.de`]) assert.equal(cleanEmail(bad), null, bad);
  assert.deepEqual([passwordProblem('123456789'), passwordProblem('1234567890'), passwordProblem('😀'.repeat(9)), passwordProblem('a'.repeat(129))],
    ['At least 10 characters', null, 'At least 10 characters', 'At most 128 characters']);
  const code = '0123456789ABCDEFGHJK';
  assert.equal(showCode(code), '01234-56789-ABCDE-FGHJK');
  for (const typed of [showCode(code), 'o1234 56789 abcde fghjk', 'OI234–56789—abcde-fghjk\n', 'ol23456789abcdefghjk']) assert.equal(cleanCode(typed), code, typed);
  for (const bad of ['', code.slice(1), `${code}0`, code.replace('A', 'U')]) assert.equal(cleanCode(bad), null, bad);
  assert.ok(Reset.safeParse({ email: A, key: 'k'.repeat(43), recoveryCode: cleanCode(showCode(code)) }).success);
});

test('what is said when it fails', () => {
  const said = (route: 'signin' | 'signup' | 'reset', status: number, after?: string) => authProblem(route, new ApiError(status, after));
  assert.equal(said('signin', 401), 'Wrong email or password');
  assert.equal(said('reset', 401), 'Wrong email or recovery code');
  assert.equal(said('signup', 409), 'This email already has an account');
  assert.equal(said('signup', 403), 'There is no room for new accounts');
  assert.equal(said('signin', 429, '870'), 'Too many attempts. Try again in 15 minutes.');
  assert.equal(said('signin', 429, '30'), 'Too many attempts. Try again in a minute.');
  assert.equal(said('signin', 429), 'Too many attempts. Try again in a few minutes.');
  assert.match(said('signin', 0), /^Can't connect/);
  const imported = (status: number, after?: string) => (importProblem(new ApiError(status, after)) as Error).message;
  assert.equal(imported(429, '27000'), 'Daily limit reached. Try again in 8 hours.');
  assert.equal(imported(429), 'Daily limit reached. Try again tomorrow.');
  assert.equal(imported(403), 'Your account is full. Undo an older import to make room.');
  assert.match(imported(500), /error 500/);
});

test('whose data it is, and where the old key may go', () => {
  assert.equal(mayStay(A, A, null), true);
  assert.equal(mayStay(A, B, null), false);
  assert.equal(mayStay(A, B, OLD), false); // somebody else's pairing link does not make it theirs
  assert.equal(mayStay(null, A, OLD), true); // from before accounts: waits for the key to be claimed
  assert.equal(mayStay(null, A, null), false);
  for (const url of ['https://server.example', 'https://Server.example/']) assert.ok(sameServer(url, OLD.url));
  for (const url of ['http://server.example', 'https://server.example.evil.com', 'https://server.example@evil.com', 'https://evil.com/https://server.example', 'https://server.example:444', '']) assert.ok(!sameServer(url, OLD.url), url);
});

for (const route of ['signup', 'signin'] as const) {
  test(`change-over with ${route}, closed or cut off at every step: names and history survive, and trying again finishes it`, async () => {
    const all = async () => {
      if (await stage() === 'out') {
        // A sign-up whose answer was lost has made the account: the app says so, and the person signs in.
        await phone.authenticate(users[A] ? 'signin' : route, A, PASSWORD);
      }
      if (await stage() === 'code') await phone.codeSaved();
      if (await stage() === 'move') await phone.moveHistory();
      return stage();
    };
    let steps = 0;
    for (const how of ['closed', 'before', 'after'] as const) {
      for (let at = 0; ; at++) {
        keychain.clear(); disk.clear(); stepsLeft = Infinity; cut = null; asked = [];
        users = {}; sessions = {}; before = { token: OLD.token, history: structuredClone(HISTORY), owner: null };
        if (route === 'signin') serve('POST', '/auth/signup', undefined, { email: A, key: Buffer.from(`${PASSWORD}expense-tracker|v1|${A}`).toString('base64url').slice(0, 43) });
        olderVersion();
        if (how === 'closed') stepsLeft = at;
        else { // the connection goes away at the given request
          const real = api.authenticate, claim = api.claim;
          let seen = 0;
          const flaky = <F extends (...a: never[]) => unknown>(f: F) => ((...a: Parameters<F>) => { cut = seen++ === at ? how : null; return f(...a); }) as F;
          api.authenticate = flaky(real); api.claim = flaky(claim);
          await quietly(all);
          api.authenticate = real; api.claim = claim; cut = null;
          if (seen <= at) break;
        }
        const first = how === 'closed' ? await quietly(all) : null;
        stepsLeft = Infinity;
        assert.deepEqual(names(), KEPT, `names after ${how} at ${at}`);
        assert.equal((before.history ?? users[A].history).accounts.length, 1, `history after ${how} at ${at}`);
        assert.ok(before.owner || keychain.has('connection'), `the old key was dropped before it was claimed, ${how} at ${at}`);
        if (how === 'closed' && !(first instanceof Error)) { assert.equal(first, 'in'); break; }
        assert.equal(await all(), 'in', `${how} at ${at}`);
        assert.deepEqual(names(), KEPT);
        assert.equal(users[A].history.accounts.length, 1);
        assert.equal(local.owner(), A);
        assert.equal(keychain.has('connection'), false);
        assert.ok(asked.every((r) => r.url.startsWith(`${OLD.url}/`)));
        steps++;
      }
    }
    assert.ok(steps > 15, `only ${steps} ways to be cut off`);
  });
}

test('the recovery code stays until it is saved, also when the app is closed', async () => {
  await phone.authenticate('signup', A, PASSWORD);
  assert.equal(await stage(), 'code');
  assert.equal((await phone.who()).session!.recoveryCode, users[A].code);
  await phone.codeSaved();
  assert.equal(await stage(), 'in');
  assert.ok(!keychain.get('session')!.includes(users[A].code));
});

test('history that belongs to another account: nothing is deleted or shown, and the right account gets it', async () => {
  olderVersion();
  await phone.authenticate('signup', B, PASSWORD);
  await phone.codeSaved();
  await phone.moveHistory();
  // The same phone as it was before, for instance restored by hand, and a second account.
  keychain.clear(); disk.clear(); olderVersion();
  await phone.authenticate('signup', A, PASSWORD);
  await phone.codeSaved();
  assert.equal(await phone.moveHistory(), 'taken');
  assert.equal(await stage(), 'move'); // and so no screen of the app
  assert.deepEqual(names(), KEPT);
  await phone.changeAccount();
  assert.equal(await stage(), 'out');
  await phone.authenticate('signin', B, PASSWORD);
  assert.equal(await phone.moveHistory(), 'moved');
  assert.deepEqual([await stage(), local.owner(), names()], ['in', B, KEPT]);
});

test('a key that opens nothing: kept until the person goes on without it', async () => {
  olderVersion();
  await phone.authenticate('signup', A, PASSWORD);
  await phone.codeSaved();
  before.token = null;
  assert.equal(await phone.moveHistory(), 'wrong');
  assert.ok(keychain.has('connection'));
  assert.deepEqual(names(), KEPT);
  await phone.leaveHistory();
  assert.deepEqual([await stage(), local.owner(), names()], ['in', A, GONE]);
  assert.equal(before.history!.accounts.length, 1);
});

test('a key retired after the move, whose answer got lost, still ends with the names kept', async () => {
  olderVersion();
  await phone.authenticate('signup', A, PASSWORD);
  await phone.codeSaved();
  cut = 'after';
  await assert.rejects(phone.moveHistory(), /Can't connect/);
  cut = null;
  before.token = null;
  assert.equal(await phone.moveHistory(), 'moved');
  assert.deepEqual([await stage(), names()], ['in', KEPT]);
});

test('the old key is never sent to another server', async () => {
  olderVersion();
  keychain.set('connection', JSON.stringify({ ...OLD, url: 'https://elsewhere.example' }));
  await phone.authenticate('signup', A, PASSWORD);
  await phone.codeSaved();
  assert.equal(await phone.moveHistory(), 'wrong');
  assert.equal(await phone.claim({ ...OLD, url: 'https://elsewhere.example' }), 'wrong');
  assert.ok(!asked.some((r) => `${r.url}${r.body}${r.auth}`.includes(OLD.token) || !r.url.startsWith(OLD.url)));
});

test('a session that ran out keeps the phone for the same person, and another one starts empty', async () => {
  for (const next of [A, B]) {
    keychain.clear(); disk.clear(); users = {}; sessions = {}; olderVersion();
    before = { token: OLD.token, history: structuredClone(HISTORY), owner: null };
    await phone.authenticate('signup', B, PASSWORD);
    await phone.authenticate('signup', A, PASSWORD);
    await phone.codeSaved();
    await phone.moveHistory();
    localStorage.setItem('reminder', '1');
    sessions = {};
    await assert.rejects(api.load());
    assert.equal(await stage(), 'out');
    assert.equal(await phone.wouldLose(next), next === B);
    await phone.authenticate('signin', next, PASSWORD);
    assert.deepEqual([await stage(), local.owner(), names(), localStorage.getItem('reminder')], next === A ? ['in', A, KEPT, '1'] : ['in', B, GONE, null]);
  }
});

test('an answer for somebody who has left is thrown away', async () => {
  await phone.authenticate('signup', A, PASSWORD);
  await phone.codeSaved();
  const late = api.load();
  await phone.signOut();
  await assert.rejects(late);
  assert.equal(await stage(), 'out');
});

test('signing out forgets the phone and ends the session, without a connection too', async () => {
  for (const offline of [false, true]) {
    keychain.clear(); disk.clear(); users = {}; sessions = {}; cut = null;
    await phone.authenticate('signup', A, PASSWORD);
    await phone.codeSaved();
    await phone.who();
    local.setName(ACCOUNT, 'Salary');
    if (offline) cut = 'before';
    await phone.signOut();
    await new Promise((done) => setTimeout(done, 5));
    assert.deepEqual([keychain.size, local.owner(), names(), Object.keys(sessions).length], [0, null, GONE, offline ? 1 : 0]);
  }
});

test('deleting the account asks for the right password; erasing keeps the account', async () => {
  await phone.authenticate('signup', A, PASSWORD);
  await phone.codeSaved();
  await phone.who();
  local.setName(ACCOUNT, 'Salary');
  await phone.eraseAll();
  assert.deepEqual([await stage(), local.owner(), names()], ['in', A, GONE]);
  assert.equal(await phone.deleteAccount('not the password'), false);
  assert.equal(await stage(), 'in');
  refuse = [429, '900'];
  await assert.rejects(phone.deleteAccount(PASSWORD), /15 minutes/);
  refuse = null;
  assert.equal(await phone.deleteAccount(PASSWORD), true);
  assert.deepEqual([await stage(), Object.keys(users), keychain.size], ['out', [], 0]);
});

test('a new recovery code: asks for the password, is shown until it is saved, and can be asked for again if the answer is lost', async () => {
  await phone.authenticate('signup', A, PASSWORD);
  await phone.codeSaved();
  await phone.who();
  local.setName(ACCOUNT, 'Salary');
  const first = users[A].code;
  assert.equal(await phone.newRecoveryCode('not the password'), false);
  assert.deepEqual([await stage(), users[A].code], ['in', first]);
  cut = 'after';
  await assert.rejects(phone.newRecoveryCode(PASSWORD), /Can't connect/);
  cut = null;
  assert.equal(await stage(), 'in');
  assert.equal(await phone.newRecoveryCode(PASSWORD), true);
  assert.equal(await stage(), 'code');
  assert.equal((await phone.who()).session!.recoveryCode, users[A].code);
  assert.notEqual(users[A].code, first);
  await phone.codeSaved();
  assert.deepEqual([await stage(), local.names()[ACCOUNT]], ['in', 'Salary']);
  delete sessions[(await phone.who()).session!.token];
  await assert.rejects(phone.newRecoveryCode(PASSWORD), /Sign in again/); // the session, and not a wrong password
  assert.equal(await stage(), 'out');
});

test('a Keychain that cannot be read is not taken for being signed out', async () => {
  olderVersion();
  stepsLeft = 0;
  await assert.rejects(phone.who());
  await assert.rejects(phone.authenticate('signup', A, PASSWORD));
  stepsLeft = Infinity;
  assert.deepEqual([asked.length, names()], [0, KEPT]);
});

test('the same against the real server: change-over with a lost answer, a second person, a reset, a lock, and the end', async () => {
  const account = '22222222-2222-4222-8222-222222222222';
  assert.equal((await ask('POST', '/imports', { token: OLD_KEY, body: statement(account, [txn(1), txn(2)]) }))[0], 200);
  real = true;
  try {
    keychain.set('connection', JSON.stringify({ ...OLD, token: OLD_KEY }));
    local.setName(account, 'Salary');

    await phone.authenticate('signup', A, PASSWORD);
    const code = (await phone.who()).session!.recoveryCode!;
    assert.match(showCode(code), /^(\w{5}-){3}\w{5}$/);
    await phone.codeSaved();
    cut = 'after';
    assert.equal(((await quietly(phone.moveHistory)) as ApiError).status, 0);
    assert.equal(await stage(), 'move');
    cut = null;
    assert.equal(await phone.moveHistory(), 'moved');
    assert.equal(await stage(), 'in');
    assert.equal(local.names()[account], 'Salary');
    assert.equal((await api.load()).txns.length, 2);
    await phone.signOut();

    keychain.set('connection', JSON.stringify({ ...OLD, token: OLD_KEY }));
    await phone.authenticate('signup', B, PASSWORD);
    await phone.codeSaved();
    assert.equal(await phone.moveHistory(), 'taken');
    await phone.leaveHistory();
    assert.equal((await api.load()).txns.length, 0);
    assert.equal(await phone.claim({ ...OLD, token: 'x'.repeat(43) }), 'wrong'); // and still signed in:
    assert.equal(await stage(), 'in');
    await phone.signOut();

    const sloppy = ` ${showCode(code).toLowerCase().replaceAll('0', 'o').replaceAll('1', 'l')} `;
    await phone.authenticate('reset', A, 'a different password', cleanCode(sloppy)!);
    assert.notEqual((await phone.who()).session!.recoveryCode, code);
    await phone.codeSaved();
    assert.equal(((await quietly(() => phone.authenticate('reset', A, PASSWORD, code))) as ApiError).status, 401);

    for (let i = 0; i < 10; i++) assert.equal(await phone.deleteAccount('wrong password'), false);
    const locked = await quietly(() => phone.deleteAccount('a different password'));
    assert.equal(authProblem('signin', locked), 'Too many attempts. Try again in 15 minutes.');
    assert.equal(await stage(), 'in');
    assert.equal((await api.load()).txns.length, 2);
    await phone.signOut();

    await phone.authenticate('signin', B, PASSWORD);
    assert.equal(await phone.deleteAccount(PASSWORD), true);
    assert.equal(await stage(), 'out');
    assert.equal(((await quietly(() => phone.authenticate('signin', B, PASSWORD))) as ApiError).status, 401);
  } finally {
    real = false;
  }
});
