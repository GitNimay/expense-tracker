import { useMemo, useState, type ReactElement } from 'react';
import { RefreshControl, SectionList } from 'react-native';
import { formatINR, totals } from '../analytics.ts';
import { CATEGORIES, NON_SPENDING, type Category, type StoredTxn, type Txn } from '../contract.ts';
import { bankName, errorText, isGeneric, useData } from './data.tsx';
import { day, monthYear } from './format.ts';
import { CategoryTile, ListItem, ListTop, Money, Notice, PickSheet, Row } from './kit.tsx';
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

/** `here` when the change also reaches the other rows of a statement being reviewed. */
export function CategorySheet({ merchant, selected, here, onPick, onClose }: { merchant?: string; selected: Category; here?: boolean; onPick: (c: Category) => void; onClose: () => void }) {
  const learns = merchant && !isGeneric(merchant);
  return (
    <PickSheet
      title="Category" selected={selected} onPick={onPick} onClose={onClose}
      note={!learns ? 'Changes this one only.' : here ? `Applies to every ${merchant} payment.` : `Remembered for ${merchant}.`}
      options={CATEGORIES.map((c) => ({ value: c, label: c, tile: <CategoryTile category={c} size={32} />, note: NON_SPENDING.includes(c) ? 'Not spending' : undefined }))}
    />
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
  const { snapshot, merchants, names, recategorise, reload, loading } = useData();
  const [editing, setEditing] = useState<StoredTxn | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const sections = useMemo(() => {
    const byMonth = new Map<string, StoredTxn[]>();
    for (const t of [...txns].sort((a, b) => b.date.localeCompare(a.date))) {
      const m = t.date.slice(0, 7);
      byMonth.get(m)?.push(t) ?? byMonth.set(m, [t]);
    }
    return [...byMonth].map(([month, data]) => ({ month, data, note: inAndOut(data) }));
  }, [txns]);
  const accounts = useMemo(() => new Map(snapshot?.accounts.map((a) => [a.id, names[a.id] ?? bankName(a)])), [snapshot, names]);
  const many = accounts.size > 1;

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
          merchant={merchants[editing.id]} selected={editing.category} onClose={() => setEditing(null)}
          onPick={(category) => {
            setFailed(null);
            if (category !== editing.category) recategorise(editing, category).catch((e) => setFailed(errorText(e)));
          }}
        />
      )}
    </>
  );
}
