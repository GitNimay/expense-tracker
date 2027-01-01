// Pure functions over the snapshot. Money is integer paise; dates are 'YYYY-MM-DD' and months 'YYYY-MM' strings.
//
// Spent = debits minus refunds (credits) in spending categories; NON_SPENDING is ignored.
// Received = credits minus reversals in Income. Transfers and Investments are neither.
//
// `asOf` is the last day the data covers, from dataThrough(). Statements lag behind the calendar, so a month is
// "in progress" until the data, not just today's date, reaches its end.
import { NON_SPENDING } from './contract.ts';
import type { Category, Snapshot, StoredTxn } from './contract.ts';
import { GENERIC } from './statement/categorize.ts';

type Txns = Snapshot['txns'];
type Imports = Snapshot['imports'];
/** txnId -> merchant. Transactions without an entry are skipped by the merchant functions. */
type Merchants = Record<string, string>;

export type CategoryTotal = { category: Category; spent: number; /** 0..1 */ share: number };
export type MonthSummary = {
  month: string;
  spent: number;
  received: number;
  /** Largest first. Categories whose refunds cover their debits are left out; shares add up to 1. */
  byCategory: CategoryTotal[];
  /** True: label the month "so far". `previous` then covers only the same days of the previous month. */
  inProgress: boolean;
  /** Last day of the month covered by data: 31 for a complete January, 12 for one imported up to the 12th. */
  throughDay: number;
  /** null when statements do not cover the previous month: no data is not the same as no spending. */
  previous: { month: string; spent: number; change: number; /** 0.25 = 25% more; null if it was 0 */ changeRatio: number | null } | null;
};
export type TrendPoint = { month: string; spent: number; received: number; inProgress: boolean; /** No statement covers it: 0 means unknown, not nothing spent. */ noData: boolean };
export type Recurring = {
  merchant: string; category: Category; /** median */ amountPaise: number; count: number;
  lastDate: string; /** Well before asOf means it has probably stopped. */ nextDate: string;
};
export type Increase = { category: Category; spent: number; /** prior 3 months */ average: number };

const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
const signed = (t: StoredTxn) => (t.direction === 'debit' ? t.amountPaise : -t.amountPaise);
const isSpending = (t: StoredTxn) => !NON_SPENDING.includes(t.category);
const spentIn = (txns: Txns) => Math.max(0, sum(txns.filter(isSpending).map(signed)));
const receivedIn = (txns: Txns) => Math.max(0, -sum(txns.filter((t) => t.category === 'Income').map(signed)));
const inMonth = (txns: Txns, month: string) => txns.filter((t) => t.date.startsWith(month));
const group = <T, K>(items: T[], key: (item: T) => K) => {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const list = map.get(key(item));
    if (list) list.push(item);
    else map.set(key(item), [item]);
  }
  return map;
};

export function addMonths(month: string, n: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}
export const daysInMonth = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
const dayNumber = (date: string) => Date.parse(date + 'T00:00:00Z') / 86_400_000;

/** Last day the data covers. `today` is the phone's local date as 'YYYY-MM-DD'.
 *  ponytail: uses the furthest statement of any account; go per account if they are imported weeks apart. */
export const dataThrough = (imports: Snapshot['imports'], today: string) => {
  const end = imports.reduce((max, i) => (i.periodEnd > max ? i.periodEnd : max), '');
  return end && end < today ? end : today;
};

/** Months that have transactions, newest first. */
export const monthsPresent = (txns: Txns) => [...new Set(txns.map((t) => t.date.slice(0, 7)))].sort().reverse();

const coverage = (month: string, asOf: string) => {
  const days = daysInMonth(month);
  const asOfMonth = asOf.slice(0, 7);
  const throughDay = month < asOfMonth ? days : month > asOfMonth ? 0 : Number(asOf.slice(8, 10));
  return { throughDay, inProgress: throughDay < days };
};

/** ponytail: a day counts as covered if any account's statement has it; go per account if they are imported weeks apart.
 *  Up to 5 missing days are allowed, because a CSV only shows its first and last transaction dates. */
const covered = (imports: Imports, month: string, throughDay: number) => {
  let missing = 0;
  for (let day = 1; day <= throughDay; day++) {
    const date = `${month}-${String(day).padStart(2, '0')}`;
    if (!imports.some((i) => i.periodStart <= date && date <= i.periodEnd)) missing++;
  }
  return missing <= 5;
};

const categoryTotals = (txns: Txns) =>
  [...group(txns.filter(isSpending), (t) => t.category)]
    .map(([category, ts]) => ({ category, spent: spentIn(ts) }))
    .filter((c) => c.spent > 0)
    .sort((a, b) => b.spent - a.spent);

export function monthSummary(txns: Txns, month: string, asOf: string, imports: Imports): MonthSummary {
  const current = inMonth(txns, month);
  const { throughDay, inProgress } = coverage(month, asOf);
  const spent = spentIn(current);
  const categories = categoryTotals(current);
  const categorySum = sum(categories.map((c) => c.spent));

  const previousMonth = addMonths(month, -1);
  const before = inMonth(txns, previousMonth);
  const beforeSpent = spentIn(inProgress ? before.filter((t) => Number(t.date.slice(8)) <= throughDay) : before);
  return {
    month, spent, received: receivedIn(current), inProgress, throughDay,
    byCategory: categories.map((c) => ({ ...c, share: c.spent / categorySum })),
    previous: before.length && covered(imports, previousMonth, inProgress ? throughDay : daysInMonth(previousMonth))
      ? {
          month: previousMonth, spent: beforeSpent, change: spent - beforeSpent,
          changeRatio: beforeSpent ? (spent - beforeSpent) / beforeSpent : null,
        }
      : null,
  };
}

/** `count` months ending with `endMonth`, oldest first. Months without transactions are zeros. */
export function monthlyTrend(txns: Txns, endMonth: string, count: number, asOf: string, imports: Imports): TrendPoint[] {
  const byMonth = group(txns, (t) => t.date.slice(0, 7));
  return Array.from({ length: count }, (_, i) => {
    const month = addMonths(endMonth, i - count + 1);
    const ts = byMonth.get(month) ?? [];
    const noData = !ts.length && !covered(imports, month, daysInMonth(month));
    return { month, spent: spentIn(ts), received: receivedIn(ts), inProgress: coverage(month, asOf).inProgress, noData };
  });
}

/** One entry per calendar day. A day with more refunds than spending shows 0. */
export function dailySpending(txns: Txns, month: string): { date: string; spent: number }[] {
  const byDate = group(inMonth(txns, month), (t) => t.date);
  return Array.from({ length: daysInMonth(month) }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`;
    return { date, spent: spentIn(byDate.get(date) ?? []) };
  });
}

export const biggestExpenses = (txns: Txns, month: string, limit = 5): StoredTxn[] =>
  inMonth(txns, month)
    .filter((t) => t.direction === 'debit' && isSpending(t))
    .sort((a, b) => b.amountPaise - a.amountPaise || b.date.localeCompare(a.date))
    .slice(0, limit);

/** Labels such as "Transfer to person" cover unrelated payments, so they are not merchants. */
const named = (merchants: Merchants, t: StoredTxn) => Boolean(merchants[t.id]) && !GENERIC.includes(merchants[t.id]);

/** `spent` is after refunds; `count` is the number of payments. */
export const topMerchants = (txns: Txns, merchants: Merchants, month: string, limit = 5) =>
  [...group(inMonth(txns, month).filter((t) => isSpending(t) && named(merchants, t)), (t) => merchants[t.id])]
    .map(([merchant, ts]) => ({ merchant, spent: spentIn(ts), count: ts.filter((t) => t.direction === 'debit').length }))
    .filter((m) => m.spent > 0)
    .sort((a, b) => b.spent - a.spent)
    .slice(0, limit);

/** Same merchant, amounts within 20%, 3 or more payments in a row 25 to 36 days apart.
 *  ponytail: one missed month ends the run, and weekly or yearly payments are not looked for. */
export function recurringPayments(txns: Txns, merchants: Merchants): Recurring[] {
  const payments = txns.filter((t) => t.direction === 'debit' && isSpending(t) && named(merchants, t));
  const found: Recurring[] = [];
  for (const [merchant, ts] of group(payments, (t) => merchants[t.id])) {
    const clusters: StoredTxn[][] = [];
    for (const t of ts.sort((a, b) => a.amountPaise - b.amountPaise)) {
      const last = clusters.at(-1);
      if (last && t.amountPaise <= last[0].amountPaise * 1.2) last.push(t);
      else clusters.push([t]);
    }
    for (const cluster of clusters) {
      let best: StoredTxn[] = [];
      let run: StoredTxn[] = [];
      for (const t of cluster.sort((a, b) => a.date.localeCompare(b.date))) {
        const gap = run.length ? dayNumber(t.date) - dayNumber(run.at(-1)!.date) : 0;
        if (run.length && gap === 0) continue; // paid twice that day
        run = gap >= 25 && gap <= 36 ? [...run, t] : [t];
        if (run.length >= 3) best = run; // the latest run wins
      }
      if (!best.length) continue;
      const last = best.at(-1)!;
      const nextMonth = addMonths(last.date.slice(0, 7), 1);
      const nextDay = Math.min(Number(last.date.slice(8)), daysInMonth(nextMonth));
      const amounts = best.map((t) => t.amountPaise).sort((a, b) => a - b);
      found.push({
        merchant, category: last.category, amountPaise: amounts[amounts.length >> 1], count: best.length,
        lastDate: last.date, nextDate: `${nextMonth}-${String(nextDay).padStart(2, '0')}`,
      });
    }
  }
  return found.sort((a, b) => b.amountPaise - a.amountPaise);
}

/** Categories at least 50% and ₹500 above their average over the prior 3 months, biggest increase first.
 *  Empty unless statements cover all 3 earlier months. Safe for a month in progress: it is compared with full
 *  months, so anything listed is already above average. */
export function unusualIncreases(txns: Txns, month: string, imports: Imports): Increase[] {
  if (![1, 2, 3].every((n) => covered(imports, addMonths(month, -n), daysInMonth(addMonths(month, -n))))) return [];
  const prior = [1, 2, 3].map((n) => new Map(categoryTotals(inMonth(txns, addMonths(month, -n))).map((c) => [c.category, c.spent])));
  return categoryTotals(inMonth(txns, month))
    .map((c) => ({ ...c, average: Math.round(sum(prior.map((p) => p.get(c.category) ?? 0)) / 3) }))
    .filter((c) => c.spent >= c.average * 1.5 && c.spent - c.average >= 50_000)
    .sort((a, b) => b.spent - b.average - (a.spent - a.average));
}

/** 12345678 -> "₹1,23,456.78". `whole` rounds to rupees. Hermes' Intl is not relied on. */
export function formatINR(paise: number, whole = false): string {
  const abs = Math.abs(whole ? Math.round(paise / 100) * 100 : paise);
  const rupees = String(Math.floor(abs / 100)).replace(/(\d)(?=(\d\d)+\d$)/g, '$1,');
  return `${paise < 0 && abs ? '-' : ''}₹${rupees}${whole ? '' : '.' + String(abs % 100).padStart(2, '0')}`;
}
