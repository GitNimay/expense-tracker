import { useMemo, useState, type ReactElement } from 'react';
import { Modal, RefreshControl, ScrollView, SectionList, useWindowDimensions, View } from 'react-native';
import { formatINR, totals } from '../analytics.ts';
import { CATEGORIES, NON_SPENDING, type Category, type StoredTxn, type Txn } from '../contract.ts';
import { learnKey } from '../statement/classify.ts';
import { bankName, errorText, payeeName, useData } from './data.tsx';
import { day, monthYear, plural } from './format.ts';
import { tick } from './haptics.ts';
import { CategoryTile, EDGE, ListItem, ListTop, Money, Notice, Press, Row, SheetHeader, T } from './kit.tsx';
import { confirm } from './lock.tsx';
import { PAGE } from './page.tsx';
import { useColors } from './theme.ts';

/** One transaction. Money in is green and has a plus sign. */
export function TxnRow({ t, merchant, account, onPress, first }: { t: Txn; merchant?: string; account?: string; onPress?: () => void; first?: boolean }) {
  const c = useColors();
  const credit = t.direction === 'credit';
  const title = merchant ?? (credit ? 'Money in' : 'Payment');
  return (
    <Row
      first={first} title={title} tile={<CategoryTile category={t.category} />} facts={[day(t.date), t.category, account]} onPress={onPress}
      value={<Money paise={t.amountPaise} plus={credit} color={credit ? c.in : undefined} />}
      label={`${title}, ${formatINR(t.amountPaise)} ${credit ? 'in' : 'out'}, ${day(t.date)}, ${t.category}${account ? `, ${account}` : ''}`} hint={onPress && 'Changes the category'}
    />
  );
}

const GROUPS = [
  { title: 'Spending', options: CATEGORIES.filter((c) => !NON_SPENDING.includes(c)) },
  { title: 'Not spending', options: NON_SPENDING },
];
const toOrFrom = (t: Pick<Txn, 'direction'>) => (t.direction === 'credit' ? 'from' : 'to');
type SheetProps = { t: Pick<Txn, 'direction'>; merchant?: string; payee?: string; selected: Category; here?: boolean; onPick: (c: Category) => void; onClose: () => void };
/** Every category at once. Render it only while open. `here` when the change also reaches the other rows of a statement being reviewed. */
export function CategorySheet({ t, merchant, payee, selected, here, onPick, onClose }: SheetProps) {
  const c = useColors();
  const { width, fontScale } = useWindowDimensions();
  const across = Math.max(2, Math.min(4, Math.floor((width - 2 * EDGE) / (84 * fontScale))));
  const name = merchant && learnKey(t.direction, merchant, payee) && payeeName(merchant);
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} allowSwipeDismissal>
      <View style={{ flex: 1, backgroundColor: c.canvas }}>
        <SheetHeader title="Category" note={!name ? 'Changes this one only.' : here ? `Applies to every payment ${toOrFrom(t)} ${name}.` : `Remembered for ${name}.`} onClose={onClose} />
        <ScrollView contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: 32 }}>
          {GROUPS.map(({ title, options }) => (
            <View key={title}>
              <T v="small" color={c.text3} accessibilityRole="header" style={{ paddingTop: 16, paddingBottom: 6 }}>{title}</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {options.map((o) => (
                  <Press
                    key={o} sink={0.92} onPress={() => { tick(); onPick(o); onClose(); }} accessibilityRole="button" accessibilityLabel={o} accessibilityState={{ selected: o === selected }}
                    style={{ width: `${100 / across}%`, alignItems: 'center', gap: 2, paddingVertical: 10, borderRadius: 16, backgroundColor: o === selected ? c.paper : undefined }}>
                    <CategoryTile category={o} size={34} />
                    <T v="mini" color={o === selected ? c.ink : c.text2} style={{ textAlign: 'center' }}>{o}</T>
                  </Press>
                ))}
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

/** ₹1,200 in, ₹900 out */
export const inAndOut = (txns: StoredTxn[]) => {
  const sum = totals(txns);
  return [sum.in && `${formatINR(sum.in, true)} in`, sum.out && `${formatINR(sum.out, true)} out`].filter(Boolean).join(', ');
};

/** Transactions grouped by month, newest first. Tap one to change its category. */
export function TxnList({ txns, header, empty }: { txns: StoredTxn[]; header?: ReactElement; empty: ReactElement }) {
  const c = useColors();
  const { snapshot, merchants, payees, names, others, recategorise, reload, loading } = useData();
  const [editing, setEditing] = useState<StoredTxn | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const sections = useMemo(() => {
    const byMonth = new Map<string, StoredTxn[]>();
    for (const t of [...txns].sort((a, b) => (b.date < a.date ? -1 : b.date > a.date ? 1 : 0))) {
      const m = t.date.slice(0, 7);
      byMonth.get(m)?.push(t) ?? byMonth.set(m, [t]);
    }
    return [...byMonth].map(([month, data]) => ({ month, data, note: inAndOut(data) }));
  }, [txns]);
  const accounts = useMemo(() => new Map(snapshot?.accounts.map((a) => [a.id, names[a.id] ?? bankName(a)])), [snapshot, names]);
  const many = accounts.size > 1;

  const change = async (t: StoredTxn, category: Category) => {
    setFailed(null);
    const more = others(t, category).length;
    try {
      await recategorise(t, category);
      const name = payeeName(merchants[t.id] ?? '');
      if (more) confirm(`Change ${plural(more, 'other')} too?`, `${more === 1 ? 'The other payment' : 'All other payments'} ${toOrFrom(t)} ${name} would be ${category}.`, more === 1 ? 'Change it' : 'Change all', () => {
        recategorise({ ...t, category }, category, true).catch((e) => setFailed(errorText(e)));
      }, false, 'Only this one');
    } catch (e) {
      setFailed(errorText(e));
    }
  };

  return (
    <>
      <SectionList
        sections={sections} keyExtractor={(t) => t.id} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" style={{ backgroundColor: c.canvas }}
        keyboardDismissMode="on-drag" stickySectionHeadersEnabled={false} initialNumToRender={16} contentContainerStyle={PAGE}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} tintColor={c.text3} />}
        ListHeaderComponent={<>{header}{failed && <Notice bad title="Category not changed">{failed}</Notice>}</>} ListEmptyComponent={empty}
        renderSectionHeader={({ section }) => <ListTop title={monthYear(section.month)} note={sections.length > 1 ? section.note : undefined /* one month: the header has just said it */} />}
        renderItem={({ item, index, section }) => (
          <ListItem first={index === 0} last={index === section.data.length - 1}>
            <TxnRow t={item} merchant={merchants[item.id]} account={many ? accounts.get(item.accountId) : undefined} first={index === 0} onPress={() => setEditing(item)} />
          </ListItem>
        )}
      />
      {editing && (
        <CategorySheet
          t={editing} merchant={merchants[editing.id]} payee={payees[editing.id]} selected={editing.category} onClose={() => setEditing(null)}
          onPick={(category) => { if (category !== editing.category) void change(editing, category); }}
        />
      )}
    </>
  );
}
