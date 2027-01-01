import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { addMonths, dataThrough, monthsPresent } from '../analytics.ts';
import { api, getConnection, saveConnection, type Connection } from '../api.ts';
import type { Account, Category, Snapshot, StoredTxn } from '../contract.ts';
import { local } from '../local.ts';
import { GENERIC } from '../statement/categorize.ts';
import { localDate } from './format.ts';

/** Labels shared by many unrelated payments: one correction says nothing about the next. */
export const isGeneric = (merchant: string) => GENERIC.includes(merchant);
export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

const onPhone = () => ({ merchants: local.merchants(), names: local.names(), last4: local.last4() });

function useStore() {
  const [connection, setConnection] = useState<Connection | null>();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [phone, setPhone] = useState(onPhone);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadedAt, setLoadedAt] = useState(0);
  const [picked, setMonth] = useState<string | null>(null);

  const show = (s: Snapshot) => {
    setSnapshot(s);
    setLoadedAt(Date.now());
    setError(null);
    setPhone(onPhone());
  };
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const s = await api.load();
      show(s);
      return s;
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    getConnection().then((c) => {
      setConnection(c);
      if (c) void reload();
    }, () => setConnection(null));
  }, [reload]);

  const txns = snapshot?.txns;
  const months = useMemo(() => monthsPresent(txns ?? []), [txns]);
  const newest = months[0] ?? localDate().slice(0, 7);
  const oldest = months.at(-1) ?? newest;
  const month = picked && picked >= oldest && picked <= newest ? picked : newest;

  return {
    connection, snapshot, ...phone, error, loading, loadedAt, reload,
    months, month, setMonth,
    earlier: month > oldest ? addMonths(month, -1) : null,
    later: month < newest ? addMonths(month, 1) : null,
    asOf: dataThrough(snapshot?.imports ?? [], localDate()),

    /** Tests the connection, then saves it. Throws words fit to show. */
    async connect(c: Connection) {
      const s = await api.load(c);
      await saveConnection(c);
      setMonth(null);
      show(s);
      setConnection(c);
    },
    async recategorise(t: StoredTxn, category: Category) {
      const put = (to: Category) => setSnapshot((s) => s && { ...s, txns: s.txns.map((x) => (x.id === t.id ? { ...x, category: to } : x)) });
      put(category);
      try {
        await api.setCategory(t.id, category);
      } catch (e) {
        put(t.category);
        throw e;
      }
      const merchant = phone.merchants[t.id];
      if (merchant && !isGeneric(merchant)) local.addRule(merchant, category);
    },
    async undoImport(id: string) {
      await api.undoImport(id);
      // It is undone now, even if the reload fails: that shows as "not up to date", not as a failed undo.
      setSnapshot((s) => s && { ...s, imports: s.imports.filter((i) => i.id !== id) });
      // Only the server knows which transactions another statement also holds.
      const s = await reload();
      if (s) local.prune(s);
    },
    /** On this phone only. */
    rename(id: string, name: string) {
      if (!name.trim()) return;
      local.setName(id, name.trim().slice(0, 30));
      setPhone(onPhone());
    },
    /** Server first: if that fails, the phone keeps its key and the erase can be tried again. */
    async eraseAll() {
      await api.eraseAll();
      await forget();
    },
    forget,
  };

  async function forget() {
    local.clear();
    await saveConnection(null);
    setSnapshot(null);
    setMonth(null);
    setConnection(null);
  }
}

const Store = createContext<ReturnType<typeof useStore> | null>(null);
/** Lives inside the lock: locking drops every amount from memory, unlocking loads them again. */
export const DataProvider = ({ children }: PropsWithChildren) => <Store value={useStore()}>{children}</Store>;
export const useData = () => useContext(Store)!;

export const bankName = (a: Account) => (a.bank === 'Other' ? 'Other bank' : a.bank);
/** Salary account •••• 1234. Names and digits live on this phone only, so the bank stands in when they are missing. */
export const accountName = (a: Account | undefined, { names, last4 }: { names: Record<string, string>; last4: Record<string, string> }) =>
  a ? (names[a.id] ?? bankName(a)) + (last4[a.id] ? `\u00a0••••\u00a0${last4[a.id]}` : '') : 'Unknown account';
