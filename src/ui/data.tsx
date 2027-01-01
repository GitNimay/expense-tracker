import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { addMonths, dataThrough, monthsPresent } from '../analytics.ts';
import { stageOf, type OldKey } from '../account.ts';
import { api, oldKey, onSessionEnd } from '../api.ts';
import { txnId, type Account, type Category, type CategoryChange, type ImportRequest, type Snapshot, type StoredTxn } from '../contract.ts';
import { local } from '../local.ts';
import * as account from '../session.ts';
import { CARD_PAYMENT, GENERIC } from '../statement/categorize.ts';
import { learnKey, mislabelled, others, reread, ruleKey } from '../statement/classify.ts';
import type { MerchantRules, ParsedTxn } from '../statement/types.ts';
import { localDate } from './format.ts';

/** How to speak of everyone a correction reaches. The labels in GENERIC are shared by many who have nothing to do with each other. */
export const payeeName = (merchant: string) => (GENERIC.includes(merchant) ? 'this payee' : merchant);
export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

const onPhone = () => ({ merchants: local.merchants(), payees: local.payees(), chosen: local.chosen(), names: local.names(), last4: local.last4() });
const recoloured = (s: Snapshot | null, changes: CategoryChange[]) => {
  const to = new Map(changes.map((c) => [c.id, c.category]));
  return s && { ...s, txns: s.txns.map((t) => ({ ...t, category: to.get(t.id) ?? t.category })) };
};
/** Once per phone: payments an earlier version mistook for card bills become investments. Resolves to what it changed.
 *  Says nothing: offline it changes nothing, and is tried again with the next load. */
async function correctOldLabels({ txns }: Snapshot): Promise<CategoryChange[]> {
  if (local.corrected()) return [];
  const changes = mislabelled(txns, local.merchants(), local.rules()).map((t) => ({ id: t.id, category: 'Investments' as const }));
  try {
    if (changes.length) {
      local.addRule(CARD_PAYMENT, 'Investments'); // first: if the app closes half-way, the next start still moves the rest
      await api.setCategories(changes);
    }
    local.setCorrected();
    return changes;
  } catch {
    return [];
  }
}

function useStore() {
  const [now, setNow] = useState<account.Who>(); // undefined until the Keychain has been read
  const [unreadable, setUnreadable] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [phone, setPhone] = useState(onPhone);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadedAt, setLoadedAt] = useState(0);
  const [picked, setMonth] = useState<string | null>(null);

  const show = useCallback((s: Snapshot) => {
    setSnapshot(s);
    setLoadedAt(Date.now());
    setError(null);
    setPhone(onPhone());
    void correctOldLabels(s).then((changes) => changes.length && setSnapshot((now) => recoloured(now, changes)));
  }, []);
  /** Without a word, unless it fails. */
  const refresh = useCallback(async () => {
    try {
      const s = await api.load();
      show(s);
      return s;
    } catch (e) {
      setError(errorText(e));
    }
  }, [show]);
  const reload = useCallback(async () => {
    setLoading(true);
    const s = await refresh();
    setLoading(false);
    return s;
  }, [refresh]);

  /** Reads who is signed in and shows what is theirs, and only that. Every start and every change of person goes through here. */
  const sync = useCallback(() => account.who().then((next) => {
    setUnreadable(false);
    const inside = stageOf(next.session, next.old) === 'in';
    // What was there last time is shown at once, and brought up to date behind it.
    const last = inside ? local.snapshot() : null;
    setSnapshot(last?.snapshot ?? null);
    setLoadedAt(last?.at ?? 0);
    setMonth(null);
    setError(null);
    setPhone(onPhone());
    setNow(next);
    if (inside) void (last ? refresh() : reload());
  }, () => setUnreadable(true)), [refresh, reload]);
  useEffect(() => {
    onSessionEnd(() => void sync());
    void sync();
    return () => onSessionEnd(() => {});
  }, [sync]);
  const moveHistory = useCallback(async () => {
    const answer = await account.moveHistory();
    if (answer === 'moved') await sync();
    return answer;
  }, [sync]);
  useEffect(() => { if (snapshot) local.setSnapshot(snapshot, loadedAt); }, [snapshot, loadedAt]);

  const txns = snapshot?.txns;
  const months = useMemo(() => monthsPresent(txns ?? []), [txns]);
  const newest = months[0] ?? localDate().slice(0, 7);
  const oldest = months.at(-1) ?? newest;
  const month = picked && picked >= oldest && picked <= newest ? picked : newest;

  return {
    /** What to show (src/account.ts); undefined while that is being found out, or cannot be: `unreadable`. */
    stage: now && stageOf(now.session, now.old), unreadable, sync,
    email: now?.session?.email, recoveryCode: now?.session?.recoveryCode,
    /** There is a key from before accounts on this phone, and so a history to move. */
    movable: !!now?.old,
    snapshot, ...phone, error, loading, loadedAt, reload,
    months, month, setMonth,
    earlier: month > oldest ? addMonths(month, -1) : null,
    later: month < newest ? addMonths(month, 1) : null,
    asOf: dataThrough(snapshot?.imports ?? [], localDate()),

    async authenticate(...typed: Parameters<typeof account.authenticate>) {
      await account.authenticate(...typed);
      await sync();
    },
    codeSaved: () => account.codeSaved().then(sync),
    moveHistory,
    leaveHistory: () => account.leaveHistory().then(sync),
    changeAccount: () => account.changeAccount().then(sync),
    signOut: () => account.signOut().then(sync),
    /** False if the password was wrong. */
    async deleteAccount(password: string) {
      const done = await account.deleteAccount(password);
      if (done) await sync();
      return done;
    },
    /** False if the password was wrong. */
    async newRecoveryCode(password: string) {
      const done = await account.newRecoveryCode(password);
      if (done) await sync();
      return done;
    },
    /** A pairing link, before signing in: its key waits for the account. */
    async keepOldKey(link: OldKey) {
      await oldKey.set(link);
      await sync();
    },
    /** A pairing link, when already signed in. */
    async bringIn(link: OldKey) {
      const answer = await account.claim(link);
      if (answer === 'moved') await reload();
      return answer;
    },
    /** The other payments to the same merchant or payee that recategorise(t, category, true) would change too. */
    others: (t: StoredTxn, category: Category) => others(t, category, snapshot?.txns ?? [], phone),
    /** Changes `t`, and with `everywhere` also others(t, category). Either way it is remembered for the next statements
     *  when learnKey() has something to remember it by. Resolves to how many were changed. */
    async recategorise(t: StoredTxn, category: Category, everywhere = false) {
      const rows = [t, ...(everywhere ? others(t, category, snapshot?.txns ?? [], phone) : [])];
      const changes = rows.map(({ id }) => ({ id, category }));
      setSnapshot((s) => recoloured(s, changes));
      try {
        await api.setCategories(changes);
      } catch (e) {
        setSnapshot((s) => recoloured(s, rows));
        throw e;
      }
      local.choose([t.id]);
      const key = learnKey(t.direction, phone.merchants[t.id], phone.payees[t.id]);
      if (key) local.addRule(key, category);
      setPhone(onPhone());
      return rows.length;
    },
    /** Saves a reviewed statement: `rows` are its transactions in the order of `request.txns`. Rows already stored get the
     *  better category and name, and keep a category the user chose. `learned` is keyed by learnKey().
     *  `improved` counts the stored rows whose category changed. */
    async saveImport(request: ImportRequest, rows: ParsedTxn[], learned: MerchantRules = {}) {
      const { txns } = snapshot ?? (await api.load()); // without it, nothing says what the user chose
      const stored = new Map(txns.map((t) => [t.id, t.category]));
      const { merchants, chosen } = onPhone();
      const ids = rows.map((t) => txnId(request.account.id, t));
      const settled = rows.map((t, i) => {
        const category = stored.get(ids[i]);
        if (!category) return t.category;
        const byHand = Object.hasOwn(chosen, ids[i]);
        // Corrected along with the row that was tapped: as good as tapped, unless it was set by hand before.
        const along = !byHand && learned[ruleKey(t.merchant, t.payee) ?? ''] === t.category;
        return reread({ ...t, chosen: t.chosen || along }, category, merchants[ids[i]], byHand);
      });
      // Before the import, while this phone still has the old names: they say what may be replaced if this is tried again.
      const changes = ids.map((id, i) => ({ id, category: settled[i] })).filter((c) => stored.has(c.id) && stored.get(c.id) !== c.category);
      if (changes.length) await api.setCategories(changes);
      const result = await api.import({ ...request, txns: request.txns.map((t, i) => ({ ...t, category: settled[i] })) });
      local.addMerchants(Object.fromEntries(rows.map((t, i) => [ids[i], t.merchant])));
      local.addPayees(Object.fromEntries(rows.flatMap((t, i) => (t.payee ? [[ids[i], t.payee]] : []))));
      local.choose(ids.filter((_, i) => rows[i].chosen));
      for (const [key, category] of Object.entries(learned)) local.addRule(key, category);
      return { ...result, improved: changes.length };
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
    /** Server first: if that fails, nothing has changed and it can be tried again. */
    eraseAll: () => account.eraseAll().then(sync),
  };
}

const Store = createContext<ReturnType<typeof useStore> | null>(null);
/** Lives inside the lock: locking drops every amount from memory, unlocking reads them again. */
export const DataProvider = ({ children }: PropsWithChildren) => <Store value={useStore()}>{children}</Store>;
export const useData = () => useContext(Store)!;

export const bankName = (a: Account) => (a.bank === 'Other' ? 'Other bank' : a.bank);
/** Salary account •••• 1234. Names and digits live on this phone only, so the bank stands in when they are missing. */
export const accountName = (a: Account | undefined, { names, last4 }: { names: Record<string, string>; last4: Record<string, string> }) =>
  a ? (names[a.id] ?? bankName(a)) + (last4[a.id] ? `\u00a0••••\u00a0${last4[a.id]}` : '') : 'Unknown account';
