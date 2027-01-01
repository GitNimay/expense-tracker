// node scripts/demo.ts development|staging [--today YYYY-MM-DD] [--json]   a throwaway account full of invented history
// node scripts/demo.ts development|staging --delete < demo.json            removes it again (the output of --json)
// The history is the same every time for the same --today (default below); only the address and the password are random.
/// <reference types="node" />
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { addMonths, daysInMonth } from '../src/analytics.ts';
import type { Account, Category, ImportRequest, Session, Txn } from '../src/contract.ts';

const TODAY = '2026-12-28';
const MONTHS = 8;

/** docs/accounts.md, Password. */
export const deriveKey = (email: string, password: string) => pbkdf2Sync(
  password.normalize('NFKC'), `expense-tracker|v1|${email.trim().toLowerCase()}`, 600_000, 32, 'sha256').toString('base64url');

const savings: Account = { id: 'de300000-0000-4000-8000-000000000001', bank: 'HDFC' };
const card: Account = { id: 'de300000-0000-4000-8000-000000000002', bank: 'ICICI' };
const second: Account = { id: 'de300000-0000-4000-8000-000000000003', bank: 'SBI' };

/** Eight months up to `today`, as the statements that would have been imported. */
export function demoImports(today = TODAY): ImportRequest[] {
  const months = Array.from({ length: MONTHS }, (_, i) => addMonths(today.slice(0, 7), i - MONTHS + 1));
  const rows = new Map<Account, Txn[]>([[savings, []], [card, []], [second, []]]);
  const add = (account: Account, month: string, day: number, rupees: number, category: Category, direction: Txn['direction'] = 'debit') => {
    const txn = { date: `${month}-${String(Math.min(day, daysInMonth(month))).padStart(2, '0')}`, amountPaise: Math.round(rupees * 100), direction };
    const list = rows.get(account)!;
    const seq = list.filter((t) => t.date === txn.date && t.amountPaise === txn.amountPaise && t.direction === direction).length;
    list.push({ ...txn, category, seq });
  };

  let cardBill = 21_480;
  months.forEach((month, i) => {
    // A small fixed sequence of its own for every month (mulberry32).
    let state = 1000 + i;
    const chance = () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
    const between = (low: number, high: number) => Math.round(low + chance() * (high - low));
    const some = (account: Account, count: number, low: number, high: number, category: Category) => {
      for (let n = 0; n < count; n++) add(account, month, between(1, 28), between(low, high), category);
    };

    add(savings, month, 1, i < 5 ? 142_000 : 156_000, 'Income', 'credit');
    add(savings, month, 2, 32_000, 'Rent');
    add(savings, month, 3, 15_000, 'Transfers');
    add(second, month, 3, 15_000, 'Transfers', 'credit');
    add(savings, month, 5, 10_000, 'Investments');
    add(savings, month, 7, 5_000, 'Investments');
    add(second, month, 10, 2_500, 'Investments');
    add(savings, month, 8, 14_250, 'Loans');
    add(savings, month, 9, between(1_400, 3_200), 'Bills');
    add(savings, month, 12, 1_179, 'Bills');
    add(savings, month, 15, 5_000, 'Cash');
    add(savings, month, 18, cardBill, 'Card bills');
    add(card, month, 18, cardBill, 'Card bills', 'credit');
    some(savings, 2, 300, 4_500, 'People');
    some(savings, 1, 150, 900, 'Other');
    some(second, 4, 60, 480, 'Food');
    some(second, 3, 120, 1_100, 'Groceries');
    some(second, 1, 250, 1_600, 'Healthcare');

    const start = rows.get(card)!.length;
    add(card, month, 4, 649, 'Subscriptions');
    add(card, month, 11, 119, 'Subscriptions');
    add(card, month, 21, 1_499, 'Subscriptions');
    some(card, 9, 180, 1_450, 'Food');
    some(card, 4, 700, 3_100, 'Groceries');
    some(card, 2, 900, 6_200, 'Shopping');
    some(card, 2, 1_200, 2_400, 'Fuel');
    some(card, 3, 140, 780, 'Travel');
    some(card, 1, 350, 1_300, 'Entertainment');
    some(card, 1, 450, 1_200, 'Personal care');

    if (i === 0) add(savings, month, 20, 12_400, 'Taxes');
    if (i === 1) add(card, month, 6, 8_999, 'Education');
    if (i === 2) add(savings, month, 22, 24_500, 'Insurance');
    if (i === 3) add(card, month, 14, 18_640, 'Travel');
    if (i === 4) add(card, month, 16, 11_250, 'Home');
    if (i === 4) add(savings, month, 24, 236, 'Charges');
    if (i === 5) add(savings, month, 25, 40_000, 'Income', 'credit');
    if (i === 6) add(card, month, 8, 6_750, 'Gifts');
    if (i === 7) add(card, month, 13, 2_150, 'Home');
    if (i % 3 === 1) add(card, month, 23, 1_899, 'Shopping', 'credit');
    if (i === 3) add(card, month, 26, 3_240, 'Travel', 'credit');
    if (i % 3 === 2) add(second, month, 27, 412.5, 'Income', 'credit');
    cardBill = rows.get(card)!.slice(start).reduce((total, t) => total + (t.direction === 'debit' ? 1 : -1) * t.amountPaise, 0) / 100;
  });

  const statement = (account: Account, first: number, last: number, reconciled = true): ImportRequest => {
    const end = `${months[last]}-${daysInMonth(months[last])}`;
    const [periodStart, periodEnd] = [`${months[first]}-01`, end < today ? end : today];
    const txns = rows.get(account)!.filter((t) => t.date >= periodStart && t.date <= periodEnd).sort((a, b) => (a.date < b.date ? -1 : Number(a.date > b.date)));
    return { account, periodStart, periodEnd, reconciled, txns };
  };
  return [
    statement(savings, 0, 3), statement(savings, 3, 6), statement(savings, 6, 7), // overlapping, as real ones do
    statement(second, 0, 5), statement(second, 6, 7),
    ...months.map((_, i) => statement(card, i, i, i !== 2)),
  ].filter((r) => r.txns.length > 0);
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true,
    options: { today: { type: 'string', default: TODAY }, json: { type: 'boolean' }, delete: { type: 'boolean' } } });
  const [environment, ...rest] = positionals;
  if (!['development', 'staging'].includes(environment) || rest.length)
    throw new Error('Usage: node scripts/demo.ts development|staging [--today YYYY-MM-DD] [--json | --delete]   Never production.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.today) || Number.isNaN(Date.parse(values.today))) throw new Error('--today takes YYYY-MM-DD');
  const { url } = JSON.parse(readFileSync(new URL('../environments.json', import.meta.url), 'utf8'))[environment] as { url: string };
  const send = async (method: string, route: string, body: unknown, token = ''): Promise<unknown> => {
    const res = await fetch(url + route, { method, body: JSON.stringify(body), headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
    if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.status === 204 ? undefined : res.json();
  };

  if (values.delete) {
    const { email, password } = JSON.parse(readFileSync(0, 'utf8')) as { email: string; password: string };
    if (!/^demo-[0-9a-f]{12}@example\.com$/.test(email)) throw new Error('That is not an account this script made');
    const key = deriveKey(email, password);
    const { token } = (await send('POST', '/auth/signin', { email, key })) as Session;
    await send('DELETE', '/account', { key }, token);
    return;
  }

  const email = `demo-${randomBytes(6).toString('hex')}@example.com`;
  const password = randomBytes(12).toString('base64url');
  const key = deriveKey(email, password);
  const { token } = (await send('POST', '/auth/signup', { email, key })) as Session;
  try {
    for (const statement of demoImports(values.today)) await send('POST', '/imports', statement, token); // in order: lists show the newest first
  } catch (e) {
    await send('DELETE', '/account', { key }, token);
    throw e;
  }
  console.log(values.json ? JSON.stringify({ email, password }) : `${email}\n${password}`);
}

if (import.meta.main) main().catch((e: Error) => {
  console.error(e.message);
  process.exitCode = 1;
});
