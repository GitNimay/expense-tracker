import type { Bank, Txn } from '../contract.ts';

/** One word from a PDF page. Origin is top-left, units are points. */
export type PdfWord = { text: string; page: number; x: number; y: number; w: number; h: number };
export type PdfResult =
  | { status: 'ok'; words: PdfWord[] }
  | { status: 'needs_password' } | { status: 'wrong_password' } | { status: 'unreadable' };

/** `merchant` is already redacted; it stays on the phone and is never uploaded. */
export type ParsedTxn = Txn & { merchant: string };
export type ParsedStatement = {
  bank: Bank;
  last4: string | null; // phone only
  periodStart: string;
  periodEnd: string;
  /** opening + credits - debits === closing. A CSV without printed balances can't show that rows are missing at its ends. */
  reconciled: boolean;
  txns: ParsedTxn[];
};
export type ReadResult =
  | { status: 'ok'; statement: ParsedStatement }
  | { status: 'needs_password' } | { status: 'wrong_password' }
  | { status: 'unsupported'; reason: string }; // reason is safe to show; never contains statement text
/** Learned corrections: merchant name -> category. */
export type MerchantRules = Record<string, Txn['category']>;
// src/statement/index.ts exports:
//   readStatement(file: { uri: string; name: string }, password: string | undefined, rules: MerchantRules): Promise<ReadResult>
