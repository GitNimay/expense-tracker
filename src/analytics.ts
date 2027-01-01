// Pure functions over the snapshot. Money is integer paise; dates are 'YYYY-MM-DD' and months 'YYYY-MM' strings.
//
// Spent = debits minus refunds (credits) in spending categories.
// Received = credits in Income, Transfers and Investments, minus Income reversals. Invested = debits in Investments.
// Moved = debits in Transfers and Card bills. A transfer between two accounts in the app is neither received nor moved.
// A card bill is never spent, and its arrival on the card is not received: the card's own statement lists what was bought.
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

export type Flow = 'in' | 'spent' | 'invested' | 'moved';
export type Cadence = 'weekly' | 'fortnightly' | 'monthly';
export type CategoryTotal = { category: Category; spent: number; /** 0..1 */ share: number };
export type MonthSummary = {
  month: string;
  spent: number;
  /** All money in. */
  received: number;
  /** Largest first; adds up to `received`. */
  inBySource: { category: 'Income' | 'Transfers' | 'Investments'; amount: number }[];
  invested: number;
  moved: number;
  /** Credits in spending categories, already taken off `spent`. */
  refunds: number;
  /** Largest first. Categories whose refunds cover their debits are left out; shares add up to 1. */
  byCategory: CategoryTotal[];
  /** True: label the month "so far". `previous` then covers only the same days of the previous month. */
  inProgress: boolean;
  /** Last day of the month covered by data: 31 for a complete January, 12 for one imported up to the 12th. */
  throughDay: number;
  /** null when statements do not cover the previous month: no data is not the same as no spending. */
  previous: { month: string; spent: number; change: number; /** 0.25 = 25% more; null if it was 0 */ changeRatio: number | null } | null;
};
export type TrendPoint = { month: string; spent: number; received: number; invested: number; inProgress: boolean; /** No statement covers it: 0 means unknown, not nothing spent. */ noData: boolean };
export type Recurring = {
  merchant: string; category: Category; cadence: Cadence; /** median */ amountPaise: number; count: number;
  lastDate: string; /** Well before asOf means it has probably stopped. */ nextDate: string;
};
export type Plan = {
  merchant: string; cadence: Cadence; amountPaise: number; count: number; lastDate: string; nextDate: string;
  /** What it comes to in an average month. */ perMonthPaise: number;
};
/** A month or a statement, set beside the others. */
export type Period = {
  key: string; from: string; to: string; /** Only a statement has one. */ accountId?: string; spent: number;
  /** Only part of a month, so it cannot be the lowest. */ partial: boolean; /** Unknown, not nothing spent. */ noData: boolean;
  /** What `change` is measured against: the same days of the month before, or that account's last statement. */
  before: { from: string; to: string; accountId?: string; spent: number } | null;
};
export type Increase = { category: Category; spent: number; /** prior 3 months */ average: number };

/** For dates and ids. Far quicker than localeCompare(), which asks iOS how the language sorts. */
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
const signed = (t: StoredTxn) => (t.direction === 'debit' ? t.amountPaise : -t.amountPaise);
const isSpending = (t: StoredTxn) => !NON_SPENDING.includes(t.category);
const spentIn = (txns: Txns) => Math.max(0, sum(txns.filter(isSpending).map(signed)));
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

/** Every transaction belongs to exactly one flow, so the month adds up. */
export const flowOf = (t: Pick<StoredTxn, 'category' | 'direction'>): Flow => {
  if (!NON_SPENDING.includes(t.category)) return 'spent'; // a credit is a refund
  if (t.category === 'Card bills') return 'moved'; // in both directions
  if (t.category === 'Income' || t.direction === 'credit') return 'in'; // an Income debit is a reversal
  return t.category === 'Investments' ? 'invested' : 'moved';
};
/** Plain credits and debits of any list. */
export const totals = (txns: Txns) => {
  const of = (direction: StoredTxn['direction']) => sum(txns.filter((t) => t.direction === direction).map((t) => t.amountPaise));
  return { in: of('credit'), out: of('debit') };
};

/** Leaves out both halves of a transfer between two accounts in the app. Needs every month: halves can fall either side of one.
 *  ponytail: the same amount sent out and received from someone else within 3 days looks identical. */
function withoutOwnTransfers(txns: Txns): Txns {
  const own = new Set<string>();
  const transfers = txns.filter((t) => t.category === 'Transfers' || t.category === 'Card bills').sort((a, b) => order(a.date, b.date));
  for (const same of group(transfers, (t) => t.amountPaise).values()) {
    for (const out of same.filter((t) => t.direction === 'debit')) {
      const apart = (t: StoredTxn) => Math.abs(dayNumber(t.date) - dayNumber(out.date));
      const [match] = same
        .filter((t) => t.direction === 'credit' && t.accountId !== out.accountId && !own.has(t.id) && apart(t) <= 3)
        .sort((a, b) => apart(a) - apart(b));
      if (match) own.add(out.id).add(match.id);
    }
  }
  return txns.filter((t) => !own.has(t.id));
}

/** Everything but spending. Expects withoutOwnTransfers(). */
function otherFlows(txns: Txns) {
  const inBySource = (['Income', 'Transfers', 'Investments'] as const)
    .map((category) => ({ category, amount: -sum(txns.filter((t) => t.category === category && flowOf(t) === 'in').map(signed)) }))
    .filter((s) => s.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  const out = (flow: Flow) => sum(txns.filter((t) => flowOf(t) === flow && t.direction === 'debit').map((t) => t.amountPaise));
  return { received: sum(inBySource.map((s) => s.amount)), inBySource, invested: out('invested'), moved: out('moved') };
}

export function addMonths(month: string, n: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}
export const daysInMonth = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
const dayNumber = (date: string) => Date.parse(date + 'T00:00:00Z') / 86_400_000;
const addDays = (date: string, n: number) => new Date((dayNumber(date) + n) * 86_400_000).toISOString().slice(0, 10);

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

/** What was spent in a month, and against the one before. */
function monthSpending(txns: Txns, month: string, asOf: string, imports: Imports): Pick<MonthSummary, 'spent' | 'inProgress' | 'throughDay' | 'previous'> {
  const { throughDay, inProgress } = coverage(month, asOf);
  const spent = spentIn(inMonth(txns, month));
  const previousMonth = addMonths(month, -1);
  const before = inMonth(txns, previousMonth);
  const beforeSpent = spentIn(inProgress ? before.filter((t) => Number(t.date.slice(8)) <= throughDay) : before);
  return {
    spent, inProgress, throughDay,
    previous: before.length && covered(imports, previousMonth, inProgress ? throughDay : daysInMonth(previousMonth))
      ? {
          month: previousMonth, spent: beforeSpent, change: spent - beforeSpent,
          changeRatio: beforeSpent ? (spent - beforeSpent) / beforeSpent : null,
        }
      : null,
  };
}

export function monthSummary(txns: Txns, month: string, asOf: string, imports: Imports): MonthSummary {
  const current = inMonth(txns, month);
  const categories = categoryTotals(current);
  const categorySum = sum(categories.map((c) => c.spent));
  return {
    month, ...monthSpending(txns, month, asOf, imports), ...otherFlows(inMonth(withoutOwnTransfers(txns), month)),
    refunds: totals(current.filter(isSpending)).in,
    byCategory: categories.map((c) => ({ ...c, share: c.spent / categorySum })),
  };
}

/** `count` months ending with `endMonth`, oldest first. Months without transactions are zeros. */
export function monthlyTrend(txns: Txns, endMonth: string, count: number, asOf: string, imports: Imports): TrendPoint[] {
  const byMonth = group(txns, (t) => t.date.slice(0, 7));
  const flowsByMonth = group(withoutOwnTransfers(txns), (t) => t.date.slice(0, 7));
  return Array.from({ length: count }, (_, i) => {
    const month = addMonths(endMonth, i - count + 1);
    const ts = byMonth.get(month) ?? [];
    const noData = !ts.length && !covered(imports, month, daysInMonth(month));
    const { received, invested } = otherFlows(flowsByMonth.get(month) ?? []);
    return { month, spent: spentIn(ts), received, invested, inProgress: coverage(month, asOf).inProgress, noData };
  });
}

/** The days from `from` to `to`, of one account or of all. */
export const between = (txns: Txns, { from, to, accountId }: { from: string; to: string; accountId?: string }) =>
  txns.filter((t) => t.date >= from && t.date <= to && (!accountId || t.accountId === accountId));

/** The last `most` months up to the newest with transactions, oldest first. Those between statements are there, without data. */
export function monthPeriods(txns: Txns, asOf: string, imports: Imports, most = 12): Period[] {
  const present = monthsPresent(txns);
  const months: string[] = [];
  for (let m = present[0]; m && m >= present.at(-1)! && months.length < most; m = addMonths(m, -1)) months.unshift(m);
  return months.map((month) => {
    const { spent, inProgress, throughDay, previous } = monthSpending(txns, month, asOf, imports);
    const whole = covered(imports, month, daysInMonth(month));
    return {
      key: month, from: `${month}-01`, to: `${month}-${daysInMonth(month)}`, spent, partial: inProgress || !whole, noData: !whole && !inMonth(txns, month).length,
      before: previous && { from: `${previous.month}-01`, to: `${previous.month}-${inProgress ? String(throughDay).padStart(2, '0') : daysInMonth(previous.month)}`, spent: previous.spent },
    };
  });
}

/** Days beyond which a statement holds more than one month. */
const LONG = 35;
/** The last `most` statements, oldest first. One that holds several months is taken apart into them: its total is not what
 *  a month cost. What another statement of the account holds too counts once. Only one about as long as the last of its
 *  account is measured against it.
 *  ponytail: two statements that share some days, neither within the other, both count those. */
export function statementPeriods(txns: Txns, imports: Imports, most = 12): Period[] {
  const length = (r: { from: string; to: string }) => dayNumber(r.to) - dayNumber(r.from) + 1;
  const parts = imports.flatMap(({ id, accountId, periodStart: from, periodEnd: to }) => {
    if (length({ from, to }) <= LONG) return [{ key: id, accountId, from, to, partial: false }];
    const months = [];
    for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addMonths(m, 1)) {
      const [first, last] = [`${m}-01`, `${m}-${daysInMonth(m)}`];
      const part = { from: first < from ? from : first, to: last > to ? to : last };
      months.push({ key: `${id} ${m}`, accountId, ...part, partial: length(part) < daysInMonth(m) - 5 });
    }
    return months;
  });
  const sorted = parts
    .filter((p, n) => !parts.some((q, k) => k !== n && q.accountId === p.accountId && q.from <= p.from && q.to >= p.to && (q.from < p.from || q.to > p.to || k < n)))
    .sort((a, b) => order(a.to, b.to) || order(a.from, b.from));
  return sorted.map((p, at): Period => {
    const last = sorted.slice(0, at).findLast((x) => x.accountId === p.accountId && x.to < p.from);
    const before = last && Math.abs(length(last) - length(p)) <= 5 ? { from: last.from, to: last.to, accountId: last.accountId } : null;
    return { ...p, spent: spentIn(between(txns, p)), noData: false, before: before && { ...before, spent: spentIn(between(txns, before)) } };
  }).slice(-most);
}

/** The most and the least spent, and the average. Partial months are neither lowest nor averaged, unless there is nothing else. */
export function extremes(periods: Period[]) {
  const known = periods.filter((p) => !p.noData);
  const whole = known.filter((p) => !p.partial);
  const averaged = whole.length ? whole : known;
  const highest = known.length > 1 ? known.reduce((a, b) => (b.spent > a.spent ? b : a)) : null;
  const rest = whole.filter((p) => p !== highest);
  const lowest = highest && rest.length ? rest.reduce((a, b) => (b.spent < a.spent ? b : a)) : null;
  return { highest, lowest, average: averaged.length ? Math.round(sum(averaged.map((p) => p.spent)) / averaged.length) : 0, averaged: averaged.length, known: known.length };
}

/** What each category did from `was` to `now`, the largest difference first. */
export function categoryChanges(now: Txns, was: Txns): { category: Category; spent: number; was: number; change: number }[] {
  const [a, b] = [now, was].map((ts) => new Map(categoryTotals(ts).map((c) => [c.category, c.spent])));
  return [...new Set([...a.keys(), ...b.keys()])]
    .map((category) => ({ category, spent: a.get(category) ?? 0, was: b.get(category) ?? 0 }))
    .map((c) => ({ ...c, change: c.spent - c.was }))
    .filter((c) => c.change)
    .sort((x, y) => Math.abs(y.change) - Math.abs(x.change));
}

/** One entry per calendar day. A day with more refunds than spending shows 0. */
export function dailySpending(txns: Txns, month: string): { date: string; spent: number }[] {
  const byDate = group(inMonth(txns, month), (t) => t.date);
  return Array.from({ length: daysInMonth(month) }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`;
    return { date, spent: spentIn(byDate.get(date) ?? []) };
  });
}

/** Running total of spending, one entry per calendar day, ending at the month's `spent`. Refunds lower it, never below 0. */
export function cumulative(txns: Txns, month: string): number[] {
  const byDay = group(inMonth(txns, month).filter(isSpending), (t) => Number(t.date.slice(8)));
  let total = 0;
  return Array.from({ length: daysInMonth(month) }, (_, i) => Math.max(0, (total += sum((byDay.get(i + 1) ?? []).map(signed)))));
}

export const biggestExpenses = (txns: Txns, month: string, limit = 5): StoredTxn[] =>
  inMonth(txns, month)
    .filter((t) => t.direction === 'debit' && isSpending(t))
    .sort((a, b) => b.amountPaise - a.amountPaise || order(b.date, a.date))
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

// Shortest first: every fourth payment of a weekly plan also looks monthly.
const CADENCES = [
  { cadence: 'weekly', days: 7, from: 6, to: 8, perYear: 52 },
  { cadence: 'fortnightly', days: 14, from: 13, to: 16, perYear: 26 },
  { cadence: 'monthly', days: 30, from: 25, to: 36, perYear: 12 },
] as const;
type Run = { ts: StoredTxn[]; /** The last step was on schedule. */ steady: boolean };

/**
 * Runs of similar payments a week, a fortnight or a month apart. After a step on schedule, one may be missed, or come up
 * to 3 days off it (bank holidays).
 * `sip`: the category already says these are investments, so equal plans on different days are told apart, 3 payments are
 * enough, and 2 if monthly and there are no others: a third would hide a new plan for another month. Expenses need more
 * proof (3 monthly, 4 otherwise), and a payment in between ends the run: a favourite restaurant is not a subscription.
 */
function schedules(payments: StoredTxn[], sip: boolean) {
  let left = [...payments].sort((a, b) => order(a.date, b.date));
  return CADENCES.flatMap((c) => {
    const every = (gap: number, n = 1) => gap >= c.from * n && gap <= c.to * n;
    const runs: Run[] = [];
    for (const t of left) {
      const since = (earlier?: StoredTxn) => (earlier ? dayNumber(t.date) - dayNumber(earlier.date) : 0);
      const open = sip ? runs : runs.slice(-1);
      if (!sip && open.length && since(open[0].ts.at(-1)) === 0) continue; // paid twice that day
      const [next] = open.flatMap((run) => {
        const gap = since(run.ts.at(-1));
        const near = gap >= c.from - 3 && gap <= c.to + 3;
        const steady = every(gap) || (near && every(since(run.ts.at(-2)), 2)); // or back on schedule after a shifted one
        return steady || (run.steady && (near || every(gap, 2))) ? [{ run, steady, off: Math.abs(gap - c.days) }] : [];
      }).sort((a, b) => Number(b.steady) - Number(a.steady) || a.off - b.off);
      if (next) {
        next.run.ts.push(t);
        next.run.steady = next.steady;
      } else runs.push({ ts: [t], steady: false });
    }
    const monthly = c.cadence === 'monthly';
    const found = runs.filter(({ ts }) => ts.length >= (sip ? (monthly && ts.length === payments.length ? 2 : 3) : monthly ? 3 : 4));
    const used = new Set(found.flatMap((run) => run.ts));
    left = left.filter((t) => !used.has(t));
    return found.map(({ ts }) => {
      const lastDate = ts.at(-1)!.date;
      const nextMonth = addMonths(lastDate.slice(0, 7), 1);
      const nextDay = Math.min(Number(lastDate.slice(8)), daysInMonth(nextMonth));
      const amounts = ts.map((t) => t.amountPaise).sort((a, b) => a - b);
      return {
        ...c, category: ts.at(-1)!.category, amountPaise: amounts[amounts.length >> 1], count: ts.length, lastDate,
        nextDate: monthly ? `${nextMonth}-${String(nextDay).padStart(2, '0')}` : addDays(lastDate, c.days),
      };
    });
  });
}

/** Same merchant, amounts within 20%, on a schedule. The latest run of each wins.
 *  ponytail: yearly payments are not looked for. */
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
      const [latest] = schedules(cluster, false).sort((a, b) => order(b.lastDate, a.lastDate));
      if (!latest) continue;
      const { category, cadence, amountPaise, count, lastDate, nextDate } = latest;
      found.push({ merchant, category, cadence, amountPaise, count, lastDate, nextDate });
    }
  }
  return found.sort((a, b) => b.amountPaise - a.amountPaise);
}

const investedIn = (merchants: Merchants, t: StoredTxn) => (named(merchants, t) ? merchants[t.id] : 'Investment');

/** Investments of the same amount on a schedule, still running at `asOf`; the largest per month first.
 *  Two equal plans at one merchant are two entries. */
export function investmentPlans(txns: Txns, merchants: Merchants, asOf: string): Plan[] {
  const payments = txns.filter((t) => flowOf(t) === 'invested');
  return [...group(payments, (t) => `${t.amountPaise}|${investedIn(merchants, t)}`).values()]
    .flatMap((ts) => schedules(ts, true)
      // Stopped: the next one is overdue by a whole period, so more than one was missed.
      .filter((s) => dayNumber(asOf) - dayNumber(s.nextDate) <= s.days + 3)
      .map(({ cadence, amountPaise, count, lastDate, nextDate, perYear }) => ({
        merchant: investedIn(merchants, ts[0]), cadence, amountPaise, count, lastDate, nextDate,
        perMonthPaise: Math.round((amountPaise * perYear) / 12),
      })))
    .sort((a, b) => b.perMonthPaise - a.perMonthPaise);
}

/** All time unless `month` is given. `count` is the number of debits; `share` is 0..1 of everything invested. */
export function investmentsByMerchant(txns: Txns, merchants: Merchants, month = ''): { merchant: string; category?: never; invested: number; returned: number; count: number; share: number }[] {
  const investments = inMonth(txns, month).filter((t) => t.category === 'Investments');
  const all = totals(investments).out;
  return [...group(investments, (t) => investedIn(merchants, t))]
    .map(([merchant, ts]) => {
      const { in: returned, out: invested } = totals(ts);
      return { merchant, invested, returned, count: ts.filter((t) => t.direction === 'debit').length, share: all ? invested / all : 0 };
    })
    .sort((a, b) => b.invested - a.invested || b.returned - a.returned);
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
