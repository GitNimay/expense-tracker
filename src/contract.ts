// The only data that crosses from phone to Worker to D1. What is let through is in schema.ts, which starts a validator
// and so is loaded only where something is checked.
import type { Account, Txn } from './schema.ts';

export type { Account, CategoryChange, ImportRequest, Txn } from './schema.ts';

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

export type Category = (typeof CATEGORIES)[number];
export type Bank = (typeof BANKS)[number];
export type StoredTxn = Txn & { id: string; accountId: string };
export type ImportRecord = {
  id: string; accountId: string; periodStart: string; periodEnd: string;
  reconciled: boolean; importedAt: string; txnCount: number;
};
export type Snapshot = { accounts: Account[]; imports: ImportRecord[]; txns: StoredTxn[] };
/** What signing in answers; `recoveryCode` comes with a new account and with a reset, once. */
export type Session = { token: string; email: string; recoveryCode?: string };
export type ImportResult = { importId: string; inserted: number; duplicates: number };

/** Primary key in D1, and the key for merchant names kept on the phone. */
export const txnId = (accountId: string, t: Omit<Txn, 'category'>) =>
  `${accountId}|${t.date}|${t.amountPaise}|${t.direction}|${t.seq}`;

/* API, all with `Authorization: Bearer <token>`:
 *   GET    /data           -> Snapshot
 *   POST   /imports        ImportRequest -> ImportResult
 *   DELETE /imports/:id    -> 204 (removes transactions no other import contains)
 *   PATCH  /transactions   CategoryPatch -> 204 (one: 404 if unknown; many: unknown ids are skipped)
 *   DELETE /data           -> 204 (erases all history of this user)
 *   /auth/*, DELETE /account: docs/accounts.md
 * Errors: { error: string } with 400/401/404/413/500. */
