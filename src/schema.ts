// Strict schemas: unknown keys are rejected, and no field is free text, so statement text, names and account numbers
// cannot travel. The phone checks what it sends, and the Worker what it gets.
import { z } from 'zod';
import { BANKS, CATEGORIES } from './contract.ts';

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

export type Txn = z.infer<typeof Txn>;
export type CategoryChange = z.infer<typeof CategoryChange>;
export type Account = z.infer<typeof Account>;
export type ImportRequest = z.infer<typeof ImportRequest>;
