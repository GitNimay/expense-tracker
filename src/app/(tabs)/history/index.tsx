import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { formatINR } from '../../../analytics.ts';
import { CATEGORIES } from '../../../contract.ts';
import { accountName, useData } from '../../../ui/data.tsx';
import { dayLong, monthYear } from '../../../ui/format.ts';
import { Button, Message, PickSheet } from '../../../ui/kit.tsx';
import { DataState, Page, StaleNotice } from '../../../ui/page.tsx';
import { importButton } from '../../../ui/tab-stack.tsx';
import { ICONS } from '../../../ui/theme.ts';
import { TxnList } from '../../../ui/txns.tsx';

type Filters = { month: string | null; category: string | null; account: string | null };
const NONE: Filters = { month: null, category: null, account: null };

export default function History() {
  const { snapshot, merchants, names, last4, months } = useData();
  const params = useLocalSearchParams<{ month?: string }>();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(NONE);
  const [choosing, setChoosing] = useState<keyof Filters | null>(null);

  // Arriving from Summary with a month shows that month; choosing another filter afterwards still works.
  useEffect(() => {
    if (!params.month) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- takes the month out of the route, once
    setFilters({ ...NONE, month: params.month });
    router.setParams({ month: undefined });
  }, [params.month]);

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase();
    const digits = words.replace(/[₹,\s]/g, '');
    return (snapshot?.txns ?? []).filter((t) =>
      (!filters.month || t.date.startsWith(filters.month)) &&
      (!filters.category || t.category === filters.category) &&
      (!filters.account || t.accountId === filters.account) &&
      (!words ||
        (merchants[t.id] ?? '').toLowerCase().includes(words) || t.category.toLowerCase().includes(words) ||
        dayLong(t.date).toLowerCase().includes(words) || (/^\d/.test(digits) && formatINR(t.amountPaise).replace(/[₹,]/g, '').startsWith(digits))));
  }, [snapshot, merchants, filters, search]);

  const header = <Stack.Screen options={{
    title: 'History', headerRight: importButton,
    headerSearchBarOptions: { placeholder: 'Merchant, amount or date', autoCapitalize: 'none', hideWhenScrolling: false, onChangeText: (e) => setSearch(e.nativeEvent.text), onCancelButtonPress: () => setSearch('') },
  }} />;
  if (!snapshot?.txns.length) return <>{header}<Page><DataState /></Page></>;

  const accounts = snapshot.accounts.map((a) => ({ value: a.id, label: accountName(a, { names, last4 }) }));
  const choices = {
    month: { title: 'Month', all: 'All months', options: months.map((m) => ({ value: m, label: monthYear(m) })) },
    category: { title: 'Category', all: 'All categories', options: CATEGORIES.map((v) => ({ value: v as string, label: v as string })) },
    account: { title: 'Account', all: 'All accounts', options: accounts },
  };
  const chip = (key: keyof Filters) => {
    const { title, options } = choices[key];
    const on = options.find((o) => o.value === filters[key])?.label;
    return <Button key={key} title={on ?? title} icon={ICONS.menu} on={!!on} label={`${title} filter, ${on ?? 'all'}`} onPress={() => setChoosing(key)} />;
  };

  return (
    <>
      {header}
      <TxnList
        txns={shown}
        header={
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {(['month', 'category', 'account'] as const).map(chip)}
              <Button title="Imports" label={`Imported statements, ${snapshot.imports.length}`} onPress={() => router.push('/history/imports')} />
            </View>
            <StaleNotice />
          </>
        }
        empty={
          <Message title="No matches" more={Object.values(filters).some(Boolean) && <Button title="Clear filters" onPress={() => setFilters(NONE)} />}>
            {search ? 'Try a merchant, an amount, or a date like 5 Dec.' : undefined}
          </Message>
        }
      />
      {choosing && (
        <PickSheet<string | null>
          title={choices[choosing].title} options={[{ value: null, label: choices[choosing].all }, ...choices[choosing].options]}
          selected={filters[choosing]} onPick={(v) => setFilters({ ...filters, [choosing]: v })} onClose={() => setChoosing(null)}
        />
      )}
    </>
  );
}
