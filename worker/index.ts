import { txnId } from '../src/contract.ts';
import { CategoryPatch, Claim, Credentials, ImportRequest, Password, Reset } from '../src/schema.ts';
import type { Account, ImportRecord, ImportResult, Session, Snapshot, StoredTxn } from '../src/contract.ts';

export type Env = {
  DB: D1Database; AUTH_LIMIT: RateLimit; SIGNUP_LIMIT: RateLimit; PEPPER?: string; TOKEN_HASH?: string; MAX_USERS?: string; DEV_ORIGIN?: string;
};
type User = { id: string; email: string | null };

// The largest valid import (3000 rows) is about 330 KB.
const MAX_BODY = 512 * 1024;
/** Holds the history from before accounts until it is claimed, and stands in for unknown addresses (0003_accounts.sql). */
const PLACEHOLDER = '00000000-0000-0000-0000-000000000000';
const DAY = 86_400;
const SESSION = 90 * DAY;
const WRONG_ANSWERS = 10;
const LOCKED_FOR = 15 * 60;
// Anybody may sign up, and everybody shares the free plan: 100 000 rows written and 5 million read a day, 500 MB in all.
// ponytail: these stop one person, not a crowd. Twenty accounts can still write a day's worth of rows, one script that keeps
// loading or recategorising a large history can use up the day, and the limits per address are approximate. What is used up is
// back at midnight UTC and nothing is lost. If it ever happens: count those too, or ask for an invitation to sign up.
const MAX_USERS = 1000;
const ROWS_A_DAY = 6000;
const ROWS_STORED = 50_000;

class HttpError extends Error {
  status: number;
  retryAfter?: number;
  constructor(status: number, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

const utf8 = (text: string) => new TextEncoder().encode(text);
const hex = (bytes: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
const random = (bytes: number) => crypto.getRandomValues(new Uint8Array(bytes));
const sha256 = async (text: string) => hex(await crypto.subtle.digest('SHA-256', utf8(text)));

/** Always compares everything, so timing says nothing about where a mismatch is. */
function same(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The access key from before accounts. Once the secret is deleted, nothing is. */
const isOldKey = (env: Env, hash: string) => env.TOKEN_HASH !== undefined && same(hash, env.TOKEN_HASH);
/** It opens the history from before accounts until somebody claims that. */
const UNCLAIMED = `(SELECT user_id FROM before_accounts) = '${PLACEHOLDER}'`;

async function authorize(req: Request, env: Env): Promise<{ user: User; tokenHash: string }> {
  // Set, but not a hash: a mistake worth hearing about, unlike a secret that was deleted on purpose.
  if (env.TOKEN_HASH !== undefined && !/^[0-9a-f]{64}$/.test(env.TOKEN_HASH)) throw new HttpError(500, 'Server is not set up');
  const token = /^Bearer (\S+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1] ?? '';
  const tokenHash = await sha256(token);
  if (isOldKey(env, tokenHash)) {
    const user = await env.DB.prepare(`SELECT id, email FROM users WHERE id = '${PLACEHOLDER}' AND ${UNCLAIMED}`).first<User>();
    if (user) return { user, tokenHash };
  } else if (/^[\w-]{43}$/.test(token)) {
    const found = await env.DB.prepare(`SELECT users.id, email, expires_at - unixepoch() AS remaining FROM sessions
      JOIN users ON users.id = user_id WHERE token_hash = ? AND expires_at > unixepoch()`).bind(tokenHash).first<User & { remaining: number }>();
    if (found) {
      // At most once a day, so that reading does not usually cost a write.
      if (found.remaining < SESSION - DAY)
        await env.DB.prepare('UPDATE sessions SET expires_at = unixepoch() + ? WHERE token_hash = ?').bind(SESSION, tokenHash).run();
      return { user: { id: found.id, email: found.email }, tokenHash };
    }
  }
  throw new HttpError(401, 'Unauthorized');
}

async function readJson(req: Request): Promise<unknown> {
  // Counts real bytes, so a missing or false Content-Length does not get past the limit.
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BODY) throw new HttpError(413, 'Request is too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(await new Blob(chunks).text());
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

function valid<T>(result: { success: true; data: T } | { success: false }): T {
  if (!result.success) throw new HttpError(400, 'Invalid request');
  return result.data;
}

/** What is kept of a password key or a recovery code. Useless without PEPPER, which is not in the database. */
type Hasher = (salt: string, kind: 'key' | 'recovery', secret: string) => Promise<string>;
async function hasher(env: Env): Promise<Hasher> {
  if (!/^[0-9a-f]{64}$/.test(env.PEPPER ?? '')) throw new HttpError(500, 'Server is not set up');
  const pepper = await crypto.subtle.importKey('raw', utf8(env.PEPPER!), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return async (salt, kind, secret) => hex(await crypto.subtle.sign('HMAC', pepper, utf8(`${salt}|${kind}|${secret}`)));
}

/** Crockford base32, 100 bits. */
const newCode = () => Array.from(random(20), (b) => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[b & 31]).join('');
/** Everything a new password needs. */
async function newSecrets(hash: Hasher, key: string) {
  const [salt, recoveryCode] = [hex(random(16)), newCode()];
  return { salt, recoveryCode, keyHash: await hash(salt, 'key', key), recoveryHash: await hash(salt, 'recovery', recoveryCode) };
}

/** Opens a session only while the password is still the one that was checked, and clears out expired ones. */
async function newSession(db: D1Database, userId: string, keyHash: string) {
  const token = btoa(String.fromCharCode(...random(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const open = [
    db.prepare('DELETE FROM sessions WHERE expires_at <= unixepoch()'),
    db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at)
      SELECT ?1, id, unixepoch() + ?2 FROM users WHERE id = ?3 AND key_hash = ?4 RETURNING user_id`)
      .bind(await sha256(token), SESSION, userId, keyHash),
  ];
  return { token, open };
}

type Stored = { id: string; email: string | null; salt: string; key: string; recovery: string };
const STORED = 'id, email, salt, key_hash AS key, recovery_hash AS recovery';
/** An unknown address does the same work on the placeholder, writes included, which is never locked and never right. */
const WHOSE = `id = coalesce((SELECT id FROM users WHERE email = ?1), '${PLACEHOLDER}')`;

/**
 * Checks a password key. The attempt is counted before it is checked, in one statement, so any number of guesses sent at
 * once get no more than WRONG_ANSWERS answers.
 */
async function checkKey(db: D1Database, hash: Hasher, email: string, key: string) {
  const [counted, locked] = await db.batch([
    db.prepare(`UPDATE users SET failed = CASE WHEN failed >= ?2 THEN 1 ELSE failed + 1 END,
        locked_until = CASE WHEN failed = ?2 - 1 THEN unixepoch() + ?3 ELSE 0 END
      WHERE ${WHOSE} AND (locked_until <= unixepoch() OR email IS NULL) RETURNING ${STORED}`).bind(email, WRONG_ANSWERS, LOCKED_FOR),
    db.prepare('SELECT locked_until - unixepoch() AS seconds FROM users WHERE email = ?').bind(email),
  ]);
  const user = counted.results[0] as Stored | undefined;
  if (!user) throw new HttpError(429, 'Too many attempts', Math.max(1, (locked.results[0] as { seconds: number }).seconds));
  const right = same(await hash(user.salt, 'key', key), user.key);
  if (!right || user.email === null) throw new HttpError(401, 'Wrong email or password');
  return user;
}

/** Checks a recovery code: 100 random bits, so nobody guesses one and nothing is counted. It opens a locked account, too. */
async function checkCode(db: D1Database, hash: Hasher, email: string, code: string) {
  const user = (await db.prepare(`SELECT ${STORED} FROM users WHERE ${WHOSE}`).bind(email).first<Stored>())!;
  const right = same(await hash(user.salt, 'recovery', code), user.recovery);
  if (!right || user.email === null) throw new HttpError(401, 'Wrong email or recovery code');
  return user;
}

async function signUp(req: Request, env: Env): Promise<Session> {
  const db = env.DB;
  const hash = await hasher(env);
  const { email, key } = valid(Credentials.safeParse(await readJson(req)));
  const id = crypto.randomUUID();
  const { salt, recoveryCode, keyHash, recoveryHash } = await newSecrets(hash, key);
  const { token, open } = await newSession(db, id, keyHash);
  const [taken, created] = await db.batch([
    db.prepare('SELECT 1 FROM users WHERE email = ?').bind(email),
    db.prepare(`INSERT INTO users (id, email, salt, key_hash, recovery_hash) SELECT ?1, ?2, ?3, ?4, ?5
      WHERE (SELECT count(*) FROM users WHERE email IS NOT NULL) < ?6 ON CONFLICT (email) DO NOTHING RETURNING id`)
      .bind(id, email, salt, keyHash, recoveryHash, Number(env.MAX_USERS ?? MAX_USERS)),
    ...open,
  ]);
  if (taken.results.length) throw new HttpError(409, 'This email address already has an account');
  if (!created.results.length) throw new HttpError(403, 'No room for more accounts');
  return { token, email, recoveryCode };
}

async function signIn(req: Request, env: Env): Promise<Session> {
  const db = env.DB;
  const hash = await hasher(env);
  const { email, key } = valid(Credentials.safeParse(await readJson(req)));
  const user = await checkKey(db, hash, email, key);
  const { token, open } = await newSession(db, user.id, user.key);
  const results = await db.batch([db.prepare('UPDATE users SET failed = 0, locked_until = 0 WHERE id = ?').bind(user.id), ...open]);
  if (!results[2].results.length) throw new HttpError(401, 'Wrong email or password'); // changed meanwhile
  return { token, email };
}

async function reset(req: Request, env: Env): Promise<Session> {
  const db = env.DB;
  const hash = await hasher(env);
  const { email, recoveryCode: code, key } = valid(Reset.safeParse(await readJson(req)));
  const user = await checkCode(db, hash, email, code);
  const { salt, recoveryCode, keyHash, recoveryHash } = await newSecrets(hash, key);
  const { token, open } = await newSession(db, user.id, keyHash);
  // A code works once, also when it is sent twice at the same time: the later one finds it replaced.
  const results = await db.batch([
    db.prepare(`UPDATE users SET salt = ?1, key_hash = ?2, recovery_hash = ?3, failed = 0, locked_until = 0
      WHERE id = ?4 AND recovery_hash = ?5`).bind(salt, keyHash, recoveryHash, user.id, user.recovery),
    db.prepare('DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE id = ? AND key_hash = ?)').bind(user.id, keyHash),
    ...open,
  ]);
  if (!results[3].results.length) throw new HttpError(401, 'Wrong email or recovery code');
  return { token, email, recoveryCode };
}

/**
 * Moves the history from before accounts to this user. Copied and then deleted, not renamed: the user may already have
 * imported into an account with the same id, and then the two are merged by the same rules as an import.
 */
async function claim(req: Request, env: Env, user: User) {
  const db = env.DB;
  const { accessKey } = valid(Claim.safeParse(await readJson(req)));
  const claimable = isOldKey(env, await sha256(accessKey)) && user.email !== null
    && await db.prepare('SELECT 1 FROM before_accounts').first();
  if (!claimable) throw new HttpError(401, 'Wrong access key');
  // If somebody else was first, the first statement changes nothing, and then neither do the others.
  const from = 'WHERE user_id = ?2 AND ?1 = (SELECT user_id FROM before_accounts)';
  const [owner] = await db.batch([
    'UPDATE before_accounts SET user_id = ?1 WHERE user_id IN (?1, ?2) RETURNING user_id',
    `INSERT INTO accounts_v3 (user_id, id, bank) SELECT ?1, id, bank FROM accounts_v3 ${from} ON CONFLICT DO NOTHING`,
    `INSERT INTO imports_v3 (user_id, id, account_id, period_start, period_end, reconciled, imported_at)
      SELECT ?1, id, account_id, period_start, period_end, reconciled, imported_at FROM imports_v3 ${from} ON CONFLICT DO NOTHING`,
    `INSERT INTO transactions_v3 (user_id, id, account_id, date, amount_paise, direction, category, seq)
      SELECT ?1, id, account_id, date, amount_paise, direction, category, seq FROM transactions_v3 ${from}
      ON CONFLICT (user_id, id) DO UPDATE SET category = excluded.category WHERE category = 'Other' AND excluded.category <> 'Other'`,
    `INSERT INTO import_rows_v3 (user_id, import_id, txn_id)
      SELECT ?1, import_id, txn_id FROM import_rows_v3 ${from} ON CONFLICT DO NOTHING`,
    `DELETE FROM accounts_v3 ${from}`,
  ].map((sql) => db.prepare(sql).bind(user.id, PLACEHOLDER)));
  if (!owner.results.length) throw new HttpError(409, 'This history already belongs to another account');
}

/** For somebody who is signed in, and proves to know the password as well. The old access key has none, and is refused. */
async function confirmed(req: Request, env: Env, { email }: User) {
  const hash = await hasher(env);
  const { key } = valid(Password.safeParse(await readJson(req)));
  if (email === null) throw new HttpError(401, 'Wrong password');
  return { hash, user: await checkKey(env.DB, hash, email, key) };
}

/** A new code for one that was lost, or never arrived. */
async function renewCode(req: Request, env: Env, signedIn: User) {
  const { hash, user } = await confirmed(req, env, signedIn);
  const recoveryCode = newCode();
  const { meta } = await env.DB.prepare('UPDATE users SET recovery_hash = ?, failed = 0, locked_until = 0 WHERE id = ? AND key_hash = ?')
    .bind(await hash(user.salt, 'recovery', recoveryCode), user.id, user.key).run();
  if (!meta.changes) throw new HttpError(401, 'Wrong password'); // changed meanwhile
  return { recoveryCode };
}

/** The tables from before accounts are kept as a fallback, and hold the history of whoever claimed it. */
const eraseOldTables = (db: D1Database, userId: string) => ['accounts_v2', 'accounts'].map((table) =>
  db.prepare(`DELETE FROM ${table} WHERE ? = (SELECT user_id FROM before_accounts)`).bind(userId));

async function deleteAccount(req: Request, env: Env, signedIn: User) {
  const db = env.DB;
  const { user } = await confirmed(req, env, signedIn);
  // Cascades to sessions and history.
  await db.batch([...eraseOldTables(db, user.id), db.prepare('DELETE FROM users WHERE id = ?').bind(user.id)]);
}

// ponytail: sends the full history every time; add a date filter if it outgrows the free plan's 10 ms CPU.
async function load(db: D1Database, userId: string): Promise<Snapshot> {
  const [accounts, imports, txns] = await db.batch([
    db.prepare('SELECT id, bank FROM accounts_v3 WHERE user_id = ? ORDER BY bank, id').bind(userId),
    db.prepare(`SELECT id, account_id AS accountId, period_start AS periodStart, period_end AS periodEnd,
      reconciled, imported_at AS importedAt,
      (SELECT count(*) FROM import_rows_v3 WHERE user_id = ?1 AND import_id = imports_v3.id) AS txnCount
      FROM imports_v3 WHERE user_id = ?1 ORDER BY imported_at DESC, id`).bind(userId),
    db.prepare(`SELECT id, account_id AS accountId, date, amount_paise AS amountPaise,
      direction, category, seq FROM transactions_v3 WHERE user_id = ? ORDER BY date DESC, id`).bind(userId),
  ]);
  return {
    accounts: accounts.results as Account[],
    imports: (imports.results as ImportRecord[]).map((i) => ({ ...i, reconciled: Boolean(i.reconciled) })),
    txns: txns.results as StoredTxn[],
  };
}

/** Counts rows before they are stored, in one statement, so that requests sent at once cannot each find room. */
async function allowRows(db: D1Database, userId: string, rows: number) {
  // Every stored transaction has a row here for each statement it is in, so this counts both tables.
  const stored = '(SELECT count(*) FROM import_rows_v3 WHERE user_id = ?1)';
  const allowed = await db.prepare(`UPDATE users SET imported_day = unixepoch() / ${DAY},
      imported_rows = ?2 + CASE WHEN imported_day = unixepoch() / ${DAY} THEN imported_rows ELSE 0 END
    WHERE id = ?1 AND ?2 + CASE WHEN imported_day = unixepoch() / ${DAY} THEN imported_rows ELSE 0 END <= ?3 AND ${stored} + ?2 <= ?4
    RETURNING id`).bind(userId, rows, ROWS_A_DAY, ROWS_STORED).first();
  if (allowed) return;
  const { n, left } = (await db.prepare(`SELECT ${stored} AS n, ${DAY} - unixepoch() % ${DAY} AS left`).bind(userId).first<{ n: number; left: number }>())!;
  if (n + rows > ROWS_STORED) throw new HttpError(403, 'No room for more history');
  throw new HttpError(429, 'Too much imported today', left); // until midnight UTC
}

/**
 * All or nothing: a D1 batch is one transaction (and one query against the plan's limit).
 * Rows already stored are left alone but are linked to this import too. Only a category of 'Other' is replaced, so
 * importing an old file again picks up merchants the app has since learned to recognise.
 * An earlier import with the same period and exactly the same rows is replaced, so re-importing a file adds no second
 * entry. With no new rows `importId` is '': the phone must not offer to undo what this request did not add.
 */
async function importTxns(db: D1Database, userId: string, r: ImportRequest): Promise<ImportResult> {
  await allowRows(db, userId, r.txns.length);
  const importId = crypto.randomUUID();
  const rows = JSON.stringify(r.txns.map((t) => ({ ...t, id: txnId(r.account.id, t) })));
  const work = db.batch<{ n: number }>([
    db.prepare("SELECT count(*) AS n FROM transactions_v3 WHERE user_id = ? AND id IN (SELECT value ->> 'id' FROM json_each(?))").bind(userId, rows),
    // Not for the old access key once its history is claimed, be it a moment ago: then the next statement fails, and with it all.
    db.prepare(`INSERT INTO accounts_v3 (user_id, id, bank) SELECT ?1, ?2, ?3 WHERE ?1 <> '${PLACEHOLDER}' OR ${UNCLAIMED}
      ON CONFLICT (user_id, id) DO UPDATE SET bank = excluded.bank`).bind(userId, r.account.id, r.account.bank),
    db.prepare('INSERT INTO imports_v3 (user_id, id, account_id, period_start, period_end, reconciled) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(userId, importId, r.account.id, r.periodStart, r.periodEnd, Number(r.reconciled)),
    db.prepare(`INSERT INTO transactions_v3 (user_id, id, account_id, date, amount_paise, direction, category, seq)
      SELECT ?1, value ->> 'id', ?2, value ->> 'date', value ->> 'amountPaise', value ->> 'direction',
        value ->> 'category', value ->> 'seq' FROM json_each(?3) WHERE true
      ON CONFLICT (user_id, id) DO UPDATE SET category = excluded.category
        WHERE category = 'Other' AND excluded.category <> 'Other'`).bind(userId, r.account.id, rows),
    db.prepare(`INSERT INTO import_rows_v3 (user_id, import_id, txn_id) SELECT ?1, ?2, value ->> 'id' FROM json_each(?3) WHERE true
      ON CONFLICT DO NOTHING`).bind(userId, importId, rows),
    db.prepare(`DELETE FROM imports_v3 WHERE user_id = ?1 AND id <> ?2 AND account_id = ?3 AND period_start = ?4 AND period_end = ?5
      AND (SELECT count(*) FROM import_rows_v3 WHERE user_id = ?1 AND import_id = imports_v3.id)
        = (SELECT count(*) FROM import_rows_v3 WHERE user_id = ?1 AND import_id = ?2)
      AND NOT EXISTS (SELECT 1 FROM import_rows_v3 old WHERE old.user_id = ?1 AND old.import_id = imports_v3.id
        AND NOT EXISTS (SELECT 1 FROM import_rows_v3 new WHERE new.user_id = ?1 AND new.import_id = ?2 AND new.txn_id = old.txn_id))`)
      .bind(userId, importId, r.account.id, r.periodStart, r.periodEnd),
    db.prepare('SELECT count(*) AS n FROM import_rows_v3 WHERE user_id = ? AND import_id = ?').bind(userId, importId),
  ]);
  const results = await work.catch((e) => {
    // Nobody to belong to any more: the account was deleted, or the old access key retired, since this request came in.
    throw /FOREIGN KEY/.test(String(e)) ? new HttpError(401, 'Unauthorized') : e;
  });
  const inserted = results[6].results[0].n - results[0].results[0].n;
  return { importId: inserted ? importId : '', inserted, duplicates: r.txns.length - inserted };
}

/** What counts as one address: an IPv6 connection has 2^64 of them, which share the first half. */
function network(ip: string) {
  if (!ip.includes(':')) return ip;
  const [start, end] = ip.split('::').map((part) => part.split(':').filter(Boolean));
  return [...start, ...Array(end ? 8 - start.length - end.length : 0).fill('0'), ...(end ?? [])].slice(0, 4).join(':');
}

/** What can be asked without being signed in. Answers undefined for anything else. */
async function publicRoute(req: Request, env: Env): Promise<{ status: number; body: Session } | undefined> {
  const { pathname } = new URL(req.url);
  const action = req.method === 'POST' && { '/auth/signup': signUp, '/auth/signin': signIn, '/auth/reset': reset }[pathname];
  if (!action) return;
  const limit = action === signUp ? env.SIGNUP_LIMIT : env.AUTH_LIMIT;
  const { success } = await limit.limit({ key: network(req.headers.get('CF-Connecting-IP') ?? '') });
  if (!success) throw new HttpError(429, 'Too many attempts', 60);
  return { status: action === signUp ? 201 : 200, body: await action(req, env) };
}

async function route(req: Request, env: Env): Promise<unknown> {
  const { user, tokenHash } = await authorize(req, env);
  const db = env.DB;
  const { pathname } = new URL(req.url);
  const undo = /^\/imports\/([0-9a-f-]{36})$/.exec(pathname);

  if (req.method === 'GET' && pathname === '/auth/me') return { email: user.email };
  if (req.method === 'POST' && pathname === '/auth/claim') return claim(req, env, user);
  if (req.method === 'POST' && pathname === '/auth/recovery') return renewCode(req, env, user);
  if (req.method === 'POST' && pathname === '/auth/signout') {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return;
  }
  if (req.method === 'DELETE' && pathname === '/account') return deleteAccount(req, env, user);

  if (req.method === 'GET' && pathname === '/data') return load(db, user.id);
  if (req.method === 'POST' && pathname === '/imports')
    return importTxns(db, user.id, valid(ImportRequest.safeParse(await readJson(req))));
  if (req.method === 'PATCH' && pathname === '/transactions') {
    const patch = valid(CategoryPatch.safeParse(await readJson(req)));
    const changes = 'changes' in patch ? patch.changes : [patch];
    const { results } = await db.prepare(`UPDATE transactions_v3 SET category = new.value ->> 'category' FROM json_each(?2) AS new
      WHERE transactions_v3.user_id = ?1 AND transactions_v3.id = new.value ->> 'id' RETURNING transactions_v3.id`)
      .bind(user.id, JSON.stringify(changes)).all();
    if (!results.length && !('changes' in patch)) throw new HttpError(404, 'Not found');
    return;
  }
  if (req.method === 'DELETE' && undo) {
    const [, removed] = await db.batch([
      db.prepare(`DELETE FROM transactions_v3 WHERE user_id = ?1
        AND id IN (SELECT txn_id FROM import_rows_v3 WHERE user_id = ?1 AND import_id = ?2)
        AND NOT EXISTS (SELECT 1 FROM import_rows_v3 WHERE user_id = ?1 AND txn_id = transactions_v3.id AND import_id <> ?2)`)
        .bind(user.id, undo[1]),
      db.prepare('DELETE FROM imports_v3 WHERE user_id = ? AND id = ? RETURNING id').bind(user.id, undo[1]),
      db.prepare(`DELETE FROM accounts_v3 WHERE user_id = ?1
        AND NOT EXISTS (SELECT 1 FROM imports_v3 WHERE user_id = ?1 AND account_id = accounts_v3.id)`).bind(user.id),
    ]);
    if (!removed.results.length) throw new HttpError(404, 'Not found');
    return;
  }
  if (req.method === 'DELETE' && pathname === '/data') {
    // Cascades to everything else.
    await db.batch([...eraseOldTables(db, user.id), db.prepare('DELETE FROM accounts_v3 WHERE user_id = ?').bind(user.id)]);
    return;
  }
  throw new HttpError(404, 'Not found');
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const headers: Record<string, string> = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(env.DEV_ORIGIN && {
        'Access-Control-Allow-Origin': env.DEV_ORIGIN,
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      }),
    };
    try {
      // Browsers send preflights without credentials. Only possible in local development.
      if (!(env.DEV_ORIGIN && req.method === 'OPTIONS')) {
        const session = await publicRoute(req, env);
        if (session) return Response.json(session.body, { status: session.status, headers });
        const data = await route(req, env);
        if (data !== undefined) return Response.json(data, { headers });
      }
      return new Response(null, { status: 204, headers });
    } catch (e) {
      // Nothing is logged: database errors can quote the data.
      const [status, error] = e instanceof HttpError ? [e.status, e.message] : [500, 'Server error'];
      if (e instanceof HttpError && e.retryAfter) headers['Retry-After'] = String(e.retryAfter);
      return Response.json({ error }, { status, headers });
    }
  },
};
