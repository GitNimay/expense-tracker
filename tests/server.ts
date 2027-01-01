/// <reference types="node" />
// A server to test against: the real handler on wrangler's local, in-memory D1. Nothing here contacts Cloudflare.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getPlatformProxy } from 'wrangler';
import type { ImportRequest, Session, Txn } from '../src/contract.ts';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const workerPath = '../worker/index.ts'; // see worker.test.ts
const worker: { fetch(req: Request, env: unknown): Promise<Response> } = (await import(workerPath)).default;

export const PLACEHOLDER = '00000000-0000-0000-0000-000000000000';
export const OLD_KEY = randomBytes(32).toString('base64url');
const proxy = await getPlatformProxy<{ DB: any; AUTH_LIMIT: any }>({
  configPath: path('../worker/wrangler.jsonc'), persist: false, remoteBindings: false,
});
export const db = proxy.env.DB;
export const realLimit = proxy.env.AUTH_LIMIT;
export const ENV = {
  DB: db, PEPPER: randomBytes(32).toString('hex'), TOKEN_HASH: createHash('sha256').update(OLD_KEY).digest('hex'),
  AUTH_LIMIT: { limit: async (_: { key: string }) => ({ success: true }) },
  SIGNUP_LIMIT: { limit: async (_: { key: string }) => ({ success: true }) },
};
export const migrations = readdirSync(path('../worker/migrations')).sort();
export const run = (sql: string): Promise<any[]> =>
  db.batch(sql.replace(/--.*$/gm, '').split(';').filter((s) => s.trim()).map((s) => db.prepare(s)));
export const migrate = (name: string) => run(readFileSync(path(`../worker/migrations/${name}`), 'utf8'));
before(async () => {
  for (const name of migrations) await migrate(name);
});
after(() => proxy.dispose());

/** Back to just after the migration, with nobody signed up. */
export const empty = () => db.batch([
  'UPDATE users SET imported_rows = 0',
  ...['accounts_v3', 'accounts_v2', 'accounts', 'before_accounts'].map((t) => `DELETE FROM ${t}`),
  `DELETE FROM users WHERE id <> '${PLACEHOLDER}'`,
  `INSERT INTO before_accounts VALUES (1, '${PLACEHOLDER}')`,
].map((sql) => db.prepare(sql)));

export const send = (method: string, url: string, { token, body, env, headers }: { token?: string; body?: unknown; env?: object; headers?: Record<string, string> } = {}) =>
  worker.fetch(new Request('https://worker.test' + url, {
    method, headers: { ...(token && { Authorization: `Bearer ${token}` }), ...headers }, ...(body !== undefined && { body: JSON.stringify(body) }),
  }), { ...ENV, ...env });
/** Status and body, or a body of null. */
export const ask = async (...args: Parameters<typeof send>): Promise<[number, any]> => {
  const res = await send(...args);
  const text = await res.text();
  return [res.status, text ? JSON.parse(text) : null];
};

/** What a phone would derive from a password. */
export const newKey = () => randomBytes(32).toString('base64url');
export type Person = Session & { key: string; recoveryCode: string };
export async function signUp(email = `${randomUUID()}@example.com`): Promise<Person> {
  const key = newKey();
  const [status, body] = await ask('POST', '/auth/signup', { body: { email, key } });
  if (status !== 201) throw new Error(`sign-up: ${status}`);
  return { ...body, key };
}

export const txn = (day: number, over: Partial<Txn> = {}): Txn => ({
  date: `2026-01-${String(day).padStart(2, '0')}`, amountPaise: day * 100, direction: 'debit', category: 'Food', seq: 0, ...over,
});
export const statement = (accountId: string, txns: Txn[], over: Partial<ImportRequest> = {}): ImportRequest => ({
  account: { id: accountId, bank: 'HDFC' }, periodStart: '2026-01-01', periodEnd: '2026-01-31', reconciled: true, txns, ...over,
});
