// Phone-only data: merchant and account names, keys of payees, learned categories, last-4 digits. Never uploaded or backed up.
// Also the server's last answer, so that the app opens with its amounts at once and without a connection.
import * as Crypto from 'expo-crypto';
import 'expo-sqlite/localStorage/install';
import { clearPickedFiles, protectStorage } from '../modules/pdf-text';
import type { Snapshot } from './contract.ts';
import type { MerchantRules } from './statement/types.ts';

protectStorage(); // the database opens on first use, which is after this
clearPickedFiles(); // in case the app was closed at a password prompt

export type Look = 'auto' | 'light' | 'dark';

const read = <T>(key: string): Record<string, T> => JSON.parse(localStorage.getItem(key) ?? '{}');
const merge = <T>(key: string, add: Record<string, T>) =>
  localStorage.setItem(key, JSON.stringify({ ...read<T>(key), ...add }));

export const local = {
  merchants: () => read<string>('merchants'), // txnId -> merchant
  addMerchants: (m: Record<string, string>) => merge('merchants', m),
  payees: () => read<string>('payees'), // txnId -> salted key, for payments to someone without a name here
  addPayees: (p: Record<string, string>) => merge('payees', p),
  /** Made once; without it the keys could be compared with another phone's. */
  salt: () => {
    if (!localStorage.getItem('salt')) localStorage.setItem('salt', Crypto.randomUUID());
    return localStorage.getItem('salt')!;
  },
  rules: (): MerchantRules => read('rules'), // merchant or payee key -> category
  addRule: (key: string, category: MerchantRules[string]) => merge('rules', { [key]: category }),
  chosen: () => read<true>('chosen'), // txnId -> its category was set by hand
  choose: (ids: string[]) => merge('chosen', Object.fromEntries(ids.map((id) => [id, true as const]))),
  /** Whether the one-time correction of old "Credit card payment" labels is finished. */
  corrected: () => localStorage.getItem('corrected') === '1',
  setCorrected: () => localStorage.setItem('corrected', '1'),
  last4: () => read<string>('last4'), // accountId -> "1234"
  setLast4: (accountId: string, digits: string) => merge('last4', { [accountId]: digits }),
  names: () => read<string>('names'), // accountId -> "Salary account"
  setName: (accountId: string, name: string) => merge('names', { [accountId]: name }),
  /** What was last loaded, and when. */
  snapshot: (): { snapshot: Snapshot; at: number } | null => JSON.parse(localStorage.getItem('snapshot') ?? 'null'),
  setSnapshot: (snapshot: Snapshot, at: number) => localStorage.setItem('snapshot', JSON.stringify({ snapshot, at })),
  /** The address whose data all this is; null before there were accounts. */
  owner: () => localStorage.getItem('owner'),
  setOwner: (email: string) => localStorage.setItem('owner', email),
  /** Whether anything here exists nowhere else. */
  precious: () => ['merchants', 'rules', 'names'].some((k) => Object.keys(read(k)).length > 0),
  /** Light, dark, or whatever the phone is in. */
  look: () => (localStorage.getItem('look') ?? 'auto') as Look,
  setLook: (look: Look) => localStorage.setItem('look', look),
  /** Forgets what is known of transactions that are gone, e.g. after an undo. */
  prune: ({ txns }: Snapshot) => {
    for (const key of ['merchants', 'payees', 'chosen']) {
      const all = read(key);
      localStorage.setItem(key, JSON.stringify(Object.fromEntries(txns.filter((t) => Object.hasOwn(all, t.id)).map((t) => [t.id, all[t.id]]))));
    }
  },
  /** Everything of one person. `reminder` is that of ui/reminder.ts, which then takes back what it has scheduled. */
  clear: () => ['merchants', 'payees', 'salt', 'rules', 'chosen', 'corrected', 'last4', 'names', 'snapshot', 'reminder', 'owner'].forEach((k) => localStorage.removeItem(k)),
};
