import type { Bank, Txn } from '../contract.ts';

/** One word from a PDF page. Origin is top-left, units are points. */
export type PdfWord = { text: string; page: number; x: number; y: number; w: number; h: number };
export type PdfResult =
  | { status: 'ok'; words: PdfWord[] }
  | { status: 'needs_password' } | { status: 'wrong_password' } | { status: 'unreadable' };

/** All but the Txn stays on the phone and is never uploaded. `merchant` is already redacted. */
export type ParsedTxn = Txn & {
  merchant: string;
  /** Salted key of a payee without a name of their own, such as "Transfer to person". */
  payee?: string;
  /** The user picked this category by hand while reviewing. */
  chosen?: boolean;
};
/** Numbers only, never statement text, so it is safe to show. */
export type StatementCheck = {
  /** As printed, or else worked out from the first row's balance. Negative when money is owed (a credit card). */
  openingPaise: number | null;
  /** As printed, or else the last row's balance. */
  closingPaise: number | null;
  /** closing - (opening + in - out); null when a printed balance is missing */
  differencePaise: number | null;
  /** Where it goes wrong, in order; empty when reconciled. At most 20. */
  issues: {
    /**
     * gap: the balance jumps by something other than the row's amount; `amountPaise` is the unexplained part.
     * unread: a row was there but could not be read; `amountPaise` is what it moved the balance by, if known.
     * totals: the bank's own printed totals or counts differ; `amountPaise` is by how much, null for a count.
     * no-balance: nothing is printed to check the rows against.
     */
    kind: 'gap' | 'unread' | 'totals' | 'no-balance';
    /** Date of the row after the problem; null at the end of the statement. */
    date: string | null;
    /** Never negative. */
    amountPaise: number | null;
  }[];
};
export type ParsedStatement = {
  bank: Bank;
  last4: string | null; // phone only
  periodStart: string;
  periodEnd: string;
  /** True only when `check` has no issues. A statement without a printed opening or closing balance can't show that rows are missing at its ends. */
  reconciled: boolean;
  /** Why it is, or is not, reconciled. */
  check: StatementCheck;
  txns: ParsedTxn[];
};
export type ReadResult =
  | { status: 'ok'; statement: ParsedStatement }
  | { status: 'needs_password' } | { status: 'wrong_password' }
  | { status: 'unsupported'; reason: string }; // reason is safe to show; never contains statement text
/** Learned corrections: merchant name, or key of a payee (ruleKey() in classify.ts) -> category. */
export type MerchantRules = Record<string, Txn['category']>;
// src/statement/index.ts exports:
//   readStatement(file: { uri: string; name: string }, password: string | undefined, rules: MerchantRules): Promise<ReadResult>
