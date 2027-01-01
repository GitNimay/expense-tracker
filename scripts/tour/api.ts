// Stands in for src/api.ts: eight invented months of two banks, the same at every start.
import { txnId, type Category, type CategoryChange, type ImportRecord, type ImportRequest, type Snapshot, type StoredTxn } from '../../src/contract.ts';
import { local } from '../../src/local.ts';

export type Connection = { url: string; token: string };
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const db: Snapshot = { accounts: [{ id: A, bank: 'HDFC' }, { id: B, bank: 'ICICI' }], imports: [], txns: [] };
const merchants: Record<string, string> = {};

let seed = 7;
const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const POOL: [Category, string, number, number][] = [
  ['Food', 'Swiggy', 180, 900], ['Food', 'Zomato', 200, 1100], ['Food', 'Third Wave Coffee Roasters Koramangala', 180, 620], ['Groceries', 'BigBasket', 600, 3200], ['Groceries', 'Blinkit', 150, 900],
  ['Travel', 'Uber India Systems Private Limited', 120, 800], ['Travel', 'Namma Metro', 30, 90], ['Fuel', 'Indian Oil', 1500, 3000], ['Shopping', 'Amazon', 300, 6000], ['Shopping', 'Myntra', 900, 4200],
  ['Healthcare', 'Apollo Pharmacy', 150, 1800], ['Entertainment', 'BookMyShow', 400, 1500], ['Cash', 'ATM withdrawal', 2000, 5000], ['Transfers', 'Transfer to person', 500, 6000], ['Other', 'Ganesh Stores', 50, 400],
];
const seen: Record<string, number> = {};
for (let m = 5; m <= 12; m++) {
  const day = (n: number) => `2026-${String(m).padStart(2, '0')}-${String(n).padStart(2, '0')}`;
  const last = m === 12 ? 18 : new Date(2026, m, 0).getDate();
  const from = db.txns.length;
  const add = (accountId: string, n: number, rupees: number, category: Category, name: string, direction: 'debit' | 'credit' = 'debit') => {
    if (n > last) return;
    const amountPaise = Math.round(rupees * 100), key = [accountId, day(n), amountPaise, direction].join();
    const t = { date: day(n), amountPaise, direction, category, seq: (seen[key] = (seen[key] ?? -1) + 1) };
    const row: StoredTxn = { ...t, id: txnId(accountId, t), accountId };
    db.txns.push(row);
    merchants[row.id] = name;
  };
  add(A, 1, 185000, 'Income', 'Salary credit', 'credit');
  add(A, 3, 32000, 'Rent', 'Rent to landlord');
  add(A, 5, 649, 'Subscriptions', 'Netflix');
  add(A, 7, 1179, 'Bills', 'Airtel Broadband');
  add(A, 10, 15000, 'Investments', 'Zerodha SIP');
  add(A, 6, 5000, 'Investments', 'ET Money');
  for (const n of [4, 11, 18, 25]) add(A, n, 1000, 'Investments', 'Aditya Birla Sun Life');
  add(B, 14, 1299, 'Shopping', 'Amazon', 'credit');
  if (m === 9) add(A, 12, 18450, 'Insurance', 'HDFC ERGO Health Insurance Renewal Premium');
  if (m === 8) add(B, 20, 64000, 'Education', 'Foreign university tuition');
  for (let i = 0; i < (m === 12 ? 26 : 42); i++) {
    const [category, name, low, high] = POOL[Math.floor(chance() * POOL.length)];
    add(chance() < 0.7 ? A : B, 1 + Math.floor(chance() * last), low + chance() * (high - low), category, name);
  }
  for (const id of [A, B]) db.imports.push({
    id: `${id}${m}`, accountId: id, periodStart: day(1), periodEnd: day(last), reconciled: !(m === 11 && id === B), importedAt: `${day(18)}T09:12:00.000Z`,
    txnCount: db.txns.slice(from).filter((t) => t.accountId === id).length,
  } satisfies ImportRecord);
}

let connection: Connection | null = { url: 'https://expenses.example.com', token: 'none' };
export async function getConnection() {
  if (!Object.keys(local.names()).length) {
    local.addMerchants(merchants);
    local.setName(A, 'HDFC Savings');
    local.setLast4(A, '1234');
    local.setLast4(B, '8890');
  }
  return connection;
}
export async function saveConnection(c: Connection | null) { connection = c; }
export const api = {
  load: async (): Promise<Snapshot> => structuredClone(db),
  import: async (r: ImportRequest) => ({ importId: 'x', inserted: r.txns.length, duplicates: 0 }),
  undoImport: async (id: string) => { db.imports = db.imports.filter((i) => i.id !== id); },
  setCategories: async (changes: CategoryChange[]) => { for (const c of changes) Object.assign(db.txns.find((t) => t.id === c.id) ?? {}, { category: c.category }); },
  eraseAll: async () => {},
};
