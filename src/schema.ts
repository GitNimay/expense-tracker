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

// Accounts (docs/accounts.md). `key` is made from the password on the phone, which never sends the password itself.
const email = z.email().max(254).regex(/^[\x21-\x7e]+$/).refine((e) => e === e.toLowerCase());
const secret32 = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
/** POST /auth/signup and /auth/signin */
export const Credentials = z.strictObject({ email, key: secret32 });
export const Reset = z.strictObject({ email, key: secret32, recoveryCode: z.string().regex(/^[0-9A-HJKMNP-TV-Z]{20}$/) });
export const Claim = z.strictObject({ accessKey: secret32 });
/** DELETE /account and POST /auth/recovery: the password once more, from somebody who is signed in */
export const Password = z.strictObject({ key: secret32 });
