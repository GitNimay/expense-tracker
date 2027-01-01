// Phone-only data: merchant and account names, learned categories, last-4 digits. Never uploaded or backed up.
import 'expo-sqlite/localStorage/install';
import { clearPickedFiles, protectStorage } from '../modules/pdf-text';
import type { Snapshot } from './contract.ts';
import type { MerchantRules } from './statement/types.ts';

protectStorage(); // the database opens on first use, which is after this
clearPickedFiles(); // in case the app was closed at a password prompt

const read = <T>(key: string): Record<string, T> => JSON.parse(localStorage.getItem(key) ?? '{}');
const merge = <T>(key: string, add: Record<string, T>) =>
  localStorage.setItem(key, JSON.stringify({ ...read<T>(key), ...add }));

export const local = {
  merchants: () => read<string>('merchants'), // txnId -> merchant
  addMerchants: (m: Record<string, string>) => merge('merchants', m),
  rules: (): MerchantRules => read('rules'),
  addRule: (merchant: string, category: MerchantRules[string]) => merge('rules', { [merchant]: category }),
  last4: () => read<string>('last4'), // accountId -> "1234"
  setLast4: (accountId: string, digits: string) => merge('last4', { [accountId]: digits }),
  names: () => read<string>('names'), // accountId -> "Salary account"
  setName: (accountId: string, name: string) => merge('names', { [accountId]: name }),
  /** Forgets merchants of transactions that are gone, e.g. after an undo. */
  prune: ({ txns }: Snapshot) => {
    const all = read<string>('merchants');
    localStorage.setItem('merchants', JSON.stringify(Object.fromEntries(txns.filter((t) => Object.hasOwn(all, t.id)).map((t) => [t.id, all[t.id]]))));
  },
  clear: () => ['merchants', 'rules', 'last4', 'names'].forEach((k) => localStorage.removeItem(k)),
};
