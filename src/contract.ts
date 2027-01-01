// The only data that crosses from phone to Worker to D1. Strict schemas: unknown keys are rejected,
// and no field is free text, so statement text, names and account numbers cannot travel.
import { z } from 'zod';

/** In the order they are offered. Stored data uses these names, so one may be added but never renamed or removed.
 *  The database takes one or two words of letters, up to 14; this list is what the Worker enforces. */
export const CATEGORIES = [
  'Food', 'Groceries', 'Shopping', 'Home', 'Rent', 'Bills', 'Subscriptions', 'Travel', 'Fuel', 'Healthcare', 'Personal care',
  'Education', 'Entertainment', 'Gifts', 'People', 'Insurance', 'Loans', 'Taxes', 'Charges', 'Cash',
  'Investments', 'Card bills', 'Transfers', 'Income', 'Other',
] as const;
export const BANKS = ['HDFC', 'ICICI', 'SBI', 'Axis', 'Kotak', 'Other'] as const;

/** Money received, set aside or moved. Never counted as spending; flowOf() in analytics.ts says which.
 *  A card bill pays for purchases that the card's own statement lists, so counting it too would count them twice.
 *  Money sent to a person is spending: a statement cannot show it coming back. */
export const NON_SPENDING: readonly Category[] = ['Investments', 'Card bills', 'Transfers', 'Income'];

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
const CategoryChange = z.strictObject({ id: z.string().max(120), category: z.enum(CATEGORIES) });
/** One change, or many that are stored together or not at all. */
export const CategoryPatch = z.union([CategoryChange, z.strictObject({ changes: z.array(CategoryChange).min(1).max(3000) })]);

export type Category = (typeof CATEGORIES)[number];
export type Bank = (typeof BANKS)[number];
export type Txn = z.infer<typeof Txn>;
export type CategoryChange = z.infer<typeof CategoryChange>;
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
 *   PATCH  /transactions   CategoryPatch -> 204 (one: 404 if unknown; many: unknown ids are skipped)
 *   DELETE /data           -> 204 (erases everything)
 * Errors: { error: string } with 400/401/404/413/500. */
