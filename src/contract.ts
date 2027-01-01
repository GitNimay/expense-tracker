// The only data that crosses from phone to Worker to D1. Strict schemas: unknown keys are rejected,
// and no field is free text, so statement text, names and account numbers cannot travel.
import { z } from 'zod';

export const CATEGORIES = [
  'Food', 'Groceries', 'Travel', 'Fuel', 'Healthcare', 'Shopping', 'Bills', 'Rent', 'Entertainment',
  'Education', 'Insurance', 'Investments', 'Cash', 'Transfers', 'Income', 'Other',
] as const;
export const BANKS = ['HDFC', 'ICICI', 'SBI', 'Axis', 'Kotak', 'Other'] as const;

/** Money received, set aside or moved. Never counted as spending; flowOf() in analytics.ts says which. */
export const NON_SPENDING: readonly Category[] = ['Transfers', 'Investments', 'Income'];

const isoDate = z.iso.date();
export const Txn = z.strictObject({
  date: isoDate,
  amountPaise: z.int().positive().max(1e12),
  direction: z.enum(['debit', 'credit']),
  category: z.enum(CATEGORIES),
  /** 0,1,2… among rows sharing account+date+amount+direction. Makes re-imports idempotent.
   *  ponytail: two identical payments on one day, split between two statements, count once. Statements that hold whole
   *  days (HDFC savings) are safe; anything better needs the bank's reference number, which is not stored. */
  seq: z.int().min(0).max(999),
});
export const Account = z.strictObject({ id: z.uuid(), bank: z.enum(BANKS) });
export const ImportRequest = z.strictObject({
  account: Account,
  periodStart: isoDate,
  periodEnd: isoDate,
  reconciled: z.boolean(),
  txns: z.array(Txn).min(1).max(3000),
}).refine((r) => r.periodStart <= r.periodEnd, 'Period is reversed');
export const CategoryPatch = z.strictObject({ id: z.string().max(120), category: z.enum(CATEGORIES) });

export type Category = (typeof CATEGORIES)[number];
export type Bank = (typeof BANKS)[number];
export type Txn = z.infer<typeof Txn>;
export type Account = z.infer<typeof Account>;
export type ImportRequest = z.infer<typeof ImportRequest>;
export type StoredTxn = Txn & { id: string; accountId: string };
export type ImportRecord = {
  id: string; accountId: string; periodStart: string; periodEnd: string;
  reconciled: boolean; importedAt: string; txnCount: number;
};
export type Snapshot = { accounts: Account[]; imports: ImportRecord[]; txns: StoredTxn[] };
export type ImportResult = { importId: string; inserted: number; duplicates: number };

/** Primary key in D1, and the key for merchant names kept on the phone. */
export const txnId = (accountId: string, t: Omit<Txn, 'category'>) =>
  `${accountId}|${t.date}|${t.amountPaise}|${t.direction}|${t.seq}`;

/* API, all with `Authorization: Bearer <token>`:
 *   GET    /data           -> Snapshot
 *   POST   /imports        ImportRequest -> ImportResult
 *   DELETE /imports/:id    -> 204 (removes transactions no other import contains)
 *   PATCH  /transactions   CategoryPatch -> 204
 *   DELETE /data           -> 204 (erases everything)
 * Errors: { error: string } with 400/401/404/413/500. */
