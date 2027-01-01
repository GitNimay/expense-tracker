import { txnId } from '../src/contract.ts';
import { CategoryPatch, ImportRequest } from '../src/schema.ts';
import type { Account, ImportRecord, ImportResult, Snapshot, StoredTxn } from '../src/contract.ts';

export type Env = { DB: D1Database; TOKEN_HASH?: string; DEV_ORIGIN?: string };

// The largest valid import (3000 rows) is about 330 KB.
const MAX_BODY = 512 * 1024;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function authorize(req: Request, env: Env) {
  if (!/^[0-9a-f]{64}$/.test(env.TOKEN_HASH ?? '')) throw new HttpError(500, 'Server is not set up');
  const token = /^Bearer (\S+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1] ?? '';
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  // Always compares all 32 bytes, so timing says nothing about where a mismatch is.
  let diff = 0;
  digest.forEach((byte, i) => (diff |= byte ^ parseInt(env.TOKEN_HASH!.slice(i * 2, i * 2 + 2), 16)));
  if (diff !== 0) throw new HttpError(401, 'Unauthorized');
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

// ponytail: sends the full history every time; add a date filter if it outgrows the free plan's 10 ms CPU.
async function load(db: D1Database): Promise<Snapshot> {
  const [accounts, imports, txns] = await db.batch([
    db.prepare('SELECT id, bank FROM accounts_v2 ORDER BY bank, id'),
    db.prepare(`SELECT id, account_id AS accountId, period_start AS periodStart, period_end AS periodEnd,
      reconciled, imported_at AS importedAt,
      (SELECT count(*) FROM import_rows_v2 WHERE import_id = imports_v2.id) AS txnCount
      FROM imports_v2 ORDER BY imported_at DESC, id`),
    db.prepare(`SELECT id, account_id AS accountId, date, amount_paise AS amountPaise,
      direction, category, seq FROM transactions_v2 ORDER BY date DESC, id`),
  ]);
  return {
    accounts: accounts.results as Account[],
    imports: (imports.results as ImportRecord[]).map((i) => ({ ...i, reconciled: Boolean(i.reconciled) })),
    txns: txns.results as StoredTxn[],
  };
}

/**
 * All or nothing: a D1 batch is one transaction (and one query against the plan's limit).
 * Rows already stored are left alone but are linked to this import too. Only a category of 'Other' is replaced, so
 * importing an old file again picks up merchants the app has since learned to recognise.
 * An earlier import with the same period and exactly the same rows is replaced, so re-importing a file adds no second
 * entry. With no new rows `importId` is '': the phone must not offer to undo what this request did not add.
 */
async function importTxns(db: D1Database, r: ImportRequest): Promise<ImportResult> {
  const importId = crypto.randomUUID();
  const rows = JSON.stringify(r.txns.map((t) => ({ ...t, id: txnId(r.account.id, t) })));
  const results = await db.batch<{ n: number }>([
    db.prepare("SELECT count(*) AS n FROM transactions_v2 WHERE id IN (SELECT value ->> 'id' FROM json_each(?))").bind(rows),
    db.prepare('INSERT INTO accounts_v2 (id, bank) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET bank = excluded.bank')
      .bind(r.account.id, r.account.bank),
    db.prepare('INSERT INTO imports_v2 (id, account_id, period_start, period_end, reconciled) VALUES (?, ?, ?, ?, ?)')
      .bind(importId, r.account.id, r.periodStart, r.periodEnd, Number(r.reconciled)),
    db.prepare(`INSERT INTO transactions_v2 (id, account_id, date, amount_paise, direction, category, seq)
      SELECT value ->> 'id', ?1, value ->> 'date', value ->> 'amountPaise', value ->> 'direction',
        value ->> 'category', value ->> 'seq' FROM json_each(?2) WHERE true
      ON CONFLICT (id) DO UPDATE SET category = excluded.category
        WHERE category = 'Other' AND excluded.category <> 'Other'`).bind(r.account.id, rows),
    db.prepare(`INSERT INTO import_rows_v2 (import_id, txn_id) SELECT ?1, value ->> 'id' FROM json_each(?2) WHERE true
      ON CONFLICT DO NOTHING`).bind(importId, rows),
    db.prepare(`DELETE FROM imports_v2 WHERE id <> ?1 AND account_id = ?2 AND period_start = ?3 AND period_end = ?4
      AND (SELECT count(*) FROM import_rows_v2 WHERE import_id = imports_v2.id) = (SELECT count(*) FROM import_rows_v2 WHERE import_id = ?1)
      AND NOT EXISTS (SELECT 1 FROM import_rows_v2 old WHERE old.import_id = imports_v2.id
        AND NOT EXISTS (SELECT 1 FROM import_rows_v2 new WHERE new.import_id = ?1 AND new.txn_id = old.txn_id))`)
      .bind(importId, r.account.id, r.periodStart, r.periodEnd),
    db.prepare('SELECT count(*) AS n FROM import_rows_v2 WHERE import_id = ?').bind(importId),
  ]);
  const inserted = results[6].results[0].n - results[0].results[0].n;
  return { importId: inserted ? importId : '', inserted, duplicates: r.txns.length - inserted };
}

async function route(req: Request, db: D1Database): Promise<unknown> {
  const { pathname } = new URL(req.url);
  const undo = /^\/imports\/([0-9a-f-]{36})$/.exec(pathname);

  if (req.method === 'GET' && pathname === '/data') return load(db);
  if (req.method === 'POST' && pathname === '/imports')
    return importTxns(db, valid(ImportRequest.safeParse(await readJson(req))));
  if (req.method === 'PATCH' && pathname === '/transactions') {
    const patch = valid(CategoryPatch.safeParse(await readJson(req)));
    const changes = 'changes' in patch ? patch.changes : [patch];
    const { results } = await db.prepare(`UPDATE transactions_v2 SET category = new.value ->> 'category'
      FROM json_each(?) AS new WHERE transactions_v2.id = new.value ->> 'id' RETURNING transactions_v2.id`).bind(JSON.stringify(changes)).all();
    if (!results.length && !('changes' in patch)) throw new HttpError(404, 'Not found');
    return;
  }
  if (req.method === 'DELETE' && undo) {
    const [, removed] = await db.batch([
      db.prepare(`DELETE FROM transactions_v2 WHERE id IN (SELECT txn_id FROM import_rows_v2 WHERE import_id = ?1)
        AND NOT EXISTS (SELECT 1 FROM import_rows_v2 WHERE txn_id = transactions_v2.id AND import_id <> ?1)`).bind(undo[1]),
      db.prepare('DELETE FROM imports_v2 WHERE id = ? RETURNING id').bind(undo[1]),
      db.prepare('DELETE FROM accounts_v2 WHERE NOT EXISTS (SELECT 1 FROM imports_v2 WHERE account_id = accounts_v2.id)'),
    ]);
    if (!removed.results.length) throw new HttpError(404, 'Not found');
    return;
  }
  if (req.method === 'DELETE' && pathname === '/data') {
    // Both cascade to everything else. The tables from before 0002 are kept as a fallback, and hold the same history.
    await db.batch([db.prepare('DELETE FROM accounts_v2'), db.prepare('DELETE FROM accounts')]);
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
        await authorize(req, env);
        const data = await route(req, env.DB);
        if (data !== undefined) return Response.json(data, { headers });
      }
      return new Response(null, { status: 204, headers });
    } catch (e) {
      // Nothing is logged: database errors can quote the data.
      const [status, error] = e instanceof HttpError ? [e.status, e.message] : [500, 'Server error'];
      return Response.json({ error }, { status, headers });
    }
  },
};
