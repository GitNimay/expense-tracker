import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addMonths, biggestExpenses, dailySpending, dataThrough, daysInMonth, formatINR, monthlyTrend, monthsPresent,
  monthSummary, recurringPayments, topMerchants, unusualIncreases,
} from '../src/analytics.ts';
import type { Category, ImportRecord, StoredTxn } from '../src/contract.ts';

let n = 0;
const debit = (date: string, rupees: number, category: Category = 'Food'): StoredTxn => ({
  id: String(n++), accountId: 'a', date, amountPaise: rupees * 100, direction: 'debit', category, seq: 0,
});
const credit = (date: string, rupees: number, category: Category = 'Food'): StoredTxn => ({
  ...debit(date, rupees, category), direction: 'credit',
});
const named = (merchant: string, txns: StoredTxn[]) => Object.fromEntries(txns.map((t) => [t.id, merchant]));
const DONE = '2026-12-31';
const span = (periodStart: string, periodEnd: string) => ({ periodStart, periodEnd }) as ImportRecord;
const ALL = [span('2020-01-01', DONE)];

test('spending nets refunds and ignores non-spending categories', () => {
  const s = monthSummary([
    debit('2026-03-01', 1000), credit('2026-03-05', 250), debit('2026-03-02', 250, 'Bills'),
    debit('2026-03-03', 9000, 'Transfers'), debit('2026-03-03', 5000, 'Investments'), credit('2026-03-03', 700, 'Transfers'),
    credit('2026-03-31', 50_000, 'Income'),
  ], '2026-03', DONE, ALL);
  assert.deepEqual([s.spent, s.received], [100_000, 5_000_000]);
  assert.deepEqual(s.byCategory, [{ category: 'Food', spent: 75_000, share: 0.75 }, { category: 'Bills', spent: 25_000, share: 0.25 }]);
  assert.equal(s.previous, null);
});

test('refunds larger than debits clamp to zero', () => {
  const only = monthSummary([debit('2026-03-01', 100), credit('2026-03-02', 300)], '2026-03', DONE, ALL);
  assert.deepEqual([only.spent, only.byCategory], [0, []]);
  const mixed = monthSummary([credit('2026-03-02', 300), debit('2026-03-02', 1000, 'Bills')], '2026-03', DONE, ALL);
  assert.equal(mixed.spent, 70_000);
  assert.deepEqual(mixed.byCategory, [{ category: 'Bills', spent: 100_000, share: 1 }]);
});

test('compares full months across a year boundary', () => {
  const txns = [debit('2025-12-31', 400), debit('2026-01-01', 500)];
  const s = monthSummary(txns, '2026-01', DONE, ALL);
  assert.deepEqual([s.inProgress, s.throughDay], [false, 31]);
  assert.deepEqual(s.previous, { month: '2025-12', spent: 40_000, change: 10_000, changeRatio: 0.25 });
  assert.deepEqual(monthsPresent(txns), ['2026-01', '2025-12']);
  assert.deepEqual([addMonths('2026-01', -1), addMonths('2025-12', 1), addMonths('2026-03', -15)], ['2025-12', '2026-01', '2024-12']);
  assert.deepEqual([daysInMonth('2024-02'), daysInMonth('2026-02'), daysInMonth('2025-12')], [29, 28, 31]);
});

test('a month in progress is compared with the same days only', () => {
  const txns = [debit('2026-01-10', 400), debit('2026-01-11', 9000), debit('2026-02-10', 500)];
  const s = monthSummary(txns, '2026-02', '2026-02-10', ALL);
  assert.deepEqual([s.inProgress, s.throughDay, s.previous?.spent, s.previous?.changeRatio], [true, 10, 40_000, 0.25]);
  const early = monthSummary(txns, '2026-02', '2026-02-05', ALL);
  assert.deepEqual([early.previous?.spent, early.previous?.changeRatio], [0, null]);
  assert.equal(monthSummary(txns, '2026-02', '2026-02-28', ALL).inProgress, false);
});

test('data coverage follows statements, not the calendar', () => {
  const upTo = (periodEnd: string) => ({ periodEnd }) as ImportRecord;
  assert.equal(dataThrough([upTo('2026-01-15'), upTo('2025-12-31')], '2026-02-03'), '2026-01-15');
  assert.equal(dataThrough([upTo('2026-02-28')], '2026-02-03'), '2026-02-03');
  assert.equal(dataThrough([], '2026-02-03'), '2026-02-03');
});

test('trend and daily series include empty periods', () => {
  const txns = [debit('2025-11-02', 10), debit('2026-02-02', 30), credit('2026-02-03', 5), credit('2026-02-04', 99, 'Income')];
  assert.deepEqual(monthlyTrend(txns, '2026-02', 4, '2026-02-10', [span('2025-11-01', '2025-12-31'), span('2026-02-01', '2026-02-10')]), [
    { month: '2025-11', spent: 1000, received: 0, inProgress: false, noData: false },
    { month: '2025-12', spent: 0, received: 0, inProgress: false, noData: false },
    { month: '2026-01', spent: 0, received: 0, inProgress: false, noData: true },
    { month: '2026-02', spent: 2500, received: 9900, inProgress: true, noData: false },
  ]);
  const days = dailySpending(txns, '2026-02');
  assert.equal(days.length, 28);
  assert.deepEqual(days.slice(0, 3).map((d) => d.spent), [0, 3000, 0]);
  const empty = monthSummary([], '2026-02', DONE, ALL);
  assert.deepEqual([empty.spent, empty.byCategory, empty.previous], [0, [], null]);
  assert.deepEqual([monthsPresent([]), recurringPayments([], {}), unusualIncreases([], '2026-02', ALL)], [[], [], []]);
});

test('biggest expenses and top merchants', () => {
  const swiggy = [debit('2026-03-01', 300), debit('2026-03-02', 400), credit('2026-03-03', 100)];
  const shop = [debit('2026-03-04', 500, 'Shopping')];
  const txns = [...swiggy, ...shop, debit('2026-03-05', 9000, 'Transfers'), debit('2026-03-06', 50)];
  assert.deepEqual(biggestExpenses(txns, '2026-03', 2).map((t) => t.amountPaise), [50_000, 40_000]);
  assert.deepEqual(topMerchants(txns, { ...named('Swiggy', swiggy), ...named('Shop', shop) }, '2026-03'), [
    { merchant: 'Swiggy', spent: 60_000, count: 2 }, { merchant: 'Shop', spent: 50_000, count: 1 },
  ]);
});

test('finds monthly payments and not frequent or irregular ones', () => {
  const netflix = [debit('2025-11-30', 649), debit('2025-12-31', 649), debit('2026-01-31', 699)];
  const oneOff = [debit('2025-12-05', 5000)]; // same merchant, different amount
  const swiggy = Array.from({ length: 28 }, (_, i) => debit(`2026-01-${String(i + 1).padStart(2, '0')}`, 300));
  const twice = [debit('2025-12-01', 99), debit('2026-01-01', 99)];
  const txns = [...netflix, ...oneOff, ...swiggy, ...twice];
  const merchants = { ...named('Netflix', [...netflix, ...oneOff]), ...named('Swiggy', swiggy), ...named('Twice', twice) };
  assert.deepEqual(recurringPayments(txns, merchants), [
    { merchant: 'Netflix', category: 'Food', amountPaise: 64_900, count: 3, lastDate: '2026-01-31', nextDate: '2026-02-28' },
  ]);
});

test('flags categories well above their 3-month average', () => {
  const txns = [
    debit('2025-11-01', 1000), debit('2025-12-01', 1000), debit('2026-01-01', 1000), debit('2026-02-01', 2000),
    debit('2025-11-01', 1000, 'Bills'), debit('2025-12-01', 1000, 'Bills'), debit('2026-01-01', 1000, 'Bills'), debit('2026-02-01', 1400, 'Bills'),
    debit('2026-02-01', 100, 'Travel'),
  ];
  assert.deepEqual(unusualIncreases(txns, '2026-02', ALL), [{ category: 'Food', spent: 200_000, average: 100_000 }]);
  assert.deepEqual(unusualIncreases(txns, '2026-02', [span('2025-12-01', '2026-02-28')]), []); // only two earlier months covered
});

test('formats rupees with Indian grouping', () => {
  const cases: [number, string][] = [
    [0, '₹0.00'], [5, '₹0.05'], [99_999, '₹999.99'], [100_000, '₹1,000.00'], [12_345_678, '₹1,23,456.78'],
    [1_234_567_890, '₹1,23,45,678.90'], [-150_050, '-₹1,500.50'],
  ];
  for (const [paise, text] of cases) assert.equal(formatINR(paise), text);
  assert.deepEqual([formatINR(12_345_678, true), formatINR(-20, true), formatINR(1e14, true)], ['₹1,23,457', '₹0', '₹10,00,00,00,00,000']);
});

test('missing statements are not treated as a month without spending', () => {
  const txns = [debit('2026-01-20', 100), debit('2026-02-10', 900)];
  const previous = (...imports: ImportRecord[]) => monthSummary(txns, '2026-02', DONE, imports).previous;
  assert.equal(previous(span('2026-01-20', '2026-02-28')), null);
  assert.equal(previous(span('2026-01-01', '2026-01-12'), span('2026-01-20', '2026-02-28')), null);
  assert.equal(previous(span('2026-01-03', '2026-01-15'), span('2026-01-16', '2026-02-28'))?.spent, 10_000);
  assert.equal(previous(), null);
});

test('shared labels are not merchants, and paying twice in a day does not hide a monthly payment', () => {
  const people = [debit('2026-01-05', 500), debit('2026-02-05', 500), debit('2026-03-05', 500)];
  const gym = [debit('2026-01-07', 999), debit('2026-01-07', 999), debit('2026-02-07', 999), debit('2026-03-07', 999)];
  const merchants = { ...named('Transfer to person', people), ...named('Gym', gym) };
  assert.deepEqual(recurringPayments([...people, ...gym], merchants).map((r) => [r.merchant, r.count]), [['Gym', 3]]);
  assert.deepEqual(topMerchants([...people, ...gym], merchants, '2026-03').map((m) => m.merchant), ['Gym']);
});
