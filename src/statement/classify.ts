// One narration -> a name that is safe to keep, a category, and for a payee without a name of their own, a key to
// remember corrections by. Everything here runs and stays on the phone.
import type { Category } from '../contract.ts';
import { CARD_PAYMENT, categorize, GENERIC } from './categorize.ts';
import { readNarration } from './redact.ts';
import type { MerchantRules, ParsedTxn } from './types.ts';

/** cyrb53: 53 bits are plenty to tell a person's payees apart.
 *  ponytail: not cryptographic. The salt lies beside the keys, so whoever has both could try every phone number against
 *  any hash at all; it keeps names and UPI IDs from being readable, and a key from meaning anything on another phone. */
function hash(text: string) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ text.charCodeAt(i), 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** `salt` is random and made once per phone. Without one, payees get no key and are not remembered. */
export function classify(narration: string, direction: ParsedTxn['direction'], rules: MerchantRules, { salt = '', ...found }: { holder?: string; cardStatement?: boolean; salt?: string } = {}): Pick<ParsedTxn, 'merchant' | 'category' | 'payee'> {
  const { merchant, payee: who, note } = readNarration(narration, direction, found);
  // What someone is paid for says nothing about the money they send back, so each direction has its own key.
  // ponytail: a bank transfer prints no UPI ID, so two people of the same name share a key.
  const payee = salt && who.length > 2 && GENERIC.includes(merchant) ? `#${hash(`${salt}|${direction}|${who}`)}` : undefined;
  return { merchant, category: categorize(merchant, narration.replace(/\n/g, ' '), direction, rules, { note, payee }), ...(payee && { payee }) };
}

/** What a correction is remembered by: the merchant's name, or the payee's key when the name is shared by many. */
export const ruleKey = (merchant: string | undefined, payee?: string) => (merchant && !GENERIC.includes(merchant) ? merchant : payee);

/** The rule a correction of this payment makes, if any. One arriving on the card says nothing about what leaves the bank under that name. */
export const learnKey = (direction: ParsedTxn['direction'], merchant: string | undefined, payee?: string) => {
  const key = ruleKey(merchant, payee);
  return key === CARD_PAYMENT && direction === 'credit' ? undefined : key;
};

// Categories that were split, and where their payments used to go.
const SPLIT: Partial<Record<Category, Category[]>> = {
  Subscriptions: ['Entertainment', 'Bills'], Loans: ['Bills'], Charges: ['Bills'], Taxes: ['Bills'], 'Card bills': ['Transfers'],
  'Personal care': ['Healthcare', 'Shopping'], Home: ['Shopping'], Gifts: ['Shopping'],
};
/**
 * The category a stored payment should have after its statement is read again. A better one replaces only what the app
 * had put there itself; the user's own choice always stays.
 * @param was name this phone had for it until now
 * @param chosen the user set the stored category by hand
 */
export function reread(now: ParsedTxn, stored: Category, was: string | undefined, chosen: boolean): Category {
  if (now.chosen) return now.category; // just now, while reviewing
  if (chosen || now.category === 'Other') return stored;
  const automatic = stored === 'Other' || stored === 'People'
    || (was === CARD_PAYMENT && stored === 'Transfers') // any AutoPay used to be called that
    // A named merchant that was corrected has a rule, so without one its category is the one the app gave.
    || (was !== undefined && !GENERIC.includes(was) && SPLIT[now.category]?.includes(stored));
  return automatic ? now.category : stored;
}

/** The owner says: everything an earlier version called a credit card payment is an investment. It called any AutoPay that.
 *  Returns the payments still waiting to be moved. None when there is nothing to do, or the user has taught something else. */
export const mislabelled = <T extends { id: string; direction: string; category: Category }>(txns: T[], merchants: Record<string, string>, rules: MerchantRules): T[] =>
  (Object.hasOwn(rules, CARD_PAYMENT) ? rules[CARD_PAYMENT] : 'Investments') !== 'Investments' ? []
    : txns.filter((t) => t.direction === 'debit' && t.category === 'Transfers' && merchants[t.id] === CARD_PAYMENT);

type Stored = { id: string; direction: string; category: Category };
type Phone = { merchants: Record<string, string>; payees: Record<string, string>; chosen: Record<string, unknown> };
/** The other stored payments to the same merchant or payee that `category` would change. Leaves out any set by hand, and
 *  credits of another kind: a salary from a shop is not one of its refunds. */
export function others<T extends Stored>(t: T, category: Category, txns: T[], { merchants, payees, chosen }: Phone): T[] {
  const key = ruleKey(merchants[t.id], payees[t.id]);
  return !key ? [] : txns.filter((x) => x.id !== t.id && x.category !== category && !Object.hasOwn(chosen, x.id)
    && ruleKey(merchants[x.id], payees[x.id]) === key
    && (x.direction === t.direction ? t.direction === 'debit' || x.category === t.category : x.category === t.category && key !== CARD_PAYMENT));
}
