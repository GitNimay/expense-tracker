import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { formatINR } from '../../../analytics.ts';
import { useData } from '../../../ui/data.tsx';
import { monthYear, plural } from '../../../ui/format.ts';
import { Message, T } from '../../../ui/kit.tsx';
import { DataState, Page } from '../../../ui/page.tsx';
import { useColors } from '../../../ui/theme.ts';
import { TxnList } from '../../../ui/txns.tsx';

/** The transactions behind one figure: a category or a merchant in one month. */
export default function Transactions() {
  const c = useColors();
  const { snapshot, merchants } = useData();
  const { month = '', category, merchant } = useLocalSearchParams<{ month?: string; category?: string; merchant?: string }>();
  const txns = useMemo(
    () => (snapshot?.txns ?? []).filter((t) => t.date.startsWith(month) && (!category || t.category === category) && (!merchant || merchants[t.id] === merchant)),
    [snapshot, merchants, month, category, merchant],
  );
  const total = (direction: string) => txns.reduce((n, t) => n + (t.direction === direction ? t.amountPaise : 0), 0);
  const [out, back] = [total('debit'), total('credit')];
  const title = category ?? merchant ?? 'Transactions';
  if (!snapshot) return <><Stack.Screen options={{ title }} /><Page><DataState /></Page></>;
  return (
    <>
      <Stack.Screen options={{ title }} />
      <TxnList
        txns={txns}
        header={txns.length ? (
          <View style={{ paddingTop: 12, paddingBottom: 8, gap: 4 }}>
            <T v="stat" adjustsFontSizeToFit numberOfLines={1}>{formatINR(out - back)}</T>
            <T num color={c.text3}>{back > 0 && out > 0 ? `After ${formatINR(back)} refunded` : plural(txns.length, 'transaction')}</T>
          </View>
        ) : undefined}
        empty={<Message title="None">{month ? `${title}, ${monthYear(month)}` : title}</Message>}
      />
    </>
  );
}
