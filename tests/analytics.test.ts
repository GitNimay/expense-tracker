import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addMonths, biggestExpenses, categoryChanges, cumulative, dailySpending, dataThrough, daysInMonth, flowOf, formatINR, investmentPlans,
  extremes, investmentsByMerchant, monthlyTrend, monthPeriods, monthsPresent, statementPeriods, monthSummary, recurringPayments, topMerchants, totals, unusualIncreases,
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
  assert.deepEqual([s.spent, s.received, s.invested, s.moved, s.refunds], [100_000, 5_070_000, 500_000, 900_000, 25_000]);
  assert.deepEqual(s.inBySource, [{ category: 'Income', amount: 5_000_000 }, { category: 'Transfers', amount: 70_000 }]);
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
  const txns = [debit('2025-11-02', 10), debit('2026-02-02', 30), credit('2026-02-03', 5), credit('2026-02-04', 99, 'Income'), debit('2026-02-05', 20, 'Investments')];
  assert.deepEqual(monthlyTrend(txns, '2026-02', 4, '2026-02-10', [span('2025-11-01', '2025-12-31'), span('2026-02-01', '2026-02-10')]), [
    { month: '2025-11', spent: 1000, received: 0, invested: 0, inProgress: false, noData: false },
    { month: '2025-12', spent: 0, received: 0, invested: 0, inProgress: false, noData: false },
    { month: '2026-01', spent: 0, received: 0, invested: 0, inProgress: false, noData: true },
    { month: '2026-02', spent: 2500, received: 9900, invested: 2000, inProgress: true, noData: false },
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
    { merchant: 'Netflix', category: 'Food', cadence: 'monthly', amountPaise: 64_900, count: 3, lastDate: '2026-01-31', nextDate: '2026-02-28' },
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

test('every transaction has one flow, and money back is money in', () => {
  const flows = (['Food', 'Other', 'Cash', 'Investments', 'Transfers', 'Income', 'People', 'Loans', 'Card bills'] as const)
    .map((category) => (['debit', 'credit'] as const).map((direction) => flowOf({ category, direction })).join());
  assert.deepEqual(flows, ['spent,spent', 'spent,spent', 'spent,spent', 'invested,in', 'moved,in', 'in,in', 'spent,spent', 'spent,spent', 'moved,moved']);
  const txns = [
    credit('2026-03-01', 1000, 'Income'), debit('2026-03-02', 100, 'Income'), credit('2026-03-03', 2000, 'Investments'),
    debit('2026-03-03', 500, 'Investments'), credit('2026-03-04', 50, 'Transfers'),
  ];
  const s = monthSummary(txns, '2026-03', DONE, ALL);
  assert.deepEqual([s.received, s.invested, s.spent], [295_000, 50_000, 0]);
  assert.deepEqual(s.inBySource.map((x) => [x.category, x.amount]), [['Investments', 200_000], ['Income', 90_000], ['Transfers', 5000]]);
  assert.deepEqual(totals(txns), { in: 305_000, out: 60_000 });
});

test('transfers between own accounts are neither received nor moved', () => {
  const other = (t: StoredTxn): StoredTxn => ({ ...t, accountId: 'b' });
  const flows = (txns: StoredTxn[], month = '2026-03') => {
    const s = monthSummary(txns, month, DONE, ALL);
    return [s.received / 100, s.moved / 100];
  };
  const out = debit('2026-03-30', 500, 'Transfers');
  const back = other(credit('2026-04-02', 500, 'Transfers'));
  assert.deepEqual([flows([out, back]), flows([back, out], '2026-04')], [[0, 0], [0, 0]]); // also across a month end
  assert.deepEqual(monthlyTrend([out, back], '2026-04', 1, DONE, ALL)[0].received, 0);
  assert.deepEqual(flows([out, other(credit('2026-03-30', 500, 'Transfers')), other(credit('2026-03-29', 500, 'Transfers'))]), [500, 0]); // each used once
  assert.deepEqual(flows([out, credit('2026-03-30', 500, 'Transfers')]), [500, 500]); // same account
  assert.deepEqual(flows([out, other(credit('2026-03-26', 500, 'Transfers'))]), [500, 500]); // too far apart
  assert.deepEqual(flows([out, other(credit('2026-03-30', 500, 'Income'))]), [500, 500]); // not a transfer
});

test('a card bill is moved: what it paid for counts once, from the card statement', () => {
  const card = (t: StoredTxn): StoredTxn => ({ ...t, accountId: 'card' });
  const bought = [card(debit('2026-03-02', 800)), card(debit('2026-03-09', 200, 'Shopping'))];
  const bill = debit('2026-03-20', 1000, 'Card bills');
  const arrived = card(credit('2026-03-21', 1000, 'Card bills'));
  const month = (...txns: StoredTxn[]) => {
    const s = monthSummary(txns, '2026-03', DONE, ALL);
    return [s.spent, s.received, s.invested, s.moved].map((n) => n / 100);
  };
  assert.deepEqual(month(bill), [0, 0, 0, 1000]); // only the bank statement
  assert.deepEqual(month(...bought, arrived), [1000, 0, 0, 0]); // only the card's: paying it off is not money received
  assert.deepEqual(month(...bought, bill, arrived), [1000, 0, 0, 0]);
  assert.deepEqual(month(bill, card(credit('2026-03-21', 1000, 'Transfers'))), [0, 0, 0, 0]); // stored before there were card bills
});

test('cumulative spending ends at the total and never goes below zero', () => {
  const txns = [credit('2026-02-01', 100), debit('2026-02-02', 300), credit('2026-02-03', 50), debit('2026-02-03', 900, 'Investments')];
  const days = cumulative(txns, '2026-02');
  assert.deepEqual([days.length, ...days.slice(0, 4)], [28, 0, 20_000, 15_000, 15_000]);
  assert.equal(days.at(-1), monthSummary(txns, '2026-02', DONE, ALL).spent);
});

const sips = (rupees: number, ...dates: string[]) => dates.map((d) => debit(d, rupees, 'Investments'));
const plans = (txns: StoredTxn[], merchant: string, asOf: string) =>
  investmentPlans(txns, named(merchant, txns), asOf).map((p) => [p.cadence, p.amountPaise / 100, p.count, p.nextDate]);

test('investment plans: weekly, fortnightly and monthly, with a holiday shift and a missed one', () => {
  const weekly = sips(500, '2026-01-05', '2026-01-12', '2026-01-21', '2026-01-26', '2026-02-02', '2026-02-16', '2026-02-23'); // 21st late, 9 Feb missed
  assert.deepEqual(plans(weekly, 'Zerodha', '2026-02-25'), [['weekly', 500, 7, '2026-03-02']]);
  const fortnightly = sips(700, '2026-01-01', '2026-01-15', '2026-01-30', '2026-02-12', '2026-03-12');
  assert.deepEqual(plans(fortnightly, 'Groww', '2026-03-15'), [['fortnightly', 700, 5, '2026-03-26']]);
  const monthly = sips(1000, '2026-01-31', '2026-03-02', '2026-03-31', '2026-06-01'); // April missed
  assert.deepEqual(plans(monthly, 'ET Money', '2026-06-20'), [['monthly', 1000, 4, '2026-07-01']]);
  assert.deepEqual(plans(sips(1000, '2026-01-05', '2026-02-05'), 'ET Money', '2026-02-10'), [['monthly', 1000, 2, '2026-03-05']]);
  assert.deepEqual(investmentPlans(weekly, {}, '2026-02-25').map((p) => [p.merchant, p.perMonthPaise]), [['Investment', 216_667]]);
});

test('investment plans: several at one fund house, stopped ones, and no plan at all', () => {
  const two = [...sips(1000, '2026-01-05', '2026-02-05', '2026-03-05'), ...sips(2500, '2026-01-10', '2026-02-10', '2026-03-10')];
  assert.deepEqual(plans(two, 'HDFC Mutual Fund', '2026-03-20').map((p) => p.slice(0, 3)), [['monthly', 2500, 3], ['monthly', 1000, 3]]);
  const equal = sips(1000, '2026-01-01', '2026-01-10', '2026-02-02', '2026-02-10', '2026-03-02', '2026-03-10');
  assert.deepEqual(plans(equal, 'Zerodha', '2026-03-20').map((p) => p.slice(0, 3)), [['monthly', 1000, 3], ['monthly', 1000, 3]]);
  const sameDay = ['2026-01-05', '2026-01-12', '2026-01-19'].flatMap((d) => sips(500, d, d));
  assert.deepEqual(plans(sameDay, 'Zerodha', '2026-01-20').map((p) => p.slice(0, 3)), [['weekly', 500, 3], ['weekly', 500, 3]]);
  const stopped = sips(500, '2026-01-05', '2026-01-12', '2026-01-19');
  assert.deepEqual([plans(stopped, 'Zerodha', '2026-02-05').length, plans(stopped, 'Zerodha', '2026-02-06').length], [1, 0]);
  assert.deepEqual(plans(sips(5000, '2026-01-03', '2026-01-07', '2026-02-20', '2026-04-29'), 'Zerodha', '2026-04-30'), []);
  const food = ['2026-01-05', '2026-01-12', '2026-01-19'].map((d) => debit(d, 500));
  assert.deepEqual(plans([...food, ...sips(500, '2026-01-05').map((t) => ({ ...t, direction: 'credit' as const }))], 'Zerodha', '2026-01-20'), []);
});

test('investments by merchant', () => {
  const groww = [...sips(300, '2026-01-05', '2026-02-05'), credit('2026-02-06', 1000, 'Investments')];
  const txns = [...groww, ...sips(200, '2026-02-07'), debit('2026-02-07', 999)];
  const merchants = named('Groww', groww);
  assert.deepEqual(investmentsByMerchant(txns, merchants), [
    { merchant: 'Groww', invested: 60_000, returned: 100_000, count: 2, share: 0.75 },
    { merchant: 'Investment', invested: 20_000, returned: 0, count: 1, share: 0.25 },
  ]);
  assert.deepEqual(investmentsByMerchant(txns, merchants, '2026-02').map((m) => m.share), [0.6, 0.4]);
  assert.deepEqual(investmentsByMerchant(txns, merchants, '2026-03'), []);
});

test('weekly expenses are recurring, a missed month does not hide one, and a favourite restaurant is not', () => {
  const maid = ['01', '08', '15', '22'].map((d) => debit(`2026-01-${d}`, 400, 'Bills'));
  const rent = ['01', '02', '04', '05'].map((m) => debit(`2026-${m}-03`, 9000, 'Rent'));
  const cafe = ['02', '09', '12', '16', '23', '25', '30'].map((d) => debit(`2026-01-${d}`, 300));
  const merchants = { ...named('Cleaning', maid), ...named('NoBroker', rent), ...named('Cafe', cafe) };
  assert.deepEqual(recurringPayments([...maid, ...rent, ...cafe], merchants).map((r) => [r.merchant, r.cadence, r.count, r.nextDate]), [
    ['NoBroker', 'monthly', 4, '2026-06-03'], ['Cleaning', 'weekly', 4, '2026-01-29'],
  ]);
});

test('months side by side: highest, lowest and average leave partial and missing months alone', () => {
  const txns = [
    debit('2026-01-05', 900), debit('2026-02-05', 300), debit('2026-02-06', 7000, 'Investments'), debit('2026-04-05', 600),
    debit('2026-05-03', 50), debit('2026-05-20', 400), debit('2026-06-03', 100),
  ];
  const imports = [span('2026-01-01', '2026-02-28'), span('2026-04-01', '2026-06-10')];
  const periods = monthPeriods(txns, '2026-06-10', imports);
  assert.deepEqual(periods.map((p) => [p.key, p.spent, p.partial, p.noData, p.before?.spent]), [
    ['2026-01', 90_000, false, false, undefined], ['2026-02', 30_000, false, false, 90_000], ['2026-03', 0, true, true, 30_000],
    ['2026-04', 60_000, false, false, undefined], ['2026-05', 45_000, false, false, 60_000], ['2026-06', 10_000, true, false, 5000],
  ]);
  assert.deepEqual(periods[5].before, { from: '2026-05-01', to: '2026-05-10', spent: 5000 });
  const { highest, lowest, average, averaged } = extremes(periods);
  assert.deepEqual([highest?.key, lowest?.key, average, averaged], ['2026-01', '2026-02', 56_250, 4]);
  assert.deepEqual(monthPeriods(txns, '2026-06-10', imports, 2).map((p) => p.key), ['2026-05', '2026-06']);
  assert.deepEqual([extremes(periods.slice(0, 1)).highest, extremes([]).average], [null, 0]);
});

test('statements side by side, each of its own account and days', () => {
  const txns = [debit('2026-01-05', 900), debit('2026-02-05', 300), { ...debit('2026-02-05', 80), accountId: 'b' }];
  const statement = (id: string, accountId: string, from: string, to: string) => ({ ...span(from, to), id, accountId });
  const periods = statementPeriods(txns, [statement('3', 'b', '2026-02-01', '2026-02-28'), statement('2', 'a', '2026-02-01', '2026-02-28'), statement('1', 'a', '2026-01-01', '2026-01-31')]);
  assert.deepEqual(periods.map((p) => [p.key, p.spent, p.before?.spent]), [['1', 90_000, undefined], ['3', 8000, undefined], ['2', 30_000, 90_000]]);
  assert.deepEqual(statementPeriods(txns, [statement('1', 'a', '2026-01-01', '2026-01-10'), statement('2', 'a', '2026-02-01', '2026-02-28')])[1].before, null);
});

test('a statement of several months is taken apart, and no month counts twice', () => {
  const txns = [debit('2026-01-20', 100), debit('2026-02-05', 300), debit('2026-03-05', 50), debit('2026-03-25', 7)];
  const statement = (id: string, from: string, to: string) => ({ ...span(from, to), id, accountId: 'a' });
  const half = statement('1', '2026-01-15', '2026-03-10');
  const of = (...imports: ImportRecord[]) => statementPeriods(txns, imports).map((p) => [p.from, p.to, p.spent, p.partial]);
  const months = [['2026-01-15', '2026-01-31', 10_000, true], ['2026-02-01', '2026-02-28', 30_000, false]];
  assert.deepEqual(of(half), [...months, ['2026-03-01', '2026-03-10', 5000, true]]);
  assert.deepEqual(of(half, statement('2', '2026-02-01', '2026-02-28'), statement('3', '2026-03-01', '2026-03-31')), [...months, ['2026-03-01', '2026-03-31', 5700, false]]);
  assert.deepEqual(of(statement('1', '2026-01-12', '2026-02-11')), [['2026-01-12', '2026-02-11', 40_000, false]]); // a card's month
});

test('what changed between two months, the largest first', () => {
  assert.deepEqual(categoryChanges([debit('2026-02-01', 100), debit('2026-02-01', 50, 'Fuel'), debit('2026-02-01', 9, 'Bills')], [debit('2026-01-01', 90), debit('2026-01-01', 400, 'Rent'), debit('2026-01-01', 9, 'Bills')]), [
    { category: 'Rent', spent: 0, was: 40_000, change: -40_000 }, { category: 'Fuel', spent: 5000, was: 0, change: 5000 }, { category: 'Food', spent: 10_000, was: 9000, change: 1000 },
  ]);
});
